import { useMemo } from 'react';
import { Copy, Download, ReceiptText } from 'lucide-react';
import type { MacroTargets, MealEntry } from '../../types/app';
import type { DailyNutritionTotals } from '../../utils/calculations';
import { formatTurkishDateLabel } from '../../utils/date';
import { formatInt, formatTry } from '../../utils/format';
import { BottomSheet } from '../ui/BottomSheet';

interface DailyReceiptModalProps {
  open: boolean;
  onClose: () => void;
  userName?: string;
  selectedDate: string;
  todayKey: string;
  dayMeals: MealEntry[];
  dailyTotals: DailyNutritionTotals;
  targets: MacroTargets | null;
  waterGlasses: number;
  waterTarget: number;
  dailySpendTry: number;
  remainingBudgetTry: number;
  onNotify: (msg: string) => void;
}

function getDietitianVerdict(
  totals: DailyNutritionTotals,
  targets: MacroTargets | null,
  waterGlasses: number,
  waterTarget: number
): { label: string; color: string; bg: string } {
  if (!targets) {
    return {
      label: 'Hedefsiz günlük kayıt özeti',
      color: 'var(--text-secondary)',
      bg: 'var(--bg-subtle)',
    };
  }
  const calRatio = targets.calories > 0 ? totals.calories / targets.calories : 0;
  const protRatio = targets.protein > 0 ? totals.protein / targets.protein : 0;

  if (calRatio > 1.08) {
    return {
      label: 'Kalori hedefinin üzerinde · yarın hafif dengeleme',
      color: 'var(--color-error)',
      bg: 'var(--color-error-soft)',
    };
  }
  if (calRatio >= 0.8 && calRatio <= 1.05 && protRatio >= 0.85) {
    return {
      label: 'Dengeli gün · kalori ve protein hedefte',
      color: 'var(--cobalt)',
      bg: 'var(--cobalt-soft)',
    };
  }
  if (protRatio < 0.7 && totals.calories > 300) {
    return {
      label: 'Protein desteği faydalı olur',
      color: 'var(--color-carb-text)',
      bg: 'var(--color-carb-soft)',
    };
  }
  if (waterGlasses < Math.max(2, Math.floor(waterTarget * 0.5)) && totals.calories > 200) {
    return {
      label: 'Su tüketimini biraz artırabilirsin',
      color: 'var(--color-water)',
      bg: 'var(--color-water-soft)',
    };
  }
  return {
    label: 'Günün kaydı düzenli ilerliyor',
    color: 'var(--accent)',
    bg: 'var(--accent-soft)',
  };
}

