import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CameraOff,
  Loader2,
  ScanBarcode,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import type { AiParsedReceipt, AiParsedReceiptItem, MealPeriod } from '../../types/app';
import {
  barcodeProductToReceipt,
  isValidBarcode,
  lookupOpenFoodFactsDirect,
  normalizeBarcode,
  type BarcodeProductInfo,
} from '../../utils/barcode';
import { resizeImageForAi } from '../../utils/imageResize';
import {
  AiClientError,
  authorizedAiFetch,
  readAiJsonOrThrow,
  type AiProviderName,
} from '../../utils/aiClient';
import { Button } from '../ui/Button';

interface BarcodeScannerPanelProps {
  defaultPeriod: MealPeriod;
  onProductFound: (receipt: AiParsedReceipt) => void;
  onFallbackToManual: (barcode: string) => void;
}

interface BarcodeDetectorLike {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
}

type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorLike;

const QUICK_TEST_BARCODES = [
  { code: '8690526014401', label: 'Eti Burçak' },
  { code: '3017620422003', label: 'Nutella' },
];

export function BarcodeScannerPanel({
  defaultPeriod,
  onProductFound,
  onFallbackToManual,
}: BarcodeScannerPanelProps) {
  const [barcodeInput, setBarcodeInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notFoundCode, setNotFoundCode] = useState<string | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraSupported, setCameraSupported] = useState(false);
  const [ocrLoading, setOcrLoading] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const lookingUpRef = useRef(false);
  const ocrInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const win = window as Window & { BarcodeDetector?: BarcodeDetectorCtor };
    const hasDetector = typeof win.BarcodeDetector === 'function';
    const hasCamera = Boolean(navigator.mediaDevices?.getUserMedia);
    setCameraSupported(hasDetector && hasCamera);
  }, []);

  const stopCamera = () => {
    if (scanTimerRef.current !== null) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  const lookupBarcode = async (rawCode: string) => {
    if (lookingUpRef.current) return;
    const clean = normalizeBarcode(rawCode);
    setBarcodeInput(clean);
    setErrorMsg(null);
    setNotFoundCode(null);

    if (!isValidBarcode(clean)) {
      setErrorMsg('8 ile 14 rakam arasında geçerli bir barkod gir (ör. 8690526014401).');
      return;
    }

    lookingUpRef.current = true;
    setLoading(true);
    try {
      const resp = await fetch(`/api/barcode/${encodeURIComponent(clean)}`);
      if (resp.ok) {
        const data = (await resp.json()) as {
          found?: boolean;
          product?: BarcodeProductInfo;
          message?: string;
          error?: string;
        };

        if (data.found && data.product) {
          stopCamera();
          onProductFound(barcodeProductToReceipt(data.product, defaultPeriod));
          return;
        }

        setNotFoundCode(clean);
        setErrorMsg(
          data.message ||
            data.error ||
            'Bu barkod Open Food Facts veritabanında bulunamadı. Ürünü elle ekleyebilirsin.'
        );
        return;
      }

      // Direct keyless fallback to Open Food Facts API v2 if backend proxy is unavailable
      const direct = await lookupOpenFoodFactsDirect(clean);
      if (direct.found && direct.product) {
        stopCamera();
        onProductFound(barcodeProductToReceipt(direct.product, defaultPeriod));
        return;
      }

      setNotFoundCode(clean);
      setErrorMsg(
        direct.message ||
          'Bu barkod Open Food Facts veritabanında bulunamadı. Ürünü elle ekleyebilirsin.'
      );
    } catch {
      const direct = await lookupOpenFoodFactsDirect(clean);
      if (direct.found && direct.product) {
        stopCamera();
        onProductFound(barcodeProductToReceipt(direct.product, defaultPeriod));
        return;
      }
      setNotFoundCode(clean);
      setErrorMsg(
        direct.message || 'Open Food Facts şu an yanıt vermedi. Ürünü elle ekleyebilirsin.'
      );
    } finally {
      setLoading(false);
      lookingUpRef.current = false;
    }
  };

  const startCamera = async () => {
    setCameraError(null);
    setErrorMsg(null);
    setNotFoundCode(null);
    try {
      const win = window as Window & { BarcodeDetector?: BarcodeDetectorCtor };
      if (!win.BarcodeDetector || !navigator.mediaDevices?.getUserMedia) {
        setCameraError('Tarayıcı canlı kamera barkod taramayı desteklemiyor; numarayı yazabilirsin.');
        return;
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);

      const detector = new win.BarcodeDetector({
        formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'],
      });

      window.requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      });

      scanTimerRef.current = window.setInterval(() => {
        const video = videoRef.current;
        if (!video || video.readyState < 2 || lookingUpRef.current) return;
        void detector
          .detect(video)
          .then((codes) => {
            const first = codes.find((c) => c.rawValue && isValidBarcode(normalizeBarcode(c.rawValue)));
            if (first?.rawValue) {
              void lookupBarcode(first.rawValue);
            }
          })
          .catch(() => {});
      }, 380);
    } catch {
      stopCamera();
      setCameraError('Kamera izni alınamadı. Barkod numarasını aşağıya yazarak arayabilirsin.');
    }
  };

  const handleNutritionLabelFile = async (file: File | null) => {
    if (!file || ocrLoading) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setErrorMsg('Besin etiketi okumak için internet bağlantısı gerekiyor.');
      return;
    }
    setOcrLoading(true);
    setErrorMsg(null);
    try {
      const { base64, mimeType } = await resizeImageForAi(file);
      const res = await authorizedAiFetch('/api/ai/parse-photo', {
        method: 'POST',
        timeoutMs: 25_000,
        body: JSON.stringify({
          imageBase64: base64,
          mimeType,
          hint: 'meal',
          note: `Bu bir paketli ürünün besin değerleri etiketi (barkod: ${notFoundCode ?? ''}). 100g veya 1 porsiyon kalori, protein, karbonhidrat, yağ, şeker, tuz ve lif değerlerini çıkar.`,
        }),
      });
      const json = await readAiJsonOrThrow<Record<string, unknown>>(
        res,
        'Besin etiketi okunamadı. Daha net bir fotoğraf dene veya elle ekle.'
      );
      const rawItems = Array.isArray(json.items) ? json.items : [];
      if (rawItems.length === 0) {
        setErrorMsg('Etikette besin değeri bulunamadı. Daha net bir fotoğraf dene veya elle ekle.');
        return;
      }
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
          id: `ocr-it-${Date.now()}-${idx}`,
          name: String(it.name || 'Paketli ürün'),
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
          period: defaultPeriod,
          source: 'atistirmalik',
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

      const provider =
        json.provider === 'groq' || json.provider === 'gemini' || json.provider === 'local'
          ? (json.provider as AiProviderName)
          : undefined;
      const usedModel =
        typeof json.usedModel === 'string' && json.usedModel.trim()
          ? json.usedModel.trim()
          : undefined;

      stopCamera();
      onProductFound({
        entryKind: 'meal',
        title: String(json.title || 'Besin etiketi'),
        merchant: String(json.merchant || ''),
        expenseCategory: 'atistirmalik',
        note: typeof json.note === 'string' ? json.note : `Barkod: ${notFoundCode ?? ''}`,
        items,
        usedModel,
        provider,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof AiClientError
          ? err.message
          : 'Besin etiketi okunamadı. Daha net bir fotoğraf dene veya elle ekle.'
      );
    } finally {
      setOcrLoading(false);
      if (ocrInputRef.current) ocrInputRef.current.value = '';
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <input
        ref={ocrInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        aria-hidden="true"
        onChange={(e) => void handleNutritionLabelFile(e.target.files?.[0] ?? null)}
      />
      {/* Camera Live Scanner Box (if supported) */}
      {cameraActive ? (
        <div className="surface-group overflow-hidden relative">
          <video
            ref={videoRef}
            playsInline
            muted
            className="w-full h-[210px] object-cover bg-black"
          />
          {/* Target framing reticle */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center"
          >
            <div className="w-[74%] h-[92px] rounded-[14px] border-2 border-[var(--accent)] shadow-[0_0_0_9999px_rgba(0,0,0,0.38)]" />
          </div>
          <div className="px-4 py-3 flex items-center justify-between gap-2 bg-[var(--bg-card)]">
            <span className="text-[13px] leading-[18px] text-[var(--text-secondary)]">
              Barkodu çerçeve içine tut
            </span>
            <button
              type="button"
              onClick={stopCamera}
              className="pressable focus-ring inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--color-error)] cursor-pointer"
            >
              <CameraOff className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
              <span>Kamerayı kapat</span>
            </button>
          </div>
        </div>
      ) : cameraSupported ? (
        <button
          type="button"
          onClick={() => void startCamera()}
          className="ios-card pressable focus-ring min-h-[128px] p-5 flex flex-col items-center justify-center gap-2 text-center cursor-pointer"
        >
          <span
            className="w-12 h-12 rounded-[16px] flex items-center justify-center"
            style={{
              backgroundColor: 'var(--accent-soft)',
              color: 'var(--accent)',
            }}
          >
            <Camera className="w-6 h-6" strokeWidth={2} aria-hidden="true" />
          </span>
          <span className="text-[16px] leading-[21px] font-semibold text-[var(--text-primary)]">
            Kamera ile barkod okut
          </span>
          <span className="text-[13px] leading-[18px] text-[var(--text-secondary)]">
            Paket barkodunu kameraya tut.
          </span>
        </button>
      ) : null}

      {cameraError ? (
        <p className="text-[13px] leading-[18px] text-[var(--text-secondary)]">{cameraError}</p>
      ) : null}

      {/* Direct Barcode Number Input */}
      <div className="flex flex-col gap-1.5">
        <label
          htmlFor="barcode-number-input"
          className="text-[15px] leading-[20px] font-normal text-[var(--text-secondary)]"
        >
          Barkod numarası
        </label>
        <div className="relative flex items-center">
          <ScanBarcode
            className="w-5 h-5 text-[var(--text-secondary)] absolute left-3.5 pointer-events-none"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <input
            id="barcode-number-input"
            type="text"
            inputMode="numeric"
            placeholder="Ör. 8690526014401"
            value={barcodeInput}
            onChange={(e) => {
              setBarcodeInput(e.target.value);
              setErrorMsg(null);
              setNotFoundCode(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void lookupBarcode(barcodeInput);
            }}
            className="ios-card focus-ring w-full h-[52px] pl-10 pr-4 text-[16px] leading-[22px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/75 tabular-nums"
          />
        </div>
      </div>

      {/* Quick Example Barcodes */}
      <div className="flex flex-col gap-2">
        <span className="text-[13px] leading-[18px] text-[var(--text-secondary)]">
          Hızlı dene
        </span>
        <div className="surface-group overflow-hidden">
          {QUICK_TEST_BARCODES.map((sample, idx) => (
            <div key={sample.code}>
              {idx > 0 ? <div className="inset-divider-full" aria-hidden="true" /> : null}
              <button
                type="button"
                disabled={loading}
                onClick={() => void lookupBarcode(sample.code)}
                className="focus-ring w-full min-h-[48px] px-4 py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-[var(--bg-subtle)]/35 transition-colors disabled:opacity-50"
              >
                <span className="text-[15px] leading-[20px] font-medium text-[var(--text-primary)]">
                  {sample.label}
                </span>
                <span className="text-[13px] leading-[18px] text-[var(--text-secondary)] tabular-nums">
                  {sample.code}
                </span>
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Error / Not Found Fallback Banner */}
      {errorMsg ? (
        <div
          role="alert"
          className="rounded-[12px] bg-[var(--color-error-soft)] p-3.5 flex flex-col gap-2.5 text-[13px] leading-[18px] text-[var(--color-error)]"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.75} aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
          {notFoundCode ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="barcode-ocr-btn"
                disabled={ocrLoading}
                onClick={() => ocrInputRef.current?.click()}
                className="pressable focus-ring min-h-[48px] inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[var(--accent)] text-white text-[14px] font-semibold cursor-pointer disabled:opacity-60"
              >
                {ocrLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Camera className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
                )}
                <span>{ocrLoading ? 'Etiket okunuyor...' : 'Besin etiketini fotoğrafla'}</span>
              </button>
              <button
                type="button"
                onClick={() => onFallbackToManual(notFoundCode)}
                className="pressable focus-ring min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--bg-card)] text-[var(--accent)] text-[14px] font-semibold cursor-pointer border-[0.5px] border-black/[0.06] dark:border-white/[0.08]"
              >
                <SlidersHorizontal className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
                <span>Elle eklemeye geç</span>
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <Button
        variant="primary"
        fullWidth
        disabled={loading || !barcodeInput.trim()}
        loading={loading}
        onClick={() => void lookupBarcode(barcodeInput)}
      >
        {loading ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            <span>Ürün aranıyor...</span>
          </>
        ) : (
          <>
            <Search className="w-4 h-4" strokeWidth={2.2} aria-hidden="true" />
            <span>Barkodu sorgula</span>
          </>
        )}
      </Button>
    </div>
  );
}
