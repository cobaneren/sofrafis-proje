import type {
  ExpenseCategory,
  ExpenseEntry,
  MealEntry,
  ReceiptLineItem,
  WaterLogEntry,
} from '../types/app';
import { doesSourceDeductBudget } from './calculations';

function buildExpenseItemsFromMeals(meals: MealEntry[]): ReceiptLineItem[] {
  return meals.map((m) => ({
    name: m.name,
    qtyLabel: `${m.amount} ${m.unit}`,
    priceTry: Math.max(0, Math.round(Number(m.costTry) || 0)),
  }));
}

function sumMealsCostTry(meals: MealEntry[]): number {
  return meals.reduce(
    (sum, m) => sum + Math.max(0, Math.round(Number(m.costTry) || 0)),
    0
  );
}

function mealSourceToExpenseCategory(source: MealEntry['source']): ExpenseCategory {
  return source === 'ev' ? 'disarida' : source;
}

/**
 * Reconciles `expenses` after removing a meal.
 * If other meals still share `deletedMeal.linkedExpenseId` (e.g. a multi-item receipt),
 * recalculates `amountTry` and `items` from the remaining linked meals instead of
 * deleting the entire expense. Only removes the expense when the last linked meal is deleted
 * or the remaining total drops to 0.
 */
export function reconcileExpensesAfterMealDelete(
  remainingMeals: MealEntry[],
  expenses: ExpenseEntry[],
  deletedMeal: MealEntry
): ExpenseEntry[] {
  const expenseId = deletedMeal.linkedExpenseId;
  if (!expenseId) return expenses;

  const remainingLinked = remainingMeals.filter(
    (m) => m.linkedExpenseId === expenseId
  );

  if (remainingLinked.length === 0) {
    return expenses.filter((e) => e.id !== expenseId);
  }

  const nextTotal = sumMealsCostTry(remainingLinked);
  if (nextTotal <= 0) {
    return expenses.filter((e) => e.id !== expenseId);
  }

  const nextItems = buildExpenseItemsFromMeals(remainingLinked);
  return expenses.map((e) =>
    e.id === expenseId
      ? {
          ...e,
          amountTry: nextTotal,
          items: nextItems,
          linkedMealId:
            remainingLinked.length === 1 ? remainingLinked[0].id : undefined,
        }
      : e
  );
}

/**
 * Reconciles `meals` and `expenses` after updating a meal.
 * Preserves grouped receipt totals when multiple meals share `linkedExpenseId`,
 * recalculating `amountTry` and `items` across all linked meals instead of overwriting
 * with a single meal's cost.
 */
