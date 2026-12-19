import assert from 'node:assert/strict';
import test from 'node:test';
import {
  annotateRecipeIngredientsWithPantry,
  getMissingIngredients,
  recipeToMealDraft,
  sanitizeChefResponse,
  sortAndFilterSavedRecipes,
} from './chef.ts';
import type { ChefRecipe, PantryItem, SavedRecipe } from '../types/app.ts';

const SAMPLE_PANTRY: PantryItem[] = [
  {
    id: 'p1',
    name: 'Tavuk göğsü',
    qtyLabel: '1 kg',
    priceTry: 310,
    addedDate: '2026-06-10',
  },
  {
    id: 'p2',
    name: 'Süzme yoğurt',
    qtyLabel: '900 g',
    priceTry: 165,
    addedDate: '2026-06-10',
  },
  {
    id: 'p3',
    name: 'Gezen tavuk yumurtası',
    qtyLabel: '15 adet',
    priceTry: 135,
    addedDate: '2026-06-10',
  },
];

const SAMPLE_RECIPE: ChefRecipe = {
  id: 'rec-1',
  title: 'Tavada Yoğurt Soslu Tavuk',
  summary: 'Fırınsız, 20 dakikada yüksek proteinli akşam yemeği.',
  prepMinutes: 20,
  servings: 1,
  calories: 460,
  protein: 48,
  carbs: 22,
  fat: 18,
  fiber: 5.5,
  sugar: 4.2,
  salt: 1.2,
  estimatedCostTry: 85,
  ingredients: [
    { name: 'Tavuk göğsü', amount: '180 g', estimatedCostTry: 46 },
    { name: 'Süzme yoğurt', amount: '3 yemek kaşığı', estimatedCostTry: 14 },
    { name: 'Kabak', amount: '1 orta boy', estimatedCostTry: 15 },
    { name: 'Kapya biber', amount: '1 adet', estimatedCostTry: 10 },
  ],
  steps: [
    'Tavuk göğsünü küp doğra ve tavada mühürle.',
    'Kabak ve biberleri ekleyip 8 dakika sotele.',
    'Süzme yoğurt sosla servis et.',
  ],
  tags: ['Yüksek Protein', 'Fırınsız'],
};

test('matches Turkish pantry ingredients case/diacritic-insensitively and finds missing items', () => {
  const annotated = annotateRecipeIngredientsWithPantry(SAMPLE_RECIPE, SAMPLE_PANTRY);
  assert.equal(annotated.ingredients[0].inPantry, true);
  assert.equal(annotated.ingredients[1].inPantry, true);
  assert.equal(annotated.ingredients[2].inPantry, false);
  assert.equal(annotated.ingredients[3].inPantry, false);

  const missing = getMissingIngredients(SAMPLE_RECIPE, SAMPLE_PANTRY);
  assert.deepEqual(
    missing.map((m) => m.name),
    ['Kabak', 'Kapya biber']
  );
});

test('sorts pinned saved recipes first and filters by folder and Turkish search query', () => {
  const saved: SavedRecipe[] = [
    {
      ...SAMPLE_RECIPE,
      id: 'r-old-pinned',
      title: 'Mercimek Köftesi',
      folder: 'Ekonomik',
      pinned: true,
      savedAt: 1000,
    },
    {
      ...SAMPLE_RECIPE,
      id: 'r-new-unpinned',
      title: 'Izgara Tavuk Kase',
      folder: 'Yüksek Protein',
      pinned: false,
      savedAt: 3000,
    },
    {
      ...SAMPLE_RECIPE,
      id: 'r-mid-unpinned',
      title: 'Fırınsız Şakşuka',
      folder: 'Ekonomik',
      pinned: false,
      savedAt: 2000,
    },
  ];

  const allSorted = sortAndFilterSavedRecipes(saved, '', 'ALL');
  assert.deepEqual(
    allSorted.map((r) => r.id),
    ['r-old-pinned', 'r-new-unpinned', 'r-mid-unpinned']
  );

  const ekonomik = sortAndFilterSavedRecipes(saved, '', 'Ekonomik');
  assert.deepEqual(
    ekonomik.map((r) => r.id),
    ['r-old-pinned', 'r-mid-unpinned']
  );

  const turkishSearch = sortAndFilterSavedRecipes(saved, 'saksuka', 'ALL');
  assert.deepEqual(
    turkishSearch.map((r) => r.id),
    ['r-mid-unpinned']
  );
});

test('converts recipe cleanly to home meal draft with macros and micronutrients', () => {
  const draft = recipeToMealDraft(SAMPLE_RECIPE, '2026-06-15', 'aksam');
  assert.equal(draft.name, 'Tavada Yoğurt Soslu Tavuk');
  assert.equal(draft.source, 'ev');
  assert.equal(draft.period, 'aksam');
  assert.equal(draft.calories, 460);
  assert.equal(draft.protein, 48);
  assert.equal(draft.fiber, 5.5);
  assert.equal(draft.costTry, 85);
});

test('sanitizes AI chef response safely and drops incomplete recipes', () => {
  const valid = sanitizeChefResponse({
    reply: 'Fırınsız olarak tavada uyarladım.',
    recipe: {
      title: 'Tavada Tavuk',
      summary: 'Hızlı ve ekonomik.',
      prepMinutes: 18,
      servings: 1,
      calories: 430,
      protein: 45,
      carbs: 15,
      fat: 18,
      fiber: 3.4,
      sugar: 2.1,
      salt: 1.1,
      estimatedCostTry: 78,
      ingredients: [{ name: 'Tavuk göğsü', amount: '180 g', estimatedCostTry: 46 }],
      steps: ['Tavada pişir.'],
      tags: ['Fırınsız'],
    },
  });
  assert.equal(valid.reply, 'Fırınsız olarak tavada uyarladım.');
  assert.ok(valid.recipe);
  assert.equal(valid.recipe?.calories, 430);
  assert.equal(valid.recipe?.estimatedCostTry, 78);

  const textOnly = sanitizeChefResponse({
    reply: 'Hangi malzemeleri sevmediğini yazarsan tarifi daraltayım.',
    recipe: null,
  });
  assert.equal(textOnly.recipe, null);
});
