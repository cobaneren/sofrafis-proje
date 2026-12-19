import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bookmark,
  BookOpen,
  Camera,
  Check,
  ChefHat,
  ChevronUp,
  ExternalLink,
  Globe,
  History,
  Mic,
  MicOff,
  Plus,
  Send,
  ShoppingBasket,
  Square,
  SquarePen,
  Timer,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AiCoachPeriod,
  AiCoachReviewResult,
  ChatActionProposal,
  ChatMealPreview,
  ChatRecipeSuggestion,
  ChatShoppingItem,
  ChefMessage,
  ChefMessageUiState,
  ChefThread,
  ExpenseEntry,
  MacroTargets,
  MealEntry,
  PantryItem,
  SavedRecipe,
  UserProfile,
  WebSearchSuggestion,
  WeightEntry,
} from '../../types/app';
import {
  buildLocalChatFallback,
  buildLocalRecipeExplanation,
  formatChefMessageBlocks,
  scaleChatMealPreview,
  type LiveChatContext,
  type StructuredChatResult,
} from '../../utils/chatActions';
import type { CoachInsight } from '../../utils/coach';
import { buildCoachReviewPayload } from '../../utils/coachReview';
import {
  AiClientError,
  authorizedAiFetch,
  formatAiModelLabel,
  readAiJsonOrThrow,
  readAiStreamOrJson,
  type AiProviderName,
} from '../../utils/aiClient';
import { filterMissingFromPantry, inferPantryCategory } from '../../utils/pantry';
import {
  WEB_RECIPE_UNVERIFIED_NOTE,
  computePantryMatch,
  extractExplicitRecipeUrl,
  isSafeHttpUrl,
} from '../../utils/webRecipes';
import { resizeImageForAi } from '../../utils/imageResize';
import { addDaysLocal } from '../../utils/date';
import { triggerFeedback } from '../../utils/feedback';
import { formatInt, formatTry } from '../../utils/format';
import { BottomSheet } from '../ui/BottomSheet';
import { CookingModeSheet } from '../chef/CookingModeSheet';

export interface CoachReviewSource {
  profile: UserProfile;
  bmr: number;
  targets: MacroTargets | null;
  meals: MealEntry[];
  expenses: ExpenseEntry[];
  waterByDate: Record<string, number>;
  weights: WeightEntry[];
}

