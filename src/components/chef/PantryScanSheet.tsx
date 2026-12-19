import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  Image as ImageIcon,
  Mic,
  MicOff,
  PenLine,
  Plus,
  ScanBarcode,
  Trash2,
} from 'lucide-react';
import type {
  AiParsedReceipt,
  PantryCategory,
  PantryItem,
} from '../../types/app';
import {
  PANTRY_CATEGORY_LABELS,
  PANTRY_CATEGORY_ORDER,
  estimateIngredientPriceTry,
  inferPantryCategory,
  parseLocalPantryText,
  sanitizePantryCategory,
  type ParsedPantryDraft,
} from '../../utils/pantry';
import { resizeImageForAi, type ResizedImagePayload } from '../../utils/imageResize';
import {
  AiClientError,
  authorizedAiFetch,
  formatAiModelLabel,
  readAiJsonOrThrow,
} from '../../utils/aiClient';
import { formatTry } from '../../utils/format';
import { BottomSheet } from '../ui/BottomSheet';
import { SegmentedControl } from '../ui/SegmentedControl';
import { BarcodeScannerPanel } from '../modals/BarcodeScannerPanel';

export type PantryScanMode = 'text' | 'photo' | 'barcode' | 'receipt';
type UnifiedScanTab = 'photo' | 'barcode' | 'text';

