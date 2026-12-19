import { useState } from 'react';
import { motion } from 'motion/react';
import type {
  ChatActionProposal,
  ChatMealPreview,
  ChatRecipeSuggestion,
  ChatShoppingItem,
  ChefMessage,
  ChefMessageUiState,
  ChefSubTab,
  ChefThread,
  ExpenseEntry,
  MacroTargets,
  MealEntry,
  PantryCategory,
  PantryItem,
  SavedRecipe,
  ShoppingListItem,
  UserProfile,
  WeightEntry,
} from '../../types/app';
import type { LiveChatContext } from '../../utils/chatActions';
import type { CoachInsight } from '../../utils/coach';
import { SegmentedControl } from '../ui/SegmentedControl';
import { ChatScreen, type CoachReviewSource } from '../chat/ChatScreen';
import { DolapTab } from './DolapTab';
import { ShoppingListTab } from './ShoppingListTab';
import type { PantryScanMode } from './PantryScanSheet';

interface ChefHubScreenProps {
  subTab: ChefSubTab;
  onChangeSubTab: (tab: ChefSubTab) => void;
  todayKey: string;
  selectedDate: string;
  threads: ChefThread[];
  activeThreadId: string | null;
  liveContext: LiveChatContext;
  pantryItems: PantryItem[];
  shoppingList: ShoppingListItem[];
  remainingBudgetTry: number;
  pendingPrompt: string | null;
  onConsumePendingPrompt: () => void;
  onSelectThread: (threadId: string) => void;
  onCreateNewThread: () => void;
  onDeleteThread: (threadId: string) => void;
  onAppendMessages: (
    threadId: string,
    titleIfNew: string,
    messages: ChefMessage[]
  ) => void;
  onUpdateMessageUiState?: (
    threadId: string,
    messageId: string,
    updater: (prev: ChefMessageUiState) => ChefMessageUiState
  ) => void;
  onAddMealSuggestion: (
    meal: ChatMealPreview,
    opts?: { deductFromBudget?: boolean }
  ) => string | void;
  onAddRecipeSuggestionMeal: (suggestion: ChatRecipeSuggestion) => string | void;
  savedRecipes?: SavedRecipe[];
  onToggleSaveRecipe?: (suggestion: ChatRecipeSuggestion) => boolean | void;
  onRemoveMeal?: (mealId: string) => void;
  onAddMissingIngredients: (missing: string[], recipeTitle?: string) => string[] | void;
  onAddShoppingSuggestions: (items: ChatShoppingItem[]) => string[] | void;
  onRemoveShoppingItems?: (itemIds: string[]) => void;
  onApplyAction: (
    threadId: string,
    messageId: string,
    action: ChatActionProposal
  ) => void;
  onDismissAction: (threadId: string, messageId: string) => void;
  onInputFocusChange: (focused: boolean) => void;
  dockHidden: boolean;
  onCookWithPantry: () => void;
  onCookWithSpecificItems?: (items: string[]) => void;
  onAskChefWeeklyPlan: () => void;
  onOpenPantryScan: (mode: PantryScanMode) => void;
  onUpdatePantryItem: (item: PantryItem) => void;
  onDeletePantryItem: (itemId: string) => void;
  onFinishAndListPantryItem?: (item: PantryItem) => void;
  onAddShoppingItems: (
    items: Array<{
      name: string;
      amount: string;
      category: PantryCategory;
      estimatedPriceTry: number;
    }>
  ) => void;
  onToggleShoppingItem: (itemId: string) => void;
  onDeleteShoppingItem: (itemId: string) => void;
  onMoveCheckedToPantry: () => void;
  onClearCheckedShopping: () => void;
  onNotify: (msg: string) => void;
  // External single top-bar "Geçmiş" trigger
  historyOpenExternal?: boolean;
  onHistoryOpenExternalChange?: (open: boolean) => void;
  // Unified AI Koç data inside Şef > Sohbet
  coachInsights?: CoachInsight[];
  onDismissCoachInsight?: (insightId: string) => void;
  coachReviewSource?: CoachReviewSource;
  // Unused backwards-compatible optional props if passed
  profile?: UserProfile;
  meals?: MealEntry[];
  expenses?: ExpenseEntry[];
  targets?: MacroTargets | null;
  weights?: WeightEntry[];
}

