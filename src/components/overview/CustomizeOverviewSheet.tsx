import { ArrowDown, ArrowUp, Clock, RotateCcw } from 'lucide-react';
import type { OverviewCardConfig, OverviewCardId } from '../../types/app';
import { BottomSheet } from '../ui/BottomSheet';
import { Switch } from '../ui/Switch';
import { Button } from '../ui/Button';

interface CustomizeOverviewSheetProps {
  open: boolean;
  onClose: () => void;
  cards: OverviewCardConfig[];
  fastingEnabled: boolean;
  onChangeCards: (nextCards: OverviewCardConfig[]) => void;
  onToggleFastingEnabled: (enabled: boolean) => void;
  onResetDefaults: () => void;
}

type TodayRowId = 'water' | 'budget' | 'workouts' | 'fasting';

const TODAY_ROW_IDS: TodayRowId[] = ['water', 'budget', 'workouts', 'fasting'];

const ROW_META: Record<TodayRowId, { title: string; subtitle: string }> = {
  water: {
    title: 'Su',
    subtitle: 'Günlük bardak ve ml takibi',
  },
  budget: {
    title: 'Bütçe',
    subtitle: 'Aylık kalan bütçe ve fişler',
  },
  workouts: {
    title: 'Spor',
    subtitle: 'Yapılan egzersizler ve yakılan kalori',
  },
  fasting: {
    title: 'Aralıklı oruç',
    subtitle: 'Oruç sayacı açıkken gösterilir',
  },
};

export function CustomizeOverviewSheet({
  open,
  onClose,
  cards,
  fastingEnabled,
  onChangeCards,
  onToggleFastingEnabled,
  onResetDefaults,
}: CustomizeOverviewSheetProps) {
  // Keep only the 4 rows shown in Bugün's grouped list, in their current stored order
  const rowCards = (() => {
    const existing = cards.filter((c): c is OverviewCardConfig & { id: TodayRowId } =>
      TODAY_ROW_IDS.includes(c.id as TodayRowId)
    );
    const missing = TODAY_ROW_IDS.filter((id) => !existing.some((c) => c.id === id)).map(
      (id) => ({
        id,
        visible: id !== 'fasting' ? true : fastingEnabled,
      })
    );
    return [...existing, ...missing];
  })();

  const commitRows = (nextRows: OverviewCardConfig[]) => {
    const otherCards = cards.filter((c) => !TODAY_ROW_IDS.includes(c.id as TodayRowId));
    onChangeCards([...nextRows, ...otherCards]);
  };

  const moveRow = (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= rowCards.length) return;
    const next = [...rowCards];
    const [moved] = next.splice(index, 1);
    next.splice(targetIndex, 0, moved);
    commitRows(next);
  };

  const toggleVisibility = (id: OverviewCardId, nextVisible: boolean) => {
    commitRows(
      rowCards.map((card) =>
        card.id === id ? { ...card, visible: nextVisible } : card
      )
    );
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Bugün satırları"
      subtitle="Su, bütçe, spor ve oruç satırlarını sırala veya gizle."
      footer={
        <div className="flex items-center gap-2.5">
          <Button variant="secondary" onClick={onResetDefaults} className="flex-1">
            <RotateCcw className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
            <span>Varsayılan</span>
          </Button>
          <Button variant="primary" onClick={onClose} className="flex-1">
            Tamam
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="ios-card p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span
              aria-hidden="true"
              className="w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'var(--color-plan-soft)',
                color: 'var(--color-plan)',
              }}
            >
              <Clock className="w-5 h-5" strokeWidth={2} />
            </span>
            <div className="min-w-0">
              <div className="text-[17px] leading-[22px] font-semibold text-[var(--text-primary)]">
                Aralıklı oruç
              </div>
              <div className="text-[13px] leading-[18px] text-[var(--text-secondary)]">
                Sayaç açıkken Bugün listesinde görünür
              </div>
            </div>
          </div>
          <Switch
            compact
            checked={fastingEnabled}
            onChange={(next) => {
              onToggleFastingEnabled(next);
              if (next) toggleVisibility('fasting', true);
            }}
            label="Aralıklı oruç sayacını aç"
          />
        </div>

        <div className="ios-card overflow-hidden">
          {rowCards.map((card, index) => {
            const meta = ROW_META[card.id];
            const isFastingDisabled = card.id === 'fasting' && !fastingEnabled;
            return (
              <div key={card.id}>
                {index > 0 ? <div className="inset-divider-full" aria-hidden="true" /> : null}
                <div
                  data-testid={`customize-card-row-${card.id}`}
                  className="px-3 py-3 min-h-[60px] flex items-center justify-between gap-2"
                >
                  <div className="flex items-center shrink-0">
                    <button
                      type="button"
                      onClick={() => moveRow(index, -1)}
                      disabled={index === 0}
                      aria-label={`${meta.title} satırını yukarı taşı`}
                      className="pressable focus-ring w-[44px] h-[44px] rounded-[12px] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer disabled:cursor-default"
                    >
                      <ArrowUp className="w-[18px] h-[18px]" strokeWidth={2} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveRow(index, 1)}
                      disabled={index === rowCards.length - 1}
                      aria-label={`${meta.title} satırını aşağı taşı`}
                      className="pressable focus-ring w-[44px] h-[44px] rounded-[12px] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer disabled:cursor-default"
                    >
                      <ArrowDown className="w-[18px] h-[18px]" strokeWidth={2} aria-hidden="true" />
                    </button>
                  </div>

                  <div className="flex-1 min-w-0">
                    <div
                      className={`text-[17px] leading-[22px] font-medium truncate ${
                        card.visible && !isFastingDisabled
                          ? 'text-[var(--text-primary)]'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {meta.title}
                    </div>
                    <div className="text-[13px] leading-[18px] text-[var(--text-secondary)] truncate">
                      {isFastingDisabled ? 'Önce yukarıdan aç' : meta.subtitle}
                    </div>
                  </div>

                  <Switch
                    compact
                    checked={card.visible && !isFastingDisabled}
                    onChange={(next) => {
                      if (card.id === 'fasting') {
                        onToggleFastingEnabled(next);
                      }
                      toggleVisibility(card.id, next);
                    }}
                    label={`${meta.title} satırını göster`}
                  />
                </div>
              </div>
            );
          })}
        </div>

      </div>
    </BottomSheet>
  );
}
