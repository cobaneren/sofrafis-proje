import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  Camera,
  Check,
  Droplets,
  Dumbbell,
  Image as ImageIcon,
  Mic,
  MicOff,
  PenLine,
  Plus,
  ScanBarcode,
  SlidersHorizontal,
  Star,
} from 'lucide-react';
import type {
  AiParsedReceipt,
  AiParsedReceiptItem,
  ExpenseEntry,
  MealEntry,
  MealPeriod,
  PantryItem,
} from '../../types/app';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import { ReceiptCard } from '../ui/ReceiptCard';
import { ApprovalReceiptView } from './ApprovalReceiptView';
import { BarcodeScannerPanel } from './BarcodeScannerPanel';
import { ManualEntryView } from './ManualEntryView';
import { resizeImageForAi, type ResizedImagePayload } from '../../utils/imageResize';
import { AiClientError, authorizedAiFetch, readAiJsonOrThrow } from '../../utils/aiClient';
import { formatTurkishDateLabel } from '../../utils/date';
import { UNIT_LABELS, formatDecimal, formatInt } from '../../utils/format';
import { parseTextWithTurkishFoods } from '../../utils/localFoodFallback';

export type QuickAddTab = 'yaz' | 'fotograf' | 'barkod' | 'elle';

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

interface QuickAddSheetProps {
  open: boolean;
  initialTab?: QuickAddTab;
  initialText?: string;
  autoSubmitText?: boolean;
  defaultPeriod: MealPeriod;
  selectedDate: string;
  todayKey: string;
  onClose: () => void;
  recentMeals: MealEntry[];
  onQuickAddMeal: (template: MealEntry) => void;
  onAddWaterMl?: (ml: number) => void;
  onOpenWorkouts?: () => void;
  onSaveManualMeal: (meal: Omit<MealEntry, 'id' | 'createdAt' | 'linkedExpenseId'>) => void;
  onSaveManualReceipt: (
    expense: Omit<ExpenseEntry, 'id' | 'createdAt'>,
    pantryAdds: Array<Omit<PantryItem, 'id' | 'sourceExpenseId'>>
  ) => void;
  onConfirmAiReceipt: (receipt: AiParsedReceipt, dateKey: string) => void;
}

const MODE_TABS: Array<{
  value: QuickAddTab;
  label: string;
  Icon: React.ComponentType<React.SVGProps<SVGSVGElement> & { strokeWidth?: number }>;
}> = [
  { value: 'yaz', label: 'Yaz', Icon: PenLine },
  { value: 'fotograf', label: 'Kamera/Fiş', Icon: Camera },
  { value: 'barkod', label: 'Barkod', Icon: ScanBarcode },
  { value: 'elle', label: 'Elle', Icon: SlidersHorizontal },
];

const PHOTO_HINT_CHIPS: Array<{
  value: 'auto' | 'meal' | 'market_receipt';
  label: string;
}> = [
  { value: 'auto', label: 'Otomatik' },
  { value: 'meal', label: 'Tabak' },
  { value: 'market_receipt', label: 'Market fişi' },
];

function hydrateAiResponse(data: Record<string, unknown>): AiParsedReceipt {
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const items: AiParsedReceiptItem[] = rawItems.map((raw, idx) => {
    const it = raw as Record<string, unknown>;
    const amount = Number(it.amount) > 0 ? Number(it.amount) : 1;
    const calories = Math.max(0, Math.round(Number(it.calories) || 0));
    const protein = Math.max(0, Math.round(Number(it.protein) || 0));
    const carbs = Math.max(0, Math.round(Number(it.carbs) || 0));
    const fat = Math.max(0, Math.round(Number(it.fat) || 0));
    const fiber = Math.max(0, Math.round((Number(it.fiber) || 0) * 10) / 10);
    const sugar = Math.max(0, Math.round((Number(it.sugar) || 0) * 10) / 10);
    const salt = Math.max(0, Math.round((Number(it.salt) || 0) * 10) / 10);
    const costTry = Math.max(0, Math.round(Number(it.costTry) || 0));
    return {
      id: `ai-it-${Date.now()}-${idx}`,
      name: String(it.name || 'Yiyecek'),
      amount,
      unit: (it.unit as AiParsedReceiptItem['unit']) || 'porsiyon',
      baseAmount: amount,
      baseCalories: calories,
      baseProtein: protein,
      baseCarbs: carbs,
      baseFat: fat,
      baseFiber: fiber,
      baseSugar: sugar,
      baseSalt: salt,
      baseCostTry: costTry,
      period: (it.period as MealPeriod) || 'ogle',
      source: (it.source as AiParsedReceiptItem['source']) || 'ev',
      calories,
      protein,
      carbs,
      fat,
      fiber,
      sugar,
      salt,
      costTry,
      qtyLabel: typeof it.qtyLabel === 'string' ? it.qtyLabel : '',
    };
  });

  const usedModel =
    typeof data.usedModel === 'string' && data.usedModel.trim()
      ? data.usedModel.trim()
      : undefined;
  const provider =
    data.provider === 'groq' || data.provider === 'gemini' || data.provider === 'local'
      ? data.provider
      : undefined;

  return {
    entryKind: data.entryKind === 'market_receipt' ? 'market_receipt' : 'meal',
    title: String(data.title || 'Onay fişi'),
    merchant: String(data.merchant || ''),
    expenseCategory: (data.expenseCategory as AiParsedReceipt['expenseCategory']) || 'disarida',
    note: typeof data.note === 'string' ? data.note : '',
    items,
    usedModel,
    provider,
  };
}

