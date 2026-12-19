import assert from 'node:assert/strict';
import test from 'node:test';
import {
  WEB_RECIPE_UNVERIFIED_NOTE,
  buildSearchSuggestionLinks,
  buildWebRecipeCacheKey,
  computePantryMatch,
  extractExplicitRecipeUrl,
  extractSafeDomain,
  extractSearchQueriesFromSteps,
  extractVerifiedCitationsFromSteps,
  filterRecipesByAllergies,
  isSafeHttpUrl,
  normalizeWebRecipeQuery,
  sanitizeWebRecipes,
  validateAndReconcileRecipeMacros,
} from './webRecipes.ts';
import type { PantryItem } from '../types/app.ts';

const SAMPLE_PANTRY: PantryItem[] = [
  { id: 'p1', name: 'Tavuk göğsü', qtyLabel: '500 g', priceTry: 120, addedDate: '2026-12-19' },
  { id: 'p2', name: 'Yoğurt', qtyLabel: '750 g', priceTry: 55, addedDate: '2026-12-19' },
  { id: 'p3', name: 'Sarımsak', qtyLabel: '1 baş', priceTry: 15, addedDate: '2026-12-19' },
];

test('isSafeHttpUrl blocks unsafe schemes, credentials, and private/loopback hosts', () => {
  assert.equal(isSafeHttpUrl('https://yemek.com/tarif/tavuk-sote'), true);
  assert.equal(isSafeHttpUrl('http://www.nefisyemektarifleri.com/mercimek-corbasi/'), true);

  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeHttpUrl('https://user:pass@example.com/recipe'), false);
  assert.equal(isSafeHttpUrl('http://localhost:3000/secret'), false);
  assert.equal(isSafeHttpUrl('http://127.0.0.1/admin'), false);
  assert.equal(isSafeHttpUrl('http://169.254.169.254/latest/meta-data/'), false);
  assert.equal(isSafeHttpUrl('http://192.168.1.10/router'), false);
  assert.equal(isSafeHttpUrl('http://10.0.0.5/internal'), false);
  assert.equal(isSafeHttpUrl('http://[::1]/'), false);
  assert.equal(isSafeHttpUrl('https://internal.local/test'), false);
});

test('extractSafeDomain strips www and rejects unsafe URLs', () => {
  assert.equal(extractSafeDomain('https://www.yemek.com/tarif/menemen'), 'yemek.com');
  assert.equal(extractSafeDomain('javascript:void(0)'), null);
});

test('extractExplicitRecipeUrl returns first public recipe URL and trims trailing punctuation', () => {
  assert.equal(
    extractExplicitRecipeUrl('Şu tarife bak: https://yemek.com/tarif/izgara-tavuk/! Kalorisi nedir?'),
    'https://yemek.com/tarif/izgara-tavuk/'
  );
  assert.equal(
    extractExplicitRecipeUrl('http://127.0.0.1:8080/private ve https://yemek.com/tarif/corba'),
    'https://yemek.com/tarif/corba'
  );
  assert.equal(extractExplicitRecipeUrl('Sadece akşam yemeği öner'), null);
});

test('buildWebRecipeCacheKey normalizes Turkish query, allergies, and pantry order', () => {
  const k1 = buildWebRecipeCacheKey({
    query: '  Yüksek Proteinli  Tavuk!! ',
    allergies: ['Süt', 'Gluten'],
    pantryItems: [{ name: 'Yoğurt' }, { name: 'Tavuk göğsü' }],
  });
  const k2 = buildWebRecipeCacheKey({
    query: 'yuksek proteinli tavuk',
    allergies: ['gluten', 'sut'],
    pantryItems: [{ name: 'tavuk göğsü' }, { name: 'yoğurt' }],
  });
  assert.equal(k1, k2);
  assert.equal(normalizeWebRecipeQuery('Çıtır Börek Tarifi?'), 'citir borek tarifi');
});