function drawThermalReceiptPng(params: {
  dateText: string;
  userName?: string;
  dayMeals: MealEntry[];
  dailyTotals: DailyNutritionTotals;
  targets: MacroTargets | null;
  waterGlasses: number;
  waterTarget: number;
  dailySpendTry: number;
  remainingBudgetTry: number;
  verdictLabel: string;
  filename: string;
}) {
  const width = 720;
  const mealRows = Math.max(1, params.dayMeals.length);
  const height = 610 + mealRows * 42;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  // Warm matte thermal paper background
  ctx.fillStyle = '#F2EFE8';
  ctx.fillRect(0, 0, width, height);

  // Subtle paper grain dots
  ctx.fillStyle = 'rgba(26, 28, 34, 0.025)';
  for (let i = 0; i < 1600; i += 1) {
    const gx = ((i * 197) % (width - 8)) + 4;
    const gy = ((i * 313) % (height - 8)) + 4;
    ctx.fillRect(gx, gy, 2, 2);
  }

  // Serrated bottom / top decorative accent border
  ctx.fillStyle = '#1B1D22';
  ctx.fillRect(0, 0, width, 10);

  const left = 48;
  const right = width - 48;
  let y = 66;

  // Header
  ctx.fillStyle = '#181A1F';
  ctx.font = '800 30px system-ui, -apple-system, sans-serif';
  ctx.fillText('SOFRAFİŞ', left, y);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#575A63';
  ctx.font = '600 18px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText('GÜN ÖZETİ', right, y);
  ctx.textAlign = 'left';

  y += 32;
  ctx.fillStyle = '#575A63';
  ctx.font = '500 19px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(
    `${params.dateText}${params.userName ? ` · ${params.userName}` : ''}`,
    left,
    y
  );

  const drawDashedLine = (lineY: number) => {
    ctx.save();
    ctx.strokeStyle = 'rgba(24, 26, 31, 0.22)';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 7]);
    ctx.beginPath();
    ctx.moveTo(left, lineY);
    ctx.lineTo(right, lineY);
    ctx.stroke();
    ctx.restore();
  };

  y += 28;
  drawDashedLine(y);
  y += 38;

  // Meals section
  ctx.fillStyle = '#575A63';
  ctx.font = '700 16px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText('ÖĞÜNLER', left, y);
  y += 32;

  if (params.dayMeals.length === 0) {
    ctx.fillStyle = '#575A63';
    ctx.font = '500 19px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText('Henüz öğün kaydı yok', left, y);
    y += 42;
  } else {
    for (const meal of params.dayMeals) {
      const nameStr =
        meal.name.length > 26 ? `${meal.name.slice(0, 25)}…` : meal.name;
      const kcalStr = `${formatInt(meal.calories)} kcal`;
      ctx.fillStyle = '#181A1F';
      ctx.font = '600 19px ui-monospace, SFMono-Regular, monospace';
      ctx.fillText(nameStr, left, y);
      ctx.textAlign = 'right';
      ctx.fillText(kcalStr, right, y);
      ctx.textAlign = 'left';
      y += 40;
    }
  }

  y += 10;
  drawDashedLine(y);
  y += 40;

  const drawLineRow = (label: string, value: string, bold = false) => {
    ctx.fillStyle = bold ? '#181A1F' : '#575A63';
    ctx.font = `${bold ? '700' : '500'} 20px ui-monospace, SFMono-Regular, monospace`;
    ctx.fillText(label, left, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#181A1F';
    ctx.font = `${bold ? '800' : '700'} 20px ui-monospace, SFMono-Regular, monospace`;
    ctx.fillText(value, right, y);
    ctx.textAlign = 'left';
    y += 38;
  };

  const calTargetText = params.targets
    ? `${formatInt(params.dailyTotals.calories)} / ${formatInt(params.targets.calories)} kcal`
    : `${formatInt(params.dailyTotals.calories)} kcal`;

  drawLineRow('TOPLAM KALORİ', calTargetText, true);
  drawLineRow(
    'MAKROLAR',
    `${formatInt(params.dailyTotals.protein)}P · ${formatInt(params.dailyTotals.carbs)}K · ${formatInt(params.dailyTotals.fat)}Y`
  );
  drawLineRow('SU TÜKETİMİ', `${params.waterGlasses} / ${params.waterTarget} bardak`);
  drawLineRow('GÜN HARCAMASI', formatTry(params.dailySpendTry));
  drawLineRow('KALAN BÜTÇE', formatTry(Math.max(0, params.remainingBudgetTry)));

  y += 8;
  drawDashedLine(y);
  y += 40;

  ctx.fillStyle = '#181A1F';
  ctx.font = '700 18px system-ui, -apple-system, sans-serif';
  ctx.fillText(`DEĞERLENDİRME: ${params.verdictLabel}`, left, y);

  y += 40;
  ctx.fillStyle = '#6A6E78';
  ctx.font = '500 15px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText('sofrafis.app · Akıllı Mutfak ve Beslenme Fişi', left, y);

  const link = document.createElement('a');
  link.download = params.filename;
  link.href = canvas.toDataURL('image/png');
  link.click();
  return true;
}