export function QuickAddSheet({
  open,
  initialTab = 'yaz',
  initialText = '',
  autoSubmitText = false,
  defaultPeriod,
  selectedDate,
  todayKey,
  onClose,
  recentMeals,
  onQuickAddMeal,
  onAddWaterMl,
  onOpenWorkouts,
  onSaveManualMeal,
  onSaveManualReceipt,
  onConfirmAiReceipt,
}: QuickAddSheetProps) {
  const [activeTab, setActiveTab] = useState<QuickAddTab>(initialTab);
  const [textInput, setTextInput] = useState(initialText);
  const [photoHint, setPhotoHint] = useState<'auto' | 'meal' | 'market_receipt'>('auto');
  const [photoPayload, setPhotoPayload] = useState<ResizedImagePayload | null>(null);
  const [photoNote, setPhotoNote] = useState('');
  const [manualPrefillBarcode, setManualPrefillBarcode] = useState<string | undefined>(undefined);

  const [isScanning, setIsScanning] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [pendingReceipt, setPendingReceipt] = useState<AiParsedReceipt | null>(null);
  const [addedRecentId, setAddedRecentId] = useState<string | null>(null);
  const [waterAddedTick, setWaterAddedTick] = useState(false);

  const [speechSupported] = useState<boolean>(() => Boolean(getSpeechRecognitionCtor()));
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const recentLockRef = useRef(false);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const autoSubmittedRef = useRef(false);

  const runTextParse = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed) {
      setAiError('Ne yediğini veya ne aldığını kısaca yaz.');
      return;
    }
    setAiError(null);
    setIsScanning(true);
    setPendingReceipt(null);
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        const localReceipt = parseTextWithTurkishFoods(trimmed, defaultPeriod);
        if (localReceipt) {
          setPendingReceipt(
            hydrateAiResponse({
              ...(localReceipt as unknown as Record<string, unknown>),
              usedModel: 'local_catalog',
              provider: 'local',
            })
          );
          return;
        }
        setAiError('Çevrimdışı modda bu yemek kataloğa eşleşmedi. Elle ekleme sekmesinden girebilirsin.');
        return;
      }

      const resp = await authorizedAiFetch('/api/ai/parse-text', {
        method: 'POST',
        timeoutMs: 55_000,
        body: JSON.stringify({
          text: trimmed,
          defaultPeriod,
        }),
      });
      const json = await readAiJsonOrThrow<Record<string, unknown>>(
        resp,
        'Şu an yanıt alınamadı. Elle ekleme sekmesini kullanabilirsin.'
      );
      setPendingReceipt(hydrateAiResponse(json));
    } catch (err) {
      const canUseLocalFallback =
        !(err instanceof AiClientError) ||
        err.code === 'API_NOT_CONFIGURED' ||
        err.code === 'QUOTA_EXCEEDED' ||
        err.status === 503 ||
        err.status === 429;
      if (canUseLocalFallback) {
        const localReceipt = parseTextWithTurkishFoods(trimmed, defaultPeriod);
        if (localReceipt) {
          setPendingReceipt(
            hydrateAiResponse({
              ...(localReceipt as unknown as Record<string, unknown>),
              usedModel: 'local_catalog',
              provider: 'local',
            })
          );
          return;
        }
      }
      setAiError(
        err instanceof AiClientError
          ? err.message
          : 'Bağlantı kurulamadı. Elle ekleme sekmesinden kaydını girebilirsin.'
      );
    } finally {
      setIsScanning(false);
    }
  };

  const stopVoiceInput = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore already stopped error
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
  };

  const toggleVoiceInput = () => {
    if (isListening) {
      stopVoiceInput();
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    setAiError(null);
    try {
      const rec = new Ctor();
      rec.lang = 'tr-TR';
      rec.interimResults = false;
      rec.continuous = false;
      rec.onresult = (event) => {
        const transcriptParts: string[] = [];
        for (let i = 0; i < event.results.length; i += 1) {
          const item = event.results[i]?.[0]?.transcript;
          if (item) transcriptParts.push(item.trim());
        }
        const spoken = transcriptParts.join(' ').trim();
        if (spoken) {
          setTextInput((prev) => (prev.trim() ? `${prev.trim()} ${spoken}` : spoken));
        }
      };
      rec.onerror = () => {
        setIsListening(false);
        recognitionRef.current = null;
      };
      rec.onend = () => {
        setIsListening(false);
        recognitionRef.current = null;
      };
      recognitionRef.current = rec;
      setIsListening(true);
      rec.start();
    } catch {
      setIsListening(false);
      recognitionRef.current = null;
    }
  };

  useEffect(() => {
    if (!open) {
      autoSubmittedRef.current = false;
      stopVoiceInput();
      return;
    }
    setActiveTab(initialTab);
    setTextInput(initialText);
    setAiError(null);
    setPendingReceipt(null);
    setPhotoPayload(null);
    setPhotoNote('');
    setManualPrefillBarcode(undefined);
    setIsScanning(false);

    if (autoSubmitText && initialText.trim() && !autoSubmittedRef.current) {
      autoSubmittedRef.current = true;
      void runTextParse(initialText);
    }
  }, [open, initialTab, initialText, autoSubmitText]);

  useEffect(() => {
    return () => {
      stopVoiceInput();
    };
  }, []);

  const handleClose = () => {
    stopVoiceInput();
    setPendingReceipt(null);
    setPhotoPayload(null);
    setAiError(null);
    setManualPrefillBarcode(undefined);
    setIsScanning(false);
    onClose();
  };

  const handleQuickAddRecent = (meal: MealEntry) => {
    if (recentLockRef.current) return;
    recentLockRef.current = true;
    onQuickAddMeal(meal);
    setAddedRecentId(meal.id);
    window.setTimeout(() => {
      recentLockRef.current = false;
      setAddedRecentId(null);
      handleClose();
    }, 260);
  };

  const analyzePhotoPayload = async (payload: ResizedImagePayload) => {
    setAiError(null);
    setIsScanning(true);
    setPendingReceipt(null);
    try {
      const resp = await authorizedAiFetch('/api/ai/parse-photo', {
        method: 'POST',
        timeoutMs: 55_000,
        body: JSON.stringify({
          imageBase64: payload.base64,
          mimeType: payload.mimeType,
          hint: photoHint,
          note: photoNote,
          defaultPeriod,
        }),
      });
      const json = await readAiJsonOrThrow<Record<string, unknown>>(
        resp,
        'Fotoğraf çözümlenemedi. Elle ekleme sekmesine geçebilirsin.'
      );
      setPendingReceipt(hydrateAiResponse(json));
    } catch (err) {
      setAiError(
        err instanceof AiClientError
          ? err.message
          : 'Bağlantı kurulamadı. Elle ekleme sekmesinden kaydını girebilirsin.'
      );
    } finally {
      setIsScanning(false);
    }
  };

  const handlePhotoFileChange = async (file: File | null) => {
    if (!file) return;
    setAiError(null);
    try {
      const resized = await resizeImageForAi(file, 1024, 0.82);
      setPhotoPayload(resized);
      void analyzePhotoPayload(resized);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Fotoğraf hazırlanamadı.');
    }
  };

  const handleAnalyzePhoto = async () => {
    if (!photoPayload) {
      setAiError('Önce bir tabak veya market fişi fotoğrafı seç.');
      return;
    }
    await analyzePhotoPayload(photoPayload);
  };

  // Sticky footer keeps the single primary action visible even when the mobile keyboard is open
  const stickyFooter =
    !pendingReceipt && !isScanning && activeTab === 'yaz' ? (
      <Button
        variant="primary"
        fullWidth
        disabled={!textInput.trim()}
        onClick={() => void runTextParse(textInput)}
      >
        Fiş çıkar
      </Button>
    ) : !pendingReceipt && !isScanning && activeTab === 'fotograf' && photoPayload ? (
      <Button
        variant="primary"
        fullWidth
        onClick={() => void handleAnalyzePhoto()}
      >
        Yeniden oku
      </Button>
    ) : undefined;

  return (
    <BottomSheet
      open={open}
      onClose={handleClose}
      title={pendingReceipt ? 'Onay fişi' : 'Yeni kayıt'}
      subtitle={
        pendingReceipt
          ? 'Satırları kontrol edip miktarı ayarla, onaylayınca kaydedilsin.'
          : formatTurkishDateLabel(selectedDate, todayKey)
      }
      footer={stickyFooter}
    >
      {pendingReceipt ? (
        <ApprovalReceiptView
          receipt={pendingReceipt}
          dateLabel={formatTurkishDateLabel(selectedDate, todayKey)}
          onChangeReceipt={setPendingReceipt}
          onConfirm={(finalReceipt) => {
            onConfirmAiReceipt(finalReceipt, selectedDate);
            handleClose();
          }}
          onBack={() => setPendingReceipt(null)}
        />
      ) : (
        <div className="flex flex-col gap-4">
          {/* Top 1-Tap Quick Strip: +250 ml Su, Spor, and Son yenenler */}
          {!isScanning && (onAddWaterMl || onOpenWorkouts || recentMeals.length > 0) ? (
            <div className="flex flex-col gap-1.5" data-testid="quick-add-top-strip">
              <div className="flex items-center justify-between gap-2 px-0.5">
                <span className="text-[12px] leading-[16px] font-semibold uppercase tracking-[0.04em] text-[var(--text-secondary)]">
                  {recentMeals.length > 0 ? 'Hızlı ekle · Son yenenler' : 'Hızlı ekle'}
                </span>
              </div>
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 -mx-1 px-1">
                {onAddWaterMl ? (
                  <button
                    type="button"
                    data-testid="quick-add-water-chip"
                    onClick={() => {
                      onAddWaterMl(250);
                      setWaterAddedTick(true);
                      window.setTimeout(() => setWaterAddedTick(false), 1200);
                    }}
                    className="pressable focus-ring min-h-[44px] px-3.5 rounded-full flex items-center gap-1.5 shrink-0 text-[13px] font-semibold cursor-pointer border"
                    style={{
                      backgroundColor: waterAddedTick
                        ? 'var(--color-water)'
                        : 'var(--color-water-soft)',
                      color: waterAddedTick ? '#FFFFFF' : 'var(--accent-text)',
                      borderColor: 'transparent',
                    }}
                  >
                    {waterAddedTick ? (
                      <Check className="w-4 h-4 shrink-0" strokeWidth={2.3} aria-hidden="true" />
                    ) : (
                      <Droplets className="w-4 h-4 shrink-0" strokeWidth={2.1} aria-hidden="true" />
                    )}
                    <span className="whitespace-nowrap">+250 ml Su</span>
                  </button>
                ) : null}

                {onOpenWorkouts ? (
                  <button
                    type="button"
                    data-testid="quick-add-workout-chip"
                    onClick={onOpenWorkouts}
                    className="pressable focus-ring min-h-[44px] px-3.5 rounded-full flex items-center gap-1.5 shrink-0 text-[13px] font-semibold cursor-pointer bg-[var(--bg-well)] text-[var(--text-primary)]"
                  >
                    <Dumbbell className="w-4 h-4 shrink-0 text-[var(--text-secondary)]" strokeWidth={2} aria-hidden="true" />
                    <span className="whitespace-nowrap">Spor</span>
                  </button>
                ) : null}

                {recentMeals.slice(0, 6).map((meal) => {
                  const added = addedRecentId === meal.id;
                  return (
                    <button
                      key={meal.id}
                      type="button"
                      onClick={() => handleQuickAddRecent(meal)}
                      className="ios-card pressable focus-ring min-h-[44px] pl-3.5 pr-2 py-1.5 rounded-full flex items-center gap-2 shrink-0 max-w-[220px] text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        {meal.isFavorite ? (
                          <Star
                            className="w-3.5 h-3.5 fill-[var(--accent)] text-[var(--accent)] shrink-0"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        ) : null}
                        <span className="text-[13px] leading-[17px] font-semibold text-[var(--text-primary)] truncate">
                          {meal.name}
                        </span>
                        <span className="text-[12px] leading-[16px] text-[var(--text-secondary)] tabular-nums shrink-0">
                          {formatInt(meal.calories)}
                        </span>
                      </div>
                      <span
                        className="w-7 h-7 rounded-full flex items-center justify-center shrink-0"
                        style={{
                          backgroundColor: added ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                          color: added ? 'var(--accent)' : 'var(--text-primary)',
                        }}
                      >
                        {added ? (
                          <Check className="w-3.5 h-3.5" strokeWidth={2.3} aria-hidden="true" />
                        ) : (
                          <Plus className="w-3.5 h-3.5" strokeWidth={2.1} aria-hidden="true" />
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* 4-Column Mode Bar: Yaz | Kamera/Fiş | Barkod | Elle */}
          <div
            role="tablist"
            aria-label="Kayıt yöntemleri"
            className="grid grid-cols-4 gap-1 p-1 rounded-[20px] bg-[var(--bg-well)]"
          >
            {MODE_TABS.map(({ value, label, Icon }) => {
              const selected = activeTab === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => {
                    stopVoiceInput();
                    setActiveTab(value);
                    setAiError(null);
                  }}
                  className={`relative pressable focus-ring min-h-[54px] px-1 py-2 rounded-[16px] flex flex-col items-center justify-center gap-1 cursor-pointer select-none transition-colors ${
                    selected
                      ? 'text-[var(--accent-text)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {selected ? (
                    <motion.span
                      layoutId="quick-add-mode-thumb"
                      aria-hidden="true"
                      transition={{
                        type: 'spring',
                        stiffness: 420,
                        damping: 36,
                        mass: 0.9,
                      }}
                      className="absolute inset-0 rounded-[16px] bg-[var(--segment-thumb-bg)] shadow-[var(--segment-thumb-shadow)] ring-[0.5px] ring-inset ring-black/[0.06] dark:ring-white/15"
                    />
                  ) : null}
                  <Icon
                    className="relative z-10 w-[20px] h-[20px] shrink-0"
                    strokeWidth={selected ? 2.2 : 1.75}
                    aria-hidden="true"
                  />
                  <span
                    className={`relative z-10 text-[12px] leading-[15px] whitespace-nowrap ${
                      selected ? 'font-semibold text-[var(--text-primary)]' : 'font-medium'
                    }`}
                  >
                    {label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Preparing receipt state */}
          {isScanning ? (
            <div className="pt-2">
              <ReceiptCard
                title="Fiş hazırlanıyor"
                subtitle="Kalori, makro ve tutar hesaplanıyor"
                items={[]}
                totalLabel="Hesaplanıyor"
                totalTry={0}
                printing
                inCard
              />
            </div>
          ) : activeTab === 'yaz' ? (
            <div className="flex flex-col gap-4">
              {/* Text Entry Directly on Sheet */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="ai-text-input"
                    className="min-w-0 text-[15px] leading-[20px] font-semibold text-[var(--text-primary)]"
                  >
                    Ne yedin veya ne aldın?
                  </label>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {textInput.trim().length > 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          setTextInput('');
                          setAiError(null);
                        }}
                        className="pressable focus-ring min-h-[44px] px-2 rounded-[10px] text-[13px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Temizle
                      </button>
                    ) : null}
                    {speechSupported ? (
                      <button
                        type="button"
                        onClick={toggleVoiceInput}
                        aria-label={isListening ? 'Sesli girişi durdur' : 'Sesle yemek gir'}
                        aria-pressed={isListening}
                        className="pressable focus-ring min-h-[44px] px-3 rounded-full inline-flex items-center gap-1.5 text-[13px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                        style={{
                          backgroundColor: isListening
                            ? 'var(--color-error-soft)'
                            : 'var(--accent-soft)',
                          color: isListening ? 'var(--color-error)' : 'var(--accent)',
                        }}
                      >
                        {isListening ? (
                          <>
                            <MicOff className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden="true" />
                            <span>Dinleniyor</span>
                          </>
                        ) : (
                          <>
                            <Mic className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden="true" />
                            <span>Sesle gir</span>
                          </>
                        )}
                      </button>
                    ) : null}
                  </div>
                </div>

                <textarea
                  id="ai-text-input"
                  rows={3}
                  placeholder="Ör. 1 kase mercimek çorbası, 2 dilim ekmek veya Migros 15 yumurta 135 TL"
                  value={textInput}
                  onChange={(e) => {
                    setTextInput(e.target.value);
                    setAiError(null);
                  }}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && textInput.trim()) {
                      e.preventDefault();
                      void runTextParse(textInput);
                    }
                  }}
                  className="ios-card w-full min-h-[104px] p-4 text-[16px] leading-[22px] font-normal text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/70 resize-none focus:outline-none focus:border-[var(--accent)]"
                />
              </div>

              {aiError ? (
                <div
                  role="alert"
                  className="rounded-[16px] bg-[var(--color-error-soft)] p-4 flex flex-col gap-2 text-[14px] leading-[20px] text-[var(--color-error)]"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.9} aria-hidden="true" />
                    <span>{aiError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('elle');
                      setAiError(null);
                    }}
                    className="self-start min-h-[44px] inline-flex items-center font-semibold text-[var(--accent-text)] cursor-pointer"
                  >
                    Elle eklemeye geç
                  </button>
                </div>
              ) : null}
            </div>
          ) : activeTab === 'fotograf' ? (
            <div className="flex flex-col gap-4">
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                aria-label="Kamerayla yemek veya market fişi fotoğrafı çek"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  e.target.value = '';
                  void handlePhotoFileChange(file);
                }}
              />
              <input
                ref={galleryInputRef}
                type="file"
                accept="image/*"
                className="sr-only"
                aria-label="Galeriden yemek veya market fişi fotoğrafı seç"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  e.target.value = '';
                  void handlePhotoFileChange(file);
                }}
              />

              {/* Direct Photo Cards on Sheet (NO box-inside-box, NO technical copy) */}
              {photoPayload ? (
                <div className="ios-card overflow-hidden">
                  <img
                    src={photoPayload.previewUrl}
                    alt="Seçilen fotoğraf önizlemesi"
                    className="w-full max-h-[220px] object-cover"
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
              )}

              {/* Compact Photo Type Chips BELOW Photo Area (zero double segmented controls) */}
              <div
                role="radiogroup"
                aria-label="Fotoğraf türü"
                className="flex flex-wrap items-center gap-2"
              >
                {PHOTO_HINT_CHIPS.map((chip) => {
                  const selected = photoHint === chip.value;
                  return (
                    <button
                      key={chip.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setPhotoHint(chip.value)}
                      className={`pressable focus-ring min-h-[44px] px-4 rounded-full text-[14px] leading-[18px] font-semibold cursor-pointer transition-colors ${
                        selected
                          ? 'bg-[var(--accent)] text-white'
                          : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border border-[var(--surface-border)]'
                      }`}
                    >
                      {chip.label}
                    </button>
                  );
                })}
              </div>

              <input
                type="text"
                aria-label="Fotoğraf için ek not"
                placeholder="İsteğe bağlı not (ör. yarısını yedim)"
                value={photoNote}
                onChange={(e) => setPhotoNote(e.target.value)}
                className="ios-card focus-ring w-full h-[52px] px-4 text-[16px] leading-[22px] font-normal text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/75"
              />

              {aiError ? (
                <div
                  role="alert"
                  className="rounded-[16px] bg-[var(--color-error-soft)] p-4 flex flex-col gap-2 text-[14px] leading-[20px] text-[var(--color-error)]"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.9} aria-hidden="true" />
                    <span>{aiError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('elle');
                      setAiError(null);
                    }}
                    className="self-start font-semibold text-[var(--accent)] cursor-pointer"
                  >
                    Elle eklemeye geç
                  </button>
                </div>
              ) : null}
            </div>
          ) : activeTab === 'barkod' ? (
            <BarcodeScannerPanel
              defaultPeriod={defaultPeriod}
              onProductFound={(receipt) => setPendingReceipt(receipt)}
              onFallbackToManual={(code) => {
                setManualPrefillBarcode(code);
                setActiveTab('elle');
              }}
            />
          ) : (
            <ManualEntryView
              key={`${open ? 'open' : 'closed'}-${manualPrefillBarcode || 'manual-default'}`}
              todayKey={todayKey}
              defaultPeriod={defaultPeriod}
              initialBarcode={manualPrefillBarcode}
              onSaveMeal={(meal) => {
                onSaveManualMeal(meal);
                handleClose();
              }}
              onSaveReceiptExpense={(expense, pantryAdds) => {
                onSaveManualReceipt(expense, pantryAdds);
                handleClose();
              }}
              onCancel={handleClose}
            />
          )}
        </div>
      )}
    </BottomSheet>
  );
}
