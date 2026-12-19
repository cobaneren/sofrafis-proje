import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLocalChatFallback,
  buildLocalRecipeExplanation,
  formatChefMessageBlocks,
  sanitizeStructuredChatResponse,
  scaleChatMealPreview,
  validateChatAction,
  type ActionSafetyContext,
  type LiveChatContext,
} from './chatActions';

const baseSafety: ActionSafetyContext = {
  bmr: 1450,
  autoTargetBlocked: false,
  currentCaloriesTarget: 1850,
  currentWaterTarget: 8,
  currentMonthlyBudgetTry: 12000,
};

const baseCtx: LiveChatContext = {
  selectedDate: '2026-12-15',
  userName: 'Zeynep',
  goal: 'lose',
  bmr: 1450,
  autoTargetBlocked: false,
  targetCalories: 1850,
  remainingCalories: 775,
  consumedCalories: 1075,
  targetProtein: 115,
  remainingProtein: 43,
  consumedProtein: 72,
  targetCarbs: 185,
  remainingCarbs: 123,
  targetFat: 58,
  remainingFat: 18,
  waterGlasses: 5,
  waterTarget: 8,
  monthlyBudgetTry: 12000,
  remainingBudgetTry: 9185,
  dailySpendableTry: 540,
  weightKg: 64,
  goalWeightKg: 61,
  bmi: 23.5,
  streakDays: 3,
  weeklySummary: 'Son 7 günde düzenli kayıt tutuldu.',
  allergies: [],
  todayMeals: [],
  pantryItems: [
    { name: 'Tavuk göğsü', qtyLabel: '1,2 kg', priceTry: 310 },
    { name: 'Süzme yoğurt', qtyLabel: '900 g', priceTry: 165 },
  ],
};

describe('validateChatAction (Section F-4 safety bounds)', () => {
  it('never allows calorie target below BMR and attaches warning', () => {
    const action = validateChatAction(
      { tur: 'update_calorie_target', alan: 'calories', deger: 1050, neden: 'Hızlı kilo verme' },
      baseSafety
    );
    assert.ok(action);
    assert.equal(action.kind, 'update_calorie_target');
    assert.equal(action.value, 1450);
    assert.ok(action.warning && action.warning.includes('BMR'));
  });

  it('blocks calorie target updates when autoTargetBlocked is true', () => {
    const action = validateChatAction(
      { tur: 'update_calorie_target', alan: 'calories', deger: 1600, neden: 'İstek' },
      { ...baseSafety, autoTargetBlocked: true }
    );
    assert.ok(action);
    assert.equal(action.blocked, true);
    assert.equal(action.value, baseSafety.currentCaloriesTarget);
  });

  it('clamps water target safely to [4, 20] glasses', () => {
    const high = validateChatAction(
      { tur: 'update_water_target', alan: 'water', deger: 40, neden: 'Çok su' },
      baseSafety
    );
    assert.equal(high?.value, 20);
    const low = validateChatAction(
      { tur: 'update_water_target', alan: 'water', deger: 1, neden: 'Az su' },
      baseSafety
    );
    assert.equal(low?.value, 4);
  });

  it('sanitizes Turkish diacritic action keys (tür/değer/neden)', () => {
    const result = sanitizeStructuredChatResponse(
      {
        cevap: 'Su hedefini 10 bardak yapabilirim.',
        eylem: { tür: 'su_hedefi', alan: 'su', değer: 10, neden: 'Kullanıcı isteği' },
      },
      baseSafety
    );
    assert.equal(result.eylem?.kind, 'update_water_target');
    assert.equal(result.eylem?.value, 10);
  });
});