test('extractVerifiedCitationsFromSteps reads only model_output url_citation annotations', () => {
  const steps = [
    {
      type: 'model_output',
      content: [
        {
          type: 'text',
          text: '{"recipes":[{"sourceUrl":"https://fake-hallucinated.example/recipe"}]}',
          annotations: [
            {
              type: 'url_citation',
              url: 'https://www.nefisyemektarifleri.com/tavuk-sote/',
              title: 'Tavuk Sote - Nefis Yemek Tarifleri',
            },
            {
              type: 'url_citation',
              url: 'javascript:alert(1)',
              title: 'Bad link',
            },
            {
              type: 'url_citation',
              url: 'https://www.nefisyemektarifleri.com/tavuk-sote/',
              title: 'Duplicate',
            },
          ],
        },
      ],
    },
  ];
  const citations = extractVerifiedCitationsFromSteps(steps);
  assert.equal(citations.length, 1);
  assert.equal(citations[0].domain, 'nefisyemektarifleri.com');
  assert.equal(citations[0].url, 'https://www.nefisyemektarifleri.com/tavuk-sote/');
});

test('extractSearchQueriesFromSteps and buildSearchSuggestionLinks produce safe Google Search URLs', () => {
  const queries = extractSearchQueriesFromSteps(
    [{ type: 'google_search_call', arguments: { queries: ['tavuk sote tarifi', 'yüksek protein akşam yemeği'] } }],
    ['tavuk sote tarifi', 'fit tavuk yemekleri']
  );
  assert.deepEqual(queries, ['tavuk sote tarifi', 'yüksek protein akşam yemeği', 'fit tavuk yemekleri']);
  const links = buildSearchSuggestionLinks(queries);
  assert.equal(links.length, 3);
  assert.ok(links[0].url.startsWith('https://www.google.com/search?q='));
});

test('validateAndReconcileRecipeMacros corrects wildly off kcal claims', () => {
  const fixed = validateAndReconcileRecipeMacros({
    calories: 120,
    protein: 40,
    carbs: 30,
    fat: 10,
  });
  assert.equal(fixed.macroAdjusted, true);
  assert.equal(fixed.calories, 370);

  const ok = validateAndReconcileRecipeMacros({
    calories: 380,
    protein: 40,
    carbs: 30,
    fat: 10,
  });
  assert.equal(ok.macroAdjusted, false);
  assert.equal(ok.calories, 380);
});

test('filterRecipesByAllergies removes Turkish allergen matches including dairy/gluten synonyms', () => {
  const filtered = filterRecipesByAllergies(
    [
      { name: 'Kremalı Tavuk Makarna', ingredients: ['tavuk', 'krema', 'makarna'] },
      { name: 'Izgara Tavuk ve Salata', ingredients: ['tavuk göğsü', 'marul', 'zeytinyağı'] },
    ],
    ['Süt']
  );
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].name, 'Izgara Tavuk ve Salata');
});

test('computePantryMatch accurately counts available vs missing ingredients', () => {
  const result = computePantryMatch(
    ['Tavuk göğsü', 'Yoğurt', 'Kapya biber', 'Zeytinyağı'],
    [],
    SAMPLE_PANTRY
  );
  assert.equal(result.matchCount, 2);
  assert.equal(result.totalCount, 4);
  assert.deepEqual(result.missingIngredients, ['Kapya biber', 'Zeytinyağı']);
});

test('sanitizeWebRecipes marks unverified fallback recipes honestly and blocks hallucinated URLs', () => {
  const unverified = sanitizeWebRecipes({
    rawRecipes: [
      {
        name: 'Fırında Tavuk Sote',
        prepMinutes: 25,
        calories: 420,
        protein: 42,
        carbs: 28,
        fat: 14,
        estimatedCostTry: 95,
        ingredients: ['Tavuk göğsü', 'Biber', 'Domates'],
        steps: ['Tavuğu doğra', 'Fırına ver'],
        sourceUrl: 'https://hallucinated-blog.example/fake',
      },
    ],
    verifiedCitations: [],
    verifiedFromWeb: false,
    allergies: [],
    pantryItems: SAMPLE_PANTRY,
  });
  assert.equal(unverified.length, 1);
  assert.equal(unverified[0].verifiedFromWeb, false);
  assert.equal(unverified[0].sourceUrl, undefined);
  assert.equal(unverified[0].sourceNote, WEB_RECIPE_UNVERIFIED_NOTE);
  assert.equal(unverified[0].pantryMatchCount, 1);
  assert.equal(unverified[0].totalIngredientCount, 3);
});
