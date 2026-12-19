import test from 'node:test';
import assert from 'node:assert/strict';
import type { ExpenseEntry, MealEntry, WaterLogEntry } from '../types/app';
import {
  clearDemoWaterState,
  reconcileExpensesAfterMealDelete,
  reconcileExpensesAfterMealUpdate,
  resolveActiveChefThreadId,
} from './stateIntegrity';

function makeMeal(overrides: Partial<MealEntry> = {}): MealEntry {
  return {
    id: 'm1',
    date: '2026-12-16',
    period: 'ogle',
    name: 'Izgara tavuk',
    amount: 1,
    unit: 'porsiyon',
    baseAmount: 1,
    baseCalories: 400,
    baseProtein: 40,
    baseCarbs: 15,
    baseFat: 18,
    baseCostTry: 200,
    calories: 400,
    protein: 40,
    carbs: 15,
    fat: 18,
    source: 'disarida',
    costTry: 200,
    linkedExpenseId: 'exp-group',
    createdAt: 1000,
    ...overrides,
  };
}

function makeExpense(overrides: Partial<ExpenseEntry> = {}): ExpenseEntry {
  return {
    id: 'exp-group',
    date: '2026-12-16',
    category: 'disarida',
    title: 'Öğle fişi',
    merchant: 'Lokanta',
    amountTry: 250,
    items: [
      { name: 'Izgara tavuk', qtyLabel: '1 porsiyon', priceTry: 200 },
      { name: 'Ayran', qtyLabel: '1 adet', priceTry: 50 },
    ],
    createdAt: 1000,
    ...overrides,
  };
}

test('reconcileExpensesAfterMealDelete preserves shared expense and recalculates total when sibling meals remain', () => {
  const m1 = makeMeal({ id: 'm1', name: 'Izgara tavuk', costTry: 200 });
  const m2 = makeMeal({ id: 'm2', name: 'Ayran', unit: 'adet', costTry: 50 });
  const exp = makeExpense({ amountTry: 250 });

  const afterFirstDelete = reconcileExpensesAfterMealDelete([m2], [exp], m1);
  assert.equal(afterFirstDelete.length, 1);
  assert.equal(afterFirstDelete[0].amountTry, 50);
  assert.equal(afterFirstDelete[0].items?.length, 1);
  assert.equal(afterFirstDelete[0].items?.[0].name, 'Ayran');
  assert.equal(afterFirstDelete[0].linkedMealId, 'm2');

  const afterLastDelete = reconcileExpensesAfterMealDelete([], afterFirstDelete, m2);
  assert.equal(afterLastDelete.length, 0);
});

test('reconcileExpensesAfterMealUpdate sums all linked meals on grouped receipt instead of overwriting with single meal cost', () => {
  const m1Updated = makeMeal({ id: 'm1', name: 'Izgara tavuk', costTry: 240 });
  const m2 = makeMeal({ id: 'm2', name: 'Ayran', unit: 'adet', costTry: 50 });
  const exp = makeExpense({ amountTry: 250 });

  const res = reconcileExpensesAfterMealUpdate([m1Updated, m2], [exp], m1Updated);
  assert.equal(res.expenses.length, 1);
  assert.equal(res.expenses[0].amountTry, 290);
  assert.equal(res.expenses[0].title, 'Öğle fişi');
  assert.equal(res.expenses[0].items?.length, 2);

  // If one meal in a grouped receipt is switched to 'ev' (no longer deducts), sibling expense remains
  const m1Home = { ...m1Updated, source: 'ev' as const };
  const resHome = reconcileExpensesAfterMealUpdate([m1Home, m2], res.expenses, m1Home);
  assert.equal(resHome.meals.find((m) => m.id === 'm1')?.linkedExpenseId, undefined);
  assert.equal(resHome.expenses.length, 1);
  assert.equal(resHome.expenses[0].amountTry, 50);
});

test('clearDemoWaterState removes demo water logs while preserving real user water records', () => {
  const waterByDate: Record<string, number> = {
    '2026-12-16': 7, // 5 demo + 2 real
    '2026-12-15': 8, // 8 demo only
    '2026-12-14': 4, // 4 real only
  };
  const waterLogsByDate: Record<string, WaterLogEntry[]> = {
    '2026-12-16': [
      { id: 'demo-wl-1', ml: 250, timestamp: 1, isDemo: true },
      { id: 'demo-wl-2', ml: 250, timestamp: 2, isDemo: true },
      { id: 'demo-wl-3', ml: 250, timestamp: 3, isDemo: true },
      { id: 'demo-wl-4', ml: 250, timestamp: 4, isDemo: true },
      { id: 'demo-wl-5', ml: 250, timestamp: 5, isDemo: true },
      { id: 'wl-real-1', ml: 250, timestamp: 6 },
      { id: 'wl-real-2', ml: 250, timestamp: 7 },
    ],
    '2026-12-15': [
      { id: 'demo-wl-y-1', ml: 250, timestamp: 10, isDemo: true },
    ],
    '2026-12-14': [
      { id: 'wl-real-old', ml: 1000, timestamp: 20 },
    ],
  };

  const cleaned = clearDemoWaterState(waterByDate, waterLogsByDate);
  assert.equal(cleaned.waterByDate['2026-12-16'], 2);
  assert.equal(cleaned.waterLogsByDate['2026-12-16']?.length, 2);
  assert.equal(cleaned.waterByDate['2026-12-15'], undefined);
  assert.equal(cleaned.waterLogsByDate['2026-12-15'], undefined);
  assert.equal(cleaned.waterByDate['2026-12-14'], 4);
  assert.equal(cleaned.waterLogsByDate['2026-12-14']?.length, 1);
});

test('resolveActiveChefThreadId does not hijack thread when user switched while waiting', () => {
  assert.equal(resolveActiveChefThreadId(null, 'thread-1'), 'thread-1');
  assert.equal(resolveActiveChefThreadId('thread-1', 'thread-1'), 'thread-1');
  assert.equal(resolveActiveChefThreadId('thread-2', 'thread-1'), 'thread-2');
});
