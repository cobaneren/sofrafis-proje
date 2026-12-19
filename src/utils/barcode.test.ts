import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  barcodeProductToMealInput,
  barcodeProductToReceipt,
  isValidBarcode,
  mapOpenFoodFactsProduct,
  normalizeBarcode,
} from './barcode.ts';
import { parseTextWithTurkishFoods } from './localFoodFallback.ts';

describe('barcode Open Food Facts v2 mapper & helpers', () => {
  it('normalizes and validates EAN/UPC barcodes', () => {
    assert.equal(normalizeBarcode(' 869-0526 014401 '), '8690526014401');
    assert.equal(isValidBarcode('8690526014401'), true);
    assert.equal(isValidBarcode('12345678'), true);
    assert.equal(isValidBarcode('12345'), false);
  });

  it('extracts 100g & serving nutrition fields with Turkish product_name_tr priority', () => {
    const mapped = mapOpenFoodFactsProduct('8690526014401', {
      product_name: 'Whole Wheat Biscuits',
      product_name_tr: 'Burçak Tam Buğdaylı Bisküvi',
      brands: 'Eti, Eti Gıda',
      serving_quantity: 40,
      serving_size: '40 g (3 adet)',
      nutriments: {
        'energy-kcal_100g': 442,
        proteins_100g: 7.5,
        carbohydrates_100g: 66,
        fat_100g: 15,
        fiber_100g: 6.2,
        sugars_100g: 18,
        salt_100g: 0.9,
      },
    });

    assert.ok(mapped);
    assert.equal(mapped.name, 'Eti Burçak Tam Buğdaylı Bisküvi');
    assert.equal(mapped.brand, 'Eti');
    assert.equal(mapped.amount, 40);
    assert.equal(mapped.unit, 'gram');
    assert.equal(mapped.servingLabel, '40 g (3 adet)');
    assert.equal(mapped.per100g.calories, 442);
    assert.equal(mapped.per100g.protein, 8);
    assert.equal(mapped.per100g.carbs, 66);
    assert.equal(mapped.per100g.fat, 15);
    assert.equal(mapped.calories, Math.round(442 * 0.4));
    assert.equal(mapped.protein, 3);
    assert.equal(mapped.carbs, Math.round(66 * 0.4));
    assert.equal(mapped.fat, 6);
  });

  it('derives per100g values when only serving nutriments exist', () => {
    const mapped = mapOpenFoodFactsProduct('3017620422003', {
      product_name: 'Fındıklı Krema',
      brands: 'Nutella',
      serving_quantity: 15,
      nutriments: {
        'energy-kcal_serving': 81,
        proteins_serving: 1,
        carbohydrates_serving: 8.6,
        fat_serving: 4.6,
      },
    });

    assert.ok(mapped);
    assert.equal(mapped.calories, 81);
    assert.equal(mapped.per100g.calories, 540);
    assert.equal(mapped.per100g.fat, 31);
  });

  it('returns null when product name is missing', () => {
    assert.equal(mapOpenFoodFactsProduct('12345678', { brands: 'Marka' }), null);
  });

  it('converts mapped product into MealEntry input & AiParsedReceipt cleanly', () => {
    const mapped = mapOpenFoodFactsProduct('8690526014401', {
      product_name_tr: 'Sade Kefir',
      brands: 'İçim',
      nutriments: {
        'energy-kcal_100g': 52,
        proteins_100g: 3.3,
        carbohydrates_100g: 4.8,
        fat_100g: 2.1,
      },
    });
    assert.ok(mapped);

    const mealDraft = barcodeProductToMealInput(mapped, '2026-12-16', 'ara_ogun');
    assert.equal(mealDraft.date, '2026-12-16');
    assert.equal(mealDraft.period, 'ara_ogun');
    assert.equal(mealDraft.calories, 52);
    assert.equal(mealDraft.barcode, '8690526014401');

    const receipt = barcodeProductToReceipt(mapped, 'ara_ogun');
    assert.equal(receipt.entryKind, 'meal');
    assert.equal(receipt.items.length, 1);
    assert.equal(receipt.items[0].calories, 52);
    assert.match(receipt.note || '', /100g: 52 kcal/);
  });
});

describe('localFoodFallback turkishFoods parser', () => {
  it('matches common Turkish foods from turkishFoods.ts without API keys', () => {
    const parsed = parseTextWithTurkishFoods('2 mercimek çorbası ve menemen', 'aksam');
    assert.ok(parsed);
    assert.equal(parsed.sourceMode, 'local_catalog');
    assert.equal(parsed.items.length, 2);
    assert.equal(parsed.items[0].period, 'aksam');
    assert.ok(parsed.items[0].calories > 0);
  });

  it('returns null for unrecognized gibberish text', () => {
    assert.equal(parseTextWithTurkishFoods('xyzqwerty123', 'ogle'), null);
  });
});