describe('buildLocalChatFallback & meal scaling', () => {
  it('answers pizza cravings with realistic slice math and meal suggestion', () => {
    const res = buildLocalChatFallback('Bugün pizza yemek istiyorum', baseCtx);
    assert.equal(res.isOfflineFallback, true);
    assert.ok(res.oneriYemek);
    assert.equal(res.oneriYemek.amount, 2); // floor(775 / 270) = 2
    assert.ok(res.cevap.includes('2 dilim'));
  });

  it('creates validated preview action for water target command offline', () => {
    const res = buildLocalChatFallback('Su hedefimi 10 bardak yap', baseCtx);
    assert.ok(res.eylem);
    assert.equal(res.eylem.kind, 'update_water_target');
    assert.equal(res.eylem.value, 10);
  });

  it('scales chat meal portions proportionally', () => {
    const res = buildLocalChatFallback('Tatlı krizi var', baseCtx);
    assert.ok(res.oneriYemek);
    const doubled = scaleChatMealPreview(res.oneriYemek, 2);
    assert.equal(doubled.calories, res.oneriYemek.calories * 2);
    assert.equal(doubled.protein, res.oneriYemek.protein * 2);
  });

  it('strictly excludes user allergies from recipes and shopping lists', () => {
    const dairyFreeCtx: LiveChatContext = {
      ...baseCtx,
      allergies: ['Süt'],
    };
    const pantryRes = buildLocalChatFallback('Elimdekilerle ne pişirsem?', dairyFreeCtx);
    assert.ok(pantryRes.oneriler && pantryRes.oneriler.length === 3);
    for (const sug of pantryRes.oneriler) {
      const lowerName = sug.name.toLocaleLowerCase('tr-TR');
      assert.equal(lowerName.includes('yoğurt'), false);
      assert.equal(lowerName.includes('peynir'), false);
    }

    const shopRes = buildLocalChatFallback('Bu hafta ne alayım?', dairyFreeCtx);
    assert.ok(shopRes.alisverisListesi && shopRes.alisverisListesi.length > 0);
    for (const item of shopRes.alisverisListesi) {
      assert.equal(item.name.toLocaleLowerCase('tr-TR').includes('yoğurt'), false);
    }
  });

  it('revises previous suggestion on multi-turn follow-up commands', () => {
    const initial = buildLocalChatFallback('Akşama ne yapsam?', baseCtx);
    assert.ok(initial.oneriYemek);
    const history = [
      { role: 'user' as const, text: 'Akşama ne yapsam?' },
      { role: 'chef' as const, text: initial.cevap, mealSuggestion: initial.oneriYemek },
    ];
    const higherProtein = buildLocalChatFallback('Protein artsın', baseCtx, history);
    assert.ok(higherProtein.oneriYemek);
    assert.ok(higherProtein.oneriYemek.protein > initial.oneriYemek.protein);
    assert.ok(higherProtein.quickChips && higherProtein.quickChips.length > 0);

    const cheaper = buildLocalChatFallback('Daha ucuz olsun', baseCtx, history);
    assert.ok(cheaper.oneriYemek);
    assert.ok(cheaper.oneriYemek.costTry <= initial.oneriYemek.costTry);
  });

  it('logs expanded Turkish foods accurately with quantity and handles overshoot status calmly', () => {
    const lahmacun = buildLocalChatFallback('2 lahmacun yedim', baseCtx);
    assert.equal(lahmacun.eylem?.kind, 'add_meal');
    assert.equal(lahmacun.eylem?.meal?.calories, 460);
    assert.equal(lahmacun.eylem?.meal?.amount, 2);

    const overCtx: LiveChatContext = {
      ...baseCtx,
      consumedCalories: 2150,
      remainingCalories: -300,
    };
    const status = buildLocalChatFallback('Bugünkü durumumu özetle', overCtx);
    assert.ok(status.cevap.includes('+300'));
    assert.ok(status.quickChips && status.quickChips.length > 0);
  });

  it('chats naturally as Chef & Dietitian without forcing pantry recipes or emotional counseling', () => {
    const greet = buildLocalChatFallback('Merhaba nasılsın?', baseCtx);
    assert.equal(greet.oneriYemek, null);
    assert.equal(greet.oneriler ?? null, null);
    assert.ok(greet.cevap.includes('Zeynep'));

    const chatOnly = buildLocalChatFallback('Bugün biraz sohbet edelim', baseCtx);
    assert.equal(chatOnly.oneriYemek, null);
    assert.equal(chatOnly.oneriler ?? null, null);
    assert.ok(chatOnly.cevap.includes('şef') || chatOnly.cevap.includes('diyetisyen') || chatOnly.cevap.includes('Beslenme'));
  });

  it('evaluates hypothetical food questions ("şu yemeği yesem ne olur") against remaining calories', () => {
    const borekRes = buildLocalChatFallback('Akşam 2 dilim börek yesem ne olur?', baseCtx);
    assert.ok(borekRes.cevap.includes('620 kcal'));
    assert.ok(borekRes.cevap.includes('155 kcal'));
    assert.ok(borekRes.oneriYemek);
    assert.equal(borekRes.oneriYemek.calories, 620);

    const pizzaOver = buildLocalChatFallback('Akşam 3 dilim pizza yesem ne olur?', baseCtx);
    assert.ok(pizzaOver.cevap.includes('+35 kcal'));
  });

  it('compares ingredient and food substitutions from both Chef and Dietitian angles', () => {
    const swap = buildLocalChatFallback('Tavuk yerine nohut koysam ne olur?', baseCtx);
    assert.equal(swap.oneriYemek, null);
    assert.ok(swap.cevap.includes('Diyetisyen gözüyle'));
    assert.ok(swap.cevap.includes('Şef dokunuşu'));
    assert.ok(swap.cevap.includes('lif'));

    const dishSwap = buildLocalChatFallback('Pizza yerine lahmacun yesem nolur?', baseCtx);
    assert.equal(dishSwap.oneriYemek, null);
    assert.ok(dishSwap.cevap.includes('270'));
    assert.ok(dishSwap.cevap.includes('230'));
  });

  it('answers general dietitian science questions personally without forcing meal cards', () => {
    const night = buildLocalChatFallback('Gece yemek yemek kilo aldırır mı?', baseCtx);
    assert.equal(night.oneriYemek, null);
    assert.ok(night.cevap.includes('Diyetisyen'));

    const plateau = buildLocalChatFallback('Kilo vermem durdu, tartı oynamıyor', baseCtx);
    assert.equal(plateau.oneriYemek, null);
    assert.ok(plateau.cevap.includes(`${baseCtx.bmr}`));
  });

  it('preserves full recipe ingredients and summary in AI and local recipe suggestions', () => {
    const parsed = sanitizeStructuredChatResponse(
      {
        cevap: 'İşte üç öneri:',
        oneriYemek: null,
        alisverisListesi: null,
        eylem: null,
        oneriler: [
          {
            ad: 'Tavuklu mercimekli pilav',
            ozet: 'Tek tencerede yüksek proteinli akşam yemeği.',
            sureDk: 35,
            kcal: 640,
            protein: 48,
            karb: 58,
            yag: 18,
            maliyetTry: 95,
            malzemeler: ['200 g tavuk göğsü', { ad: 'mercimek', miktar: '1 su bardağı' }],
            eksik: [],
            adimlar: ['Tavuğu sotele.', 'Mercimekle pişir.'],
          },
        ],
      },
      baseSafety
    );
    assert.ok(parsed.oneriler && parsed.oneriler.length === 1);
    assert.equal(parsed.oneriler[0].summary, 'Tek tencerede yüksek proteinli akşam yemeği.');
    assert.deepEqual(parsed.oneriler[0].ingredients, ['200 g tavuk göğsü', '1 su bardağı mercimek']);

    const local = buildLocalChatFallback('Elimdekilerle ne pişirsem?', baseCtx);
    assert.ok(local.oneriler && local.oneriler.length > 0);
    assert.ok(Array.isArray(local.oneriler[0].ingredients) && local.oneriler[0].ingredients.length > 0);
  });

  it('builds detailed local recipe explanation with culinary tips and no duplicate cards', () => {
    const local = buildLocalChatFallback('Elimdekilerle ne pişirsem?', baseCtx);
    const recipe = local.oneriler?.[0];
    assert.ok(recipe);
    const explanation = buildLocalRecipeExplanation(recipe, baseCtx);
    assert.equal(explanation.oneriYemek, null);
    assert.equal(explanation.oneriler, null);
    assert.equal(explanation.alisverisListesi, null);
    assert.equal(explanation.eylem, null);
    assert.ok(explanation.cevap.includes('Püf noktaları') || explanation.cevap.includes('püf noktaları'));
    assert.ok(explanation.cevap.includes(recipe.name));
  });

  it('splits single-paragraph recipe explanations into readable headings, numbered steps, bullets, and paragraphs', () => {
    const dense =
      'Tavuklu mercimekli pilav dengeli bir akşam öğünüdür. Ön hazırlık ve yapılış: 1. Tavuğu kurula ve kızgın tavada mühürle. 2. Mercimeği ekleyip kısık ateşte demle. Şefin püf noktaları: • Tavayı iyice ısıt. • Tuzu son 5 dakikada ekle. Hedefe uyum: Kalan kalorine tam oturuyor.';
    const blocks = formatChefMessageBlocks(dense);
    assert.ok(blocks.some((b) => b.kind === 'heading' && b.text.includes('Ön hazırlık ve yapılış')));
    assert.equal(blocks.filter((b) => b.kind === 'step').length, 2);
    assert.equal(blocks.filter((b) => b.kind === 'bullet').length, 2);
    assert.ok(blocks.some((b) => b.kind === 'heading' && b.text.includes('Hedefe uyum')));
  });
});
