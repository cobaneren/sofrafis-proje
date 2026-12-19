import assert from 'node:assert/strict';
import test from 'node:test';
import {
  estimatePantryShelfLife,
  filterMissingFromPantry,
  findMatchingPantryForMeal,
  formatShoppingListForShare,
  inferPantryCategory,
  parseLocalPantryText,
} from './pantry';
import {
  buildLocalChatFallback,
  sanitizeStructuredChatResponse,
  type LiveChatContext,
} from './chatActions';
import type { PantryItem, ShoppingListItem } from '../types/app';

const SAMPLE_PANTRY: PantryItem[] = [
  { id: 'p1', name: 'Gezen tavuk yumurtası', qtyLabel: '15 adet', category: 'sut_kahvalti', priceTry: 135, addedDate: '2026-12-15' },
  { id: 'p2', name: 'Tavuk göğsü', qtyLabel: '1 kg', category: 'et_tavuk', priceTry: 240, addedDate: '2026-12-15' },
  { id: 'p3', name: 'Kırmızı mercimek', qtyLabel: '1 kg', category: 'bakliyat', priceTry: 68, addedDate: '2026-12-15' },
  { id: 'p4', name: 'Çanakkale domates', qtyLabel: '2 kg', category: 'sebze_meyve', priceTry: 110, addedDate: '2026-12-15' },
  { id: 'p5', name: 'Süzme yoğurt', qtyLabel: '900 g', category: 'sut_kahvalti', priceTry: 165, addedDate: '2026-12-15' },
];

const SAMPLE_CTX: LiveChatContext = {
  selectedDate: '2026-12-15',
  userName: 'Zeynep',
  goal: 'lose',
  bmr: 1380,
  autoTargetBlocked: false,
  targetCalories: 1750,
  remainingCalories: 680,
  consumedCalories: 1070,
  targetProtein: 110,
  remainingProtein: 42,
  consumedProtein: 68,
  targetCarbs: 170,
  remainingCarbs: 90,
  targetFat: 58,
  remainingFat: 20,
  waterGlasses: 5,
  waterTarget: 8,
  monthlyBudgetTry: 12000,
  remainingBudgetTry: 8500,
  dailySpendableTry: 420,
  weightKg: 64,
  goalWeightKg: 61,
  bmi: 23.5,
  streakDays: 4,
  weeklySummary: 'Son 7 günde ortalama 1580 kcal.',
  allergies: [],
  todayMeals: [],
  pantryItems: SAMPLE_PANTRY.map((p) => ({ name: p.name, qtyLabel: p.qtyLabel, priceTry: p.priceTry })),
  shoppingList: [],
};

test('inferPantryCategory classifies Turkish groceries accurately', () => {
  assert.equal(inferPantryCategory('Tavuk göğsü'), 'et_tavuk');
  assert.equal(inferPantryCategory('Gezen tavuk yumurtası'), 'sut_kahvalti');
  assert.equal(inferPantryCategory('Kırmızı mercimek'), 'bakliyat');
  assert.equal(inferPantryCategory('Taze fasulye'), 'sebze_meyve');
  assert.equal(inferPantryCategory('Tam buğday ekmeği'), 'kuru_gida');
});

test('parseLocalPantryText splits natural Turkish text with quantities', () => {
  const parsed = parseLocalPantryText('2 yumurta, yarım tavuk, 1 kg mercimek ve süzme yoğurt');
  assert.equal(parsed.length, 4);
  assert.equal(parsed[0].name, 'Yumurta');
  assert.equal(parsed[0].qtyLabel, '2');
  assert.equal(parsed[1].qtyLabel, 'yarım');
  assert.equal(parsed[2].category, 'bakliyat');
  assert.equal(parsed[3].category, 'sut_kahvalti');
});

test('filterMissingFromPantry excludes ingredients already in Dolap', () => {
  const missing = filterMissingFromPantry(
    ['Tavuk göğsü', 'Domates', 'Avokado', 'Limon'],
    SAMPLE_PANTRY
  );
  assert.deepEqual(missing, ['Avokado', 'Limon']);
});

test('findMatchingPantryForMeal detects pantry matches for 1-tap deduction prompt', () => {
  const withEggs = [
    ...SAMPLE_PANTRY,
    {
      id: 'p-egg',
      name: 'Gezen tavuk yumurtası',
      qtyLabel: '15 adet',
      category: 'sut_kahvalti' as const,
      priceTry: 135,
      addedDate: '2026-12-19',
    },
  ];
  const chickenMatches = findMatchingPantryForMeal('Izgara tavuk salatası ve domates', withEggs);
  const chickenNames = chickenMatches.map((m) => m.name);
  assert.ok(chickenNames.includes('Tavuk göğsü'));
  assert.ok(chickenNames.includes('Çanakkale domates'));
  assert.ok(!chickenNames.includes('Gezen tavuk yumurtası'));

  const eggMatches = findMatchingPantryForMeal('Menemen', withEggs);
  assert.ok(eggMatches.map((m) => m.name).includes('Gezen tavuk yumurtası'));
});