interface SpeechRecognitionEventLike {
  results: ArrayLike<ArrayLike<{ transcript?: string }>>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as Window & {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function normalizeToUnifiedTab(mode: PantryScanMode): UnifiedScanTab {
  if (mode === 'barcode') return 'barcode';
  if (mode === 'text') return 'text';
  return 'photo';
}

interface PantryScanSheetProps {
  open: boolean;
  initialMode?: PantryScanMode;
  selectedDate: string;
  onClose: () => void;
  onConfirmPantryItems: (
    items: Array<Omit<PantryItem, 'id' | 'sourceExpenseId'>>
  ) => void;
  onConfirmMarketReceipt: (params: {
    title: string;
    merchant: string;
    totalTry: number;
    items: Array<{
      name: string;
      qtyLabel: string;
      category: PantryCategory;
      priceTry: number;
    }>;
  }) => void;
}

/**
 * Unified "Okut" Sheet:
 * - Merges pantry item photo scan and market receipt scan into one flow that auto-detects the type.
 * - Preserves mandatory pre-save confirmation preview (user can verify/edit items & switch between
 *   Dolap malzemeleri vs Market fişi before saving).
 * - Uses `opaque` SegmentedControl inside glass BottomSheet (zero glass-on-glass).
 * - Uses `liquid-glass-clear` ONLY over photo previews backed by a dark gradient scrim.
 */
export function PantryScanSheet({
  open,
  initialMode = 'photo',
  selectedDate,
  onClose,
  onConfirmPantryItems,
  onConfirmMarketReceipt,
}: PantryScanSheetProps) {
  const [tab, setTab] = useState<UnifiedScanTab>(() => normalizeToUnifiedTab(initialMode));
  const [textInput, setTextInput] = useState('');
  const [photoPayload, setPhotoPayload] = useState<ResizedImagePayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Mandatory pre-save confirmation preview
  const [previewItems, setPreviewItems] = useState<ParsedPantryDraft[] | null>(null);
  const [previewKind, setPreviewKind] = useState<'pantry' | 'receipt'>('pantry');
  const [receiptMerchant, setReceiptMerchant] = useState('');
  const [receiptTitle, setReceiptTitle] = useState('Market fişi');
  const [previewNotice, setPreviewNotice] = useState<string | null>(null);
  const [analyzedModel, setAnalyzedModel] = useState<string | null>(null);

  const [speechSupported] = useState(() => Boolean(getSpeechRecognitionCtor()));
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  const stopVoice = () => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    setIsListening(false);
  };

  useEffect(() => {
    if (!open) {
      stopVoice();
      return;
    }
    setTab(normalizeToUnifiedTab(initialMode));
    setTextInput('');
    setPhotoPayload(null);
    setLoading(false);
    setErrorMsg(null);
    setPreviewItems(null);
    setPreviewKind(initialMode === 'receipt' ? 'receipt' : 'pantry');
    setReceiptMerchant('');
    setReceiptTitle('Market fişi');
    setPreviewNotice(null);
    setAnalyzedModel(null);
  }, [open, initialMode]);

  useEffect(() => () => stopVoice(), []);

  const toggleVoice = () => {
    if (isListening) {
      stopVoice();
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    try {
      const rec = new Ctor();
      rec.lang = 'tr-TR';
      rec.interimResults = false;
      rec.continuous = false;
      rec.onresult = (event) => {
        const parts: string[] = [];
        for (let i = 0; i < event.results.length; i += 1) {
          const t = event.results[i]?.[0]?.transcript;
          if (t) parts.push(t.trim());
        }
        const spoken = parts.join(' ').trim();
        if (spoken) {
          setTextInput((prev) => (prev.trim() ? `${prev.trim()}, ${spoken}` : spoken));
        }
      };
      rec.onerror = () => stopVoice();
      rec.onend = () => stopVoice();
      recognitionRef.current = rec;
      setIsListening(true);
      rec.start();
    } catch {
      stopVoice();
    }
  };

  const handleParseText = async () => {
    const trimmed = textInput.trim();
    if (!trimmed) {
      setErrorMsg('Ör. "2 yumurta, yarım tavuk, mercimek" gibi malzemelerini yaz.');
      return;
    }
    setErrorMsg(null);
    setPreviewNotice(null);
    setAnalyzedModel(null);
    setLoading(true);
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        const localDrafts = parseLocalPantryText(trimmed);
        if (localDrafts.length > 0) {
          setPreviewKind('pantry');
          setPreviewItems(localDrafts);
          setAnalyzedModel('local_catalog');
          setPreviewNotice('Çevrimdışı önizleme hazır, onaylamadan önce düzenleyebilirsin.');
        } else {
          setErrorMsg('Okunamadı, yazarak ekleyebilirsin.');
        }
        return;
      }

      const resp = await authorizedAiFetch('/api/ai/parse-pantry', {
        method: 'POST',
        timeoutMs: 55_000,
        body: JSON.stringify({ mode: 'text', text: trimmed }),
      });
      const data = await readAiJsonOrThrow<{
        items?: Array<{
          name: string;
          qtyLabel: string;
          category: PantryCategory;
          estimatedPriceTry: number;
        }>;
        usedModel?: string;
      }>(resp, 'Okunamadı, yazarak ekleyebilirsin.');

      if (Array.isArray(data.items) && data.items.length > 0) {
        const now = Date.now();
        setPreviewKind('pantry');
        setAnalyzedModel(typeof data.usedModel === 'string' ? data.usedModel : null);
        setPreviewItems(
          data.items.map((it, idx) => ({
            id: `ai-p-${now}-${idx}`,
            name: it.name,
            qtyLabel: it.qtyLabel || '1 adet',
            category: sanitizePantryCategory(it.category, it.name),
            estimatedPriceTry: it.estimatedPriceTry || estimateIngredientPriceTry(it.name),
            selected: true,
          }))
        );
        return;
      }
      setErrorMsg('Okunamadı, yazarak ekleyebilirsin.');
    } catch (err) {
      const canUseLocalFallback =
        !(err instanceof AiClientError) ||
        err.code === 'API_NOT_CONFIGURED' ||
        err.code === 'QUOTA_EXCEEDED' ||
        err.status === 503 ||
        err.status === 429;
      if (canUseLocalFallback) {
        const localDrafts = parseLocalPantryText(trimmed);
        if (localDrafts.length > 0) {
          setPreviewKind('pantry');
          setPreviewItems(localDrafts);
          setAnalyzedModel('local_catalog');
          setPreviewNotice('Yerel liste ile önizleme hazırlandı; onaylamadan önce düzenleyebilirsin.');
          return;
        }
      }
      if (err instanceof AiClientError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('AI şu an yanıt veremedi. Tekrar deneyebilir veya elle ekleyebilirsin.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSelectPhoto = async (file: File | null) => {
    if (!file) return;
    setErrorMsg(null);
    try {
      const resized = await resizeImageForAi(file, 1024, 0.82);
      setPhotoPayload(resized);
      void handleScanPhotoAuto(resized);
    } catch {
      setErrorMsg('Fotoğraf hazırlanamadı, tekrar dene veya yazarak ekle.');
    }
  };

  /**
   * Auto-detects whether the photo is a Market Receipt or Pantry Ingredients
   * using a SINGLE `/api/ai/parse-photo` (`hint: 'auto'`) Vision call.
   * If classified as `market_receipt`, enters receipt confirmation mode (Dolap + Bütçe).
   * Otherwise maps the returned `items` directly into `previewKind = 'pantry'` without
   * triggering a second Vision API call.
   */
  const handleScanPhotoAuto = async (payloadOverride?: ResizedImagePayload) => {
    const activePayload = payloadOverride ?? photoPayload;
    if (!activePayload) {
      setErrorMsg('Önce bir fotoğraf çek veya galeriden seç.');
      return;
    }
    setErrorMsg(null);
    setPreviewNotice(null);
    setAnalyzedModel(null);
    setLoading(true);
    try {
      const autoResp = await authorizedAiFetch('/api/ai/parse-photo', {
        method: 'POST',
        timeoutMs: 55_000,
        body: JSON.stringify({
          imageBase64: activePayload.base64,
          mimeType: activePayload.mimeType,
          hint: 'auto',
        }),
      });

      const data = await readAiJsonOrThrow<{
        entryKind?: string;
        title?: string;
        merchant?: string;
        usedModel?: string;
        items?: Array<{
          name?: string;
          qtyLabel?: string;
          amount?: number;
          unit?: string;
          costTry?: number;
          category?: unknown;
        }>;
      }>(autoResp, 'Okunamadı, yazarak ekleyebilirsin.');

      const rawItems = Array.isArray(data.items) ? data.items : [];
      if (rawItems.length === 0) {
        setErrorMsg('Okunamadı, yazarak ekleyebilirsin.');
        return;
      }

      const now = Date.now();
      const hasPrices = rawItems.some((it) => Number(it.costTry) > 0);
      const isReceipt =
        data.entryKind === 'market_receipt' ||
        (Boolean(data.merchant?.trim()) && hasPrices);

      setAnalyzedModel(typeof data.usedModel === 'string' ? data.usedModel : null);

      if (isReceipt) {
        setReceiptTitle(data.title?.trim() || 'Market fişi');
        setReceiptMerchant(data.merchant?.trim() || '');
        setPreviewKind('receipt');
        setPreviewNotice(
          'Market fişi olarak algılandı. İstersen aşağıdan türü değiştirebilirsin.'
        );
        setPreviewItems(
          rawItems.map((it, idx) => {
            const name = String(it.name || 'Ürün').trim();
            return {
              id: `rec-p-${now}-${idx}`,
              name,
              qtyLabel:
                it.qtyLabel?.trim() || `${it.amount ?? 1} ${it.unit ?? 'adet'}`,
              category: sanitizePantryCategory(it.category, name),
              estimatedPriceTry: Math.max(0, Math.round(Number(it.costTry) || 0)),
              selected: true,
            };
          })
        );
        return;
      }

      // Non-receipt photo: map directly into pantry items (zero second Vision call)
      setPreviewKind('pantry');
      setPreviewNotice(
        'Dolap malzemeleri olarak algılandı. İstersen fiş olarak da kaydedebilirsin.'
      );
      setPreviewItems(
        rawItems
          .map((it, idx) => {
            const name = String(it.name || '').trim();
            if (!name) return null;
            const parsedCost = Number(it.costTry);
            const estimatedPriceTry =
              Number.isFinite(parsedCost) && parsedCost > 0
                ? Math.min(5000, Math.round(parsedCost))
                : estimateIngredientPriceTry(name);
            return {
              id: `img-p-${now}-${idx}`,
              name,
              qtyLabel:
                it.qtyLabel?.trim() ||
                (it.amount ? `${it.amount} ${it.unit || 'adet'}` : '1 adet'),
              category: sanitizePantryCategory(it.category, name),
              estimatedPriceTry,
              selected: true,
            };
          })
          .filter((item): item is ParsedPantryDraft => item !== null)
      );
    } catch (err) {
      setErrorMsg(
        err instanceof AiClientError ? err.message : 'Okunamadı, yazarak ekleyebilirsin.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleBarcodeFound = (receipt: AiParsedReceipt) => {
    const first = receipt.items[0];
    if (!first) return;
    const brandSuffix = receipt.merchant ? ` (${receipt.merchant})` : '';
    const nutritionNote = `${first.calories} kcal · ${first.protein} g P / ${first.qtyLabel || 'porsiyon'}`;
    setPreviewKind('pantry');
    setAnalyzedModel(null);
    setPreviewNotice(`Barkod tanındı: ${nutritionNote}`);
    setPreviewItems([
      {
        id: `bc-${Date.now()}`,
        name: `${first.name}${brandSuffix}`,
        qtyLabel: first.qtyLabel || '1 paket',
        category: inferPantryCategory(first.name),
        estimatedPriceTry: estimateIngredientPriceTry(first.name),
        selected: true,
      },
    ]);
  };

  const updatePreviewItem = (id: string, patch: Partial<ParsedPantryDraft>) => {
    setPreviewItems((prev) =>
      prev ? prev.map((it) => (it.id === id ? { ...it, ...patch } : it)) : prev
    );
  };

  const removePreviewItem = (id: string) => {
    setPreviewItems((prev) => (prev ? prev.filter((it) => it.id !== id) : prev));
  };

  const addBlankPreviewRow = () => {
    setPreviewItems((prev) => [
      ...(prev ?? []),
      {
        id: `manual-row-${Date.now()}`,
        name: '',
        qtyLabel: '1 adet',
        category: 'diger',
        estimatedPriceTry: 0,
        selected: true,
      },
    ]);
  };

  const selectedPreviewItems = (previewItems ?? []).filter(
    (it) => it.selected && it.name.trim().length > 0
  );
  const receiptTotalTry = selectedPreviewItems.reduce(
    (sum, it) => sum + Math.max(0, Math.round(it.estimatedPriceTry || 0)),
    0
  );

  const handleFinalConfirm = () => {
    if (selectedPreviewItems.length === 0) return;

    if (previewKind === 'receipt') {
      onConfirmMarketReceipt({
        title: receiptTitle.trim() || 'Market fişi',
        merchant: receiptMerchant.trim(),
        totalTry: receiptTotalTry,
        items: selectedPreviewItems.map((it) => ({
          name: it.name.trim(),
          qtyLabel: it.qtyLabel.trim() || '1 adet',
          category: it.category,
          priceTry: Math.max(0, Math.round(it.estimatedPriceTry || 0)),
        })),
      });
    } else {
      onConfirmPantryItems(
        selectedPreviewItems.map((it) => ({
          name: it.name.trim(),
          qtyLabel: it.qtyLabel.trim() || '1 adet',
          category: it.category,
          priceTry: Math.max(0, Math.round(it.estimatedPriceTry || 0)),
          addedDate: selectedDate,
        }))
      );
    }
    onClose();
  };

  const sheetFooter = loading ? null : previewItems ? (
    <div className="flex items-center gap-2.5">
      <button
        type="button"
        onClick={() => {
          setPreviewItems(null);
          setAnalyzedModel(null);
        }}
        className="btn-secondary-ios focus-ring min-h-[50px] px-4 rounded-[16px] text-[15px] font-semibold cursor-pointer"
      >
        Geri
      </button>
      <button
        type="button"
        data-testid="pantry-preview-confirm"
        disabled={selectedPreviewItems.length === 0}
        onClick={handleFinalConfirm}
        className="btn-primary-ios focus-ring flex-1 min-h-[50px] px-4 rounded-[16px] text-[15px] font-semibold cursor-pointer"
      >
        {previewKind === 'receipt'
          ? `Dolap ve Bütçeye Ekle (${selectedPreviewItems.length})`
          : `Dolaba Ekle (${selectedPreviewItems.length})`}
      </button>
    </div>
  ) : tab === 'photo' && photoPayload && errorMsg ? (
    <button
      type="button"
      onClick={() => void handleScanPhotoAuto()}
      className="btn-primary-ios focus-ring w-full min-h-[50px] rounded-[16px] text-[16px] font-semibold cursor-pointer"
    >
      Tekrar oku
    </button>
  ) : tab === 'text' ? (
    <button
      type="button"
      data-testid="pantry-text-parse-btn"
      disabled={!textInput.trim()}
      onClick={() => void handleParseText()}
      className="btn-primary-ios focus-ring w-full min-h-[50px] rounded-[16px] text-[16px] font-semibold cursor-pointer"
    >
      Önizle ve düzenle
    </button>
  ) : null;

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={
        previewItems
          ? previewKind === 'receipt'
            ? 'Market fişini onayla'
            : 'Malzemeleri onayla'
          : 'Okut'
      }
      subtitle={
        previewItems
          ? previewKind === 'receipt'
            ? 'Kalemler dolaba, toplam tutar bütçeye işlenir.'
            : 'Yanlış okunanları kaldırıp miktarları düzeltebilirsin.'
          : 'Malzeme veya market fişini okut, türü kendisi ayırır'
      }
      footer={sheetFooter}
    >
      {loading ? (
        <div
          data-testid="pantry-scan-skeleton"
          className="flex flex-col gap-3 py-3"
          aria-label="Okunuyor"
        >
          <p className="text-[13px] font-medium text-[var(--text-secondary)]">
            {tab === 'photo'
              ? 'Fotoğraf inceleniyor, malzeme veya fiş ayrıştırılıyor…'
              : 'Malzemeler listeye ayrıştırılıyor…'}
          </p>
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="ios-card h-[56px] px-4 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 flex-1">
                <div className="w-5 h-5 rounded-[6px] skeleton-block" />
                <div className="h-3.5 w-[52%] rounded-full skeleton-block" />
              </div>
              <div className="h-3.5 w-[20%] rounded-full skeleton-block" />
            </div>
          ))}
        </div>
      ) : previewItems ? (
        <div data-testid="pantry-preview-stage" className="flex flex-col gap-4 pb-1">
          {/* Kind Switcher in Mandatory Confirmation Preview */}
          <SegmentedControl<'pantry' | 'receipt'>
            ariaLabel="Kayıt türü"
            size="sm"
            opaque
            value={previewKind}
            onChange={setPreviewKind}
            options={[
              { value: 'pantry', label: 'Dolap malzemeleri' },
              { value: 'receipt', label: 'Market fişi (+ Bütçe)' },
            ]}
          />

          {photoPayload && tab === 'photo' ? (
            <div className="ios-card flex items-center gap-3 p-3">
              <img
                src={photoPayload.previewUrl}
                alt="Taranan fotoğraf"
                className="w-[56px] h-[56px] rounded-[12px] object-cover shrink-0"
              />
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-semibold text-[var(--text-primary)] truncate">
                  {previewKind === 'receipt'
                    ? receiptMerchant || receiptTitle
                    : 'Fotoğraftan çıkarılanlar'}
                </p>
                <p className="text-[13px] text-[var(--text-secondary)]">
                  {selectedPreviewItems.length} seçili · onaylayınca kaydedilir
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPreviewItems(null);
                  setAnalyzedModel(null);
                }}
                className="pressable focus-ring min-h-[44px] px-3 text-[13px] font-semibold text-[var(--accent)] cursor-pointer"
              >
                Geri
              </button>
            </div>
          ) : null}

          {previewNotice ? (
            <p className="text-[13px] leading-[18px] text-[var(--text-secondary)] px-1">
              {previewNotice}
            </p>
          ) : null}

          {formatAiModelLabel(analyzedModel) ? (
            <p
              data-testid="pantry-model-caption"
              className="text-[12px] leading-[15px] text-[var(--text-secondary)]/70 px-1 -mt-2"
            >
              {formatAiModelLabel(analyzedModel)} ile analiz edildi
            </p>
          ) : null}

          {previewKind === 'receipt' ? (
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                value={receiptMerchant}
                onChange={(e) => setReceiptMerchant(e.target.value)}
                placeholder="Market adı"
                aria-label="Market adı"
                className="ios-card focus-ring min-h-[48px] px-3.5 text-[15px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/75 focus:outline-none focus:border-[var(--accent)]"
              />
              <div className="ios-card min-h-[48px] px-3.5 flex items-center justify-between text-[15px] tabular-nums">
                <span className="text-[13px] text-[var(--text-secondary)]">Toplam</span>
                <span className="font-bold text-[var(--text-primary)]">
                  {formatTry(receiptTotalTry)}
                </span>
              </div>
            </div>
          ) : null}

          {/* Editable Checkable Preview List */}
          <div className="flex flex-col gap-2.5 max-h-[40dvh] overflow-y-auto pr-0.5">
            {previewItems.map((item) => (
              <div
                key={item.id}
                data-testid="pantry-preview-row"
                className={`ios-card p-3.5 flex flex-col gap-2.5 transition-opacity ${
                  item.selected ? 'opacity-100' : 'opacity-50'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={item.selected}
                    aria-label={`${item.name || 'Ürün'} seç`}
                    onClick={() =>
                      updatePreviewItem(item.id, { selected: !item.selected })
                    }
                    className="pressable focus-ring w-[44px] h-[44px] -ml-2 rounded-[12px] flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <span
                      className={`w-[24px] h-[24px] rounded-[7px] flex items-center justify-center transition-colors ${
                        item.selected
                          ? 'bg-[var(--accent)] text-white'
                          : 'border border-[var(--border-strong)] text-transparent'
                      }`}
                    >
                      <Check className="w-4 h-4" strokeWidth={2.4} />
                    </span>
                  </button>

                  <input
                    type="text"
                    value={item.name}
                    onChange={(e) =>
                      updatePreviewItem(item.id, {
                        name: e.target.value,
                        category: inferPantryCategory(e.target.value),
                      })
                    }
                    placeholder="Malzeme adı"
                    aria-label="Malzeme adı"
                    className="flex-1 min-w-0 min-h-[44px] bg-transparent text-[15px] font-semibold text-[var(--text-primary)] focus:outline-none"
                  />

                  <button
                    type="button"
                    onClick={() => removePreviewItem(item.id)}
                    aria-label="Satırı kaldır"
                    className="pressable focus-ring w-[44px] h-[44px] rounded-[12px] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--color-error)] cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" strokeWidth={2} />
                  </button>
                </div>

                <div className="flex items-center gap-2 pl-9">
                  <input
                    type="text"
                    value={item.qtyLabel}
                    onChange={(e) =>
                      updatePreviewItem(item.id, { qtyLabel: e.target.value })
                    }
                    placeholder="Miktar"
                    aria-label="Miktar"
                    className="w-[104px] min-h-[44px] rounded-[12px] px-2.5 bg-[var(--bg-well)] border border-[var(--border-line)] text-[13px] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                  />

                  <select
                    value={item.category}
                    onChange={(e) =>
                      updatePreviewItem(item.id, {
                        category: e.target.value as PantryCategory,
                      })
                    }
                    aria-label="Kategori"
                    className="flex-1 min-w-0 min-h-[44px] rounded-[12px] px-2.5 bg-[var(--bg-well)] border border-[var(--border-line)] text-[13px] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                  >
                    {PANTRY_CATEGORY_ORDER.map((cat) => (
                      <option key={cat} value={cat}>
                        {PANTRY_CATEGORY_LABELS[cat]}
                      </option>
                    ))}
                  </select>

                  {previewKind === 'receipt' ? (
                    <input
                      type="number"
                      min={0}
                      value={item.estimatedPriceTry || ''}
                      onChange={(e) =>
                        updatePreviewItem(item.id, {
                          estimatedPriceTry: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      placeholder="₺"
                      aria-label="Fiyat TL"
                      className="w-[74px] min-h-[44px] rounded-[12px] px-2.5 bg-[var(--bg-well)] border border-[var(--border-line)] text-[13px] text-right tabular-nums text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                    />
                  ) : null}
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={addBlankPreviewRow}
            className="pressable focus-ring self-start min-h-[44px] px-2.5 text-[14px] font-semibold text-[var(--accent)] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" strokeWidth={2} />
            <span>Satır ekle</span>
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-4 pb-1">
          {/* 3-Column Mode Bar (Icon on top, crisp label below — matches Yeni kayıt sheet) */}
          <div
            role="tablist"
            aria-label="Okutma yöntemleri"
            className="grid grid-cols-3 gap-1 p-1 rounded-[20px] bg-[var(--bg-subtle)]"
          >
            {(
              [
                { value: 'photo', label: 'Fotoğraf', Icon: Camera },
                { value: 'barcode', label: 'Barkod', Icon: ScanBarcode },
                { value: 'text', label: 'Yaz', Icon: PenLine },
              ] as const
            ).map(({ value, label, Icon }) => {
              const selected = tab === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => {
                    stopVoice();
                    setTab(value);
                    setErrorMsg(null);
                    setPhotoPayload(null);
                  }}
                  className={`pressable focus-ring min-h-[56px] px-1 py-2 rounded-[16px] flex flex-col items-center justify-center gap-1 cursor-pointer select-none transition-colors ${
                    selected
                      ? 'bg-[var(--segment-thumb-bg)] text-[var(--accent-text)] shadow-[var(--segment-thumb-shadow)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-[20px] h-[20px] shrink-0" strokeWidth={2} aria-hidden="true" />
                  <span
                    className={`text-[12px] leading-[15px] whitespace-nowrap ${
                      selected ? 'font-semibold text-[var(--text-primary)]' : 'font-medium'
                    }`}
                  >
                    {label}
                  </span>
                </button>
              );
            })}
          </div>

          {tab === 'photo' ? (
            <div className="flex flex-col gap-4">
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                aria-label="Kamerayla fotoğraf çek"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  e.target.value = '';
                  void handleSelectPhoto(file);
                }}
              />
              <input
                ref={galleryInputRef}
                type="file"
                accept="image/*"
                className="sr-only"
                aria-label="Galeriden fotoğraf seç"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  e.target.value = '';
                  void handleSelectPhoto(file);
                }}
              />

              {/* Direct Photo Cards on Sheet (NO box-inside-box, matches Yeni kayıt) */}
              {photoPayload ? (
                <div className="ios-card overflow-hidden">
                  <img
                    src={photoPayload.previewUrl}
                    alt="Seçilen fotoğraf"
                    className="w-full max-h-[220px] object-cover block"
                  />
                  <div className="px-4 py-2 flex items-center justify-between gap-2">
                    <span className="text-[14px] font-medium text-[var(--text-secondary)]">
                      Fotoğraf hazır
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => cameraInputRef.current?.click()}
                        className="pressable focus-ring min-h-[44px] px-3 rounded-full text-[14px] font-semibold text-[var(--accent)] cursor-pointer"
                      >
                        Yeniden çek
                      </button>
                      <button
                        type="button"
                        onClick={() => galleryInputRef.current?.click()}
                        className="pressable focus-ring min-h-[44px] px-3 rounded-full text-[14px] font-semibold text-[var(--accent)] cursor-pointer"
                      >
                        Galeri
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  <div className="grid grid-cols-2 gap-4">
                    <button
                      type="button"
                      onClick={() => cameraInputRef.current?.click()}
                      className="ios-card pressable focus-ring min-h-[136px] p-4 flex flex-col items-center justify-center gap-3 text-center cursor-pointer"
                    >
                      <span
                        aria-hidden="true"
                        className="w-12 h-12 rounded-[16px] flex items-center justify-center"
                        style={{
                          backgroundColor: 'var(--accent-soft)',
                          color: 'var(--accent)',
                        }}
                      >
                        <Camera className="w-6 h-6" strokeWidth={2} />
                      </span>
                      <span className="text-[16px] leading-[21px] font-semibold text-[var(--text-primary)]">
                        Fotoğraf çek
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => galleryInputRef.current?.click()}
                      className="ios-card pressable focus-ring min-h-[136px] p-4 flex flex-col items-center justify-center gap-3 text-center cursor-pointer"
                    >
                      <span
                        aria-hidden="true"
                        className="w-12 h-12 rounded-[16px] flex items-center justify-center"
                        style={{
                          backgroundColor: 'var(--cobalt-soft)',
                          color: 'var(--cobalt)',
                        }}
                      >
                        <ImageIcon className="w-6 h-6" strokeWidth={2} />
                      </span>
                      <span className="text-[16px] leading-[21px] font-semibold text-[var(--text-primary)]">
                        Galeriden seç
                      </span>
                    </button>
                  </div>
                  <p className="text-center text-[13px] leading-[18px] text-[var(--text-secondary)]">
                    Buzdolabı, malzeme veya market fişi fotoğrafı yükle.
                  </p>
                </div>
              )}

              {errorMsg ? (
                <div
                  role="alert"
                  className="rounded-[16px] bg-[var(--color-error-soft)] p-4 flex flex-col gap-2 text-[14px] leading-[20px] text-[var(--color-error)]"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.9} />
                    <span>{errorMsg}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('text');
                      setErrorMsg(null);
                    }}
                    className="self-start font-semibold text-[var(--accent)] cursor-pointer"
                  >
                    Yazarak eklemeye geç
                  </button>
                </div>
              ) : null}
            </div>
          ) : tab === 'text' ? (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="pantry-text-input"
                    className="text-[15px] leading-[20px] font-semibold text-[var(--text-primary)]"
                  >
                    Evdeki malzemelerin neler?
                  </label>
                  <div className="flex items-center gap-2">
                    {textInput.trim().length > 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          setTextInput('');
                          setErrorMsg(null);
                        }}
                        className="pressable focus-ring min-h-[44px] px-2 rounded-[10px] text-[13px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        Temizle
                      </button>
                    ) : null}
                    {speechSupported ? (
                      <button
                        type="button"
                        onClick={toggleVoice}
                        className="pressable focus-ring min-h-[44px] px-3 rounded-full inline-flex items-center gap-1.5 text-[13px] font-semibold cursor-pointer"
                        style={{
                          backgroundColor: isListening
                            ? 'var(--color-error-soft)'
                            : 'var(--accent-soft)',
                          color: isListening ? 'var(--color-error)' : 'var(--accent)',
                        }}
                      >
                        {isListening ? (
                          <>
                            <MicOff className="w-4 h-4" strokeWidth={2} />
                            <span>Dinleniyor</span>
                          </>
                        ) : (
                          <>
                            <Mic className="w-4 h-4" strokeWidth={2} />
                            <span>Sesle gir</span>
                          </>
                        )}
                      </button>
                    ) : null}
                  </div>
                </div>

                <textarea
                  id="pantry-text-input"
                  data-testid="pantry-text-input"
                  rows={3}
                  value={textInput}
                  onChange={(e) => {
                    setTextInput(e.target.value);
                    setErrorMsg(null);
                  }}
                  placeholder="Ör. 2 yumurta, yarım tavuk, 1 kg mercimek, roka"
                  className="ios-card w-full min-h-[104px] p-4 text-[16px] leading-[22px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/70 resize-none focus:outline-none focus:border-[var(--accent)]"
                />
              </div>

              <div className="flex flex-col gap-2">
                <span className="ios-section-header">Örnekler</span>
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 -mx-1 px-1">
                  {[
                    '2 yumurta, yarım tavuk, mercimek',
                    '1 kg domates, 500 g süzme yoğurt, yulaf',
                    '1 paket makarna, beyaz peynir, roka',
                  ].map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      onClick={() => {
                        setTextInput(sample);
                        setErrorMsg(null);
                      }}
                      className="ios-card pressable focus-ring shrink-0 min-h-[44px] px-4 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap cursor-pointer"
                    >
                      {sample}
                    </button>
                  ))}
                </div>
              </div>

              {errorMsg ? (
                <div
                  role="alert"
                  className="rounded-[16px] bg-[var(--color-error-soft)] p-4 flex items-start gap-2 text-[14px] leading-[20px] text-[var(--color-error)]"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.9} />
                  <span>{errorMsg}</span>
                </div>
              ) : null}
            </div>
          ) : (
            <BarcodeScannerPanel
              defaultPeriod="ogle"
              onProductFound={handleBarcodeFound}
              onFallbackToManual={(code) => {
                setTab('text');
                setTextInput(code ? `Ürün (${code})` : '');
              }}
            />
          )}
        </div>
      )}
    </BottomSheet>
  );
}