export function DailyReceiptModal({
  open,
  onClose,
  userName,
  selectedDate,
  todayKey,
  dayMeals,
  dailyTotals,
  targets,
  waterGlasses,
  waterTarget,
  dailySpendTry,
  remainingBudgetTry,
  onNotify,
}: DailyReceiptModalProps) {
  const dateText = useMemo(
    () => formatTurkishDateLabel(selectedDate, todayKey),
    [selectedDate, todayKey]
  );

  const verdict = useMemo(
    () => getDietitianVerdict(dailyTotals, targets, waterGlasses, waterTarget),
    [dailyTotals, targets, waterGlasses, waterTarget]
  );

  const handleCopyText = async () => {
    const lines = [
      `SOFRAFİŞ · ${dateText}${userName ? ` (${userName})` : ''}`,
      '--------------------------------',
      ...(dayMeals.length > 0
        ? dayMeals.map((m) => `${m.name}: ${formatInt(m.calories)} kcal (${formatInt(m.protein)}g P)`)
        : ['Henüz öğün kaydı yok']),
      '--------------------------------',
      `Toplam Kalori: ${formatInt(dailyTotals.calories)}${targets ? ` / ${formatInt(targets.calories)}` : ''} kcal`,
      `Makrolar: ${formatInt(dailyTotals.protein)}g P · ${formatInt(dailyTotals.carbs)}g K · ${formatInt(dailyTotals.fat)}g Y`,
      `Su: ${waterGlasses}/${waterTarget} bardak`,
      `Günün Harcaması: ${formatTry(dailySpendTry)}`,
      `Kalan Aylık Bütçe: ${formatTry(Math.max(0, remainingBudgetTry))}`,
      `Not: ${verdict.label}`,
    ].join('\n');

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(lines);
        onNotify('Günün Sofra Fişi panoya kopyalandı.');
        return;
      }
    } catch {
      // Fallback toast below
    }
    onNotify('Fiş özeti kopyalanmaya hazır.');
  };

  const handleDownloadPng = () => {
    const ok = drawThermalReceiptPng({
      dateText,
      userName,
      dayMeals,
      dailyTotals,
      targets,
      waterGlasses,
      waterTarget,
      dailySpendTry,
      remainingBudgetTry,
      verdictLabel: verdict.label,
      filename: `sofrafis-${selectedDate}.png`,
    });
    if (ok) {
      onNotify('Sofra Fişi PNG olarak indirildi.');
    }
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Günün Sofra Fişi"
      subtitle="Öğünlerin, makroların ve bütçen tek fişte"
      footer={
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            data-testid="daily-receipt-copy"
            onClick={() => void handleCopyText()}
            className="btn-secondary-ios pressable focus-ring min-h-[50px] px-4 rounded-[16px] text-[14.5px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <Copy className="w-4 h-4 shrink-0" strokeWidth={2} />
            <span>Metni kopyala</span>
          </button>

          <button
            type="button"
            data-testid="daily-receipt-download"
            onClick={handleDownloadPng}
            className="btn-primary-ios pressable focus-ring min-h-[50px] px-4 rounded-[16px] text-[14.5px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4 shrink-0" strokeWidth={2.1} />
            <span>Görsel indir</span>
          </button>
        </div>
      }
    >
      <div data-testid="daily-receipt-modal" className="flex flex-col gap-4 pb-1">
        {/* Authentic Perforated Thermal Receipt Surface */}
        <div className="surface-receipt receipt-serrated-top rounded-[22px] border border-[var(--border-line)] p-4.5 flex flex-col gap-3 font-mono-receipt tabular-nums">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 text-[14px] font-bold tracking-wide text-[var(--text-primary)]">
                <ReceiptText className="w-4 h-4 text-[var(--accent)]" strokeWidth={2.2} />
                <span>SOFRAFİŞ</span>
              </div>
              <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                {dateText}
                {userName ? ` · ${userName}` : ''}
              </p>
            </div>
            <span className="text-[12px] uppercase tracking-wider text-[var(--text-secondary)]">
              {dayMeals.length} öğün
            </span>
          </div>

          <div className="receipt-perforation pt-3 flex flex-col gap-1.5 text-[13px]">
            {dayMeals.length === 0 ? (
              <p className="text-[var(--text-secondary)] py-1">
                Bu gün için henüz öğün eklenmedi.
              </p>
            ) : (
              dayMeals.map((meal) => (
                <div key={meal.id} className="flex items-baseline gap-1">
                  <span className="text-[var(--text-primary)] truncate max-w-[62%]">
                    {meal.name}
                  </span>
                  <span className="receipt-leader" aria-hidden="true" />
                  <span className="font-semibold text-[var(--text-primary)] shrink-0">
                    {formatInt(meal.calories)} kcal
                  </span>
                </div>
              ))
            )}
          </div>

          <div className="receipt-perforation pt-3 flex flex-col gap-1.5 text-[12.5px]">
            <div className="flex items-baseline">
              <span className="text-[var(--text-secondary)]">Toplam kalori</span>
              <span className="receipt-leader" aria-hidden="true" />
              <span className="font-bold text-[var(--text-primary)]">
                {formatInt(dailyTotals.calories)}
                {targets ? ` / ${formatInt(targets.calories)}` : ''} kcal
              </span>
            </div>

            <div className="flex items-baseline">
              <span className="text-[var(--text-secondary)]">Makrolar</span>
              <span className="receipt-leader" aria-hidden="true" />
              <span className="font-semibold text-[var(--text-primary)]">
                {formatInt(dailyTotals.protein)}P · {formatInt(dailyTotals.carbs)}K ·{' '}
                {formatInt(dailyTotals.fat)}Y
              </span>
            </div>

            <div className="flex items-baseline">
              <span className="text-[var(--text-secondary)]">Su</span>
              <span className="receipt-leader" aria-hidden="true" />
              <span className="font-semibold text-[var(--color-water)]">
                {waterGlasses}/{waterTarget} bardak
              </span>
            </div>

            <div className="flex items-baseline">
              <span className="text-[var(--text-secondary)]">Gün harcaması</span>
              <span className="receipt-leader" aria-hidden="true" />
              <span className="font-semibold text-[var(--text-primary)]">
                {formatTry(dailySpendTry)}
              </span>
            </div>

            <div className="flex items-baseline">
              <span className="text-[var(--text-secondary)]">Kalan aylık bütçe</span>
              <span className="receipt-leader" aria-hidden="true" />
              <span className="font-bold text-[var(--cobalt)]">
                {formatTry(Math.max(0, remainingBudgetTry))}
              </span>
            </div>
          </div>

          <div
            className="mt-1 px-3 py-2 rounded-[11px] font-sans text-[12.5px] font-semibold"
            style={{
              backgroundColor: verdict.bg,
              color: verdict.color,
            }}
          >
            {verdict.label}
          </div>
        </div>

      </div>
    </BottomSheet>
  );
}