test('buildLocalChatFallback returns 3 structured pantry recipes for "Elimdekilerle ne pişirsem?"', () => {
  const res = buildLocalChatFallback('Elimdekilerle ne pişirsem?', SAMPLE_CTX);
  assert.ok(Array.isArray(res.oneriler));
  assert.equal(res.oneriler?.length, 3);
  assert.ok(res.oneriler![0].prepMinutes > 0);
  assert.ok(res.oneriler![0].steps.length > 0);
});

test('buildLocalChatFallback returns weekly shopping suggestions for "Bu hafta ne alayım?"', () => {
  const res = buildLocalChatFallback('Bu hafta ne alayım?', SAMPLE_CTX);
  assert.ok(Array.isArray(res.alisverisListesi));
  assert.ok((res.alisverisListesi?.length ?? 0) >= 3);
  // Should skip items already in SAMPLE_PANTRY like Tavuk göğsü
  const names = (res.alisverisListesi ?? []).map((i) => i.name.toLowerCase());
  assert.ok(!names.includes('tavuk göğsü'));
});

test('sanitizeStructuredChatResponse validates oneriler, alisverisListesi, and add_shopping_items', () => {
  const sanitized = sanitizeStructuredChatResponse(
    {
      cevap: 'Hazırladım.',
      oneriYemek: null,
      oneriler: [
        {
          ad: 'Tavada Tavuk',
          sureDk: 15,
          kcal: 420,
          protein: 44,
          karb: 12,
          yag: 18,
          maliyetTry: 75,
          eksik: ['Roka'],
          adimlar: ['Tavuğu pişir', 'Servis et'],
        },
      ],
      alisverisListesi: [{ ad: 'Roka', miktar: '1 bağ', kategori: 'sebze_meyve', tahminiFiyatTry: 25 }],
      eylem: {
        tur: 'add_shopping_items',
        alan: 'shoppingList',
        neden: 'Listeye ekle',
        urunler: [{ ad: 'Limon', miktar: '500 g', kategori: 'sebze_meyve', tahminiFiyatTry: 35 }],
      },
    },
    {
      bmr: 1380,
      autoTargetBlocked: false,
      currentCaloriesTarget: 1750,
      currentWaterTarget: 8,
      currentMonthlyBudgetTry: 12000,
    }
  );
  assert.equal(sanitized.oneriler?.length, 1);
  assert.equal(sanitized.alisverisListesi?.length, 1);
  assert.equal(sanitized.eylem?.kind, 'add_shopping_items');
  assert.equal(sanitized.eylem?.shoppingItems?.[0].name, 'Limon');
});

test('formatShoppingListForShare produces grouped Turkish plain text with estimate', () => {
  const items: ShoppingListItem[] = [
    { id: '1', name: 'Roka', amount: '1 bağ', category: 'sebze_meyve', estimatedPriceTry: 25, checked: false, createdAt: 1 },
    { id: '2', name: 'Yulaf', amount: '500 g', category: 'kuru_gida', estimatedPriceTry: 55, checked: false, createdAt: 2 },
  ];
  const text = formatShoppingListForShare(items);
  assert.ok(text.includes('Sebze & Meyve:'));
  assert.ok(text.includes('Kuru Gıda:'));
  assert.ok(text.includes('80 ₺'));
});

test('estimatePantryShelfLife flags perishable items approaching shelf limit', () => {
  const chicken: PantryItem = {
    id: 'p-chicken',
    name: 'Tavuk göğsü',
    qtyLabel: '500 g',
    category: 'et_tavuk',
    priceTry: 120,
    addedDate: '2026-12-13',
  };
  const lentils: PantryItem = {
    id: 'p-lentils',
    name: 'Kırmızı mercimek',
    qtyLabel: '1 kg',
    category: 'bakliyat',
    priceTry: 68,
    addedDate: '2026-12-01',
  };
  const chickenEstimate = estimatePantryShelfLife(chicken, '2026-12-15');
  assert.equal(chickenEstimate.status, 'tuketilmeli');
  assert.equal(chickenEstimate.daysRemaining, 1);

  const lentilEstimate = estimatePantryShelfLife(lentils, '2026-12-15');
  assert.equal(lentilEstimate.status, 'taze');
  assert.ok(lentilEstimate.daysRemaining > 60);
});