export function reconcileExpensesAfterMealUpdate(
  mealsAfterUpdate: MealEntry[],
  expenses: ExpenseEntry[],
  updatedMeal: MealEntry,
  now: number = Date.now()
): { meals: MealEntry[]; expenses: ExpenseEntry[] } {
  const deducts =
    doesSourceDeductBudget(updatedMeal.source) && updatedMeal.costTry > 0;
  const linkedExpenseId = updatedMeal.linkedExpenseId;

  if (linkedExpenseId) {
    if (!deducts) {
      // Unlink only this meal and reconcile remaining siblings sharing the expense
      const unlinkedMeals = mealsAfterUpdate.map((m) =>
        m.id === updatedMeal.id ? { ...m, linkedExpenseId: undefined } : m
      );
      const remainingSiblings = unlinkedMeals.filter(
        (m) => m.linkedExpenseId === linkedExpenseId
      );
      if (remainingSiblings.length === 0) {
        return {
          meals: unlinkedMeals,
          expenses: expenses.filter((e) => e.id !== linkedExpenseId),
        };
      }
      const nextTotal = sumMealsCostTry(remainingSiblings);
      if (nextTotal <= 0) {
        return {
          meals: unlinkedMeals,
          expenses: expenses.filter((e) => e.id !== linkedExpenseId),
        };
      }
      return {
        meals: unlinkedMeals,
        expenses: expenses.map((e) =>
          e.id === linkedExpenseId
            ? {
                ...e,
                amountTry: nextTotal,
                items: buildExpenseItemsFromMeals(remainingSiblings),
                linkedMealId:
                  remainingSiblings.length === 1
                    ? remainingSiblings[0].id
                    : undefined,
              }
            : e
        ),
      };
    }

    const linkedMeals = mealsAfterUpdate.filter(
      (m) => m.linkedExpenseId === linkedExpenseId
    );

    if (linkedMeals.length > 1) {
      const nextTotal = sumMealsCostTry(linkedMeals);
      const nextItems = buildExpenseItemsFromMeals(linkedMeals);
      return {
        meals: mealsAfterUpdate,
        expenses: expenses.map((e) =>
          e.id === linkedExpenseId
            ? {
                ...e,
                amountTry: nextTotal,
                items: nextItems,
              }
            : e
        ),
      };
    }

    return {
      meals: mealsAfterUpdate,
      expenses: expenses.map((e) =>
        e.id === linkedExpenseId
          ? {
              ...e,
              title: updatedMeal.name,
              category: mealSourceToExpenseCategory(updatedMeal.source),
              amountTry: updatedMeal.costTry,
              items: e.items ? buildExpenseItemsFromMeals([updatedMeal]) : e.items,
            }
          : e
      ),
    };
  }

  if (deducts) {
    const expId = `exp-${now}`;
    const newExpense: ExpenseEntry = {
      id: expId,
      date: updatedMeal.date,
      category: mealSourceToExpenseCategory(updatedMeal.source),
      title: updatedMeal.name,
      amountTry: updatedMeal.costTry,
      linkedMealId: updatedMeal.id,
      createdAt: now,
    };
    return {
      meals: mealsAfterUpdate.map((m) =>
        m.id === updatedMeal.id ? { ...m, linkedExpenseId: expId } : m
      ),
      expenses: [...expenses, newExpense],
    };
  }

  return { meals: mealsAfterUpdate, expenses };
}

function isDemoWaterLog(entry: WaterLogEntry): boolean {
  return entry.isDemo === true || entry.id.startsWith('demo-');
}

/**
 * Removes only demo water entries while keeping the user's real water records intact.
 */
export function clearDemoWaterState(
  waterByDate: Record<string, number>,
  waterLogsByDate?: Record<string, WaterLogEntry[]>
): {
  waterByDate: Record<string, number>;
  waterLogsByDate: Record<string, WaterLogEntry[]>;
} {
  const nextWaterByDate: Record<string, number> = { ...waterByDate };
  const nextWaterLogsByDate: Record<string, WaterLogEntry[]> = {};
  const sourceLogs = waterLogsByDate ?? {};

  for (const [dateKey, logs] of Object.entries(sourceLogs)) {
    if (!Array.isArray(logs)) continue;
    const demoLogs = logs.filter(isDemoWaterLog);
    const realLogs = logs.filter((entry) => !isDemoWaterLog(entry));

    if (realLogs.length > 0) {
      nextWaterLogsByDate[dateKey] = realLogs;
    }

    if (demoLogs.length === 0) {
      continue;
    }

    if (realLogs.length === 0) {
      delete nextWaterByDate[dateKey];
    } else {
      const removedGlasses = Math.round(
        demoLogs.reduce((sum, entry) => sum + (Number(entry.ml) || 250), 0) / 250
      );
      const realGlassesFromLogs = Math.max(
        1,
        Math.round(
          realLogs.reduce((sum, entry) => sum + (Number(entry.ml) || 250), 0) / 250
        )
      );
      const prevCount = nextWaterByDate[dateKey] ?? 0;
      const adjusted = Math.max(0, prevCount - removedGlasses);
      nextWaterByDate[dateKey] = adjusted > 0 ? adjusted : realGlassesFromLogs;
    }
  }

  return {
    waterByDate: nextWaterByDate,
    waterLogsByDate: nextWaterLogsByDate,
  };
}

/**
 * Prevents background AI replies from hijacking `activeChefThreadId` if the user
 * switched to another thread while waiting for the response.
 */
export function resolveActiveChefThreadId(
  currentActiveThreadId: string | null,
  appendedThreadId: string
): string {
  if (!currentActiveThreadId || currentActiveThreadId === appendedThreadId) {
    return appendedThreadId;
  }
  return currentActiveThreadId;
}
