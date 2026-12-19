import assert from 'node:assert/strict';
import test from 'node:test';
import { extractStepDurations } from './cookingTimers';
import {
  calculatePricePer20gProtein,
  comparePriceWithMemory,
  estimatePantryProteinEfficiency,
  parseQtyForUnitPrice,
  updateUnitPriceMemoryMap,
} from './pantry';
import { formatYesterdayPeriodLabel } from './format';
import { TURKISH_FOOD_CATALOG } from '../data/turkishFoods';

test('extractStepDurations parses Turkish minute, range, second, and decimal hour expressions', () => {
  assert.deepEqual(extractStepDurations('Orta ateşte 6 dakika kavur.'), [
    { label: '6 dk', seconds: 360 },
  ]);

  assert.deepEqual(extractStepDurations('Fırında 10-12 dk pişir, sonra 30 saniye dinlendir.'), [
    { label: '11 dk', seconds: 660 },
    { label: '30 sn', seconds: 30 },
  ]);

  assert.deepEqual(extractStepDurations('Marine için 1,5 saat dolapta beklet.'), [
    { label: '1,5 saat', seconds: 5400 },
  ]);

  assert.deepEqual(extractStepDurations('Malzemeleri doğrayıp kaseye al.'), []);
});

test('extractStepDurations clamps out-of-range durations, deduplicates, and limits to 3 chips', () => {
  assert.deepEqual(extractStepDurations('2 saniye karıştır, 6 saat pişir.'), []);
  assert.equal(
    extractStepDurations('5 dk bekle, 5 dakika dinlendir, 10 dk pişir, 15 dk fırınla, 20 dk soğut.')
      .length,
    3
  );
});

test('parseQtyForUnitPrice normalizes Turkish weights and volumes', () => {
  assert.deepEqual(parseQtyForUnitPrice('500 g'), { qty: 0.5, unit: 'kg' });
  assert.deepEqual(parseQtyForUnitPrice('1,5 L'), { qty: 1.5, unit: 'lt' });
  assert.deepEqual(parseQtyForUnitPrice('250 ml'), { qty: 0.25, unit: 'lt' });
  assert.deepEqual(parseQtyForUnitPrice('15 adet'), { qty: 15, unit: 'adet' });
});

test('unit price memory updates and compares percentage changes accurately', () => {
  const mem = updateUnitPriceMemoryMap(
    {},
    [{ name: 'Tavuk göğsü', qtyLabel: '500 g', priceTry: 110 }],
    '2026-12-19'
  );

  const same = comparePriceWithMemory(mem, {
    name: 'Tavuk göğsü',
    qtyLabel: '1 kg',
    priceTry: 220,
  });
  assert.equal(same?.tone, 'same');

  const pricier = comparePriceWithMemory(mem, {
    name: 'Tavuk göğsü',
    qtyLabel: '1 kg',
    priceTry: 264,
  });
  assert.equal(pricier?.tone, 'pricier');
  assert.equal(pricier?.diffPct, 20);
  assert.match(pricier?.label ?? '', /\+%20 pahalı/);

  const cheaper = comparePriceWithMemory(mem, {
    name: 'Tavuk göğsü',
    qtyLabel: '500 g',
    priceTry: 88,
  });
  assert.equal(cheaper?.tone, 'cheaper');
  assert.equal(cheaper?.diffPct, -20);
  assert.match(cheaper?.label ?? '', /%20 ucuz/);
});

test('calculatePricePer20gProtein and estimatePantryProteinEfficiency assign expected tiers', () => {
  const best = calculatePricePer20gProtein(60, 40);
  assert.deepEqual(best, { costPer20gTry: 30, label: '30 ₺ / 20g P', tier: 'cok_iyi' });

  const high = calculatePricePer20gProtein(240, 40);
  assert.deepEqual(high, { costPer20gTry: 120, label: '120 ₺ / 20g P', tier: 'yuksek' });

  assert.equal(calculatePricePer20gProtein(50, 3), null);

  const chickenEff = estimatePantryProteinEfficiency({
    id: 'p1',
    name: 'Tavuk göğsü',
    qtyLabel: '500 g',
    priceTry: 110,
    addedDate: '2026-12-19',
  });
  assert.equal(chickenEff?.costPer20gTry, 20);
  assert.equal(chickenEff?.tier, 'cok_iyi');

  const eggEff = estimatePantryProteinEfficiency({
    id: 'p-egg',
    name: 'Gezen tavuk yumurtası',
    qtyLabel: '15 adet',
    priceTry: 135,
    addedDate: '2026-12-19',
  });
  assert.deepEqual(eggEff, { costPer20gTry: 30, label: '30 ₺ / 20g P', tier: 'cok_iyi' });
});

test('formatYesterdayPeriodLabel generates natural Turkish accusative suffixes', () => {
  assert.equal(formatYesterdayPeriodLabel('kahvalti'), "Dünkü Kahvaltı'yı ekle");
  assert.equal(formatYesterdayPeriodLabel('ogle'), "Dünkü Öğle'yi ekle");
  assert.equal(formatYesterdayPeriodLabel('aksam'), "Dünkü Akşam'ı ekle");
  assert.equal(formatYesterdayPeriodLabel('ara_ogun'), "Dünkü Ara öğün'ü ekle");
});

test('TURKISH_FOOD_CATALOG includes newly requested everyday Turkish foods and measures', () => {
  const ids = new Set(TURKISH_FOOD_CATALOG.map((item) => item.id));
  for (const expected of [
    'pogaca-peynirli',
    'su-boregi',
    'kasarli-tost',
    'cay-sekerli',
    'kiymali-pide',
    'lahmacun',
    'cig-kofte-durum',
    'yarim-ekmek',
    'ceyrek-ekmek',
  ]) {
    assert.ok(ids.has(expected), `Expected food id "${expected}" in TURKISH_FOOD_CATALOG`);
  }

  assert.ok(
    TURKISH_FOOD_CATALOG.some((f) => f.unit === 'su_bardagi'),
    'Expected su_bardagi unit in catalog'
  );
  assert.ok(
    TURKISH_FOOD_CATALOG.some((f) => f.unit === 'kepce'),
    'Expected kepce unit in catalog'
  );
});