interface ChatScreenProps {
  todayKey: string;
  selectedDate: string;
  threads: ChefThread[];
  activeThreadId: string | null;
  liveContext: LiveChatContext;
  pantryItems?: PantryItem[];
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
  onAddRecipeSuggestionMeal?: (suggestion: ChatRecipeSuggestion) => string | void;
  savedRecipes?: SavedRecipe[];
  onToggleSaveRecipe?: (suggestion: ChatRecipeSuggestion) => boolean | void;
  onRemoveMeal?: (mealId: string) => void;
  onAddMissingIngredients?: (missing: string[], recipeTitle?: string) => string[] | void;
  onAddShoppingSuggestions?: (items: ChatShoppingItem[]) => string[] | void;
  onRemoveShoppingItems?: (itemIds: string[]) => void;
  onApplyAction: (
    threadId: string,
    messageId: string,
    action: ChatActionProposal
  ) => void;
  onDismissAction: (threadId: string, messageId: string) => void;
  onInputFocusChange: (focused: boolean) => void;
  dockHidden: boolean;
  embeddedInHub?: boolean;
  newThreadSignal?: number;
  historyOpenExternal?: boolean;
  onHistoryOpenExternalChange?: (open: boolean) => void;
  coachInsights?: CoachInsight[];
  onDismissCoachInsight?: (insightId: string) => void;
  coachReviewSource?: CoachReviewSource;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function formatThreadGroupLabel(timestamp: number, todayKey: string): string {
  const d = new Date(timestamp);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const key = `${yyyy}-${mm}-${dd}`;
  if (key === todayKey) return 'Bugün';
  if (key === addDaysLocal(todayKey, -1)) return 'Dün';
  return new Intl.DateTimeFormat('tr-TR', {
    day: 'numeric',
    month: 'long',
  }).format(d);
}

function FormattedChefText({ text }: { text: string }) {
  const blocks = useMemo(() => formatChefMessageBlocks(text), [text]);
  if (blocks.length === 0) return null;

  return (
    <div className="flex flex-col gap-2.5 text-[15.5px] leading-[23.5px] break-words">
      {blocks.map((block, index) => {
        if (block.kind === 'heading') {
          return (
            <p
              key={index}
              className={`text-[13px] leading-[18px] font-bold tracking-[0.01em] text-[var(--accent)] ${
                index > 0 ? 'pt-1' : ''
              }`}
            >
              {block.text}
            </p>
          );
        }
        if (block.kind === 'step') {
          return (
            <div key={index} className="flex items-start gap-2.5">
              <span className="mt-0.5 w-5 h-5 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-line)] text-[var(--text-primary)] text-[12px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                {block.number}
              </span>
              <span className="text-[var(--text-primary)]">{block.text}</span>
            </div>
          );
        }
        if (block.kind === 'bullet') {
          return (
            <div key={index} className="flex items-start gap-2.5 pl-0.5">
              <span
                className="mt-2.5 w-1.5 h-1.5 rounded-full bg-[var(--accent)] shrink-0"
                aria-hidden="true"
              />
              <span className="text-[var(--text-primary)]">{block.text}</span>
            </div>
          );
        }
        return (
          <p key={index} className="text-[var(--text-primary)]">
            {block.text}
          </p>
        );
      })}
    </div>
  );
}

const PORTION_MULTIPLIERS = [0.5, 1, 1.5, 2] as const;

export function ChatScreen({
  todayKey,
  selectedDate,
  threads,
  activeThreadId,
  liveContext,
  pantryItems = [],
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
  embeddedInHub = false,
  newThreadSignal = 0,
  historyOpenExternal,
  onHistoryOpenExternalChange,
  coachInsights = [],
  onDismissCoachInsight,
  coachReviewSource,
}: ChatScreenProps) {
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [streamingDraftText, setStreamingDraftText] = useState<string | null>(null);
  const [streamingMeta, setStreamingMeta] = useState<{
    usedModel?: string;
    provider?: AiProviderName;
  } | null>(null);
  const [internalHistoryOpen, setInternalHistoryOpen] = useState(false);
  const [offlineNotice, setOfflineNotice] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [webSearchMode, setWebSearchMode] = useState(false);

  const historyOpen = historyOpenExternal ?? internalHistoryOpen;
  const setHistoryOpen = (next: boolean) => {
    setInternalHistoryOpen(next);
    onHistoryOpenExternalChange?.(next);
  };

  // Inline portion picker & transient UI state (persistent toggle states live on ChefMessage.uiState)
  const [portionPickerMsgId, setPortionPickerMsgId] = useState<string | null>(null);
  const [portionMultipliers, setPortionMultipliers] = useState<Record<string, number>>({});
  const [expandedRecipeIds, setExpandedRecipeIds] = useState<Record<string, boolean>>({});
  const [explainingRecipeId, setExplainingRecipeId] = useState<string | null>(null);
  const [cookingTarget, setCookingTarget] = useState<{
    messageId: string;
    recipe: ChatRecipeSuggestion;
  } | null>(null);

  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()), []);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const activeAbortRef = useRef<AbortController | null>(null);
  const streamingDraftRef = useRef<string>('');
  const stoppedByUserRef = useRef(false);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) ?? threads[0] ?? null,
    [threads, activeThreadId]
  );

  const messages = useMemo(() => activeThread?.messages ?? [], [activeThread]);

  const latestChefMsgId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'chef') return messages[i].id;
    }
    return null;
  }, [messages]);

  const updateMsgUiState = (
    messageId: string,
    updater: (prev: ChefMessageUiState) => ChefMessageUiState
  ) => {
    if (!activeThread) return;
    onUpdateMessageUiState?.(activeThread.id, messageId, updater);
  };

  // Group history threads by day
  const groupedThreads = useMemo(() => {
    const groups = new Map<string, ChefThread[]>();
    const sorted = [...threads].sort((a, b) => b.updatedAt - a.updatedAt);
    for (const thread of sorted) {
      if (thread.messages.length === 0) continue;
      const label = formatThreadGroupLabel(thread.updatedAt, todayKey);
      const list = groups.get(label) ?? [];
      list.push(thread);
      groups.set(label, list);
    }
    return Array.from(groups.entries());
  }, [threads, todayKey]);

  // Reset composer state cleanly when switching to a brand-new empty thread or clicking Yeni sohbet
  useEffect(() => {
    if (messages.length === 0) {
      setSending(false);
      setExplainingRecipeId(null);
    }
  }, [activeThread?.id, messages.length]);

  useEffect(() => {
    if (newThreadSignal <= 0) return;
    setInput('');
    setOfflineNotice(false);
    setSending(false);
    setExplainingRecipeId(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    textareaRef.current?.focus();
  }, [newThreadSignal]);

  // Scroll to bottom when new messages, typing state, or streamed tokens change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, sending, streamingDraftText]);

  // Cleanup speech recognition on unmount
  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      onInputFocusChange(false);
    };
  }, [onInputFocusChange]);

  // Auto-resize textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(120, Math.max(44, el.scrollHeight))}px`;
  }, [input]);

  const sendMessage = async (
    rawText: string,
    options?: { recipeToExplain?: ChatRecipeSuggestion }
  ) => {
    const trimmed = rawText.trim();
    if (!trimmed || sending) return;

    const recipeToExplain = options?.recipeToExplain;
    const threadId = activeThread?.id ?? `thread-${Date.now()}`;
    const now = Date.now();
    const userMsg: ChefMessage = {
      id: `msg-u-${now}`,
      role: 'user',
      text: trimmed,
      createdAt: now,
    };

    const titleCandidate =
      trimmed.length > 40 ? `${trimmed.slice(0, 38)}…` : trimmed;
    onAppendMessages(threadId, titleCandidate, [userMsg]);
    setInput('');
    setStreamingDraftText(null);
    streamingDraftRef.current = '';
    setStreamingMeta(null);
    stoppedByUserRef.current = false;
    setExplainingRecipeId(recipeToExplain?.id ?? null);
    setSending(true);
    const controller = new AbortController();
    activeAbortRef.current = controller;

    const recentHistoryTurns = [...messages, userMsg].slice(-10);
    const historyPayload = recentHistoryTurns.map((m) => ({
      role: m.role,
      text: m.text,
      mealSummary: m.mealSuggestion
        ? `${m.mealSuggestion.name} (${m.mealSuggestion.portionLabel}, ${m.mealSuggestion.calories} kcal, ${m.mealSuggestion.protein}g P, ${m.mealSuggestion.costTry} TL)`
        : undefined,
      suggestionsSummary:
        m.suggestions && m.suggestions.length > 0
          ? m.suggestions
              .map((s) => `${s.name} (${s.calories} kcal, ${s.protein}g P, ${s.estimatedCostTry} TL)`)
              .join(' | ')
          : undefined,
    }));

    const localHistoryTurns = messages.slice(-10).map((m) => ({
      role: m.role,
      text: m.text,
      mealSuggestion: m.mealSuggestion,
      suggestions: m.suggestions,
    }));

    const enrichedContext: LiveChatContext = {
      ...liveContext,
      currentHour: new Date().getHours(),
    };

    const outgoingMessage = trimmed;

    let result: StructuredChatResult;
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        result = {
          ...(recipeToExplain
            ? buildLocalRecipeExplanation(recipeToExplain, enrichedContext)
            : buildLocalChatFallback(trimmed, enrichedContext, localHistoryTurns)),
          usedModel: 'local_catalog',
          provider: 'local',
        };
        setOfflineNotice(true);
      } else {
        const res = await authorizedAiFetch('/api/ai/chat?stream=1', {
          method: 'POST',
          timeoutMs: 25_000,
          noRetry: true,
          signal: controller.signal,
          headers: {
            Accept: 'text/event-stream, application/json',
          },
          body: JSON.stringify({
            message: outgoingMessage,
            context: enrichedContext,
            history: historyPayload,
            ...(recipeToExplain ? { explainRecipe: recipeToExplain } : {}),
          }),
        });
        let latestStreamMeta: { usedModel?: string; provider?: AiProviderName } = {};
        const data = await readAiStreamOrJson<StructuredChatResult>(
          res,
          'Şef şu an cevap veremedi, biraz sonra tekrar dene.',
          (accumulatedText) => {
            streamingDraftRef.current = accumulatedText;
            setStreamingDraftText(accumulatedText);
          },
          (meta) => {
            latestStreamMeta = meta;
            setStreamingMeta(meta);
          }
        );
        result = {
          cevap: data.cevap,
          oneriYemek: data.oneriYemek ?? null,
          oneriler: data.oneriler ?? null,
          alisverisListesi: data.alisverisListesi ?? null,
          eylem: data.eylem ?? null,
          quickChips: data.quickChips,
          isOfflineFallback: false,
          usedModel: data.usedModel ?? latestStreamMeta.usedModel,
          provider: data.provider ?? latestStreamMeta.provider,
        };
        setOfflineNotice(false);
      }
    } catch (err) {
      const isAbort =
        stoppedByUserRef.current ||
        controller.signal.aborted ||
        (err instanceof Error && err.name === 'AbortError');
      if (isAbort) {
        const partial = streamingDraftRef.current.trim();
        if (partial) {
          onAppendMessages(threadId, titleCandidate, [
            {
              id: `msg-c-${Date.now()}`,
              role: 'chef',
              text: `${partial}\n\n(Yanıt durduruldu.)`,
              createdAt: Date.now(),
            },
          ]);
        }
        activeAbortRef.current = null;
        streamingDraftRef.current = '';
        setStreamingDraftText(null);
        setStreamingMeta(null);
        setSending(false);
        setExplainingRecipeId(null);
        return;
      }
      if (err instanceof AiClientError && err.code === 'API_NOT_CONFIGURED') {
        const localFallback = recipeToExplain
          ? buildLocalRecipeExplanation(recipeToExplain, enrichedContext)
          : buildLocalChatFallback(trimmed, enrichedContext, localHistoryTurns);
        result = {
          ...localFallback,
          cevap: `AI anahtarı tanımlı olmadığı için yerel öneri hazırlandı:\n\n${localFallback.cevap}`,
          isOfflineFallback: true,
          usedModel: 'local_catalog',
          provider: 'local',
        };
      } else {
        const isAiErr = err instanceof AiClientError;
        const errorText = isAiErr
          ? err.message
          : (recipeToExplain
              ? buildLocalRecipeExplanation(recipeToExplain, enrichedContext)
              : buildLocalChatFallback(trimmed, enrichedContext, localHistoryTurns)
            ).cevap;
        result = {
          cevap: errorText,
          oneriYemek: null,
          oneriler: null,
          alisverisListesi: null,
          eylem: null,
          isOfflineFallback: true,
          usedModel: isAiErr ? undefined : 'local_catalog',
          provider: isAiErr ? undefined : 'local',
        };
      }
      setOfflineNotice(false);
    }

    const chefMsgId = `msg-c-${Date.now()}`;
    const chefMsg: ChefMessage = {
      id: chefMsgId,
      role: 'chef',
      text: result.cevap,
      mealSuggestion: result.oneriYemek,
      suggestions: result.oneriler ?? null,
      shoppingSuggestions: result.alisverisListesi ?? null,
      action: result.eylem,
      quickChips: result.quickChips,
      isOfflineFallback: result.isOfflineFallback,
      usedModel: result.usedModel,
      provider: result.provider,
      createdAt: Date.now(),
    };

    activeAbortRef.current = null;
    streamingDraftRef.current = '';
    setStreamingDraftText(null);
    setStreamingMeta(null);
    onAppendMessages(threadId, titleCandidate, [chefMsg]);
    setSending(false);
    setExplainingRecipeId(null);
  };

  const savedRecipeIdSet = useMemo(
    () => new Set(savedRecipes.map((r) => r.id)),
    [savedRecipes]
  );

  const searchWebRecipes = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || sending) return;

    const explicitUrl = extractExplicitRecipeUrl(trimmed);
    const threadId = activeThread?.id ?? `thread-${Date.now()}`;
    const now = Date.now();
    const userMsg: ChefMessage = {
      id: `msg-u-${now}`,
      role: 'user',
      text: trimmed,
      createdAt: now,
    };
    const titleCandidate = trimmed.length > 40 ? `${trimmed.slice(0, 38)}…` : trimmed;
    onAppendMessages(threadId, titleCandidate, [userMsg]);
    setInput('');
    setWebSearchMode(false);
    setStreamingDraftText(null);
    streamingDraftRef.current = '';
    setStreamingMeta(null);
    stoppedByUserRef.current = false;
    setSending(true);
    const controller = new AbortController();
    activeAbortRef.current = controller;

    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setOfflineNotice(true);
        const fallback = buildLocalChatFallback(trimmed, liveContext, []);
        onAppendMessages(threadId, titleCandidate, [
          {
            id: `msg-c-${Date.now()}`,
            role: 'chef',
            text: `İnternet bağlantısı olmadığı için canlı web araması yapılamadı.\n\n${fallback.cevap}`,
            suggestions: (fallback.oneriler ?? []).map((s) => ({
              ...s,
              verifiedFromWeb: false,
              sourceNote: WEB_RECIPE_UNVERIFIED_NOTE,
            })),
            webRecipesGrounded: false,
            webRecipesNote: WEB_RECIPE_UNVERIFIED_NOTE,
            isOfflineFallback: true,
            usedModel: 'local_catalog',
            provider: 'local',
            createdAt: Date.now(),
          },
        ]);
        return;
      }

      const res = await authorizedAiFetch('/api/ai/web-recipes', {
        method: 'POST',
        timeoutMs: 32_000,
        noRetry: true,
        signal: controller.signal,
        body: JSON.stringify({
          query: trimmed,
          ...(explicitUrl ? { url: explicitUrl } : {}),
          context: {
            allergies: liveContext.allergies ?? [],
            pantryItems,
            remainingCalories: liveContext.remainingCalories,
            remainingProtein: liveContext.remainingProtein,
            remainingBudgetTry: liveContext.remainingBudgetTry,
          },
        }),
      });

      const data = await readAiJsonOrThrow<{
        cevap?: string;
        recipes?: ChatRecipeSuggestion[];
        verifiedFromWeb?: boolean;
        sourceNote?: string;
        webSearchQueries?: string[];
        searchSuggestions?: WebSearchSuggestion[];
        usedModel?: string;
        provider?: AiProviderName;
      }>(res, 'Web tarif araması şu an yanıt veremedi. Tekrar deneyebilirsin.');

      setOfflineNotice(false);
      onAppendMessages(threadId, titleCandidate, [
        {
          id: `msg-c-${Date.now()}`,
          role: 'chef',
          text:
            data.cevap?.trim() ||
            (data.verifiedFromWeb
              ? 'Web kaynaklarından doğrulanan tarifleri hazırladım.'
              : 'İsteğine uygun tarifleri hazırladım.'),
          suggestions: Array.isArray(data.recipes) ? data.recipes : null,
          webRecipesGrounded: Boolean(data.verifiedFromWeb),
          webRecipesNote: data.verifiedFromWeb
            ? undefined
            : data.sourceNote || WEB_RECIPE_UNVERIFIED_NOTE,
          webSearchQueries: Array.isArray(data.webSearchQueries) ? data.webSearchQueries : [],
          searchSuggestions: Array.isArray(data.searchSuggestions) ? data.searchSuggestions : [],
          usedModel: data.usedModel,
          provider: data.provider,
          createdAt: Date.now(),
        },
      ]);
    } catch (err) {
      const isAbort =
        stoppedByUserRef.current ||
        controller.signal.aborted ||
        (err instanceof Error && err.name === 'AbortError');
      if (isAbort) {
        activeAbortRef.current = null;
        setSending(false);
        return;
      }
      const message =
        err instanceof AiClientError
          ? err.message
          : 'Canlı web tarif araması şu an tamamlanamadı. Biraz sonra tekrar dene.';
      const fallback = buildLocalChatFallback(trimmed, liveContext, []);
      onAppendMessages(threadId, titleCandidate, [
        {
          id: `msg-c-${Date.now()}`,
          role: 'chef',
          text: `${message}`,
          suggestions: (fallback.oneriler ?? []).length
            ? (fallback.oneriler ?? []).map((s) => ({
                ...s,
                verifiedFromWeb: false,
                sourceNote: WEB_RECIPE_UNVERIFIED_NOTE,
              }))
            : null,
          webRecipesGrounded: false,
          webRecipesNote: WEB_RECIPE_UNVERIFIED_NOTE,
          isOfflineFallback: true,
          createdAt: Date.now(),
        },
      ]);
    } finally {
      activeAbortRef.current = null;
      setSending(false);
    }
  };

  const handleStopGeneration = () => {
    stoppedByUserRef.current = true;
    activeAbortRef.current?.abort();
    activeAbortRef.current = null;
    setSending(false);
    setExplainingRecipeId(null);
  };

  const handlePhotoSelected = async (file: File | null) => {
    if (!file || sending) return;
    const threadId = activeThread?.id ?? `thread-${Date.now()}`;
    const now = Date.now();
    const userMsg: ChefMessage = {
      id: `msg-u-${now}`,
      role: 'user',
      text: 'Fotoğraf gönderdim, analiz eder misin?',
      createdAt: now,
    };
    onAppendMessages(threadId, 'Fotoğraf analizi', [userMsg]);
    setStreamingDraftText(null);
    streamingDraftRef.current = '';
    setStreamingMeta(null);
    stoppedByUserRef.current = false;
    setSending(true);
    const controller = new AbortController();
    activeAbortRef.current = controller;

    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setOfflineNotice(true);
        onAppendMessages(threadId, 'Fotoğraf analizi', [
          {
            id: `msg-c-${Date.now()}`,
            role: 'chef',
            text: 'Fotoğraf analizi için internet bağlantısı gerekiyor.',
            isOfflineFallback: true,
            createdAt: Date.now(),
          },
        ]);
        return;
      }

      const { base64, mimeType } = await resizeImageForAi(file);
      const res = await authorizedAiFetch('/api/ai/parse-photo', {
        method: 'POST',
        timeoutMs: 25_000,
        noRetry: true,
        signal: controller.signal,
        body: JSON.stringify({
          imageBase64: base64,
          mimeType,
          hint: 'auto',
          note: input.trim() || undefined,
        }),
      });
      const json = await readAiJsonOrThrow<Record<string, unknown>>(
        res,
        'Fotoğraf okunamadı. Daha net bir kare dene.'
      );
      const rawItems = Array.isArray(json.items)
        ? (json.items as Array<Record<string, unknown>>)
        : [];
      const entryKind = json.entryKind === 'market_receipt' ? 'market_receipt' : 'meal';
      const title = String(json.title || (entryKind === 'market_receipt' ? 'Market fişi' : 'Tabak analizi'));
      const usedModel = typeof json.usedModel === 'string' ? json.usedModel : undefined;
      const provider =
        json.provider === 'groq' || json.provider === 'gemini' || json.provider === 'local'
          ? (json.provider as AiProviderName)
          : undefined;

      if (rawItems.length === 0) {
        onAppendMessages(threadId, 'Fotoğraf analizi', [
          {
            id: `msg-c-${Date.now()}`,
            role: 'chef',
            text: 'Fotoğrafta net bir yemek veya fiş kalemi seçemedim. Daha aydınlık bir açıdan tekrar deneyebilirsin.',
            usedModel,
            provider,
            createdAt: Date.now(),
          },
        ]);
        return;
      }

      if (entryKind === 'market_receipt') {
        const shoppingSuggestions: ChatShoppingItem[] = rawItems.map((it) => {
          const itemName = String(it.name || 'Ürün');
          return {
            name: itemName,
            amount:
              typeof it.qtyLabel === 'string' && it.qtyLabel
                ? it.qtyLabel
                : `${Number(it.amount) || 1} ${String(it.unit || 'adet')}`,
            category: inferPantryCategory(itemName),
            estimatedPriceTry: Math.max(0, Math.round(Number(it.costTry) || 0)),
          };
        });
        const totalTry = shoppingSuggestions.reduce((s, it) => s + (it.estimatedPriceTry ?? 0), 0);
        const lines = shoppingSuggestions.map(
          (s) => `• ${s.name} (${s.amount})${s.estimatedPriceTry ? ` — ${formatTry(s.estimatedPriceTry)}` : ''}`
        );
        onAppendMessages(threadId, title, [
          {
            id: `msg-c-${Date.now()}`,
            role: 'chef',
            text: `${title} okundu (toplam ${formatTry(totalTry)}):\n\n${lines.join('\n')}\n\nİstersen tek tıkla alışveriş listesine ekleyebilirsin.`,
            shoppingSuggestions,
            usedModel,
            provider,
            createdAt: Date.now(),
          },
        ]);
      } else {
        const totalCal = rawItems.reduce((s, it) => s + (Number(it.calories) || 0), 0);
        const totalPro = rawItems.reduce((s, it) => s + (Number(it.protein) || 0), 0);
        const totalCarbs = rawItems.reduce((s, it) => s + (Number(it.carbs) || 0), 0);
        const totalFat = rawItems.reduce((s, it) => s + (Number(it.fat) || 0), 0);
        const totalCost = rawItems.reduce((s, it) => s + (Number(it.costTry) || 0), 0);
        const firstPeriod = (rawItems[0]?.period as ChatMealPreview['period']) || 'ogle';
        const firstSource = (rawItems[0]?.source as ChatMealPreview['source']) || 'ev';
        const firstAmount =
          rawItems.length === 1 && Number(rawItems[0]?.amount) > 0
            ? Number(rawItems[0]?.amount)
            : 1;
        const firstUnit: ChatMealPreview['unit'] =
          rawItems.length === 1 && typeof rawItems[0]?.unit === 'string'
            ? (rawItems[0].unit as ChatMealPreview['unit'])
            : 'porsiyon';
        const mealSuggestion: ChatMealPreview = {
          name: title,
          amount: firstAmount,
          unit: firstUnit,
          portionLabel:
            rawItems.length === 1
              ? `${firstAmount} ${firstUnit}`
              : `${rawItems.length} kalem`,
          calories: Math.round(totalCal),
          protein: Math.round(totalPro),
          carbs: Math.round(totalCarbs),
          fat: Math.round(totalFat),
          costTry: Math.round(totalCost),
          period: firstPeriod,
          source: firstSource,
        };
        const itemLines = rawItems.map(
          (it) => `• ${String(it.name || 'Yiyecek')}: ${formatInt(Number(it.calories) || 0)} kcal · ${formatInt(Number(it.protein) || 0)} g P`
        );
        onAppendMessages(threadId, title, [
          {
            id: `msg-c-${Date.now()}`,
            role: 'chef',
            text: `Fotoğrafta şunları gördüm (~${formatInt(mealSuggestion.calories)} kcal · ${formatInt(mealSuggestion.protein)} g protein):\n\n${itemLines.join('\n')}\n\nAşağıdan tek dokunuşla günlüğüne ekleyebilirsin.`,
            mealSuggestion,
            usedModel,
            provider,
            createdAt: Date.now(),
          },
        ]);
      }
      setInput('');
    } catch (err) {
      const isAbort =
        stoppedByUserRef.current ||
        controller.signal.aborted ||
        (err instanceof Error && err.name === 'AbortError');
      if (!isAbort) {
        onAppendMessages(threadId, 'Fotoğraf analizi', [
          {
            id: `msg-c-${Date.now()}`,
            role: 'chef',
            text:
              err instanceof AiClientError
                ? err.message
                : 'Fotoğraf şu an analiz edilemedi. Biraz sonra tekrar dene.',
            isOfflineFallback: true,
            createdAt: Date.now(),
          },
        ]);
      }
    } finally {
      activeAbortRef.current = null;
      streamingDraftRef.current = '';
      setStreamingDraftText(null);
      setStreamingMeta(null);
      setSending(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  // Unified AI Koç structured review (Gün / Hafta / Ay) appended directly into Şef chat
  const runCoachReviewInChat = async (period: AiCoachPeriod) => {
    if (sending) return;
    const labels: Record<AiCoachPeriod, string> = {
      gun: 'Bugünü koç gözüyle değerlendir',
      hafta: 'Bu haftayı koç gözüyle değerlendir',
      ay: 'Bu ayı koç gözüyle değerlendir',
    };
    if (!coachReviewSource) {
      await sendMessage(labels[period]);
      return;
    }

    const threadId = activeThread?.id ?? `thread-${Date.now()}`;
    const now = Date.now();
    const userMsg: ChefMessage = {
      id: `msg-u-${now}`,
      role: 'user',
      text: labels[period],
      createdAt: now,
    };
    onAppendMessages(threadId, labels[period], [userMsg]);
    setSending(true);

    try {
      const targetSnapshot = buildCoachReviewPayload({
        period,
        todayKey,
        selectedDate,
        profile: coachReviewSource.profile,
        bmr: coachReviewSource.bmr,
        targets: coachReviewSource.targets,
        meals: coachReviewSource.meals,
        expenses: coachReviewSource.expenses,
        waterByDate: coachReviewSource.waterByDate,
        weights: coachReviewSource.weights,
      });

      const res = await authorizedAiFetch('/api/ai/coach-review', {
        method: 'POST',
        timeoutMs: 55_000,
        body: JSON.stringify({
          period,
          snapshot: targetSnapshot,
          profile: {
            goal: coachReviewSource.profile.goal,
            age: coachReviewSource.profile.age,
            weightKg: coachReviewSource.profile.weightKg,
            goalWeightKg: coachReviewSource.profile.goalWeightKg,
            bmr: coachReviewSource.bmr,
            allergies: coachReviewSource.profile.allergies ?? [],
          },
        }),
      });

      const data = await readAiJsonOrThrow<
        AiCoachReviewResult & { usedModel?: string; provider?: AiProviderName }
      >(res, 'AI Koç şu an analiz oluşturamadı. Lütfen tekrar dene.');
      const lines: string[] = [];
      if (data.headline) lines.push(data.headline);
      if (data.summary) lines.push(data.summary);
      if (Array.isArray(data.mistakes) && data.mistakes.length > 0) {
        lines.push(
          'Dikkat edilecekler:\n' +
            data.mistakes.map((m) => `• ${m.title}: ${m.detail}`).join('\n')
        );
      }
      if (Array.isArray(data.wins) && data.wins.length > 0) {
        lines.push('İyi gidenler:\n' + data.wins.map((w) => `• ${w}`).join('\n'));
      }
      if (Array.isArray(data.actions) && data.actions.length > 0) {
        lines.push(
          'Sonraki adımlar:\n' +
            data.actions.map((a) => `• ${a.label}: ${a.detail}`).join('\n')
        );
      }

      const chefMsg: ChefMessage = {
        id: `msg-c-${Date.now()}`,
        role: 'chef',
        text: lines.join('\n\n') || 'Değerlendirme hazır.',
        quickChips: data.actions?.[0]?.chefPrompt
          ? [data.actions[0].chefPrompt]
          : data.mistakes?.[0]?.title
            ? [`${data.mistakes[0].title} için çözüm öner`]
            : ['Kalan kalorime göre akşam öğünü öner'],
        usedModel: data.usedModel,
        provider: data.provider,
        createdAt: Date.now(),
      };
      onAppendMessages(threadId, labels[period], [chefMsg]);
    } catch (err) {
      const fallbackText =
        err instanceof AiClientError && err.code !== 'API_NOT_CONFIGURED'
          ? err.message
          : buildLocalChatFallback(labels[period], {
              ...liveContext,
              currentHour: new Date().getHours(),
            }).cevap;
      const chefMsg: ChefMessage = {
        id: `msg-c-${Date.now()}`,
        role: 'chef',
        text: fallbackText,
        isOfflineFallback: true,
        createdAt: Date.now(),
      };
      onAppendMessages(threadId, labels[period], [chefMsg]);
    } finally {
      setSending(false);
    }
  };

  // Consume external pendingPrompt (e.g. from detail screen shortcut)
  useEffect(() => {
    if (!pendingPrompt) return;
    const text = pendingPrompt;
    onConsumePendingPrompt();
    void sendMessage(text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPrompt]);

  const handleToggleVoice = () => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;

    if (isListening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setIsListening(false);
      return;
    }

    try {
      const rec = new Ctor();
      rec.lang = 'tr-TR';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      rec.onerror = () => setIsListening(false);
      rec.onend = () => setIsListening(false);
      recognitionRef.current = rec;
      rec.start();
      setIsListening(true);
    } catch {
      setIsListening(false);
    }
  };

  const submitComposerInput = () => {
    const trimmed = input.trim();
    if (!trimmed) return;
    if (webSearchMode || extractExplicitRecipeUrl(trimmed)) {
      void searchWebRecipes(trimmed);
      return;
    }
    void sendMessage(trimmed);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitComposerInput();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitComposerInput();
    }
  };

  return (
    <div
      data-testid="chat-screen"
      className={
        embeddedInHub
          ? 'flex-1 min-h-0 flex flex-col overflow-hidden'
          : 'h-dvh max-w-[640px] mx-auto flex flex-col overflow-hidden px-4'
      }
    >
      {/* Top Chat Header (shrink-0, minimal action icons when not embedded in ChefHubScreen) */}
      {!embeddedInHub ? (
        <header className="shrink-0 pt-safe pb-1.5 bg-[var(--bg-canvas)] border-b border-[var(--border-line)]">
          <div className="flex items-center justify-end gap-1">
            <button
              type="button"
              data-testid="chat-new-btn"
              onClick={() => {
                onCreateNewThread();
                setInput('');
                setOfflineNotice(false);
                textareaRef.current?.focus();
              }}
              aria-label="Yeni sohbet"
              className="pressable focus-ring min-h-[44px] min-w-[44px] rounded-[11px] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]/70 cursor-pointer"
            >
              <SquarePen className="w-[18px] h-[18px]" strokeWidth={1.9} aria-hidden="true" />
            </button>

            <button
              type="button"
              data-testid="chat-history-btn"
              onClick={() => setHistoryOpen(true)}
              aria-label="Sohbet geçmişi"
              className="pressable focus-ring min-h-[44px] min-w-[44px] rounded-[11px] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]/70 cursor-pointer"
            >
              <History className="w-[18px] h-[18px]" strokeWidth={1.9} aria-hidden="true" />
            </button>
          </div>

          {offlineNotice ? (
            <div
              data-testid="chat-offline-notice"
              className="mt-1.5 px-3 py-1.5 rounded-[12px] bg-[var(--bg-subtle)] text-[12px] leading-[17px] text-[var(--text-secondary)] flex items-center gap-1.5"
            >
              <ChefHat className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
              <span>İnternet yokken hızlı yanıtlar gösteriliyor</span>
            </div>
          ) : null}
        </header>
      ) : offlineNotice ? (
        <div
          data-testid="chat-offline-notice"
          className="shrink-0 mb-2 px-3 py-1.5 rounded-[12px] bg-[var(--bg-subtle)] text-[12px] leading-[17px] text-[var(--text-secondary)] flex items-center gap-1.5"
        >
          <ChefHat className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
          <span>İnternet yokken hızlı yanıtlar gösteriliyor</span>
        </div>
      ) : null}

      {/* Independently Scrollable Message Stream */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain flex flex-col gap-4 py-2 pr-0.5">
        {/* Active Coach Alert integrated directly into Şef > Sohbet */}
        {coachInsights.length > 0 ? (
          <div
            data-testid="chef-coach-alert"
            className="ios-card p-4 flex flex-col gap-2.5"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-[13px] leading-[18px] font-semibold text-[var(--accent)]">
                  Koç notu
                </div>
                <p className="mt-0.5 text-[15px] leading-[21px] font-medium text-[var(--text-primary)]">
                  {coachInsights[0].shortSummary}
                </p>
                {coachInsights[0].nextStep ? (
                  <p className="mt-0.5 text-[13px] leading-[18px] text-[var(--text-secondary)]">
                    {coachInsights[0].nextStep}
                  </p>
                ) : null}
              </div>
              {onDismissCoachInsight ? (
                <button
                  type="button"
                  onClick={() => onDismissCoachInsight(coachInsights[0].id)}
                  aria-label="Koç notunu kapat"
                  className="focus-ring w-[44px] h-[44px] -mr-1.5 -mt-1.5 rounded-[11px] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" strokeWidth={2} />
                </button>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  void sendMessage(
                    `${coachInsights[0].shortSummary}. Bunu bugün nasıl dengeleyebilirim?`
                  )
                }
                className="btn-secondary-ios focus-ring min-h-[44px] px-3.5 rounded-[12px] text-[13px] font-semibold cursor-pointer"
              >
                Şefle konuş
              </button>
              <button
                type="button"
                onClick={() => void runCoachReviewInChat('gun')}
                className="pressable focus-ring min-h-[44px] px-3.5 rounded-[12px] text-[13px] font-semibold text-[var(--accent-text)] cursor-pointer"
              >
                Gün analizi
              </button>
            </div>
          </div>
        ) : null}

        {messages.length === 0 ? (
          <div
            data-testid="chat-empty-state"
            className="ios-card p-5 flex flex-col gap-4"
          >
            <div className="flex items-start gap-3">
              <span
                className="w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0 bg-[var(--accent)] text-white"
                aria-hidden="true"
              >
                <ChefHat className="w-5 h-5" strokeWidth={2} />
              </span>
              <div className="flex flex-col gap-1 min-w-0">
                <p className="text-[17px] leading-[22px] font-semibold text-[var(--text-primary)]">
                  Merhaba{liveContext.userName && liveContext.userName !== 'Kullanıcı' ? `, ${liveContext.userName}` : ''}.
                </p>
                <p className="text-[15px] leading-[21px] text-[var(--text-secondary)]">
                  Dolabındakilerle tarif çıkarabilir, öğün ekleyebilir veya gününü ve haftanı koç gözüyle değerlendirebilirim.
                </p>
              </div>
            </div>

            {/* Unified Quick Starters (Chef + AI Koç in one place) */}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void runCoachReviewInChat('gun')}
                className="btn-secondary-ios focus-ring min-h-[44px] px-3.5 rounded-[12px] text-[13px] font-semibold cursor-pointer"
              >
                Bugünü değerlendir
              </button>
              <button
                type="button"
                onClick={() => void runCoachReviewInChat('hafta')}
                className="btn-secondary-ios focus-ring min-h-[44px] px-3.5 rounded-[12px] text-[13px] font-semibold cursor-pointer"
              >
                Haftalık koç özeti
              </button>
              <button
                type="button"
                onClick={() => void runCoachReviewInChat('ay')}
                className="btn-secondary-ios focus-ring min-h-[44px] px-3.5 rounded-[12px] text-[13px] font-semibold cursor-pointer"
              >
                Aylık analiz
              </button>
              <button
                type="button"
                onClick={() =>
                  void sendMessage('Dolabımdaki malzemelerle kalan kalorime uygun ne pişirebilirim?')
                }
                className="btn-secondary-ios focus-ring min-h-[44px] px-3.5 rounded-[12px] text-[13px] font-semibold cursor-pointer"
              >
                Dolapla ne pişirsem?
              </button>
              <button
                type="button"
                data-testid="chat-web-recipes-starter"
                onClick={() => {
                  setWebSearchMode(true);
                  const starter =
                    pantryItems.length > 0
                      ? `${pantryItems
                          .slice(0, 3)
                          .map((p) => p.name)
                          .join(', ')} ile yüksek proteinli fit tarif`
                      : 'Yüksek proteinli pratik akşam yemeği tarifi';
                  void searchWebRecipes(starter);
                }}
                className="btn-secondary-ios focus-ring min-h-[44px] px-3.5 rounded-[12px] text-[13px] font-semibold inline-flex items-center gap-1.5 text-[var(--accent-text)] cursor-pointer"
              >
                <Globe className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden="true" />
                <span>Webden tarif ara</span>
              </button>
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === 'user';
            const mult = portionMultipliers[msg.id] ?? 1;
            const scaledMeal = msg.mealSuggestion
              ? scaleChatMealPreview(msg.mealSuggestion, mult)
              : null;
            const mealRecord =
              msg.uiState?.addedMealId !== undefined
                ? {
                    mealId: msg.uiState.addedMealId,
                    mode: msg.uiState.addedMealMode ?? ('meal' as const),
                  }
                : undefined;
            const mealAdded = Boolean(mealRecord);
            const modelLabel = !isUser ? formatAiModelLabel(msg.usedModel) : null;

            return (
              <motion.div
                key={msg.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
              >
                {/* Opaque Content Bubbles (Blue for user, Opaque Card for Şef) */}
                <div
                  data-testid={isUser ? 'chat-bubble-user' : 'chat-bubble-chef'}
                  className={`max-w-[90%] px-4 py-3.5 ${
                    isUser
                      ? 'rounded-[20px] rounded-br-[6px] bg-[var(--accent)] text-white text-[16px] leading-[22px] whitespace-pre-wrap break-words'
                      : 'ios-card rounded-[20px] rounded-bl-[6px] text-[var(--text-primary)]'
                  }`}
                >
                  {isUser ? <div>{msg.text}</div> : <FormattedChefText text={msg.text} />}
                  {modelLabel ? (
                    <div className="mt-2 flex justify-end">
                      <span
                        data-testid="chat-model-badge"
                        className="inline-flex items-center rounded-full bg-[var(--bg-subtle)]/80 px-2.5 py-0.5 text-[12px] leading-[14px] font-medium tracking-[0.01em] text-[var(--text-secondary)] select-none"
                      >
                        {modelLabel}
                      </span>
                    </div>
                  ) : null}
                </div>

                {/* Inline Meal Suggestion Card */}
                {!isUser && scaledMeal ? (
                  <div
                    data-testid="chat-meal-suggestion-actions"
                    className="mt-2 w-full max-w-[96%] ios-card p-4 flex flex-col gap-3"
                  >
                    <div className="flex flex-col gap-1.5 pb-2.5 border-b border-[var(--border-line)]/75">
                      <h4 className="text-[18px] leading-[24px] font-bold tracking-[-0.015em] text-[var(--text-primary)]">
                        {scaledMeal.name}
                      </h4>
                      <p className="text-[12.5px] leading-[17px] text-[var(--text-secondary)] tabular-nums">
                        {scaledMeal.portionLabel} ·{' '}
                        <span className="font-semibold text-[var(--color-calorie)]">
                          {formatInt(scaledMeal.calories)} kcal
                        </span>{' '}
                        ·{' '}
                        <span className="font-semibold text-[var(--color-protein)]">
                          {formatInt(scaledMeal.protein)} g P
                        </span>
                        {scaledMeal.costTry > 0 ? ` · ~${formatTry(scaledMeal.costTry)}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        data-testid="chat-add-suggested-meal"
                        aria-pressed={mealAdded && mealRecord?.mode === 'meal'}
                        title={mealAdded ? 'İptal etmek için tekrar dokun' : undefined}
                        onClick={() => {
                          if (mealRecord) {
                            if (mealRecord.mealId) onRemoveMeal?.(mealRecord.mealId);
                            updateMsgUiState(msg.id, (prev) => {
                              const next = { ...prev };
                              delete next.addedMealId;
                              delete next.addedMealMode;
                              return next;
                            });
                            triggerFeedback('toggle');
                            return;
                          }
                          const createdId = onAddMealSuggestion(scaledMeal, {
                            deductFromBudget: false,
                          });
                          updateMsgUiState(msg.id, (prev) => ({
                            ...prev,
                            addedMealId: createdId || '',
                            addedMealMode: 'meal',
                          }));
                          triggerFeedback('success');
                        }}
                        className={`pressable focus-ring min-h-[44px] px-3.5 py-2 rounded-[11px] text-[12.5px] font-medium inline-flex items-center justify-center gap-1.5 border cursor-pointer transition-colors ${
                          mealAdded && mealRecord?.mode === 'meal'
                            ? 'bg-[var(--cobalt-soft)] text-[var(--cobalt)] border-[var(--cobalt)]/25'
                            : 'bg-[var(--bg-subtle)] hover:bg-[var(--bg-well)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-line)]'
                        }`}
                      >
                        {mealAdded && mealRecord?.mode === 'meal' ? (
                          <Check className="w-3.5 h-3.5" strokeWidth={2.4} />
                        ) : (
                          <Plus className="w-3.5 h-3.5" strokeWidth={2.1} />
                        )}
                        <span>
                          {mealAdded && mealRecord?.mode === 'meal'
                            ? 'Öğüne eklendi'
                            : 'Öğüne ekle'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setPortionPickerMsgId((prev) => (prev === msg.id ? null : msg.id))
                        }
                        className="pressable focus-ring min-h-[44px] px-3.5 py-2 rounded-[11px] bg-[var(--bg-subtle)] hover:bg-[var(--bg-well)] border border-[var(--border-line)] text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                      >
                        Porsiyonu değiştir
                      </button>

                      {scaledMeal.costTry > 0 ? (
                        <button
                          type="button"
                          aria-pressed={mealAdded && mealRecord?.mode === 'budget'}
                          title={
                            mealAdded && mealRecord?.mode === 'budget'
                              ? 'İptal etmek için tekrar dokun'
                              : undefined
                          }
                          onClick={() => {
                            if (mealRecord?.mode === 'budget') {
                              if (mealRecord.mealId) onRemoveMeal?.(mealRecord.mealId);
                              updateMsgUiState(msg.id, (prev) => {
                                const next = { ...prev };
                                delete next.addedMealId;
                                delete next.addedMealMode;
                                return next;
                              });
                              triggerFeedback('toggle');
                              return;
                            }
                            if (mealRecord?.mealId) {
                              onRemoveMeal?.(mealRecord.mealId);
                            }
                            const createdId = onAddMealSuggestion(scaledMeal, {
                              deductFromBudget: true,
                            });
                            updateMsgUiState(msg.id, (prev) => ({
                              ...prev,
                              addedMealId: createdId || '',
                              addedMealMode: 'budget',
                            }));
                            triggerFeedback('success');
                          }}
                          className={`pressable focus-ring min-h-[44px] px-3.5 py-2 rounded-[11px] border text-[12.5px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                            mealAdded && mealRecord?.mode === 'budget'
                              ? 'bg-[var(--cobalt-soft)] text-[var(--cobalt)] border-[var(--cobalt)]/25'
                              : 'bg-[var(--bg-subtle)] hover:bg-[var(--bg-well)] border-[var(--border-line)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {mealAdded && mealRecord?.mode === 'budget' ? (
                            <Check className="w-3.5 h-3.5" strokeWidth={2.4} />
                          ) : null}
                          <span>
                            {mealAdded && mealRecord?.mode === 'budget'
                              ? 'Bütçeye işlendi'
                              : `Bütçeye işle (${formatTry(scaledMeal.costTry)})`}
                          </span>
                        </button>
                      ) : null}
                    </div>

                    {portionPickerMsgId === msg.id ? (
                      <div className="flex items-center gap-1.5 pt-0.5">
                        {PORTION_MULTIPLIERS.map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() =>
                              setPortionMultipliers((prev) => ({ ...prev, [msg.id]: m }))
                            }
                            className={`pressable focus-ring min-h-[44px] min-w-[44px] px-3 rounded-[11px] text-[12.5px] font-semibold tabular-nums cursor-pointer ${
                              mult === m
                                ? 'bg-[var(--accent)] text-white'
                                : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            {m}×
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {/* 3 Pantry-Aware Recipe Suggestions ("Elimdekilerle ne pişirsem?") */}
                {!isUser && msg.suggestions && msg.suggestions.length > 0 ? (
                  <div
                    data-testid="chat-pantry-suggestions"
                    className="mt-2 w-full max-w-[96%] flex flex-col gap-2"
                  >
                    {msg.suggestions.map((sug) => {
                      const pantryMatch = computePantryMatch(
                        sug.ingredients ?? [],
                        sug.missingIngredients,
                        pantryItems
                      );
                      const liveMissing =
                        pantryItems.length > 0
                          ? pantryMatch.missingIngredients
                          : sug.missingIngredients;
                      const matchCount =
                        sug.pantryMatchCount !== undefined && pantryItems.length === 0
                          ? sug.pantryMatchCount
                          : pantryMatch.matchCount;
                      const totalIngCount =
                        (sug.ingredients?.length ?? 0) > 0
                          ? sug.ingredients!.length
                          : sug.totalIngredientCount ?? 0;
                      const hasVerifiedSource = Boolean(
                        sug.verifiedFromWeb && sug.sourceUrl && isSafeHttpUrl(sug.sourceUrl)
                      );
                      const sourceDomainLabel =
                        sug.sourceDomain ||
                        (sug.sourceUrl
                          ? (() => {
                              try {
                                return new URL(sug.sourceUrl).hostname.replace(/^www\./, '');
                              } catch {
                                return 'Kaynak';
                              }
                            })()
                          : '');
                      const showUnverifiedNote =
                        sug.verifiedFromWeb === false || Boolean(sug.sourceNote);
                      const isSaved =
                        savedRecipeIdSet.has(`saved-${sug.id}`) ||
                        Boolean(msg.uiState?.savedRecipeIds?.[sug.id]);

                      const stepsOpen = Boolean(expandedRecipeIds[sug.id]);
                      const addedMealId = msg.uiState?.addedSuggestionMealIds?.[sug.id];
                      const mealDone = Boolean(addedMealId !== undefined);
                      const addedMissingIdsForSug = msg.uiState?.addedMissingItemIds?.[sug.id];
                      const missingDone = Boolean(addedMissingIdsForSug !== undefined);

                      const ingredientsList =
                        sug.ingredients && sug.ingredients.length > 0
                          ? sug.ingredients
                          : liveMissing;

                      return (
                        <div
                          key={sug.id}
                          data-testid="chat-recipe-suggestion-item"
                          className="ios-card p-4 flex flex-col gap-3"
                        >
                          <div className="flex flex-col gap-1.5 pb-2.5 border-b border-[var(--border-line)]/75">
                            <div className="flex items-start justify-between gap-3">
                              <h4 className="text-[19px] leading-[25px] font-bold tracking-[-0.015em] text-[var(--text-primary)]">
                                {sug.name}
                              </h4>
                              <span className="mt-0.5 shrink-0 rounded-[8px] bg-[var(--bg-subtle)] px-2 py-0.5 text-[12px] font-medium text-[var(--text-secondary)] tabular-nums">
                                {sug.prepMinutes} dk
                              </span>
                            </div>

                            {hasVerifiedSource ? (
                              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                <a
                                  href={sug.sourceUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  data-testid="suggestion-source-badge"
                                  className="focus-ring min-h-[44px] inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-well)] border border-[var(--separator)] px-3.5 text-[12px] font-semibold text-[var(--accent-text)] active:scale-[0.97] transition-transform duration-100"
                                >
                                  <ExternalLink className="w-3.5 h-3.5 shrink-0" strokeWidth={1.9} aria-hidden="true" />
                                  <span>{sourceDomainLabel}</span>
                                </a>
                              </div>
                            ) : showUnverifiedNote ? (
                              <p
                                data-testid="suggestion-unverified-note"
                                className="text-[12px] leading-[16px] text-[var(--text-tertiary)]"
                              >
                                {sug.sourceNote || WEB_RECIPE_UNVERIFIED_NOTE}
                              </p>
                            ) : null}

                            {sug.summary ? (
                              <p className="text-[13.5px] leading-[19px] text-[var(--text-secondary)]">
                                {sug.summary}
                              </p>
                            ) : null}
                            <p className="text-[12.5px] leading-[17px] text-[var(--text-secondary)] tabular-nums flex flex-wrap items-center gap-x-1.5 pt-0.5">
                              <span className="font-semibold text-[var(--color-calorie)]">
                                {formatInt(sug.calories)} kcal
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-[var(--color-protein)]">
                                {formatInt(sug.protein)} g protein
                              </span>
                              {totalIngCount > 0 ? (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span
                                    data-testid="suggestion-pantry-match"
                                    className="font-medium text-[var(--text-primary)]"
                                  >
                                    Dolapta {matchCount}/{totalIngCount}
                                  </span>
                                </>
                              ) : null}
                              <span aria-hidden="true">·</span>
                              <span
                                className="font-medium"
                                style={{
                                  color:
                                    liveMissing.length === 0
                                      ? 'var(--cobalt)'
                                      : 'var(--color-carb-text)',
                                }}
                              >
                                {liveMissing.length === 0
                                  ? '0 eksik'
                                  : `${liveMissing.length} eksik`}
                              </span>
                              {sug.estimatedCostTry > 0 ? (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>~{formatTry(sug.estimatedCostTry)}</span>
                                </>
                              ) : null}
                            </p>
                            {liveMissing.length > 0 && !stepsOpen ? (
                              <p className="text-[12px] leading-[16px] text-[var(--text-secondary)]/85">
                                Eksik: {liveMissing.join(', ')}
                              </p>
                            ) : null}
                          </div>

                          {/* Primary 44px+ Recipe Action Bar: Eksikleri ekle | Pişir | Öğüne ekle | Kaydet */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            {liveMissing.length > 0 && onAddMissingIngredients ? (
                              <button
                                type="button"
                                data-testid="suggestion-add-missing"
                                aria-pressed={missingDone}
                                title={missingDone ? 'İptal etmek için tekrar dokun' : undefined}
                                onClick={() => {
                                  if (missingDone) {
                                    if (addedMissingIdsForSug && addedMissingIdsForSug.length > 0) {
                                      onRemoveShoppingItems?.(addedMissingIdsForSug);
                                    }
                                    updateMsgUiState(msg.id, (prev) => {
                                      const nextMap = { ...(prev.addedMissingItemIds ?? {}) };
                                      delete nextMap[sug.id];
                                      return {
                                        ...prev,
                                        addedMissingItemIds: nextMap,
                                      };
                                    });
                                    triggerFeedback('toggle');
                                    return;
                                  }
                                  const createdIds = onAddMissingIngredients(
                                    liveMissing,
                                    sug.name
                                  );
                                  updateMsgUiState(msg.id, (prev) => ({
                                    ...prev,
                                    addedMissingItemIds: {
                                      ...(prev.addedMissingItemIds ?? {}),
                                      [sug.id]: Array.isArray(createdIds) ? createdIds : [],
                                    },
                                  }));
                                  triggerFeedback('success');
                                }}
                                className={`pressable focus-ring min-h-[44px] px-3 py-2 rounded-[11px] text-[12.5px] font-medium inline-flex items-center justify-center gap-1.5 border cursor-pointer transition-colors ${
                                  missingDone
                                    ? 'bg-[var(--cobalt-soft)] text-[var(--cobalt)] border-[var(--cobalt)]/25'
                                    : 'bg-[var(--bg-subtle)] hover:bg-[var(--bg-well)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-line)]'
                                }`}
                              >
                                {missingDone ? (
                                  <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={2.3} />
                                ) : (
                                  <ShoppingBasket className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                                )}
                                <span>
                                  {missingDone ? 'Listeye eklendi' : 'Eksikleri ekle'}
                                </span>
                              </button>
                            ) : null}

                            <button
                              type="button"
                              data-testid={`suggestion-cook-mode-${sug.id}`}
                              onClick={() => setCookingTarget({ messageId: msg.id, recipe: sug })}
                              className="pressable focus-ring min-h-[44px] px-3 py-2 rounded-[11px] bg-[var(--bg-subtle)] hover:bg-[var(--bg-well)] border border-[var(--border-line)] text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                            >
                              <Timer className="w-3.5 h-3.5 shrink-0 text-[var(--text-secondary)]" strokeWidth={2} />
                              <span>Pişir</span>
                            </button>

                            {onAddRecipeSuggestionMeal ? (
                              <button
                                type="button"
                                data-testid="suggestion-add-meal"
                                aria-pressed={mealDone}
                                title={mealDone ? 'İptal etmek için tekrar dokun' : undefined}
                                onClick={() => {
                                  if (mealDone) {
                                    if (addedMealId && addedMealId !== '__added__') {
                                      onRemoveMeal?.(addedMealId);
                                    }
                                    updateMsgUiState(msg.id, (prev) => {
                                      const nextMap = { ...(prev.addedSuggestionMealIds ?? {}) };
                                      delete nextMap[sug.id];
                                      return {
                                        ...prev,
                                        addedSuggestionMealIds: nextMap,
                                      };
                                    });
                                    triggerFeedback('toggle');
                                    return;
                                  }
                                  const createdMealId = onAddRecipeSuggestionMeal(sug);
                                  updateMsgUiState(msg.id, (prev) => ({
                                    ...prev,
                                    addedSuggestionMealIds: {
                                      ...(prev.addedSuggestionMealIds ?? {}),
                                      [sug.id]: createdMealId || '',
                                    },
                                  }));
                                  triggerFeedback('success');
                                }}
                                className={`pressable focus-ring min-h-[44px] px-3 py-2 rounded-[11px] text-[12.5px] font-medium inline-flex items-center justify-center gap-1.5 border cursor-pointer transition-colors ${
                                  mealDone
                                    ? 'bg-[var(--cobalt-soft)] text-[var(--cobalt)] border-[var(--cobalt)]/25'
                                    : 'bg-[var(--bg-subtle)] hover:bg-[var(--bg-well)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-line)]'
                                }`}
                              >
                                {mealDone ? (
                                  <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={2.3} />
                                ) : (
                                  <Plus className="w-3.5 h-3.5 shrink-0 text-[var(--text-secondary)]" strokeWidth={2.1} />
                                )}
                                <span>{mealDone ? 'Öğüne eklendi' : 'Öğüne ekle'}</span>
                              </button>
                            ) : null}

                            {onToggleSaveRecipe ? (
                              <button
                                type="button"
                                data-testid="suggestion-save-recipe"
                                aria-pressed={isSaved}
                                onClick={() => {
                                  const savedNow = onToggleSaveRecipe(sug);
                                  updateMsgUiState(msg.id, (prev) => {
                                    const nextSaved = { ...(prev.savedRecipeIds ?? {}) };
                                    if (savedNow === false) {
                                      delete nextSaved[sug.id];
                                    } else {
                                      nextSaved[sug.id] = `saved-${sug.id}`;
                                    }
                                    return {
                                      ...prev,
                                      savedRecipeIds: nextSaved,
                                    };
                                  });
                                  triggerFeedback('toggle');
                                }}
                                className={`pressable focus-ring min-h-[44px] px-3 py-2 rounded-[11px] text-[12.5px] font-medium inline-flex items-center justify-center gap-1.5 border cursor-pointer transition-colors ${
                                  isSaved
                                    ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] border-[var(--accent)]/30'
                                    : 'bg-[var(--bg-subtle)] hover:bg-[var(--bg-well)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-line)]'
                                }`}
                              >
                                <Bookmark
                                  className={`w-3.5 h-3.5 shrink-0 ${isSaved ? 'fill-current' : ''}`}
                                  strokeWidth={2}
                                  aria-hidden="true"
                                />
                                <span>{isSaved ? 'Kaydedildi' : 'Kaydet'}</span>
                              </button>
                            ) : null}

                            <button
                              type="button"
                              data-testid="suggestion-explain-recipe"
                              disabled={sending}
                              onClick={() => {
                                setExpandedRecipeIds((prev) => ({
                                  ...prev,
                                  [sug.id]: true,
                                }));
                                void sendMessage(
                                  `${sug.name} tarifini püf noktalarıyla açıkla`,
                                  { recipeToExplain: sug }
                                );
                              }}
                              className={`pressable focus-ring min-h-[44px] px-3 py-2 rounded-[11px] border text-[12.5px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-55 ${
                                explainingRecipeId === sug.id
                                  ? 'bg-[var(--accent-soft)] border-[var(--accent)]/30 text-[var(--accent-text)]'
                                  : 'bg-transparent hover:bg-[var(--bg-subtle)] border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              <ChefHat
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  explainingRecipeId === sug.id
                                    ? 'text-[var(--accent)]'
                                    : 'text-[var(--text-secondary)]'
                                }`}
                                strokeWidth={2}
                              />
                              <span>
                                {explainingRecipeId === sug.id
                                  ? 'Anlatılıyor…'
                                  : 'Tarifi açıkla'}
                              </span>
                            </button>
                          </div>

                          {/* Expanded Full Recipe Detail: Macros, Ingredients, Numbered Steps */}
                          {stepsOpen ? (
                            <div
                              data-testid={`suggestion-detail-${sug.id}`}
                              className="pt-3 border-t border-[var(--border-line)] flex flex-col gap-3.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text-secondary)]">
                                  <BookOpen className="w-3.5 h-3.5" strokeWidth={2} />
                                  <span>Tarif kartı detayı</span>
                                </span>
                                <button
                                  type="button"
                                  data-testid="suggestion-collapse-steps"
                                  onClick={() =>
                                    setExpandedRecipeIds((prev) => ({
                                      ...prev,
                                      [sug.id]: false,
                                    }))
                                  }
                                  className="focus-ring min-h-[44px] px-2 -mr-2 rounded-[10px] inline-flex items-center gap-1 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                                >
                                  <span>Gizle</span>
                                  <ChevronUp className="w-3.5 h-3.5" strokeWidth={2} />
                                </button>
                              </div>

                              {/* Macro Breakdown */}
                              <div className="grid grid-cols-4 gap-1.5 text-center tabular-nums">
                                <div className="rounded-[10px] bg-[var(--bg-well)] px-2 py-1.5">
                                  <div className="text-[12px] text-[var(--text-secondary)]">Kalori</div>
                                  <div className="text-[12.5px] font-bold text-[var(--color-calorie)]">
                                    {formatInt(sug.calories)} kcal
                                  </div>
                                </div>
                                <div className="rounded-[10px] bg-[var(--bg-well)] px-2 py-1.5">
                                  <div className="text-[12px] text-[var(--text-secondary)]">Protein</div>
                                  <div className="text-[12.5px] font-bold text-[var(--color-protein)]">
                                    {formatInt(sug.protein)} g
                                  </div>
                                </div>
                                <div className="rounded-[10px] bg-[var(--bg-well)] px-2 py-1.5">
                                  <div className="text-[12px] text-[var(--text-secondary)]">Karb</div>
                                  <div className="text-[12.5px] font-bold text-[var(--color-carb-text)]">
                                    {formatInt(sug.carbs)} g
                                  </div>
                                </div>
                                <div className="rounded-[10px] bg-[var(--bg-well)] px-2 py-1.5">
                                  <div className="text-[12px] text-[var(--text-secondary)]">Yağ</div>
                                  <div className="text-[12.5px] font-bold text-[var(--color-fat-text)]">
                                    {formatInt(sug.fat)} g
                                  </div>
                                </div>
                              </div>

                              {/* Ingredients List */}
                              {ingredientsList.length > 0 ? (
                                <div className="flex flex-col gap-1.5">
                                  <div className="flex items-center justify-between text-[12.5px] font-semibold text-[var(--text-primary)]">
                                    <span>Malzemeler</span>
                                    <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                                      {liveMissing.length === 0
                                        ? 'Tümü dolapta hazır'
                                        : `${liveMissing.length} eksik`}
                                    </span>
                                  </div>
                                  <ul className="flex flex-col gap-1.5">
                                    {ingredientsList.map((ing, i) => {
                                      const isMissing =
                                        pantryItems.length > 0
                                          ? filterMissingFromPantry([ing], pantryItems).length > 0
                                          : liveMissing.some(
                                              (m) =>
                                                m.toLocaleLowerCase('tr-TR') ===
                                                ing.toLocaleLowerCase('tr-TR')
                                            );
                                      return (
                                        <li
                                          key={`${ing}-${i}`}
                                          className="flex items-center justify-between gap-2 text-[13px] leading-[18px]"
                                        >
                                          <span className="inline-flex items-center gap-2 min-w-0 text-[var(--text-primary)]">
                                            <span
                                              className="w-4 h-4 rounded-full flex items-center justify-center shrink-0"
                                              style={{
                                                backgroundColor: isMissing
                                                  ? 'var(--color-carb-soft)'
                                                  : 'var(--cobalt-soft)',
                                                color: isMissing
                                                  ? 'var(--color-carb-text)'
                                                  : 'var(--cobalt)',
                                              }}
                                              aria-hidden="true"
                                            >
                                              {isMissing ? (
                                                <span className="w-1.5 h-1.5 rounded-full bg-current" />
                                              ) : (
                                                <Check className="w-2.5 h-2.5" strokeWidth={2.8} />
                                              )}
                                            </span>
                                            <span className="truncate">{ing}</span>
                                          </span>
                                          {isMissing ? (
                                            <span className="text-[12px] font-medium text-[var(--color-carb-text)] shrink-0">
                                              Eksik
                                            </span>
                                          ) : null}
                                        </li>
                                      );
                                    })}
                                  </ul>
                                </div>
                              ) : null}

                              {/* Preparation Steps */}
                              {sug.steps.length > 0 ? (
                                <div className="flex flex-col gap-2">
                                  <span className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                                    Hazırlanışı ({sug.steps.length} adım)
                                  </span>
                                  <ol className="flex flex-col gap-2">
                                    {sug.steps.map((step, i) => (
                                      <li
                                        key={i}
                                        className="flex items-start gap-2.5 text-[13px] leading-[19px] text-[var(--text-secondary)]"
                                      >
                                        <span className="w-5 h-5 rounded-full bg-[var(--bg-subtle)] text-[var(--text-primary)] text-[12px] font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                                          {i + 1}
                                        </span>
                                        <span className="text-[var(--text-primary)]/90">{step}</span>
                                      </li>
                                    ))}
                                  </ol>
                                </div>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : null}

                {/* Weekly Shopping Plan Preview ("Bu hafta ne alayım?") */}
                {!isUser &&
                msg.shoppingSuggestions &&
                msg.shoppingSuggestions.length > 0 ? (
                  <div
                    data-testid="chat-shopping-suggestions"
                    className="mt-2 w-full max-w-[94%] ios-card p-4 flex flex-col gap-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                        Haftalık alışveriş önerisi ({msg.shoppingSuggestions.length} ürün)
                      </span>
                      <span className="text-[12.5px] font-semibold text-[var(--text-secondary)] tabular-nums">
                        ~
                        {formatTry(
                          msg.shoppingSuggestions.reduce(
                            (s, i) => s + (i.estimatedPriceTry || 0),
                            0
                          )
                        )}
                      </span>
                    </div>
                    <ul className="flex flex-col gap-1 text-[13px] text-[var(--text-secondary)]">
                      {msg.shoppingSuggestions.map((it, idx) => (
                        <li
                          key={`${it.name}-${idx}`}
                          className="flex items-center justify-between gap-2"
                        >
                          <span className="truncate text-[var(--text-primary)]">
                            {it.name}
                            {it.amount ? (
                              <span className="text-[var(--text-secondary)]">
                                {' '}
                                · {it.amount}
                              </span>
                            ) : null}
                          </span>
                          {it.estimatedPriceTry > 0 ? (
                            <span className="shrink-0 tabular-nums">
                              ~{formatTry(it.estimatedPriceTry)}
                            </span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                    {onAddShoppingSuggestions ? (
                      <div className="pt-0.5">
                        {(() => {
                          const addedIds = msg.uiState?.transferredShopItemIds;
                          const isTransferred = addedIds !== undefined;
                          return (
                            <button
                              type="button"
                              data-testid="chat-transfer-shopping-list"
                              aria-pressed={isTransferred}
                              title={isTransferred ? 'İptal etmek için tekrar dokun' : undefined}
                              onClick={() => {
                                if (isTransferred) {
                                  if (addedIds.length > 0) {
                                    onRemoveShoppingItems?.(addedIds);
                                  }
                                  updateMsgUiState(msg.id, (prev) => {
                                    const next = { ...prev };
                                    delete next.transferredShopItemIds;
                                    return next;
                                  });
                                  triggerFeedback('toggle');
                                  return;
                                }
                                const createdIds = onAddShoppingSuggestions(
                                  msg.shoppingSuggestions!
                                );
                                updateMsgUiState(msg.id, (prev) => ({
                                  ...prev,
                                  transferredShopItemIds: Array.isArray(createdIds)
                                    ? createdIds
                                    : [],
                                }));
                                triggerFeedback('success');
                              }}
                              className={`pressable focus-ring min-h-[44px] px-3.5 rounded-[11px] text-[12.5px] font-medium inline-flex items-center gap-1.5 border cursor-pointer transition-colors ${
                                isTransferred
                                  ? 'bg-[var(--cobalt-soft)] text-[var(--cobalt)] border-[var(--cobalt)]/25'
                                  : 'bg-[var(--bg-subtle)] hover:bg-[var(--bg-well)] text-[var(--text-primary)] border-[var(--border-line)]'
                              }`}
                            >
                              {isTransferred ? (
                                <Check className="w-3.5 h-3.5" strokeWidth={2.4} />
                              ) : (
                                <ShoppingBasket className="w-3.5 h-3.5" strokeWidth={2} />
                              )}
                              <span>
                                {isTransferred ? 'Listeye aktarıldı' : 'Listeye aktar'}
                              </span>
                            </button>
                          );
                        })()}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {/* Structured Preview Action Card (Section F & H: Meal, Shopping List, or Target Change) */}
                {!isUser && msg.action && activeThread ? (
                  <div
                    data-testid="chat-action-preview"
                    className="mt-2 w-full max-w-[92%] ios-card p-4 flex flex-col gap-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[14px] leading-[19px] font-semibold text-[var(--text-primary)]">
                          {msg.action.label}
                        </p>
                        {msg.action.kind === 'add_meal' && msg.action.meal ? (
                          <p className="mt-0.5 text-[12.5px] leading-[17px] text-[var(--text-secondary)] tabular-nums">
                            {formatInt(msg.action.meal.calories)} kcal ·{' '}
                            {formatInt(msg.action.meal.protein)} g P ·{' '}
                            {formatInt(msg.action.meal.carbs)} g K ·{' '}
                            {formatInt(msg.action.meal.fat)} g Y
                            {msg.action.meal.costTry > 0
                              ? ` · ${formatTry(msg.action.meal.costTry)}`
                              : ''}
                          </p>
                        ) : msg.action.kind === 'add_shopping_items' &&
                          msg.action.shoppingItems ? (
                          <p className="mt-0.5 text-[12.5px] leading-[17px] text-[var(--text-secondary)]">
                            {msg.action.shoppingItems
                              .map((s) => `${s.name} (${s.amount})`)
                              .join(', ')}
                          </p>
                        ) : (
                          <p className="mt-0.5 text-[12.5px] leading-[17px] text-[var(--text-secondary)]">
                            {msg.action.reason}
                          </p>
                        )}
                      </div>
                    </div>

                    {msg.action.warning ? (
                      <p className="text-[12px] leading-[17px] text-[var(--text-secondary)] bg-[var(--bg-subtle)] px-2.5 py-1.5 rounded-[9px]">
                        {msg.action.warning}
                      </p>
                    ) : null}

                    {msg.action.status === 'applied' ? (
                      <p
                        data-testid="chat-action-applied"
                        className="text-[12.5px] font-semibold text-[var(--text-secondary)] inline-flex items-center gap-1"
                      >
                        <Check className="w-3.5 h-3.5" strokeWidth={2.4} />
                        <span>Uygulandı</span>
                      </p>
                    ) : msg.action.status === 'dismissed' ? (
                      <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                        İptal edildi
                      </p>
                    ) : (
                      <div className="flex items-center gap-2 pt-0.5">
                        {!msg.action.blocked ? (
                          <button
                            type="button"
                            data-testid="chat-action-confirm"
                            onClick={() =>
                              onApplyAction(activeThread.id, msg.id, msg.action!)
                            }
                            className="pressable focus-ring min-h-[44px] px-4 rounded-[11px] bg-[var(--accent)] text-white text-[13px] font-semibold cursor-pointer"
                          >
                            {msg.action.kind === 'add_meal' ||
                            msg.action.kind === 'add_shopping_items'
                              ? 'Ekle'
                              : 'Onayla'}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          data-testid="chat-action-cancel"
                          onClick={() => onDismissAction(activeThread.id, msg.id)}
                          className="pressable focus-ring min-h-[44px] px-3.5 rounded-[11px] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-[13px] font-semibold cursor-pointer"
                        >
                          İptal
                        </button>
                      </div>
                    )}
                  </div>
                ) : null}

                {!isUser &&
                msg.searchSuggestions &&
                msg.searchSuggestions.length > 0 ? (
                  <div
                    data-testid="chat-search-suggestions"
                    className="mt-1.5 w-full max-w-[96%] flex flex-col gap-1.5 pt-1"
                  >
                    <span className="px-0.5 text-[12px] font-medium text-[var(--text-tertiary)]">
                      Google Arama önerileri
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {msg.searchSuggestions
                        .filter((item) => isSafeHttpUrl(item.url))
                        .map((item) => (
                          <a
                            key={`${msg.id}-sq-${item.query}`}
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="focus-ring min-h-[44px] px-3 rounded-[10px] bg-[var(--bg-card)] border border-[var(--border-line)] text-[12.5px] font-medium text-[var(--accent-text)] inline-flex items-center gap-1.5 hover:border-[var(--accent)]/40"
                          >
                            <Globe className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
                            <span>{item.query}</span>
                          </a>
                        ))}
                    </div>
                  </div>
                ) : null}

                {!isUser &&
                !sending &&
                msg.id === latestChefMsgId &&
                msg.quickChips &&
                msg.quickChips.length > 0 ? (
                  <div
                    data-testid="chat-quick-chips"
                    className="flex items-center gap-2 overflow-x-auto no-scrollbar max-w-full pt-2 -mx-0.5 px-0.5"
                  >
                    {msg.quickChips.map((chip) => (
                      <button
                        key={`${msg.id}-chip-${chip}`}
                        type="button"
                        disabled={sending}
                        onClick={() => void sendMessage(chip)}
                        className="pressable focus-ring min-h-[44px] px-3.5 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-line)] text-[13px] font-medium text-[var(--text-primary)] whitespace-nowrap shrink-0 cursor-pointer hover:border-[var(--accent)]/45 hover:text-[var(--accent-text)] disabled:opacity-50"
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                ) : null}
              </motion.div>
            );
          })
        )}

        {/* Live Streaming Response / Typing indicator */}
        <AnimatePresence>
          {sending && streamingDraftText ? (
            <motion.div
              key="streaming-bubble"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="flex flex-col items-start"
            >
              <div className="max-w-[90%] rounded-[20px] rounded-bl-[6px] px-4 py-3.5 ios-card text-[var(--text-primary)]">
                <FormattedChefText text={streamingDraftText} />
                {formatAiModelLabel(streamingMeta?.usedModel) ? (
                  <div className="mt-2 flex justify-end">
                    <span
                      data-testid="chat-model-badge"
                      className="inline-flex items-center rounded-full bg-[var(--bg-subtle)]/80 px-2.5 py-0.5 text-[12px] leading-[14px] font-medium tracking-[0.01em] text-[var(--text-secondary)] select-none"
                    >
                      {formatAiModelLabel(streamingMeta?.usedModel)}
                    </span>
                  </div>
                ) : null}
              </div>
            </motion.div>
          ) : sending ? (
            <motion.div
              key="typing-indicator"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="flex items-center gap-2 text-[13px] text-[var(--text-secondary)] px-1"
            >
              <span className="inline-flex gap-1" aria-hidden="true">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] opacity-90" />
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] opacity-60" />
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] opacity-35" />
              </span>
              <span>Şef hazırlıyor…</span>
            </motion.div>
          ) : null}
        </AnimatePresence>

        <div ref={messagesEndRef} />
      </div>

      {/* Shrink-0 Composer Bar (Direct flex child — zero portal, zero keyboard double-jump) */}
      <div
        className={`shrink-0 pt-2 bg-[var(--bg-canvas)] ${
          dockHidden
            ? 'pb-[calc(10px+env(safe-area-inset-bottom,0px))] lg:pb-4'
            : 'pb-[calc(92px+env(safe-area-inset-bottom,0px))] lg:pb-4'
        }`}
      >
        <form
          onSubmit={handleFormSubmit}
          className="flex items-end gap-2"
        >
          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            aria-hidden="true"
            onChange={(e) => {
              const file = e.target.files?.[0] ?? null;
              e.target.value = '';
              void handlePhotoSelected(file);
            }}
          />
          <div className="flex-1 min-w-0 glass-pill-input rounded-[26px] pl-0.5 pr-0.5 py-1 flex items-center gap-0">
            <button
              type="button"
              data-testid="chat-camera-btn"
              disabled={sending}
              onClick={() => photoInputRef.current?.click()}
              aria-label="Fotoğraf gönder"
              className="pressable focus-ring min-w-[44px] h-[44px] rounded-full flex items-center justify-center shrink-0 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-45"
            >
              <Camera className="w-[19px] h-[19px]" strokeWidth={2} aria-hidden="true" />
            </button>

            <button
              type="button"
              data-testid="chat-web-search-toggle"
              aria-pressed={webSearchMode}
              disabled={sending}
              onClick={() => {
                setWebSearchMode((prev) => !prev);
                textareaRef.current?.focus();
              }}
              aria-label="Webden tarif ara"
              title={webSearchMode ? 'Web tarif araması açık' : 'Webden tarif ara'}
              className={`pressable focus-ring min-w-[44px] h-[44px] -ml-1 rounded-full flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-45 transition-colors ${
                webSearchMode
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Globe className="w-[19px] h-[19px]" strokeWidth={2} aria-hidden="true" />
            </button>

            <textarea
              ref={textareaRef}
              data-testid="chat-input"
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              onFocus={() => onInputFocusChange(true)}
              onBlur={() => {
                window.setTimeout(() => onInputFocusChange(false), 120);
              }}
              placeholder={
                webSearchMode ? 'Tarif veya URL…' : 'Şefe sor…'
              }
              aria-label={webSearchMode ? 'Webde tarif ara' : 'Şefe mesaj yaz'}
              className="flex-1 min-w-0 py-2.5 pl-0.5 bg-transparent text-[16px] leading-[22px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/85 resize-none focus:outline-none overflow-hidden whitespace-nowrap text-ellipsis"
            />

            {speechSupported ? (
              <button
                type="button"
                data-testid="chat-mic-btn"
                onClick={handleToggleVoice}
                aria-label={isListening ? 'Dinlemeyi durdur' : 'Sesle yaz'}
                className={`pressable focus-ring min-w-[44px] h-[44px] rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                  isListening
                    ? 'bg-[var(--accent)] text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {isListening ? (
                  <MicOff className="w-[19px] h-[19px]" strokeWidth={2} aria-hidden="true" />
                ) : (
                  <Mic className="w-[19px] h-[19px]" strokeWidth={2} aria-hidden="true" />
                )}
              </button>
            ) : null}
          </div>

          {sending ? (
            <button
              type="button"
              data-testid="chat-stop-btn"
              onClick={handleStopGeneration}
              aria-label="Yanıtı durdur"
              className="pressable focus-ring w-[48px] h-[48px] rounded-full bg-[var(--color-error)] text-white flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Square className="w-4 h-4 fill-current" strokeWidth={2} aria-hidden="true" />
            </button>
          ) : (
            <button
              type="submit"
              data-testid="chat-send-btn"
              disabled={!input.trim()}
              aria-label="Gönder"
              className="btn-primary-ios focus-ring w-[48px] h-[48px] rounded-full flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Send className="w-5 h-5" strokeWidth={2} aria-hidden="true" />
            </button>
          )}
        </form>
      </div>

      {/* Chat History Sheet (Grouped by Day) */}
      <BottomSheet
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        title="Sohbet geçmişi"
      >
        <div className="flex flex-col gap-4 pb-2">
          <button
            type="button"
            onClick={() => {
              onCreateNewThread();
              setHistoryOpen(false);
            }}
            className="pressable focus-ring min-h-[46px] px-4 rounded-[14px] bg-[var(--bg-subtle)] text-[14px] font-semibold text-[var(--text-primary)] flex items-center justify-center gap-2 cursor-pointer"
          >
            <SquarePen className="w-4 h-4" strokeWidth={2} />
            <span>Yeni sohbet başlat</span>
          </button>

          {groupedThreads.length === 0 ? (
            <p className="py-6 text-center text-[14px] text-[var(--text-secondary)]">
              Henüz kayıtlı sohbet yok.
            </p>
          ) : (
            groupedThreads.map(([dayLabel, dayThreads]) => (
              <div key={dayLabel} className="flex flex-col gap-1.5">
                <span className="px-1 text-[12px] font-semibold text-[var(--text-secondary)]">
                  {dayLabel}
                </span>
                {dayThreads.map((thread) => {
                  const isActive = thread.id === activeThread?.id;
                  return (
                    <div
                      key={thread.id}
                      className={`flex items-center gap-2 rounded-[14px] pl-3.5 pr-1.5 py-1.5 ${
                        isActive ? 'bg-[var(--bg-subtle)]' : 'hover:bg-[var(--bg-subtle)]/60'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectThread(thread.id);
                          setHistoryOpen(false);
                        }}
                        className="flex-1 min-w-0 min-h-[44px] text-left flex flex-col justify-center cursor-pointer"
                      >
                        <span className="text-[14px] font-semibold text-[var(--text-primary)] truncate">
                          {thread.title}
                        </span>
                        <span className="text-[12px] text-[var(--text-secondary)]">
                          {thread.messages.length} mesaj
                        </span>
                      </button>

                      <button
                        type="button"
                        aria-label="Sohbeti sil"
                        onClick={() => onDeleteThread(thread.id)}
                        className="pressable focus-ring min-h-[44px] min-w-[44px] rounded-[11px] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--color-error)] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" strokeWidth={1.9} />
                      </button>
                    </div>
                  );
                })}
              </div>
            ))
          )}

          <button
            type="button"
            onClick={() => setHistoryOpen(false)}
            className="pressable focus-ring min-h-[44px] rounded-[12px] text-[13px] font-medium text-[var(--text-secondary)] flex items-center justify-center gap-1 cursor-pointer"
          >
            <X className="w-4 h-4" />
            <span>Kapat</span>
          </button>
        </div>
      </BottomSheet>

      {/* Hands-Free Kitchen Cooking Mode & Timer */}
      <CookingModeSheet
        recipe={cookingTarget?.recipe ?? null}
        onClose={() => setCookingTarget(null)}
        onCompleteMeal={(sug) => {
          if (!onAddRecipeSuggestionMeal || !cookingTarget) return;
          const targetMsg = messages.find((m) => m.id === cookingTarget.messageId);
          if (targetMsg?.uiState?.addedSuggestionMealIds?.[sug.id] !== undefined) return;
          const mealId = onAddRecipeSuggestionMeal(sug);
          updateMsgUiState(cookingTarget.messageId, (prev) => ({
            ...prev,
            addedSuggestionMealIds: {
              ...(prev.addedSuggestionMealIds ?? {}),
              [sug.id]: typeof mealId === 'string' && mealId ? mealId : '__added__',
            },
          }));
        }}
      />
    </div>
  );
}