export function ChefHubScreen({
  subTab,
  onChangeSubTab,
  todayKey,
  selectedDate,
  threads,
  activeThreadId,
  liveContext,
  pantryItems,
  shoppingList,
  remainingBudgetTry,
  pendingPrompt,
  onConsumePendingPrompt,
  onSelectThread,
  onCreateNewThread,
  onDeleteThread,
  onAppendMessages,
  onUpdateMessageUiState,
  onAddMealSuggestion,
  onAddRecipeSuggestionMeal,
  savedRecipes = [],
  onToggleSaveRecipe,
  onRemoveMeal,
  onAddMissingIngredients,
  onAddShoppingSuggestions,
  onRemoveShoppingItems,
  onApplyAction,
  onDismissAction,
  onInputFocusChange,
  dockHidden,
  onCookWithPantry,
  onCookWithSpecificItems,
  onAskChefWeeklyPlan,
  onOpenPantryScan,
  onUpdatePantryItem,
  onDeletePantryItem,
  onFinishAndListPantryItem,
  onAddShoppingItems,
  onToggleShoppingItem,
  onDeleteShoppingItem,
  onMoveCheckedToPantry,
  onClearCheckedShopping,
  onNotify,
  historyOpenExternal,
  onHistoryOpenExternalChange,
  coachInsights = [],
  onDismissCoachInsight,
  coachReviewSource,
}: ChefHubScreenProps) {
  const [internalHistoryOpen, setInternalHistoryOpen] = useState(false);

  const historyOpen = historyOpenExternal ?? internalHistoryOpen;
  const setHistoryOpen = (next: boolean) => {
    setInternalHistoryOpen(next);
    onHistoryOpenExternalChange?.(next);
  };

  const openListCount = shoppingList.filter((i) => !i.checked).length;

  const isChatView = subTab === 'sohbet';

  return (
    <div
      data-testid="chef-hub-screen"
      className={
        isChatView
          ? 'flex-1 min-h-0 flex flex-col gap-2.5 overflow-hidden'
          : 'flex flex-col gap-4'
      }
    >
      {/* 3-Way Segmented Control: Sohbet | Dolap | Liste (hidden while chat textarea is focused) */}
      {!(dockHidden && isChatView) ? (
        <div className="shrink-0">
          <SegmentedControl<ChefSubTab>
            ariaLabel="Mutfak bölümleri"
            value={subTab}
            onChange={(next) => {
              if (next !== 'sohbet') onInputFocusChange(false);
              onChangeSubTab(next);
            }}
            options={[
              { value: 'sohbet', label: 'Sohbet' },
              {
                value: 'dolap',
                label: pantryItems.length > 0 ? `Dolap (${pantryItems.length})` : 'Dolap',
              },
              {
                value: 'liste',
                label: openListCount > 0 ? `Liste (${openListCount})` : 'Liste',
              },
            ]}
          />
        </div>
      ) : null}

      {/* Active Sub-Tab Body */}
      <motion.div
        key={subTab}
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
        className={isChatView ? 'flex-1 min-h-0 flex flex-col overflow-hidden' : undefined}
      >
        {subTab === 'sohbet' ? (
          <ChatScreen
            embeddedInHub
            historyOpenExternal={historyOpen}
            onHistoryOpenExternalChange={setHistoryOpen}
            todayKey={todayKey}
            selectedDate={selectedDate}
            threads={threads}
            activeThreadId={activeThreadId}
            liveContext={liveContext}
            pantryItems={pantryItems}
            pendingPrompt={pendingPrompt}
            onConsumePendingPrompt={onConsumePendingPrompt}
            onSelectThread={onSelectThread}
            onCreateNewThread={onCreateNewThread}
            onDeleteThread={onDeleteThread}
            onAppendMessages={onAppendMessages}
            onUpdateMessageUiState={onUpdateMessageUiState}
            onAddMealSuggestion={onAddMealSuggestion}
            onAddRecipeSuggestionMeal={onAddRecipeSuggestionMeal}
            savedRecipes={savedRecipes}
            onToggleSaveRecipe={onToggleSaveRecipe}
            onRemoveMeal={onRemoveMeal}
            onAddMissingIngredients={onAddMissingIngredients}
            onAddShoppingSuggestions={onAddShoppingSuggestions}
            onRemoveShoppingItems={onRemoveShoppingItems}
            onApplyAction={onApplyAction}
            onDismissAction={onDismissAction}
            onInputFocusChange={onInputFocusChange}
            dockHidden={dockHidden}
            coachInsights={coachInsights}
            onDismissCoachInsight={onDismissCoachInsight}
            coachReviewSource={coachReviewSource}
          />
        ) : subTab === 'dolap' ? (
          <DolapTab
            pantryItems={pantryItems}
            todayKey={todayKey}
            onCookWithPantry={onCookWithPantry}
            onCookWithSpecificItems={onCookWithSpecificItems}
            onOpenScan={onOpenPantryScan}
            onUpdateItem={onUpdatePantryItem}
            onDeleteItem={onDeletePantryItem}
            onFinishAndListItem={onFinishAndListPantryItem}
          />
        ) : (
          <ShoppingListTab
            items={shoppingList}
            remainingBudgetTry={remainingBudgetTry}
            onAddItems={onAddShoppingItems}
            onToggleItem={onToggleShoppingItem}
            onDeleteItem={onDeleteShoppingItem}
            onMoveCheckedToPantry={onMoveCheckedToPantry}
            onClearChecked={onClearCheckedShopping}
            onOpenReceiptScan={() => onOpenPantryScan('photo')}
            onAskChefWeeklyPlan={onAskChefWeeklyPlan}
            onNotify={onNotify}
          />
        )}
      </motion.div>
    </div>
  );
}
