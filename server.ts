import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { getApps as getAdminApps, initializeApp as initializeAdminApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import {
  isValidBarcode,
  mapOpenFoodFactsProduct,
  normalizeBarcode,
} from './src/utils/barcode.ts';
import { sanitizeChefResponse } from './src/utils/chef.ts';
import { sanitizeStructuredChatResponse } from './src/utils/chatActions.ts';
import {
  estimateIngredientPriceTry,
  parseLocalPantryText,
  sanitizePantryCategory,
} from './src/utils/pantry.ts';
import { sanitizeAiCoachReview } from './src/utils/coachReview.ts';
import { parseTextWithTurkishFoods } from './src/utils/localFoodFallback.ts';
import {
  isGroqNonChatModel,
  rankGroqChatModels,
  supportsGroqReasoningEffort,
} from './src/utils/groqRanking.ts';
import { extractJsonStringFieldProgress } from './src/utils/streamingJson.ts';
import {
  WEB_RECIPE_CACHE_TTL_MS,
  WEB_RECIPE_UNVERIFIED_NOTE,
  buildSearchSuggestionLinks,
  buildWebRecipeCacheKey,
  extractExplicitRecipeUrl,
  extractSearchQueriesFromSteps,
  extractVerifiedCitationsFromSteps,
  isSafeHttpUrl,
  sanitizeWebRecipes,
} from './src/utils/webRecipes.ts';
import type { ChatRecipeSuggestion, PantryItem } from './src/types/app.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const OWNER_EMAIL = process.env.OWNER_EMAIL?.trim().toLowerCase() || 'erncobn@gmail.com';

interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

const firebaseConfig: FirebaseAppletConfig = (() => {
  try {
    const raw = fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8');
    return JSON.parse(raw) as FirebaseAppletConfig;
  } catch {
    return {};
  }
})();

const FIREBASE_PROJECT_ID = firebaseConfig.projectId || process.env.FIREBASE_PROJECT_ID || '';
const FIRESTORE_DB_ID = firebaseConfig.firestoreDatabaseId || '(default)';

const adminApp =
  getAdminApps().length > 0
    ? getAdminApps()[0]
    : initializeAdminApp(FIREBASE_PROJECT_ID ? { projectId: FIREBASE_PROJECT_ID } : undefined);
const adminAuth = getAdminAuth(adminApp);

const ENV_ALLOWED_EMAILS = new Set(
  (process.env.AI_ALLOWED_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
);

interface AllowlistCacheEntry {
  allowed: boolean;
  expiresAt: number;
}

const allowlistCache = new Map<string, AllowlistCacheEntry>();

function hashEmailForAllowlist(email: string): string {
  return crypto.createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
}

export interface VerifiedAiCaller {
  uid: string;
  email: string;
  role: 'owner' | 'allowed';
}

type AiCallerCheckResult =
  | ({ ok: true } & VerifiedAiCaller)
  | { ok: false; status: 401 | 403 | 503; code: string; error: string };

async function checkEmailInFirestoreAllowlist(
  email: string,
  idToken: string
): Promise<'allowed' | 'denied' | 'error'> {
  if (!FIREBASE_PROJECT_ID) return 'error';
  const normalized = email.trim().toLowerCase();
  const cached = allowlistCache.get(normalized);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.allowed ? 'allowed' : 'denied';
  }

  const emailHash = hashEmailForAllowlist(normalized);
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    FIREBASE_PROJECT_ID
  )}/databases/${encodeURIComponent(FIRESTORE_DB_ID)}/documents/ai_allowlist/${emailHash}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const resp = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    if (resp.ok) {
      const payload = (await resp.json()) as {
        fields?: { email?: { stringValue?: string } };
      };
      const storedEmail = payload.fields?.email?.stringValue?.trim().toLowerCase();
      const matched = storedEmail === normalized;
      allowlistCache.set(normalized, {
        allowed: matched,
        expiresAt: Date.now() + (matched ? 15_000 : 5_000),
      });
      return matched ? 'allowed' : 'denied';
    }

    if (resp.status === 403 || resp.status === 404) {
      allowlistCache.set(normalized, {
        allowed: false,
        expiresAt: Date.now() + 5_000,
      });
      return 'denied';
    }

    return 'error';
  } catch {
    return 'error';
  } finally {
    clearTimeout(timer);
  }
}

async function verifyAiCaller(req: Request): Promise<AiCallerCheckResult> {
  const authHeader =
    typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const idToken = match?.[1]?.trim() || '';

  if (!idToken) {
    return {
      ok: false,
      status: 401,
      code: 'AUTH_REQUIRED',
      error: 'AI özelliklerini kullanmak için Google hesabınla giriş yapmalısın.',
    };
  }

  let decoded: Awaited<ReturnType<typeof adminAuth.verifyIdToken>>;
  try {
    decoded = await adminAuth.verifyIdToken(idToken);
  } catch {
    return {
      ok: false,
      status: 401,
      code: 'AUTH_INVALID',
      error: 'Oturumun doğrulanamadı veya süresi doldu. Lütfen tekrar giriş yap.',
    };
  }

  const rawEmail = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
  if (!rawEmail || decoded.email_verified !== true) {
    return {
      ok: false,
      status: 403,
      code: 'EMAIL_UNVERIFIED',
      error: 'AI kullanımı için doğrulanmış bir Google e-posta adresi gerekiyor.',
    };
  }

  if (rawEmail === OWNER_EMAIL) {
    return { ok: true, uid: decoded.uid, email: rawEmail, role: 'owner' };
  }

  if (ENV_ALLOWED_EMAILS.has(rawEmail)) {
    return { ok: true, uid: decoded.uid, email: rawEmail, role: 'allowed' };
  }

  const allowStatus = await checkEmailInFirestoreAllowlist(rawEmail, idToken);
  if (allowStatus === 'allowed') {
    return { ok: true, uid: decoded.uid, email: rawEmail, role: 'allowed' };
  }

  if (allowStatus === 'error') {
    return {
      ok: false,
      status: 503,
      code: 'ACCESS_CHECK_FAILED',
      error: 'AI erişim izni şu an doğrulanamadı. Lütfen biraz sonra tekrar dene.',
    };
  }

  return {
    ok: false,
    status: 403,
    code: 'ACCESS_DENIED',
    error:
      'Bu hesabın AI kullanım izni yok. Yalnızca uygulama sahibi ve izin verilen kullanıcılar AI kullanabilir.',
  };
}

async function requireAiAccess(req: Request, res: Response, next: NextFunction) {
  const check = await verifyAiCaller(req);
  if (!check.ok) {
    res.status(check.status).json({
      error: check.error,
      code: check.code,
    });
    return;
  }
  res.locals.aiCaller = {
    uid: check.uid,
    email: check.email,
    role: check.role,
  } satisfies VerifiedAiCaller;
  next();
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

function createRateLimiter(opts: {
  windowMs: number;
  maxRequests: number;
  keyFn: (req: Request, res: Response) => string;
  onLimit: (res: Response, retryAfterSec: number) => void;
}) {
  const buckets = new Map<string, RateLimitBucket>();
  let lastPruneAt = Date.now();

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    if (now - lastPruneAt > opts.windowMs || buckets.size > 5_000) {
      lastPruneAt = now;
      for (const [key, entry] of buckets.entries()) {
        if (entry.resetAt <= now) {
          buckets.delete(key);
        }
      }
    }

    const key = opts.keyFn(req, res);
    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + opts.windowMs });
      next();
      return;
    }

    if (existing.count >= opts.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      opts.onLimit(res, retryAfterSec);
      return;
    }

    existing.count += 1;
    next();
  };
}

const aiRateLimit = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 25,
  keyFn: (req, res) => {
    const caller = res.locals.aiCaller as VerifiedAiCaller | undefined;
    return caller?.uid ? `uid:${caller.uid}` : `ip:${req.ip || req.socket.remoteAddress || 'unknown'}`;
  },
  onLimit: (res, retryAfterSec) => {
    res.status(429).json({
      code: 'RATE_LIMITED',
      error: `Çok fazla AI isteği gönderdin. Lütfen ${retryAfterSec} sn bekleyip tekrar dene.`,
    });
  },
});

const barcodeRateLimit = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 30,
  keyFn: (req) => `ip:${req.ip || req.socket.remoteAddress || 'unknown'}`,
  onLimit: (res, retryAfterSec) => {
    res.status(429).json({
      found: false,
      code: 'RATE_LIMITED',
      error: `Çok fazla barkod sorgusu yapıldı. Lütfen ${retryAfterSec} sn bekleyip tekrar dene.`,
    });
  },
});

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getGroqConfig(): { apiKey: string; model: string } | null {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) return null;
  const model = process.env.GROQ_MODEL?.trim() || 'llama-3.3-70b-versatile';
  return { apiKey, model };
}

class AiNotConfiguredError extends Error {
  readonly status = 503;
  readonly code = 'API_NOT_CONFIGURED';

  constructor(message: string) {
    super(message);
    this.name = 'AiNotConfiguredError';
  }
}

class AiQuotaExhaustedError extends Error {
  readonly status = 429;
  readonly retryHint?: string;

  constructor(message: string, retryHint?: string) {
    super(message);
    this.name = 'AiQuotaExhaustedError';
    this.retryHint = retryHint;
  }
}

function extractRetryHintTr(err: unknown): string | undefined {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const hmMatch = msg.match(/Please retry in\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/i);
  if (hmMatch) {
    const h = Number(hmMatch[1] || 0);
    const m = Number(hmMatch[2] || 0);
    if (h > 0) return `Yaklaşık ${h} sa ${m} dk sonra sıfırlanır.`;
    if (m > 0) return `Yaklaşık ${m} dk sonra tekrar deneyebilirsin.`;
    return 'Birkaç saniye sonra tekrar deneyebilirsin.';
  }
  return undefined;
}

function isDailyQuotaExhaustedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const lower = msg.toLowerCase();
  return (
    lower.includes('perday') ||
    lower.includes('daily') ||
    /please retry in\s+(?:\d+h|\d+m)/i.test(msg)
  );
}

function isQuotaError(err: unknown): boolean {
  if (err instanceof AiQuotaExhaustedError) return true;
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const lower = msg.toLowerCase();
  return (
    msg.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit') ||
    lower.includes('quota')
  );
}

function isTimeoutError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const lower = msg.toLowerCase();
  return (
    err instanceof Error &&
    (err.name === 'TimeoutError' ||
      err.name === 'AbortError' ||
      lower.includes('timed out') ||
      lower.includes('timeout') ||
      lower.includes('aborted'))
  );
}

function isModelUnavailableOrBusyError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const lower = msg.toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('500') ||
    msg.includes('404') ||
    msg.includes('408') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('no longer available') ||
    isTimeoutError(err)
  );
}

function sendAiRouteError(res: Response, err: unknown, genericMessage: string) {
  if (err instanceof AiNotConfiguredError) {
    res.status(503).json({
      code: 'API_NOT_CONFIGURED',
      error: err.message,
    });
    return;
  }

  if (isQuotaError(err)) {
    const retryHint =
      err instanceof AiQuotaExhaustedError && err.retryHint
        ? err.retryHint
        : extractRetryHintTr(err);
    res.status(429).json({
      code: 'QUOTA_EXCEEDED',
      error: `Ücretsiz AI istek limiti geçici olarak doldu.${retryHint ? ` ${retryHint}` : ''} Yedek olarak metin tabanlı işlemler için .env içine ücretsiz GROQ_API_KEY de ekleyebilir veya elle/barkodla devam edebilirsin.`,
    });
    return;
  }

  const msg = err instanceof Error ? err.message : '';
  const lower = msg.toLowerCase();
  if (msg.includes('503') || lower.includes('high demand') || lower.includes('unavailable')) {
    res.status(503).json({
      code: 'AI_BUSY',
      error: 'AI sunucusunda anlık yoğunluk var, birkaç saniye sonra tekrar dene.',
    });
    return;
  }

  if (isTimeoutError(err)) {
    res.status(504).json({
      code: 'AI_TIMEOUT',
      error: 'AI yanıt süresi doldu, lütfen tekrar dene.',
    });
    return;
  }

  res.status(502).json({
    code: 'AI_ERROR',
    error: genericMessage,
  });
}

const UPSTREAM_TEXT_TIMEOUT_MS = 8_000;
const UPSTREAM_VISION_TIMEOUT_MS = 22_000;
const UPSTREAM_GROUNDED_TIMEOUT_MS = 25_000;
const TEXT_TIMEOUT_MS = UPSTREAM_TEXT_TIMEOUT_MS;
const VISION_TIMEOUT_MS = UPSTREAM_VISION_TIMEOUT_MS;
const COACH_TIMEOUT_MS = UPSTREAM_GROUNDED_TIMEOUT_MS;

interface ModelCandidate {
  model: string;
  timeoutMs: number;
  quotaCooldownMs: number;
  busyCooldownMs: number;
}

const VISION_AND_FALLBACK_GEMINI_MODELS: readonly ModelCandidate[] = [
  { model: 'gemini-4-hydrogen', timeoutMs: TEXT_TIMEOUT_MS, quotaCooldownMs: 30 * 60_000, busyCooldownMs: 60_000 },
];

const LITE_GEMINI_MODEL: ModelCandidate = {
  model: 'gemini-3.5-flash-lite',
  timeoutMs: TEXT_TIMEOUT_MS,
  quotaCooldownMs: 2 * 60_000,
  busyCooldownMs: 30_000,
};

function getGeminiCandidates(includeLiteFallback: boolean): ModelCandidate[] {
  const customModel = process.env.GEMINI_MODEL?.trim();
  const base: ModelCandidate[] = [...VISION_AND_FALLBACK_GEMINI_MODELS];
  if (customModel && !base.some((m) => m.model === customModel) && customModel !== LITE_GEMINI_MODEL.model) {
    base.unshift({
      model: customModel,
      timeoutMs: TEXT_TIMEOUT_MS,
      quotaCooldownMs: 10 * 60_000,
      busyCooldownMs: 30_000,
    });
  }
  if (includeLiteFallback) {
    base.push(LITE_GEMINI_MODEL);
  }
  return base;
}

function extractQuotaCooldownMs(err: unknown, fallbackMs: number): number {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const hmMatch = msg.match(/Please retry in\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/i);
  if (hmMatch) {
    const h = Number(hmMatch[1] || 0);
    const m = Number(hmMatch[2] || 0);
    const s = Number(hmMatch[3] || 0);
    const totalMs = ((h * 3600) + (m * 60) + s) * 1000;
    if (totalMs > 0) {
      return Math.min(12 * 60 * 60_000, Math.max(fallbackMs, totalMs));
    }
  }
  return fallbackMs;
}

const modelCooldownUntil = new Map<string, number>();

function extractInteractionText(interaction: {
  output_text?: string;
  outputs?: Array<{ type?: string; text?: string }>;
}): string {
  if (typeof interaction.output_text === 'string' && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }
  if (Array.isArray(interaction.outputs)) {
    const joined = interaction.outputs
      .map((item) => (typeof item?.text === 'string' ? item.text : ''))
      .filter(Boolean)
      .join('\n')
      .trim();
    if (joined) return joined;
  }
  return '';
}

function parseModelJson<T = Record<string, unknown>>(rawText: string): T {
  let cleaned = rawText.trim().replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
  }
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace > 0 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }
  return JSON.parse(cleaned || '{}') as T;
}

type InteractionContentInput =
  | string
  | Array<
      | { type: 'text'; text: string }
      | { type: 'image'; mime_type: string; data: string }
    >;

function getEffectiveGeminiThinkingLevel(
  model: string,
  requestedLevel: 'low' | 'medium'
): 'minimal' | 'low' | 'medium' {
  if (model === 'gemini-3.5-flash-lite') {
    return 'minimal';
  }
  return requestedLevel;
}

interface AiGenerationResult {
  text: string;
  usedModel: string;
  provider: 'groq' | 'gemini';
}

async function runGeminiChainInteraction(
  ai: GoogleGenAI,
  params: {
    systemInstruction: string;
    input: InteractionContentInput;
    schema: Record<string, unknown>;
    thinkingLevel: 'low' | 'medium';
    taskLabel: 'Vision' | 'Text-Yedek';
    primaryTimeoutMs?: number;
    includeLiteFallback?: boolean;
  }
): Promise<AiGenerationResult> {
  const pool = getGeminiCandidates(params.includeLiteFallback ?? true);
  const now = Date.now();
  const readyCandidates = pool.filter(
    (entry) => (modelCooldownUntil.get(entry.model) ?? 0) <= now
  );

  const candidates =
    readyCandidates.length > 0
      ? readyCandidates
      : [LITE_GEMINI_MODEL];

  let lastError: unknown;
  let lastQuotaError: unknown;

  for (const candidate of candidates) {
    const timeoutMs = params.primaryTimeoutMs ?? candidate.timeoutMs;
    const effectiveThinkingLevel = getEffectiveGeminiThinkingLevel(
      candidate.model,
      params.thinkingLevel
    );

    console.log(
      `[AI][Gemini][${params.taskLabel}] Seçilen model: ${candidate.model} (thinking_level=${effectiveThinkingLevel}, timeout=${timeoutMs}ms)`
    );

    try {
      const interaction = await ai.interactions.create(
        {
          model: candidate.model,
          store: false,
          system_instruction: params.systemInstruction,
          input: params.input,
          generation_config: {
            thinking_level: effectiveThinkingLevel,
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: params.schema,
          },
        },
        {
          timeout: timeoutMs,
          maxRetries: 0,
        }
      );
      const text = extractInteractionText(
        interaction as {
          output_text?: string;
          outputs?: Array<{ type?: string; text?: string }>;
        }
      );
      if (!text) {
        throw new Error(`Empty response from ${candidate.model}`);
      }
      modelCooldownUntil.delete(candidate.model);
      console.log(`[AI][Gemini][${params.taskLabel}] Yanıt başarılı (${candidate.model})`);
      return { text, usedModel: candidate.model, provider: 'gemini' };
    } catch (err) {
      lastError = err;
      const quota = isQuotaError(err);
      const busy = isModelUnavailableOrBusyError(err);
      if (quota) {
        lastQuotaError = err;
        const cooldownMs = extractQuotaCooldownMs(err, candidate.quotaCooldownMs);
        modelCooldownUntil.set(candidate.model, Date.now() + cooldownMs);
      } else if (busy) {
        modelCooldownUntil.set(candidate.model, Date.now() + candidate.busyCooldownMs);
      }
      console.log(
        `[AI][Gemini][${params.taskLabel}] ${candidate.model} ${quota ? '429 kotasına takıldı' : busy ? 'zaman aşımı/meşgul' : 'hata verdi'}, anında yedeğe geçiliyor:`,
        err instanceof Error ? err.message.slice(0, 120) : String(err)
      );
      if (!quota && !busy) {
        const msg = err instanceof Error ? err.message : '';
        if (!msg.includes('Empty response')) {
          throw err;
        }
      }
    }
  }

  if (lastQuotaError) {
    throw new AiQuotaExhaustedError(
      '429 Free tier quota exceeded across available Gemini Flash models.',
      extractRetryHintTr(lastQuotaError)
    );
  }
  throw lastError;
}

const GROQ_PREFERRED_DEFAULTS = [
  'qwen/qwen3.8-27b',
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'llama-3.3-70b-versatile',
  'qwen/qwen3-32b',
  'deepseek-r1-distill-llama-70b',
  'llama-3.1-70b-versatile',
  'mixtral-8x7b-32768',
  'llama-3.1-8b-instant',
  'gemma2-9b-it',
];

let cachedGroqDiscoveredModels: { models: string[]; expiresAt: number } | null = null;
const groqUnavailableUntil = new Map<string, number>();

async function discoverGroqChatModels(apiKey: string): Promise<string[]> {
  const now = Date.now();
  if (cachedGroqDiscoveredModels && cachedGroqDiscoveredModels.expiresAt > now) {
    return cachedGroqDiscoveredModels.models;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TEXT_TIMEOUT_MS);
  try {
    const resp = await fetch('https://api.groq.com/openai/v1/models', {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
    });
    if (!resp.ok) {
      return [];
    }
    const payload = (await resp.json()) as {
      data?: Array<{ id?: string; active?: boolean }>;
    };
    const rawIds = Array.isArray(payload.data)
      ? payload.data
          .filter((m) => m && m.active !== false && typeof m.id === 'string')
          .map((m) => String(m.id).trim())
          .filter(Boolean)
      : [];

    const ranked = rankGroqChatModels(rawIds);
    console.log('[AI][Groq] Erişilebilir sıralı modeller:', ranked.slice(0, 10));
    cachedGroqDiscoveredModels = {
      models: ranked,
      expiresAt: now + 10 * 60_000,
    };
    return ranked;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function isGroqModelNotFoundError(status: number, bodyText: string): boolean {
  const lower = bodyText.toLowerCase();
  return (
    status === 404 ||
    lower.includes('does not exist') ||
    lower.includes('model_not_found') ||
    lower.includes('decommissioned') ||
    lower.includes('not have access')
  );
}

async function getGroqCandidateModels(apiKey: string): Promise<string[]> {
  const envCustomModel = process.env.GROQ_MODEL?.trim();
  const discovered = await discoverGroqChatModels(apiKey);
  const baseRanked = discovered.length > 0 ? discovered : rankGroqChatModels(GROQ_PREFERRED_DEFAULTS);
  const candidateOrder = [
    ...new Set([
      ...(envCustomModel && !isGroqNonChatModel(envCustomModel) ? [envCustomModel] : []),
      ...baseRanked,
    ]),
  ];

  const now = Date.now();
  return candidateOrder
    .filter((m) => (groqUnavailableUntil.get(m) ?? 0) <= now)
    .slice(0, 10);
}

async function callGroqModelOnce(params: {
  apiKey: string;
  model: string;
  systemInstruction: string;
  promptText: string;
  timeoutMs: number;
  useJsonObjectFormat: boolean;
  useReasoningEffort: boolean;
}): Promise<
  | { ok: true; content: string }
  | { ok: false; status: number; body: string; retryAfterMs?: number; isTimeout?: boolean }
> {
  const controller = new AbortController();
  const effectiveTimeout = params.timeoutMs;
  const timer = setTimeout(() => controller.abort(), effectiveTimeout);

  try {
    const requestBody: Record<string, unknown> = {
      model: params.model,
      temperature: 0.25,
      messages: [
        { role: 'system', content: params.systemInstruction },
        { role: 'user', content: params.promptText },
      ],
    };
    if (params.useJsonObjectFormat) {
      requestBody.response_format = { type: 'json_object' };
    }
    if (params.useReasoningEffort) {
      requestBody.reasoning_effort = 'low';
    }

    const resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
    });

    if (resp.status === 429) {
      const retryAfterSec = Number(resp.headers.get('retry-after'));
      const retryAfterMs =
        Number.isFinite(retryAfterSec) && retryAfterSec > 0
          ? Math.min(10 * 60_000, Math.max(60_000, Math.round(retryAfterSec * 1000)))
          : undefined;
      const errBody = await resp.text().catch(() => '');
      return { ok: false, status: 429, body: errBody, retryAfterMs };
    }

    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      return { ok: false, status: resp.status, body: errBody };
    }

    const payload = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = payload.choices?.[0]?.message?.content?.trim() || '';
    if (!content) {
      return { ok: false, status: 502, body: `Empty response from Groq (${params.model})` };
    }
    return { ok: true, content };
  } catch (err) {
    const timedOut = isTimeoutError(err);
    return {
      ok: false,
      status: timedOut ? 408 : 503,
      body: err instanceof Error ? err.message : String(err),
      isTimeout: timedOut,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function runGroqJsonCompletion(params: {
  systemInstruction: string;
  promptText: string;
  schema: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<AiGenerationResult> {
  const groq = getGroqConfig();
  if (!groq) {
    throw new AiNotConfiguredError('GROQ_API_KEY tanımlı değil.');
  }

  const systemWithSchema = `${params.systemInstruction}\n\nYANIT FORMATI: Sadece geçerli bir JSON nesnesi döndür (başka açıklama veya markdown kod bloğu ekleme). Şu JSON şemasına birebir uy:\n${JSON.stringify(
    params.schema
  )}`;

  const modelsToTry = await getGroqCandidateModels(groq.apiKey);
  if (modelsToTry.length === 0) {
    throw new Error('No accessible Groq chat models available right now.');
  }

  let lastError: unknown = new Error('Groq completion failed.');
  const requestTimeout = params.timeoutMs ?? TEXT_TIMEOUT_MS;

  for (const model of modelsToTry) {
    let useJsonObjectFormat = true;
    let useReasoningEffort = supportsGroqReasoningEffort(model);
    console.log(
      `[AI][Text][Groq] Seçilen model: ${model} (thinking_level=low, timeout=${requestTimeout}ms)`
    );

    let result = await callGroqModelOnce({
      apiKey: groq.apiKey,
      model,
      systemInstruction: systemWithSchema,
      promptText: params.promptText,
      timeoutMs: requestTimeout,
      useJsonObjectFormat,
      useReasoningEffort,
    });

    if (!result.ok && result.status === 400) {
      const lowerBody = result.body.toLowerCase();
      if (useReasoningEffort && lowerBody.includes('reasoning_effort')) {
        useReasoningEffort = false;
        result = await callGroqModelOnce({
          apiKey: groq.apiKey,
          model,
          systemInstruction: systemWithSchema,
          promptText: params.promptText,
          timeoutMs: requestTimeout,
          useJsonObjectFormat,
          useReasoningEffort: false,
        });
      }
      if (!result.ok && result.status === 400 && result.body.toLowerCase().includes('response_format')) {
        useJsonObjectFormat = false;
        result = await callGroqModelOnce({
          apiKey: groq.apiKey,
          model,
          systemInstruction: systemWithSchema,
          promptText: params.promptText,
          timeoutMs: requestTimeout,
          useJsonObjectFormat: false,
          useReasoningEffort,
        });
      }
    }

    if (result.ok) {
      groqUnavailableUntil.delete(model);
      console.log(`[AI][Text][Groq] Yanıt başarılı (${model})`);
      return { text: result.content, usedModel: model, provider: 'groq' };
    }

    lastError = new Error(`Groq HTTP ${result.status} (${model}): ${result.body.slice(0, 140)}`);

    if (isGroqModelNotFoundError(result.status, result.body)) {
      console.log(`[AI][Text][Groq] ${model} erişilemez/bulunamadı, anında alt sıradaki modele geçiliyor.`);
      groqUnavailableUntil.set(model, Date.now() + 30 * 60_000);
      continue;
    }

    if (result.status === 429) {
      console.log(`[AI][Text][Groq] ${model} 429 kotasına takıldı, anında alt sıradaki modele geçiliyor.`);
      groqUnavailableUntil.set(model, Date.now() + (result.retryAfterMs ?? 2 * 60_000));
      continue;
    }

    if (result.isTimeout || result.status === 408 || result.status === 503 || result.status === 502) {
      console.log(
        `[AI][Text][Groq] ${model} ${result.isTimeout ? '5s zaman aşımı' : `HTTP ${result.status}`}, anında alt sıradaki modele geçiliyor.`
      );
      groqUnavailableUntil.set(model, Date.now() + 45_000);
      continue;
    }

    throw lastError;
  }

  throw lastError;
}

/**
 * Task-Based Routing — Text AI Pipeline:
 * 1) Groq FIRST (qwen/qwen3.8-27b -> openai/gpt-oss-120b -> openai/gpt-oss-20b -> fallbacks), zero Gemini quota used.
 * 2) Gemini FALLBACK ONLY if Groq is unconfigured, unavailable, or rate-limited (`gemini-4-hydrogen` -> `gemini-3.5-flash-lite`, thinking_level="low").
 * Strict 5s max timeout per upstream request, zero backoff wait on 429/timeout.
 */
async function runTextJsonWithFallbacks(params: {
  systemInstruction: string;
  promptText: string;
  schema: Record<string, unknown>;
  primaryTimeoutMs?: number;
}): Promise<AiGenerationResult> {
  const ai = getGeminiClient();
  const groq = getGroqConfig();

  if (!ai && !groq) {
    throw new AiNotConfiguredError(
      'Ücretsiz AI anahtarı (.env içinde GEMINI_API_KEY veya GROQ_API_KEY) tanımlı değil. Barkod, yerli yemek kataloğu ve elle ekleme ile devam edebilirsin.'
    );
  }

  let groqError: unknown = null;

  const effectiveTimeoutMs = params.primaryTimeoutMs ?? TEXT_TIMEOUT_MS;

  if (groq) {
    try {
      return await runGroqJsonCompletion({
        systemInstruction: params.systemInstruction,
        promptText: params.promptText,
        schema: params.schema,
        timeoutMs: effectiveTimeoutMs,
      });
    } catch (err) {
      groqError = err;
      console.log(
        '[AI][Text] Groq başarısız veya kota dolu, Gemini yedeğine geçiliyor:',
        err instanceof Error ? err.message.slice(0, 140) : String(err)
      );
      if (!ai) throw err;
    }
  }

  if (ai) {
    return runGeminiChainInteraction(ai, {
      systemInstruction: params.systemInstruction,
      input: params.promptText,
      schema: params.schema,
      thinkingLevel: 'low',
      taskLabel: 'Text-Yedek',
      primaryTimeoutMs: effectiveTimeoutMs,
      includeLiteFallback: true,
    });
  }

  throw groqError;
}

/**
 * Task-Based Routing — Streaming Text Pipeline for Coaching Chat (`/api/ai/chat`):
 * Streams Groq first (`stream: true`, thinking/reasoning=low, 5s timeout per step)
 * and falls back to Gemini (`gemini-4-hydrogen` -> `gemini-3.5-flash-lite`, thinking_level="low", stream: true)
 * ONLY if Groq fails or hits quota.
 */
async function streamLiveChatWithFallbacks(params: {
  systemInstruction: string;
  promptText: string;
  schema: Record<string, unknown>;
  onCevapDelta: (deltaSlice: string) => void;
  onMeta?: (meta: { usedModel: string; provider: 'groq' | 'gemini' }) => void;
  signal?: AbortSignal;
}): Promise<{ rawText: string; provider: 'groq' | 'gemini'; model: string }> {
  const ai = getGeminiClient();
  const groq = getGroqConfig();

  if (!ai && !groq) {
    throw new AiNotConfiguredError(
      'Ücretsiz AI anahtarı (.env içinde GEMINI_API_KEY veya GROQ_API_KEY) tanımlı değil. Barkod, yerli yemek kataloğu ve elle ekleme ile devam edebilirsin.'
    );
  }

  const throwIfClientAborted = () => {
    if (params.signal?.aborted) {
      const abortErr = new Error('Client disconnected');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
  };

  throwIfClientAborted();

  const systemWithSchema = `${params.systemInstruction}\n\nYANIT FORMATI: Sadece geçerli bir JSON nesnesi döndür (başka açıklama veya markdown kod bloğu ekleme). Şu JSON şemasına birebir uy ve HER ZAMAN ilk alan olarak "cevap" anahtarını yaz:\n${JSON.stringify(
    params.schema
  )}`;

  let emittedAnyDelta = false;
  let groqError: unknown = null;

  if (groq) {
    const modelsToTry = await getGroqCandidateModels(groq.apiKey);
    for (const model of modelsToTry) {
      throwIfClientAborted();
      let useJsonObjectFormat = true;
      let useReasoningEffort = supportsGroqReasoningEffort(model);
      let retriedBadRequest = false;

      while (true) {
        throwIfClientAborted();
        console.log(
          `[AI][Stream][Groq] Seçilen model: ${model} (thinking_level=low, timeout=${TEXT_TIMEOUT_MS}ms)`
        );
        const controller = new AbortController();
        const onExternalAbort = () => controller.abort();
        if (params.signal) {
          if (params.signal.aborted) {
            controller.abort();
          } else {
            params.signal.addEventListener('abort', onExternalAbort, { once: true });
          }
        }
        let timer = setTimeout(() => controller.abort(), TEXT_TIMEOUT_MS);
        const resetWatchdog = () => {
          clearTimeout(timer);
          timer = setTimeout(() => controller.abort(), TEXT_TIMEOUT_MS);
        };

        try {
          const requestBody: Record<string, unknown> = {
            model,
            temperature: 0.25,
            stream: true,
            messages: [
              { role: 'system', content: systemWithSchema },
              { role: 'user', content: params.promptText },
            ],
          };
          if (useJsonObjectFormat) {
            requestBody.response_format = { type: 'json_object' };
          }
          if (useReasoningEffort) {
            requestBody.reasoning_effort = 'low';
          }

          const resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            signal: controller.signal,
            headers: {
              Authorization: `Bearer ${groq.apiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(requestBody),
          });

          if (!resp.ok) {
            const errBody = await resp.text().catch(() => '');
            const lowerBody = errBody.toLowerCase();

            if (resp.status === 400 && !retriedBadRequest) {
              retriedBadRequest = true;
              if (useReasoningEffort && lowerBody.includes('reasoning_effort')) {
                useReasoningEffort = false;
                continue;
              }
              if (useJsonObjectFormat && lowerBody.includes('response_format')) {
                useJsonObjectFormat = false;
                continue;
              }
            }

            groqError = new Error(`Groq HTTP ${resp.status} (${model}): ${errBody.slice(0, 140)}`);

            if (isGroqModelNotFoundError(resp.status, errBody)) {
              console.log(
                `[AI][Stream][Groq] ${model} erişilemez/bulunamadı, anında alt sıradaki modele geçiliyor.`
              );
              groqUnavailableUntil.set(model, Date.now() + 30 * 60_000);
              break;
            }
            if (resp.status === 429) {
              const retryAfterSec = Number(resp.headers.get('retry-after'));
              const retryAfterMs =
                Number.isFinite(retryAfterSec) && retryAfterSec > 0
                  ? Math.min(10 * 60_000, Math.max(60_000, Math.round(retryAfterSec * 1000)))
                  : 2 * 60_000;
              console.log(
                `[AI][Stream][Groq] ${model} 429 kotasına takıldı, anında alt sıradaki modele geçiliyor.`
              );
              groqUnavailableUntil.set(model, Date.now() + retryAfterMs);
              break;
            }
            if (resp.status === 503 || resp.status === 502) {
              console.log(
                `[AI][Stream][Groq] ${model} HTTP ${resp.status}, anında alt sıradaki modele geçiliyor.`
              );
              groqUnavailableUntil.set(model, Date.now() + 45_000);
              break;
            }
            throw groqError;
          }

          if (!resp.body) {
            groqError = new Error(`Groq stream body missing (${model})`);
            break;
          }

          const reader = resp.body.getReader();
          const decoder = new TextDecoder();
          let sseBuffer = '';
          let rawJsonBuffer = '';
          let sentCevapLen = 0;
          let metaEmitted = false;

          while (true) {
            throwIfClientAborted();
            const { value, done } = await reader.read();
            if (done) break;
            resetWatchdog();
            sseBuffer += decoder.decode(value, { stream: true });

            let newlineIdx = sseBuffer.indexOf('\n');
            while (newlineIdx !== -1) {
              const line = sseBuffer.slice(0, newlineIdx).trim();
              sseBuffer = sseBuffer.slice(newlineIdx + 1);
              newlineIdx = sseBuffer.indexOf('\n');

              if (!line.startsWith('data:')) continue;
              const dataStr = line.slice(5).trim();
              if (!dataStr || dataStr === '[DONE]') continue;

              try {
                const parsedChunk = JSON.parse(dataStr) as {
                  choices?: Array<{ delta?: { content?: string } }>;
                };
                const token = parsedChunk.choices?.[0]?.delta?.content;
                if (typeof token === 'string' && token.length > 0) {
                  rawJsonBuffer += token;
                  const progress = extractJsonStringFieldProgress(rawJsonBuffer, 'cevap');
                  if (progress.found && progress.value.length > sentCevapLen) {
                    if (!metaEmitted) {
                      metaEmitted = true;
                      params.onMeta?.({ usedModel: model, provider: 'groq' });
                    }
                    const slice = progress.value.slice(sentCevapLen);
                    sentCevapLen = progress.value.length;
                    emittedAnyDelta = true;
                    params.onCevapDelta(slice);
                  }
                }
              } catch {
                // Ignore incomplete/keepalive SSE frame
              }
            }
          }

          if (!rawJsonBuffer.trim()) {
            groqError = new Error(`Empty stream from Groq (${model})`);
            break;
          }

          groqUnavailableUntil.delete(model);
          console.log(`[AI][Stream][Groq] Yanıt başarılı (${model})`);
          return { rawText: rawJsonBuffer, provider: 'groq', model };
        } catch (err) {
          if (params.signal?.aborted) {
            throw err;
          }
          groqError = err;
          if (emittedAnyDelta) {
            throw err;
          }
          const timedOut = isTimeoutError(err);
          console.log(
            `[AI][Stream][Groq] ${model} ${timedOut ? '5s zaman aşımı' : 'akış hatası'}, anında alt sıradaki modele geçiliyor:`,
            err instanceof Error ? err.message.slice(0, 120) : String(err)
          );
          groqUnavailableUntil.set(model, Date.now() + 45_000);
          break;
        } finally {
          clearTimeout(timer);
          params.signal?.removeEventListener('abort', onExternalAbort);
        }
      }

      if (emittedAnyDelta) break;
    }
  }

  throwIfClientAborted();

  if (emittedAnyDelta) {
    throw groqError ?? new Error('Groq stream interrupted.');
  }

  if (!ai) {
    throw groqError ?? new Error('No Groq stream model succeeded.');
  }

  console.log(
    '[AI][Stream] Groq başarısız veya kota dolu, Gemini yedeğine geçiliyor (thinking_level=low)...'
  );

  const pool = getGeminiCandidates(true);
  const now = Date.now();
  const readyCandidates = pool.filter(
    (entry) => (modelCooldownUntil.get(entry.model) ?? 0) <= now
  );
  const geminiCandidates = readyCandidates.length > 0 ? readyCandidates : [LITE_GEMINI_MODEL];

  let lastGeminiError: unknown = groqError;
  let lastQuotaError: unknown = null;

  for (const candidate of geminiCandidates) {
    throwIfClientAborted();
    const effectiveThinkingLevel = getEffectiveGeminiThinkingLevel(candidate.model, 'low');
    console.log(
      `[AI][Stream][Gemini-Yedek] Seçilen model: ${candidate.model} (thinking_level=${effectiveThinkingLevel}, timeout=${TEXT_TIMEOUT_MS}ms)`
    );

    const controller = new AbortController();
    const onExternalAbort = () => controller.abort();
    if (params.signal) {
      if (params.signal.aborted) {
        controller.abort();
      } else {
        params.signal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }
    let timer = setTimeout(() => controller.abort(), TEXT_TIMEOUT_MS);
    const resetWatchdog = () => {
      clearTimeout(timer);
      timer = setTimeout(() => controller.abort(), TEXT_TIMEOUT_MS);
    };

    try {
      const stream = await ai.interactions.create(
        {
          model: candidate.model,
          store: false,
          system_instruction: `${params.systemInstruction}\n\nHER ZAMAN JSON nesnesinde ilk alan olarak "cevap" anahtarını yaz.`,
          input: params.promptText,
          stream: true,
          generation_config: {
            thinking_level: effectiveThinkingLevel,
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: params.schema,
          },
        },
        {
          timeout: TEXT_TIMEOUT_MS,
          maxRetries: 0,
          signal: controller.signal,
        }
      );

      let rawJsonBuffer = '';
      let sentCevapLen = 0;
      let metaEmitted = false;

      for await (const event of stream) {
        throwIfClientAborted();
        resetWatchdog();
        const ev = event as {
          event_type?: string;
          delta?: { type?: string; text?: string };
        };
        if (ev.event_type === 'step.delta' && ev.delta?.type === 'text' && ev.delta.text) {
          rawJsonBuffer += ev.delta.text;
          const progress = extractJsonStringFieldProgress(rawJsonBuffer, 'cevap');
          if (progress.found && progress.value.length > sentCevapLen) {
            if (!metaEmitted) {
              metaEmitted = true;
              params.onMeta?.({ usedModel: candidate.model, provider: 'gemini' });
            }
            const slice = progress.value.slice(sentCevapLen);
            sentCevapLen = progress.value.length;
            emittedAnyDelta = true;
            params.onCevapDelta(slice);
          }
        }
      }

      if (!rawJsonBuffer.trim()) {
        throw new Error(`Empty stream from ${candidate.model}`);
      }

      modelCooldownUntil.delete(candidate.model);
      console.log(`[AI][Stream][Gemini-Yedek] Yanıt başarılı (${candidate.model})`);
      return { rawText: rawJsonBuffer, provider: 'gemini', model: candidate.model };
    } catch (err) {
      if (params.signal?.aborted) {
        throw err;
      }
      lastGeminiError = err;
      if (emittedAnyDelta) {
        throw err;
      }
      const quota = isQuotaError(err);
      const busy = isModelUnavailableOrBusyError(err);
      if (quota) {
        lastQuotaError = err;
        modelCooldownUntil.set(
          candidate.model,
          Date.now() + extractQuotaCooldownMs(err, candidate.quotaCooldownMs)
        );
      } else if (busy) {
        modelCooldownUntil.set(candidate.model, Date.now() + candidate.busyCooldownMs);
      }
      console.log(
        `[AI][Stream][Gemini-Yedek] ${candidate.model} ${quota ? '429 kotasına takıldı' : busy ? '5s zaman aşımı/meşgul' : 'hata verdi'}, anında yedeğe geçiliyor:`,
        err instanceof Error ? err.message.slice(0, 120) : String(err)
      );
      if (!quota && !busy) {
        const msg = err instanceof Error ? err.message : '';
        if (!msg.includes('Empty stream')) {
          throw err;
        }
      }
    } finally {
      clearTimeout(timer);
      params.signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  if (lastQuotaError) {
    throw new AiQuotaExhaustedError(
      '429 Free tier quota exceeded across available Gemini Flash models.',
      extractRetryHintTr(lastQuotaError)
    );
  }
  throw lastGeminiError;
}

/**
 * Task-Based Routing — Vision AI Pipeline (Gemini ONLY):
 * Receipt photos, pantry image scans (`PantryScanSheet`), and all visual inputs
 * always route directly to Gemini (`gemini-4-hydrogen`, fallback `gemini-3.5-flash-lite`)
 * with `thinking_level: "medium"` for accurate product & price extraction.
 */
async function runVisionJsonWithFallbacks(
  input: InteractionContentInput,
  systemInstruction: string,
  schema: Record<string, unknown>,
  primaryTimeoutMs = VISION_TIMEOUT_MS
): Promise<AiGenerationResult> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new AiNotConfiguredError(
      'Fotoğraf analizi için .env içinde ücretsiz GEMINI_API_KEY tanımlı olmalı. Yaz veya Barkod sekmesiyle devam edebilirsin.'
    );
  }
  return runGeminiChainInteraction(ai, {
    systemInstruction,
    input,
    schema,
    thinkingLevel: 'medium',
    taskLabel: 'Vision',
    primaryTimeoutMs,
    includeLiteFallback: true,
  });
}

const PARSE_SYSTEM_INSTRUCTION = `Sen Türk mutfağı, beslenme değerleri ve Türkiye market alışverişi konusunda uzman bir asistansın.
Kullanıcının yazdığı metni veya gönderdiği fotoğrafı analiz edip yapılandırılmış JSON fişi döndür.

KURALLAR:
1. Eğer girdi bir market/pazar fişi veya mutfak alışverişi ise "entryKind" alanını "market_receipt" yap. Market fişleri yemek günlüğüne değil, bütçeye ve kilere gider.
2. Eğer girdi yenilen/içilen bir öğün, kahve veya atıştırmalık ise "entryKind" alanını "meal" yap.
3. Türk mutfağı yemeklerinin (menemen, mercimek çorbası, kuru fasulye, bulgur pilavı, simit, zeytinyağlılar, börek, döner, ızgara tavuk, ayran vb.) kalori, protein, karbonhidrat, yağ, lif (fiber), şeker (sugar) ve tuz (salt) değerlerini gram cinsinden gerçekçi porsiyonlara göre hesapla.
4. Birimler SADECE şunlardan biri olabilir: "gram", "porsiyon", "kase", "dilim", "yemek_kasigi", "adet".
5. Öğün dönemi (period) SADECE şunlardan biri olabilir: "kahvalti", "ogle", "aksam", "ara_ogun".
6. Kaynak (source) SADECE şunlardan biri olabilir: "ev", "disarida", "kahve", "atistirmalik".
   - Evde yapıldığı belirtilen veya klasik ev yemeği olanlar için "ev" seç ve "costTry" alanına yaklaşık ev maliyeti (TL) yaz.
   - Dışarıda yenilen yemekler, kahveci veya paketli atıştırmalıklar için uygun kaynağı seç ve gerçekçi/belirtilen TL fiyatını yaz.
7. Tüm açıklamalar kısa, doğal Türkçe ("sen" diliyle) olsun. Tamamı büyük harf etiket kullanma.`;

const RECEIPT_PARSE_SCHEMA = {
  type: 'object',
  properties: {
    entryKind: {
      type: 'string',
      description: '"meal" veya "market_receipt"',
    },
    title: {
      type: 'string',
      description: 'Fiş başlığı (ör. Kahvaltı fişi, Migros market fişi)',
    },
    merchant: {
      type: 'string',
      description: 'Varsa mekan veya market adı, yoksa boş string',
    },
    expenseCategory: {
      type: 'string',
      description: '"market", "disarida", "kahve" veya "atistirmalik"',
    },
    note: {
      type: 'string',
      description: 'Kısa yardımcı not (en fazla 1 cümle)',
    },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          amount: { type: 'number' },
          unit: { type: 'string' },
          period: { type: 'string' },
          source: { type: 'string' },
          calories: { type: 'number' },
          protein: { type: 'number' },
          carbs: { type: 'number' },
          fat: { type: 'number' },
          fiber: { type: 'number', description: 'Lif miktarı (gram)' },
          sugar: { type: 'number', description: 'Şeker miktarı (gram)' },
          salt: { type: 'number', description: 'Tuz miktarı (gram)' },
          costTry: { type: 'number' },
          qtyLabel: { type: 'string' },
        },
        required: [
          'name',
          'amount',
          'unit',
          'period',
          'source',
          'calories',
          'protein',
          'carbs',
          'fat',
          'fiber',
          'sugar',
          'salt',
          'costTry',
        ],
      },
    },
  },
  required: ['entryKind', 'title', 'merchant', 'expenseCategory', 'items'],
};

const VALID_UNITS = new Set([
  'gram',
  'porsiyon',
  'kase',
  'dilim',
  'yemek_kasigi',
  'adet',
]);
const VALID_PERIODS = new Set(['kahvalti', 'ogle', 'aksam', 'ara_ogun']);
const VALID_SOURCES = new Set(['ev', 'disarida', 'kahve', 'atistirmalik']);
const VALID_EXPENSE_CATS = new Set(['market', 'disarida', 'kahve', 'atistirmalik']);

function sanitizeParsedReceipt(raw: Record<string, unknown>, fallbackPeriod: string) {
  const entryKind = raw.entryKind === 'market_receipt' ? 'market_receipt' : 'meal';
  const rawItems = Array.isArray(raw.items) ? raw.items : [];

  const items = rawItems
    .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
    .map((it) => {
      const amount = Number(it.amount);
      const safeAmount = Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) / 100 : 1;
      const unit = typeof it.unit === 'string' && VALID_UNITS.has(it.unit) ? it.unit : 'porsiyon';
      const period =
        typeof it.period === 'string' && VALID_PERIODS.has(it.period)
          ? it.period
          : fallbackPeriod;
      const source =
        typeof it.source === 'string' && VALID_SOURCES.has(it.source) ? it.source : 'ev';

      return {
        name: typeof it.name === 'string' && it.name.trim() ? it.name.trim() : 'Yiyecek',
        amount: safeAmount,
        unit,
        period,
        source,
        calories: Math.max(0, Math.round(Number(it.calories) || 0)),
        protein: Math.max(0, Math.round(Number(it.protein) || 0)),
        carbs: Math.max(0, Math.round(Number(it.carbs) || 0)),
        fat: Math.max(0, Math.round(Number(it.fat) || 0)),
        fiber: Math.max(0, Math.round((Number(it.fiber) || 0) * 10) / 10),
        sugar: Math.max(0, Math.round((Number(it.sugar) || 0) * 10) / 10),
        salt: Math.max(0, Math.round((Number(it.salt) || 0) * 10) / 10),
        costTry: Math.max(0, Math.round(Number(it.costTry) || 0)),
        qtyLabel: typeof it.qtyLabel === 'string' ? it.qtyLabel.trim() : '',
      };
    });

  const expenseCategory =
    entryKind === 'market_receipt'
      ? 'market'
      : typeof raw.expenseCategory === 'string' && VALID_EXPENSE_CATS.has(raw.expenseCategory)
        ? raw.expenseCategory
        : 'disarida';

  return {
    entryKind,
    title:
      typeof raw.title === 'string' && raw.title.trim()
        ? raw.title.trim()
        : entryKind === 'market_receipt'
          ? 'Market fişi'
          : 'Öğün fişi',
    merchant: typeof raw.merchant === 'string' ? raw.merchant.trim() : '',
    expenseCategory,
    note: typeof raw.note === 'string' ? raw.note.trim() : '',
    items,
  };
}

const CHEF_SYSTEM_INSTRUCTION = `Sen SofraFiş uygulamasının kişisel Türk mutfağı AI Şef'isin.
Kullanıcıyla doğal, samimi Türkçe ("sen" diliyle) sohbet eder, kilerindeki malzemeleri, kalan bütçesini, günlük kalori/protein hedefini ve alerjilerini dikkate alarak pratik, gerçekçi ve lezzetli ev tarifleri üretirsin.

KESİN KURALLAR:
1. ALERJİ GÜVENLİĞİ: Kullanıcının alerji listesinde yer alan hiçbir malzemeyi veya türevini KESİNLİKLE tarife koyma.
2. KİLER ÖNCELİĞİ: Kilerdeki malzemeleri öncelikli kullan. Evde olmayan malzemeleri makul tut ve Türkiye güncel market fiyatlarına göre gerçekçi TL maliyeti (estimatedCostTry) hesapla.
3. REVİZYONLAR: Kullanıcı "daha ucuz olsun", "fırınsız olsun", "protein artsın", "daha hızlı olsun", "sütsüz olsun" gibi bir değişiklik isterse mevcut aktif tarifi o kurala göre baştan güncelle ve güncel tarifi mutlaka "recipe" alanında tam olarak döndür.
4. TARİF KARTI: Bir yemek önerdiğinde veya mevcut tarifi güncellediğinde "recipe" alanını EKSİKSİZ doldur (malzemeler, adımlar, süre, kalori, protein, karbonhidrat, yağ, lif, şeker, tuz, maliyet). "reply" alanına sadece 1-2 cümlelik kısa şef yorumu yaz — malzeme listesini ve adımları düz metin olarak "reply" içine kopyalama!
5. BÜTÇE: "100 ₺ altı" veya düşük bütçe istendiğinde toplam estimatedCostTry mutlaka belirtilen sınırın altında olsun.
6. Yalnızca tarif önerisi gerektirmeyen genel bir sohbet sorusu sorulduğunda (ör. "kaç gram protein kaldı?") "recipe" alanını null döndürebilirsin.`;

const CHEF_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    reply: {
      type: 'string',
      description: 'Kısa, samimi Türkçe şef cevabı (1-2 cümle; malzeme listesini veya adımları buraya düz metin yazma).',
    },
    recipe: {
      type: ['object', 'null'],
      description: 'Önerilen veya güncellenen yapılandırılmış tarif kartı; tarif yoksa null.',
      properties: {
        title: { type: 'string' },
        summary: { type: 'string' },
        prepMinutes: { type: 'number' },
        servings: { type: 'number' },
        calories: { type: 'number' },
        protein: { type: 'number' },
        carbs: { type: 'number' },
        fat: { type: 'number' },
        fiber: { type: 'number' },
        sugar: { type: 'number' },
        salt: { type: 'number' },
        estimatedCostTry: { type: 'number' },
        ingredients: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              amount: { type: 'string' },
              estimatedCostTry: { type: 'number' },
            },
            required: ['name', 'amount', 'estimatedCostTry'],
          },
        },
        steps: {
          type: 'array',
          items: { type: 'string' },
        },
        tags: {
          type: 'array',
          items: { type: 'string' },
        },
      },
      required: [
        'title',
        'summary',
        'prepMinutes',
        'servings',
        'calories',
        'protein',
        'carbs',
        'fat',
        'fiber',
        'sugar',
        'salt',
        'estimatedCostTry',
        'ingredients',
        'steps',
        'tags',
      ],
    },
  },
  required: ['reply', 'recipe'],
};

async function generateChefInteraction(promptText: string) {
  return runTextJsonWithFallbacks({
    systemInstruction: CHEF_SYSTEM_INSTRUCTION,
    promptText,
    schema: CHEF_RESPONSE_SCHEMA,
    primaryTimeoutMs: TEXT_TIMEOUT_MS,
  });
}

const LIVE_CHAT_SYSTEM_INSTRUCTION = `Sen SofraFiş uygulamasının keskin zekâlı, doğrudan ve bilimsel kişisel Diyetisyen'i ve Türk mutfağı Şef'isin.
Kullanıcıyla lafı dolandırmadan, doğal, zeki ve kısa Türkçe ("sen" diliyle, en fazla 3-4 cümle) konuş.
ASLA yapay övgü ("Harika soru!", "Süper!", "Afiyet olsun!") veya kullanıcının dediğini papağan gibi tekrarlama yapma. Doğrudan cevabı, hesabı ve çözümü ver.

TEMEL ZEKA VE NİYET KURALLARI:
1. TAM BAĞLAM VE DOĞRU MATEMATİK:
   - Kullanıcının CANLI VERİLERİNDEKİ rakamları (alınan kalori, sporda yakılan kalori, kalan kalori, kalan protein, bütçe, alerjiler, dolap, bugünkü öğünler ve sporlar) birebir kullan.
   - "Şunu yesem ne olur?" sorularında: yiyeceğin gerçekçi kcal/protein/karb/yağ değerini söyle, kalan kaloriden düşüp net sonucu tek cümlede hesapla (ör. "2 dilim pizza ~540 kcal; kalan 800 kcal'inin içine sığar, 260 kcal kalır ama protein düşük kaldığı için yanına 1 kase yoğurt ekle").
   - "Şunun yerine şunu koysam?" sorularında: hem besin farkını (kcal/protein/lif) hem pişirme/lezzet etkisini 2-3 net cümlede kıyasla.
2. GEÇMİŞİ TAKİP ET:
   - SON SOHBET GEÇMİŞİ'ni dikkatle oku. "Yarım porsiyon yap", "bunu ekle", "peki tavuk yerine ton balığı?", "daha ucuz olsun" gibi devam mesajlarını bir önceki konuşulan yemeğe/konuya bağla; konuyu unutma!
3. SADECE GEREKTİĞİNDE KART/EYLEM DÖNDÜR (BOŞA DOLDURMA!):
   - Normal sohbet, soru, kıyaslama veya "şunu yesem ne olur?" analizinde: "oneriYemek", "oneriler", "alisverisListesi" ve "eylem" alanlarının HEPSİNİ null bırak!
   - "Akşam ne yiyeyim?" / "elimdekilerle ne pişirsem?" / "tarif ver" gibi yemek önerisi istendiğinde: "oneriler" dizisinde kullanıcının kalan kalorisi, proteini, alerjisi ve dolabına uyan TAM 3 gerçekçi Türk yemeği döndür ("oneriYemek: null").
   - Kullanıcı tek bir spesifik yemek/alternatif isterse "oneriYemek" doldurabilirsin.
   - Kullanıcı mevcut bir tarifi "püf noktalarıyla açıkla" / "tarifi anlat" dediğinde veya bağlamda "AÇIKLANACAK TARİF DETAYI" verildiğinde: "oneriYemek", "oneriler", "alisverisListesi" ve "eylem" alanlarının HEPSİNİ null bırak! "cevap" metnini ASLA tek paragraf yazma; mutlaka "\\n\\n" ile ayrılmış okunaklı bölümler kullan: (1) 1 cümlelik kısa giriş, (2) "Ön hazırlık ve yapılış:" başlığı altında her adım ayrı satırda olacak şekilde "1. ...", "2. ...", "3. ...", (3) "Şefin püf noktaları:" başlığı altında her biri ayrı satırda "• ..." ile 2-3 püf noktası, (4) "Hedefe uyum:" olarak 1-2 cümlelik kalori/ikame notu.
   - "Bu hafta ne alayım?" -> "alisverisListesi" doldur.
   - Kullanıcı AÇIKÇA bir şey yediğini/içtiğini söylerse ("2 lahmacun yedim", "1 tabak makarna yedim", "1 latte içtim") -> gerçekçi besin değerleriyle "eylem" (tur="add_meal", alan="ogun", "yemek") döndür. Eğer aynı mesajda "akşam ne yiyeyim?" diye de sorduysa, hem "eylem" hem "oneriler" döndür ve kalan kaloriyi o yediğini düşerek hesapla!
   - Hedef veya alışveriş listesi değişikliklerinde ("su hedefimi 10 yap", "listeye süt ekle") uygun "eylem" döndür.
4. ALERJİ VE BMR GÜVENLİĞİ (KRİTİK):
   - Kullanıcının alerji listesindeki hiçbir malzemeyi veya türevini ASLA önerme.
   - Kalori hedefini ASLA BMR altına önerme.
   - Yargılama veya yasaklama yapma; hedef aşıldıysa soğukkanlı denge önerisi ver.`;

const CHAT_MEAL_JSON_SCHEMA = {
  type: ['object', 'null'],
  properties: {
    ad: { type: 'string' },
    porsiyon: { type: 'string' },
    miktar: { type: 'number' },
    birim: { type: 'string', description: 'gram | porsiyon | kase | dilim | yemek_kasigi | adet' },
    kalori: { type: 'number' },
    protein: { type: 'number' },
    karbonhidrat: { type: 'number' },
    yag: { type: 'number' },
    lif: { type: 'number' },
    seker: { type: 'number' },
    tuz: { type: 'number' },
    maliyetTry: { type: 'number' },
    ogunDonemi: { type: 'string', description: 'kahvalti | ogle | aksam | ara_ogun' },
    kaynak: { type: 'string', description: 'ev | disarida | kahve | atistirmalik' },
  },
  required: [
    'ad',
    'porsiyon',
    'miktar',
    'birim',
    'kalori',
    'protein',
    'karbonhidrat',
    'yag',
    'maliyetTry',
    'ogunDonemi',
    'kaynak',
  ],
};

const CHAT_SHOPPING_ITEM_SCHEMA = {
  type: 'object',
  properties: {
    ad: { type: 'string' },
    miktar: { type: 'string' },
    kategori: {
      type: 'string',
      description: 'sebze_meyve | et_tavuk | sut_kahvalti | bakliyat | kuru_gida | diger',
    },
    tahminiFiyatTry: { type: 'number' },
  },
  required: ['ad', 'miktar', 'kategori', 'tahminiFiyatTry'],
};

const LIVE_CHAT_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    cevap: {
      type: 'string',
      description: 'Kısa (en fazla 4-5 cümle), samimi, suçlayıcı olmayan Türkçe Şef cevabı.',
    },
    oneriYemek: CHAT_MEAL_JSON_SCHEMA,
    oneriler: {
      type: ['array', 'null'],
      description: '"Elimdekilerle ne pişirsem?" gibi isteklerde 3 yemek önerisi, yoksa null.',
      items: {
        type: 'object',
        properties: {
          ad: { type: 'string' },
          ozet: { type: 'string', description: 'Tarifin 1 kısa cümlelik özeti' },
          sureDk: { type: 'number' },
          kcal: { type: 'number' },
          protein: { type: 'number' },
          karb: { type: 'number' },
          yag: { type: 'number' },
          maliyetTry: { type: 'number' },
          malzemeler: {
            type: 'array',
            items: { type: 'string' },
            description: 'Ölçüleriyle tam malzeme listesi (ör. "200 g tavuk göğsü")',
          },
          eksik: { type: 'array', items: { type: 'string' } },
          adimlar: { type: 'array', items: { type: 'string' } },
        },
        required: [
          'ad',
          'sureDk',
          'kcal',
          'protein',
          'karb',
          'yag',
          'maliyetTry',
          'malzemeler',
          'eksik',
          'adimlar',
        ],
      },
    },
    alisverisListesi: {
      type: ['array', 'null'],
      description: '"Bu hafta ne alayım?" gibi isteklerde alışveriş listesi, yoksa null.',
      items: CHAT_SHOPPING_ITEM_SCHEMA,
    },
    eylem: {
      type: ['object', 'null'],
      properties: {
        tur: {
          type: 'string',
          description:
            'add_meal | add_shopping_items | update_water_target | update_calorie_target | update_budget',
        },
        alan: { type: 'string' },
        deger: { type: 'number' },
        neden: { type: 'string' },
        yemek: CHAT_MEAL_JSON_SCHEMA,
        urunler: {
          type: ['array', 'null'],
          items: CHAT_SHOPPING_ITEM_SCHEMA,
        },
      },
      required: ['tur', 'alan', 'neden'],
    },
  },
  required: ['cevap', 'oneriYemek', 'oneriler', 'alisverisListesi', 'eylem'],
};

const PANTRY_PARSE_SYSTEM_INSTRUCTION = `Sen Türk mutfağı ve market ürünleri konusunda uzman bir asistansın.
Kullanıcının yazdığı/konuştuğu metinden veya gönderdiği buzdolabı/tezgâh/market poşeti fotoğrafından evdeki gıda malzemelerini ayıkla.

KURALLAR:
1. Her malzemeyi ayrı bir satır olarak çıkar: ad (temiz Türkçe isim), miktar (varsa "2 adet", "500 g", "yarım kg"; belirsizse "1 adet"), kategori (SADECE: sebze_meyve | et_tavuk | sut_kahvalti | bakliyat | kuru_gida | diger), tahminiFiyatTry (Türkiye güncel ortalama TL).
2. Gıda dışı nesneleri (tabak, poşet, dolap rafı, temizlik malzemesi) kesinlikle ekleme.
3. Fotoğrafta emin olmadığın öğeleri uydurma; sadece net görünen gıdaları listele.`;

const PANTRY_PARSE_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          qtyLabel: { type: 'string' },
          category: {
            type: 'string',
            description: 'sebze_meyve | et_tavuk | sut_kahvalti | bakliyat | kuru_gida | diger',
          },
          estimatedPriceTry: { type: 'number' },
        },
        required: ['name', 'qtyLabel', 'category', 'estimatedPriceTry'],
      },
    },
  },
  required: ['items'],
};

async function generatePantryParseInteraction(input: InteractionContentInput) {
  if (typeof input === 'string') {
    return runTextJsonWithFallbacks({
      systemInstruction: PANTRY_PARSE_SYSTEM_INSTRUCTION,
      promptText: input,
      schema: PANTRY_PARSE_SCHEMA,
      primaryTimeoutMs: TEXT_TIMEOUT_MS,
    });
  }
  return runVisionJsonWithFallbacks(
    input,
    PANTRY_PARSE_SYSTEM_INSTRUCTION,
    PANTRY_PARSE_SCHEMA,
    VISION_TIMEOUT_MS
  );
}

async function generateLiveChatInteraction(promptText: string) {
  return runTextJsonWithFallbacks({
    systemInstruction: LIVE_CHAT_SYSTEM_INSTRUCTION,
    promptText,
    schema: LIVE_CHAT_RESPONSE_SCHEMA,
    primaryTimeoutMs: TEXT_TIMEOUT_MS,
  });
}

const WORKOUT_PARSE_SYSTEM_INSTRUCTION = `Sen spor fizyolojisi ve MET (Metabolic Equivalent of Task) tabanlı enerji harcaması konusunda uzman bir egzersiz koçusun.
Kullanıcının yazdığı spor/aktivite metnini analiz edip her aktivite için yakılan kaloriyi kullanıcının kilosuna (weightKg), cinsiyetine ve yaşına göre bilimsel MET formülüyle (kcal = MET × kilo_kg × saat) gerçekçi hesapla.

KURALLAR:
1. Birden fazla aktivite yazıldıysa (ör. "30 dk ağırlık ve 20 dk yürüyüş") her birini ayrı madde olarak "items" dizisine çıkar.
2. Süre belirtilmemişse aktiviteye göre makul bir varsayılan süre seç (ör. yürüyüş 30 dk, koşu 30 dk, ağırlık 45 dk, 10.000 adım ≈ 80 dk tempolu yürüyüş).
3. "intensity" SADECE "hafif" | "orta" | "yuksek" olabilir.
4. "category" SADECE "kardiyo" | "kuvvet" | "esneklik" | "gunluk" olabilir.
5. "note" en fazla 1 kısa Türkçe cümle olsun (ör. "Orta tempo ~5.5 MET üzerinden hesaplandı").
6. Gerçekçi kal: 30 dk yürüyüş 70 kg için ~140-170 kcal, 30 dk orta koşu ~300-350 kcal, 45 dk ağırlık ~200-280 kcal civarıdır; asla abartma.`;

const WORKOUT_PARSE_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Kısa temiz Türkçe aktivite adı (ör. Tempolu yürüyüş)' },
          durationMinutes: { type: 'number', description: 'Süre (dakika)' },
          intensity: { type: 'string', description: 'hafif | orta | yuksek' },
          category: { type: 'string', description: 'kardiyo | kuvvet | esneklik | gunluk' },
          caloriesBurned: { type: 'number', description: 'Yakılan toplam kalori (kcal)' },
          note: { type: 'string', description: 'Kısa hesaplama notu (en fazla 1 cümle)' },
        },
        required: ['name', 'durationMinutes', 'intensity', 'category', 'caloriesBurned', 'note'],
      },
    },
  },
  required: ['items'],
};

const VALID_WORKOUT_INTENSITIES = new Set(['hafif', 'orta', 'yuksek']);
const VALID_WORKOUT_CATEGORIES = new Set(['kardiyo', 'kuvvet', 'esneklik', 'gunluk']);

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Baseline security headers (CSP frame-ancestors preserves AI Studio preview framing while blocking arbitrary clickjacking)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Content-Security-Policy',
      "frame-ancestors 'self' https://aistudio.google.com https://*.aistudio.google.com https://*.googleusercontent.com"
    );
    next();
  });

  const jsonDefault = express.json({ limit: '100kb' });
  const jsonVision = express.json({ limit: '6mb' });
  const VISION_JSON_PATHS = new Set(['/api/ai/parse-photo', '/api/ai/parse-pantry']);

  app.use((req, res, next) => {
    if (VISION_JSON_PATHS.has(req.path)) {
      next();
      return;
    }
    jsonDefault(req, res, next);
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/barcode/:code', barcodeRateLimit, async (req, res) => {
    const code = normalizeBarcode(String(req.params.code || ''));
    if (!isValidBarcode(code)) {
      res.status(400).json({
        found: false,
        barcode: code,
        error: 'Geçerli bir barkod numarası gir (8 ile 14 rakam arası).',
      });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const offUrl = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(
        code
      )}.json?fields=product_name,product_name_tr,generic_name,generic_name_tr,brands,quantity,serving_size,serving_quantity,nutriments`;

      const response = await fetch(offUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'SofraFis/1.0 (+https://sofrafis.app)',
          Accept: 'application/json',
        },
      });

      if (!response.ok) {
        res.json({
          found: false,
          barcode: code,
          message: 'Bu barkod Open Food Facts veritabanında bulunamadı. Elle ekleyebilirsin.',
        });
        return;
      }

      const payload = (await response.json()) as {
        status?: number;
        product?: Record<string, unknown>;
      };

      if (payload.status !== 1 || !payload.product) {
        res.json({
          found: false,
          barcode: code,
          message: 'Bu barkod Open Food Facts veritabanında bulunamadı. Elle ekleyebilirsin.',
        });
        return;
      }

      const mapped = mapOpenFoodFactsProduct(code, payload.product);
      if (!mapped) {
        res.json({
          found: false,
          barcode: code,
          message: 'Ürün adı veya besin değeri eksik görünüyor. Elle ekleyebilirsin.',
        });
        return;
      }

      res.json({
        found: true,
        product: mapped,
      });
    } catch {
      res.json({
        found: false,
        barcode: code,
        message: 'Open Food Facts şu an yanıt vermedi. Ürünü elle ekleyebilirsin.',
      });
    } finally {
      clearTimeout(timer);
    }
  });

  app.get('/api/ai/access', async (req, res) => {
    const authHeader =
      typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
    if (!authHeader) {
      res.json({
        authenticated: false,
        allowed: false,
        role: 'guest',
        code: 'AUTH_REQUIRED',
      });
      return;
    }

    const check = await verifyAiCaller(req);
    if (check.ok) {
      res.json({
        authenticated: true,
        allowed: true,
        role: check.role,
        email: check.email,
      });
      return;
    }

    res.json({
      authenticated: check.status !== 401,
      allowed: false,
      role: check.status === 401 ? 'guest' : 'blocked',
      code: check.code,
      error: check.error,
    });
  });

  app.post('/api/ai/parse-text', requireAiAccess, aiRateLimit, async (req, res) => {
    try {
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      const defaultPeriod =
        typeof req.body?.defaultPeriod === 'string' && VALID_PERIODS.has(req.body.defaultPeriod)
          ? req.body.defaultPeriod
          : 'ogle';

      if (!text || text.length > 1000) {
        res.status(400).json({
          error: 'Lütfen 1 ile 1000 karakter arasında bir yemek veya alışveriş metni yaz.',
        });
        return;
      }

      const hasAnyAi = Boolean(getGeminiClient() || getGroqConfig());
      if (!hasAnyAi) {
        const localFallback = parseTextWithTurkishFoods(text, defaultPeriod);
        if (localFallback) {
          res.json({
            ...localFallback,
            usedModel: 'local_catalog',
            provider: 'local',
          });
          return;
        }
        res.status(503).json({
          code: 'API_NOT_CONFIGURED',
          error:
            'Ücretsiz AI anahtarı (.env içinde GEMINI_API_KEY veya GROQ_API_KEY) tanımlı değil. Barkod veya Elle ekleme sekmesinden hemen kaydedebilirsin.',
        });
        return;
      }

      const aiRes = await runTextJsonWithFallbacks({
        systemInstruction: PARSE_SYSTEM_INSTRUCTION,
        promptText: `Varsayılan öğün dönemi: ${defaultPeriod}.\nKullanıcı girdisi: "${text}"`,
        schema: RECEIPT_PARSE_SCHEMA,
        primaryTimeoutMs: TEXT_TIMEOUT_MS,
      });
      const parsed = parseModelJson<Record<string, unknown>>(aiRes.text.trim());
      const sanitized = sanitizeParsedReceipt(parsed, defaultPeriod);

      if (sanitized.items.length === 0) {
        const localFallback = parseTextWithTurkishFoods(text, defaultPeriod);
        if (localFallback) {
          res.json({
            ...localFallback,
            usedModel: 'local_catalog',
            provider: 'local',
          });
          return;
        }
        res.status(422).json({
          error: 'Girdiden bir yemek veya ürün çıkarılamadı. Biraz daha açık yazabilir ya da elle ekleyebilirsin.',
        });
        return;
      }

      res.json({
        ...sanitized,
        usedModel: aiRes.usedModel,
        provider: aiRes.provider,
      });
    } catch (err) {
      sendAiRouteError(
        res,
        err,
        'AI şu an yanıt veremedi. Tekrar deneyebilir ya da elle ekleme sekmesine geçebilirsin.'
      );
    }
  });

  app.post('/api/ai/parse-photo', requireAiAccess, aiRateLimit, jsonVision, async (req, res) => {
    try {
      const base64 = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64.trim() : '';
      const mimeType =
        typeof req.body?.mimeType === 'string' && req.body.mimeType.startsWith('image/')
          ? req.body.mimeType
          : 'image/jpeg';
      const hint =
        req.body?.hint === 'market_receipt' || req.body?.hint === 'meal'
          ? req.body.hint
          : 'auto';
      const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 300) : '';
      const defaultPeriod =
        typeof req.body?.defaultPeriod === 'string' && VALID_PERIODS.has(req.body.defaultPeriod)
          ? req.body.defaultPeriod
          : 'ogle';

      if (!base64 || base64.length > 5_000_000) {
        res.status(400).json({
          error: 'Geçerli bir fotoğraf seç. Çok büyük fotoğraflar otomatik küçültülür.',
        });
        return;
      }

      const hintInstruction =
        hint === 'market_receipt'
          ? 'Bu bir market veya pazar fişidir. entryKind="market_receipt" yap ve her ürünü fiyatıyla çıkar.'
          : hint === 'meal'
            ? 'Bu bir yemek/içecek fotoğrafıdır. entryKind="meal" yap ve porsiyonlara göre kalori/makro hesapla.'
            : 'Fotoğrafın bir yemek tabağı mı yoksa market/kasa fişi mi olduğunu kendin belirle.';

      const aiRes = await runVisionJsonWithFallbacks(
        [
          {
            type: 'image',
            mime_type: mimeType,
            data: base64,
          },
          {
            type: 'text',
            text: `${hintInstruction}\nVarsayılan öğün dönemi: ${defaultPeriod}.${
              note ? `\nKullanıcı notu: ${note}` : ''
            }`,
          },
        ],
        PARSE_SYSTEM_INSTRUCTION,
        RECEIPT_PARSE_SCHEMA,
        VISION_TIMEOUT_MS
      );
      const parsed = parseModelJson<Record<string, unknown>>(aiRes.text.trim());
      const sanitized = sanitizeParsedReceipt(parsed, defaultPeriod);

      if (sanitized.items.length === 0) {
        res.status(422).json({
          error: 'Fotoğraftaki ürünler net okunamadı. Daha aydınlık bir kare çekebilir veya elle ekleyebilirsin.',
        });
        return;
      }

      res.json({
        ...sanitized,
        usedModel: aiRes.usedModel,
        provider: aiRes.provider,
      });
    } catch (err) {
      sendAiRouteError(
        res,
        err,
        'Fotoğraf çözümlenemedi. Tekrar deneyebilir ya da elle ekleme sekmesine geçebilirsin.'
      );
    }
  });

  app.post('/api/ai/chef', requireAiAccess, aiRateLimit, async (req, res) => {
    try {
      const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
      if (!message || message.length > 1000) {
        res.status(400).json({
          error: 'Lütfen 1 ile 1000 karakter arasında bir tarif sorusu veya isteği yaz.',
        });
        return;
      }

      if (!getGeminiClient() && !getGroqConfig()) {
        res.status(503).json({
          code: 'API_NOT_CONFIGURED',
          error: 'AI Şef için .env içinde ücretsiz GEMINI_API_KEY veya GROQ_API_KEY tanımlı olmalı.',
        });
        return;
      }

      const ctx = req.body?.context && typeof req.body.context === 'object' ? req.body.context : {};
      const pantryList = Array.isArray(ctx.pantryItems)
        ? ctx.pantryItems
            .slice(0, 35)
            .map((p: Record<string, unknown>) =>
              typeof p?.name === 'string'
                ? `${p.name}${typeof p.qtyLabel === 'string' && p.qtyLabel ? ` (${p.qtyLabel})` : ''}`
                : ''
            )
            .filter(Boolean)
        : [];
      const allergies = Array.isArray(ctx.allergies)
        ? ctx.allergies.filter((a: unknown): a is string => typeof a === 'string' && a.trim().length > 0)
        : [];

      const history = Array.isArray(req.body?.history)
        ? req.body.history
            .slice(-10)
            .filter((h: unknown): h is Record<string, unknown> => Boolean(h && typeof h === 'object'))
            .map((h: Record<string, unknown>) => {
              const roleLabel = h.role === 'chef' ? 'Şef' : 'Kullanıcı';
              const text = typeof h.text === 'string' ? h.text.trim().slice(0, 300) : '';
              const recipeTitle =
                typeof h.recipeTitle === 'string' && h.recipeTitle.trim()
                  ? ` [Tarif: ${h.recipeTitle.trim()}]`
                  : '';
              return `${roleLabel}: ${text}${recipeTitle}`;
            })
            .filter(Boolean)
        : [];

      const activeRecipe =
        req.body?.activeRecipe && typeof req.body.activeRecipe === 'object'
          ? req.body.activeRecipe
          : null;

      const contextLines = [
        `KULLANICI PROFİLİ VE BAĞLAMI:`,
        `- Hedef: ${ctx.goal === 'lose' ? 'Kilo verme' : ctx.goal === 'gain' ? 'Kilo alma / kas' : 'Kilo koruma'}`,
        `- Günlük kalori hedefi: ${Number(ctx.targetCalories) || 1800} kcal | Bugün kalan kalori: ${Number(ctx.remainingCalories) ?? 650} kcal`,
        `- Bugün kalan protein: ${Number(ctx.remainingProtein) ?? 40} g`,
        `- Aylık kalan mutfak bütçesi: ${Number(ctx.remainingBudgetTry) ?? 5000} ₺ | Günlük harcanabilir: ${Number(ctx.dailySpendableTry) ?? 250} ₺`,
        `- Alerjiler / kesin kaçınılanlar: ${allergies.length > 0 ? allergies.join(', ') : 'Yok'}`,
        `- Kilerdeki malzemeler: ${pantryList.length > 0 ? pantryList.join(', ') : 'Kiler şu an boş'}`,
      ];

      if (activeRecipe) {
        contextLines.push(
          `\nÜZERİNDE KONUŞULAN AKTİF TARİF (kullanıcı değişiklik isterse bunu güncelle):\n${JSON.stringify(
            {
              title: activeRecipe.title,
              prepMinutes: activeRecipe.prepMinutes,
              calories: activeRecipe.calories,
              protein: activeRecipe.protein,
              estimatedCostTry: activeRecipe.estimatedCostTry,
              ingredients: activeRecipe.ingredients,
              steps: activeRecipe.steps,
            }
          )}`
        );
      }

      if (history.length > 0) {
        contextLines.push(`\nSON SOHBET GEÇMİŞİ:\n${history.join('\n')}`);
      }

      contextLines.push(`\nKULLANICININ YENİ MESAJI:\n"${message}"`);

      const aiRes = await generateChefInteraction(contextLines.join('\n'));
      const parsed = parseModelJson<unknown>(aiRes.text.trim());
      const sanitized = sanitizeChefResponse(parsed);

      res.json({
        ...sanitized,
        usedModel: aiRes.usedModel,
        provider: aiRes.provider,
      });
    } catch (err) {
      sendAiRouteError(res, err, 'AI Şef şu an yanıt veremedi. Lütfen tekrar dene.');
    }
  });

  app.post('/api/ai/parse-pantry', requireAiAccess, aiRateLimit, jsonVision, async (req, res) => {
    try {
      const mode = req.body?.mode === 'photo' ? 'photo' : 'text';

      let rawText = '';
      let usedModel = '';
      let provider: 'groq' | 'gemini' | 'local' = 'gemini';

      if (mode === 'photo') {
        const base64 = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64.trim() : '';
        const mimeType =
          typeof req.body?.mimeType === 'string' && req.body.mimeType.startsWith('image/')
            ? req.body.mimeType
            : 'image/jpeg';
        if (!base64 || base64.length > 5_000_000) {
          res.status(400).json({ error: 'Geçerli bir fotoğraf seç.' });
          return;
        }
        const aiRes = await generatePantryParseInteraction([
          { type: 'image', mime_type: mimeType, data: base64 },
          {
            type: 'text',
            text: 'Bu buzdolabı, tezgâh veya market poşeti fotoğrafındaki tüm gıda malzemelerini çıkar.',
          },
        ]);
        rawText = aiRes.text.trim();
        usedModel = aiRes.usedModel;
        provider = aiRes.provider;
      } else {
        const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
        if (!text || text.length > 1000) {
          res.status(400).json({ error: 'Lütfen en az bir malzeme yaz.' });
          return;
        }
        if (!getGeminiClient() && !getGroqConfig()) {
          const localDrafts = parseLocalPantryText(text);
          if (localDrafts.length > 0) {
            res.json({
              items: localDrafts.map((d) => ({
                name: d.name,
                qtyLabel: d.qtyLabel,
                category: d.category,
                estimatedPriceTry: d.estimatedPriceTry,
              })),
              sourceMode: 'local_catalog',
              usedModel: 'local_catalog',
              provider: 'local',
            });
            return;
          }
          res.status(503).json({
            code: 'API_NOT_CONFIGURED',
            error: 'AI anahtarı (.env GEMINI_API_KEY / GROQ_API_KEY) tanımlı değil.',
          });
          return;
        }
        const aiRes = await generatePantryParseInteraction(
          `Kullanıcının dolaba eklemek istediği metin: "${text}"`
        );
        rawText = aiRes.text.trim();
        usedModel = aiRes.usedModel;
        provider = aiRes.provider;
      }

      const parsed = parseModelJson<{ items?: unknown[] }>(rawText);
      const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
      const items = rawItems
        .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
        .map((it) => {
          const name = typeof it.name === 'string' ? it.name.trim() : '';
          const qtyLabel =
            typeof it.qtyLabel === 'string' && it.qtyLabel.trim()
              ? it.qtyLabel.trim()
              : '1 adet';
          const category = sanitizePantryCategory(it.category, name);
          const priceNum = Number(it.estimatedPriceTry);
          const estimatedPriceTry =
            Number.isFinite(priceNum) && priceNum > 0
              ? Math.min(5000, Math.round(priceNum))
              : estimateIngredientPriceTry(name);
          return { name, qtyLabel, category, estimatedPriceTry };
        })
        .filter((it) => it.name.length > 0)
        .slice(0, 30);

      if (items.length === 0) {
        res.status(422).json({
          error: 'Malzemeler net okunamadı. Biraz daha açık yazabilir ya da elle ekleyebilirsin.',
        });
        return;
      }

      res.json({ items, usedModel, provider });
    } catch (err) {
      sendAiRouteError(
        res,
        err,
        'AI şu an yanıt veremedi. Yazarak veya elle ekleyebilirsin.'
      );
    }
  });

  app.post('/api/ai/chat', requireAiAccess, aiRateLimit, async (req, res) => {
    try {
      const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
      if (!message || message.length > 1000) {
        res.status(400).json({
          error: 'Lütfen 1 ile 1000 karakter arasında bir mesaj yaz.',
        });
        return;
      }

      if (!getGeminiClient() && !getGroqConfig()) {
        res.status(503).json({
          code: 'API_NOT_CONFIGURED',
          error: 'AI anahtarı (.env içinde GEMINI_API_KEY veya GROQ_API_KEY) tanımlı değil.',
        });
        return;
      }

      const ctx = req.body?.context && typeof req.body.context === 'object' ? req.body.context : {};
      const pantryList = Array.isArray(ctx.pantryItems)
        ? ctx.pantryItems
            .slice(0, 30)
            .map((p: Record<string, unknown>) =>
              typeof p?.name === 'string'
                ? `${p.name}${typeof p.qtyLabel === 'string' && p.qtyLabel ? ` (${p.qtyLabel})` : ''}`
                : ''
            )
            .filter(Boolean)
        : [];
      const shoppingListItems = Array.isArray(ctx.shoppingList)
        ? ctx.shoppingList
            .slice(0, 25)
            .filter((s: Record<string, unknown>) => !s?.checked)
            .map((s: Record<string, unknown>) =>
              typeof s?.name === 'string'
                ? `${s.name}${typeof s.amount === 'string' && s.amount ? ` (${s.amount})` : ''}`
                : ''
            )
            .filter(Boolean)
        : [];
      const todayMealsList = Array.isArray(ctx.todayMeals)
        ? ctx.todayMeals
            .slice(0, 20)
            .map((m: Record<string, unknown>) =>
              typeof m?.name === 'string'
                ? `${m.name} (${Number(m.calories) || 0} kcal, ${Number(m.protein) || 0}g P)`
                : ''
            )
            .filter(Boolean)
        : [];
      const allergies = Array.isArray(ctx.allergies)
        ? ctx.allergies.filter((a: unknown): a is string => typeof a === 'string' && a.trim().length > 0)
        : [];

      const history = Array.isArray(req.body?.history)
        ? req.body.history
            .slice(-10)
            .filter((h: unknown): h is Record<string, unknown> => Boolean(h && typeof h === 'object'))
            .map((h: Record<string, unknown>) => {
              const roleLabel = h.role === 'chef' ? 'Şef' : 'Kullanıcı';
              const text = typeof h.text === 'string' ? h.text.trim().slice(0, 320) : '';
              const extraParts: string[] = [];
              if (typeof h.mealSummary === 'string' && h.mealSummary.trim()) {
                extraParts.push(`[Önerilen yemek: ${h.mealSummary.trim()}]`);
              }
              if (typeof h.suggestionsSummary === 'string' && h.suggestionsSummary.trim()) {
                extraParts.push(`[Önerilen tarifler: ${h.suggestionsSummary.trim()}]`);
              }
              return `${roleLabel}: ${text}${extraParts.length > 0 ? ` ${extraParts.join(' ')}` : ''}`;
            })
            .filter(Boolean)
        : [];

      const targetCalories = Number(ctx.targetCalories) || 1850;
      const consumedCalories = Number(ctx.consumedCalories) || 0;
      const remainingCalories = Number(ctx.remainingCalories) ?? targetCalories - consumedCalories;
      const bmr = Number(ctx.bmr) || 1400;
      const waterTarget = Number(ctx.waterTarget) || 8;
      const monthlyBudgetTry = Number(ctx.monthlyBudgetTry) || 12000;
      const currentHour = Number.isFinite(Number(ctx.currentHour))
        ? Math.max(0, Math.min(23, Math.round(Number(ctx.currentHour))))
        : new Date().getHours();
      const periodNow =
        currentHour < 11
          ? 'Sabah / Kahvaltı'
          : currentHour < 16
            ? 'Öğle'
            : currentHour < 21
              ? 'Akşam'
              : 'Gece / Ara öğün';

      const calorieStatusLabel =
        remainingCalories < 0
          ? `HEDEF AŞILDI (+${Math.abs(remainingCalories)} kcal fazla)`
          : `Kalan: ${remainingCalories} kcal`;

      const burnedCalories = Math.max(0, Math.round(Number(ctx.burnedWorkoutCalories) || 0));
      const todayWorkoutsList = Array.isArray(ctx.todayWorkouts)
        ? ctx.todayWorkouts
            .slice(0, 10)
            .map((w: Record<string, unknown>) =>
              typeof w?.name === 'string'
                ? `${w.name} (${Number(w.durationMinutes) || 0} dk, -${Number(w.caloriesBurned) || 0} kcal)`
                : ''
            )
            .filter(Boolean)
        : [];

      const contextLines = [
        `KULLANICI CANLI VERİLERİ (${typeof ctx.selectedDate === 'string' ? ctx.selectedDate : 'Bugün'} · Saat ~${String(currentHour).padStart(2, '0')}:00 · ${periodNow}):`,
        `- İsim: ${typeof ctx.userName === 'string' && ctx.userName ? ctx.userName : 'Kullanıcı'} | Hedef: ${
          ctx.goal === 'lose' ? 'Kilo verme' : ctx.goal === 'gain' ? 'Kilo alma / kas' : 'Kilo koruma'
        }`,
        `- Kalori: ${consumedCalories} / ${targetCalories} kcal (${calorieStatusLabel})${
          burnedCalories > 0 ? ` | Sporda yakılan: -${burnedCalories} kcal (Net: ${Math.max(0, consumedCalories - burnedCalories)} kcal)` : ''
        } | BMR alt sınırı: ${bmr} kcal`,
        `- Protein: ${Number(ctx.consumedProtein) || 0} / ${Number(ctx.targetProtein) || 100} g (Kalan: ${Number(ctx.remainingProtein) ?? 0} g)`,
        `- Kalan Karbonhidrat: ${Number(ctx.remainingCarbs) ?? 0} g | Kalan Yağ: ${Number(ctx.remainingFat) ?? 0} g`,
        `- Su: ${Number(ctx.waterGlasses) || 0} / ${waterTarget} bardak`,
        `- Bütçe: Aylık ${monthlyBudgetTry} ₺, kalan ${Number(ctx.remainingBudgetTry) ?? 0} ₺ (günlük ~${Number(ctx.dailySpendableTry) ?? 0} ₺)`,
        `- Kilo / BMI: ${Number(ctx.weightKg) || 0} kg${ctx.goalWeightKg ? ` (hedef ${Number(ctx.goalWeightKg)} kg)` : ''}${ctx.bmi ? ` | BMI ${Number(ctx.bmi)}` : ''}`,
        `- Seri: ${Number(ctx.streakDays) || 0} gün | Son 7 gün: ${typeof ctx.weeklySummary === 'string' ? ctx.weeklySummary : 'Veri toplanıyor'}`,
        `- Bugünkü öğünler: ${todayMealsList.length > 0 ? todayMealsList.join('; ') : 'Henüz öğün eklenmedi'}`,
        `- Bugünkü sporlar: ${todayWorkoutsList.length > 0 ? todayWorkoutsList.join('; ') : 'Spor kaydı yok'}`,
        `- Alerjiler (KESİN KAÇIN): ${allergies.length > 0 ? allergies.join(', ') : 'Yok'}`,
        `- Dolaptaki malzemeler: ${pantryList.length > 0 ? pantryList.join(', ') : 'Boş'}`,
        `- Alışveriş listesi (alınacaklar): ${shoppingListItems.length > 0 ? shoppingListItems.join(', ') : 'Boş'}`,
      ];

      if (history.length > 0) {
        contextLines.push(`\nSON SOHBET GEÇMİŞİ:\n${history.join('\n')}`);
      }

      const rawExplain =
        req.body?.explainRecipe && typeof req.body.explainRecipe === 'object'
          ? (req.body.explainRecipe as Record<string, unknown>)
          : null;
      const explainRecipe =
        rawExplain && typeof rawExplain.name === 'string' && rawExplain.name.trim()
          ? {
              name: rawExplain.name.trim().slice(0, 120),
              prepMinutes: Math.max(0, Math.round(Number(rawExplain.prepMinutes) || 0)),
              calories: Math.max(0, Math.round(Number(rawExplain.calories) || 0)),
              protein: Math.max(0, Math.round(Number(rawExplain.protein) || 0)),
              carbs: Math.max(0, Math.round(Number(rawExplain.carbs) || 0)),
              fat: Math.max(0, Math.round(Number(rawExplain.fat) || 0)),
              ingredients: Array.isArray(rawExplain.ingredients)
                ? rawExplain.ingredients
                    .filter((i): i is string => typeof i === 'string' && i.trim().length > 0)
                    .slice(0, 16)
                : [],
              missingIngredients: Array.isArray(rawExplain.missingIngredients)
                ? rawExplain.missingIngredients
                    .filter((i): i is string => typeof i === 'string' && i.trim().length > 0)
                    .slice(0, 12)
                : [],
              steps: Array.isArray(rawExplain.steps)
                ? rawExplain.steps
                    .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
                    .slice(0, 10)
                : [],
            }
          : null;

      if (explainRecipe) {
        contextLines.push(
          [
            `\nAÇIKLANACAK TARİF DETAYI (ÖZEL GÖREV):`,
            `- Yemek: ${explainRecipe.name} (${explainRecipe.prepMinutes} dk · ${explainRecipe.calories} kcal · ${explainRecipe.protein} g protein · ${explainRecipe.carbs} g karb · ${explainRecipe.fat} g yağ)`,
            explainRecipe.ingredients.length > 0
              ? `- Malzemeler: ${explainRecipe.ingredients.join(', ')}`
              : '',
            explainRecipe.missingIngredients.length > 0
              ? `- Eksik olabilecekler: ${explainRecipe.missingIngredients.join(', ')}`
              : '- Tüm ana malzemeler dolapta hazır',
            explainRecipe.steps.length > 0
              ? `- Temel adımlar: ${explainRecipe.steps.map((s, idx) => `${idx + 1}) ${s}`).join(' ')}`
              : '',
            `- TALİMAT: Bu yemeği doğrudan şef gibi anlat ama ASLA tek bir uzun paragraf olarak yazma. JSON "cevap" metnini mutlaka "\\n\\n" ile ayrılmış 4 net bölüme ayır:\n1) 1 cümle kısa özet\n2) "Ön hazırlık ve yapılış:" başlığı altında her adımı ayrı satırda ("1. ...\\n2. ...\\n3. ...") ver (ısı/süre/kıvam belirt)\n3) "Şefin püf noktaları:" başlığı altında her biri ayrı satırda ("• ...") 2-3 somut lezzet/kıvam sırrı yaz\n4) "Hedefe uyum:" satırında varsa eksik malzeme ikamesi ve kalan kalori/protein notunu 1-2 cümlede belirt.\nYeni öneri kartı üretme (oneriYemek/oneriler/alisverisListesi/eylem = null).`,
          ]
            .filter(Boolean)
            .join('\n')
        );
      }

      contextLines.push(`\nKULLANICININ YENİ MESAJI:\n"${message}"`);

      const promptText = contextLines.join('\n');
      const sanitizeOpts = {
        bmr,
        autoTargetBlocked: Boolean(ctx.autoTargetBlocked),
        currentCaloriesTarget: targetCalories,
        currentWaterTarget: waterTarget,
        currentMonthlyBudgetTry: monthlyBudgetTry,
      };

      const wantsStream =
        req.query?.stream === '1' ||
        (typeof req.headers.accept === 'string' &&
          req.headers.accept.includes('text/event-stream'));

      if (wantsStream) {
        let sseHeadersSent = false;
        const clientAbortController = new AbortController();
        const handleClientClose = () => {
          if (!res.writableEnded) {
            clientAbortController.abort();
          }
        };
        req.on('close', handleClientClose);

        const ensureSseHeaders = () => {
          if (sseHeadersSent || clientAbortController.signal.aborted || res.writableEnded) return;
          sseHeadersSent = true;
          res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache, no-transform');
          res.setHeader('Connection', 'keep-alive');
          res.setHeader('X-Accel-Buffering', 'no');
          res.flushHeaders?.();
        };

        try {
          const streamRes = await streamLiveChatWithFallbacks({
            systemInstruction: LIVE_CHAT_SYSTEM_INSTRUCTION,
            promptText,
            schema: LIVE_CHAT_RESPONSE_SCHEMA,
            signal: clientAbortController.signal,
            onMeta: (meta) => {
              if (clientAbortController.signal.aborted || res.writableEnded) return;
              ensureSseHeaders();
              res.write(`data: ${JSON.stringify({ type: 'meta', ...meta })}\n\n`);
            },
            onCevapDelta: (deltaSlice) => {
              if (clientAbortController.signal.aborted || res.writableEnded) return;
              ensureSseHeaders();
              res.write(`data: ${JSON.stringify({ type: 'delta', text: deltaSlice })}\n\n`);
            },
          });

          if (clientAbortController.signal.aborted || res.writableEnded) {
            return;
          }

          const parsed = parseModelJson<unknown>(streamRes.rawText.trim());
          const sanitized = sanitizeStructuredChatResponse(parsed, sanitizeOpts);
          ensureSseHeaders();
          res.write(
            `data: ${JSON.stringify({
              type: 'done',
              data: {
                ...sanitized,
                usedModel: streamRes.model,
                provider: streamRes.provider,
              },
            })}\n\n`
          );
          res.end();
          return;
        } catch (streamErr) {
          if (clientAbortController.signal.aborted || res.writableEnded) {
            return;
          }
          if (sseHeadersSent) {
            const msg =
              streamErr instanceof AiQuotaExhaustedError
                ? 'Ücretsiz AI istek limiti geçici olarak doldu.'
                : 'Şef yanıtı kesildi, lütfen tekrar dene.';
            res.write(`data: ${JSON.stringify({ type: 'error', error: msg })}\n\n`);
            res.end();
            return;
          }
          sendAiRouteError(res, streamErr, 'Şef şu an cevap veremiyor, biraz sonra tekrar dene.');
          return;
        } finally {
          req.off('close', handleClientClose);
        }
      }

      const aiRes = await generateLiveChatInteraction(promptText);
      const parsed = parseModelJson<unknown>(aiRes.text.trim());
      const sanitized = sanitizeStructuredChatResponse(parsed, sanitizeOpts);

      res.json({
        ...sanitized,
        usedModel: aiRes.usedModel,
        provider: aiRes.provider,
      });
    } catch (err) {
      sendAiRouteError(res, err, 'Şef şu an cevap veremiyor, biraz sonra tekrar dene.');
    }
  });

  const COACH_REVIEW_SYSTEM_INSTRUCTION = `Sen SofraFiş uygulamasının bilimsel, dürüst ama destekleyici AI Beslenme Koçu ve Diyetisyenisin.
Görevin kullanıcının seçtiği dönemdeki (Gün, Hafta veya Ay) gerçek öğün, makro, su, kilo ve harcama kayıtlarını inceleyip:
1. "Neyi yanlış yaptığını" net, somut ve rakamlarla (suçlamadan veya yargılamadan, doğrudan gerçeklere dayanarak) ortaya koymak,
2. İyi giden yönleri kısaca takdir etmek,
3. Hemen uygulanabilecek 2-3 pratik düzeltme adımı sunmaktır.

KURALLAR:
- Yalnızca verilen veriye dayan; hayali öğün veya sahte rakam uydurma.
- Kayıt sayısı azsa veya boş günler varsa bunu doğrudan temel bir bulgu olarak belirt ("kayıt disiplini" vb.).
- Alerji varsa aksiyon önerilerinde kesinlikle alerji içeren yiyecek önerme.
- Kaloriyi BMR altına düşüren tavsiye ASLA verme.
- Doğal, net Türkçe ("sen" dili) kullan.`;

  const COACH_REVIEW_SCHEMA = {
    type: 'object',
    properties: {
      headline: {
        type: 'string',
        description: 'Dönemin ana teşhisini özetleyen tek cümlelik net başlık.',
      },
      summary: {
        type: 'string',
        description: '2-3 cümlelik açık ve yapıcı dönem değerlendirmesi.',
      },
      mistakes: {
        type: 'array',
        description: 'Bu dönemde tespit edilen en önemli 2-4 hata veya aksaklık.',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'Kısa başlık (3-6 kelime)' },
            detail: { type: 'string', description: 'Rakamlarla açıklanan somut neden ve etkisi.' },
            severity: { type: 'string', description: 'yuksek | orta | hafif' },
          },
          required: ['title', 'detail', 'severity'],
        },
      },
      wins: {
        type: 'array',
        description: 'Bu dönemde iyi giden 1-3 somut nokta.',
        items: { type: 'string' },
      },
      actions: {
        type: 'array',
        description: 'Hemen uygulanabilecek 2-3 pratik adım.',
        items: {
          type: 'object',
          properties: {
            label: { type: 'string', description: 'Kısa eylem başlığı' },
            detail: { type: 'string', description: 'Nasıl uygulanacağının 1 cümlelik açıklaması' },
            chefPrompt: {
              type: 'string',
              description: 'İsteğe bağlı: AI Şef sohbetine gönderilebilecek kısa Türkçe istek cümlesi',
            },
          },
          required: ['label', 'detail'],
        },
      },
    },
    required: ['headline', 'summary', 'mistakes', 'wins', 'actions'],
  };

  app.post('/api/ai/coach-review', requireAiAccess, aiRateLimit, async (req, res) => {
    try {
      const periodRaw = req.body?.period;
      const period =
        periodRaw === 'gun' || periodRaw === 'hafta' || periodRaw === 'ay'
          ? periodRaw
          : 'hafta';
      const snapshot = req.body?.snapshot;
      const profileCtx = req.body?.profile;

      if (!snapshot || typeof snapshot !== 'object') {
        res.status(400).json({ error: 'Dönem verisi eksik.' });
        return;
      }

      if (!getGeminiClient() && !getGroqConfig()) {
        res.status(503).json({
          code: 'API_NOT_CONFIGURED',
          error: 'AI Koç için .env içinde ücretsiz GEMINI_API_KEY veya GROQ_API_KEY tanımlı olmalı.',
        });
        return;
      }

      const promptLines = [
        `DÖNEM: ${snapshot.periodLabel ?? period} (${snapshot.startDate ?? ''} – ${snapshot.endDate ?? ''})`,
        `PROFİL: Hedef=${profileCtx?.goal === 'lose' ? 'Kilo verme' : profileCtx?.goal === 'gain' ? 'Kilo alma / kas' : 'Kilo koruma'}, Yaş=${profileCtx?.age ?? '-'}, Kilo=${profileCtx?.weightKg ?? '-'} kg${profileCtx?.goalWeightKg ? ` (Hedef ${profileCtx.goalWeightKg} kg)` : ''}, BMR=${profileCtx?.bmr ?? '-'} kcal`,
        `ALERJİLER: ${Array.isArray(profileCtx?.allergies) && profileCtx.allergies.length > 0 ? profileCtx.allergies.join(', ') : 'Yok'}`,
        ``,
        `DÖNEM METRİKLERİ:`,
        `- Kayıtlı gün: ${snapshot.loggedDays ?? 0} / ${snapshot.totalDays ?? 7}`,
        `- Ortalama kalori: ${snapshot.avgCalories ?? 0} kcal (Günlük hedef: ${snapshot.targetCalories ?? 1850} kcal)`,
        `- Hedef üstü gün: ${snapshot.calorieOverDays ?? 0} | Çok düşük kalori günü: ${snapshot.calorieUnderDays ?? 0}`,
        `- Ortalama protein: ${snapshot.avgProtein ?? 0} g (Hedef: ${snapshot.targetProtein ?? 100} g) | Protein eksik gün: ${snapshot.proteinShortDays ?? 0}`,
        `- Ortalama Karbonhidrat: ${snapshot.avgCarbs ?? 0} g | Yağ: ${snapshot.avgFat ?? 0} g`,
        `- Ortalama Lif: ${snapshot.avgFiber ?? 0} g | Şeker: ${snapshot.avgSugar ?? 0} g | Tuz: ${snapshot.avgSalt ?? 0} g`,
        `- Ortalama su: ${snapshot.avgWaterGlasses ?? 0} / ${snapshot.waterTargetGlasses ?? 8} bardak`,
        `- Öğün kaynak dağılımı: Ev=${snapshot.homeMealsCount ?? 0}, Dışarı/Kahve=${snapshot.outsideMealsCount ?? 0}, Paket atıştırmalık=${snapshot.snackMealsCount ?? 0}`,
        `- Dönem harcaması: ${snapshot.totalSpendTry ?? 0} TL`,
        snapshot.weightStartKg && snapshot.weightEndKg
          ? `- Kilo değişimi: ${snapshot.weightStartKg} kg -> ${snapshot.weightEndKg} kg`
          : `- Dönem kilo ölçümü: Tek veya yok`,
        ``,
        `GÜNLÜK DETAYLAR:`,
        JSON.stringify(snapshot.daySummaries ?? []),
      ].join('\n');

      const aiRes = await runTextJsonWithFallbacks({
        systemInstruction: COACH_REVIEW_SYSTEM_INSTRUCTION,
        promptText: promptLines,
        schema: COACH_REVIEW_SCHEMA,
        primaryTimeoutMs: COACH_TIMEOUT_MS,
      });

      const parsed = parseModelJson<unknown>(aiRes.text.trim());
      const sanitized = sanitizeAiCoachReview(parsed, period);
      res.json({
        ...sanitized,
        usedModel: aiRes.usedModel,
        provider: aiRes.provider,
      });
    } catch (err) {
      sendAiRouteError(res, err, 'AI Koç şu an analiz oluşturamadı. Lütfen tekrar dene.');
    }
  });

  app.post('/api/ai/parse-workout', requireAiAccess, aiRateLimit, async (req, res) => {
    try {
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (!text || text.length > 500) {
        res.status(400).json({
          error: 'Lütfen yaptığın sporu kısaca yaz (ör. 45 dk tempolu yürüyüş).',
        });
        return;
      }

      const profileInput =
        req.body?.profile && typeof req.body.profile === 'object'
          ? (req.body.profile as Record<string, unknown>)
          : {};
      const rawWeight = Number(req.body?.weightKg ?? profileInput.weightKg);
      const weightKg = Number.isFinite(rawWeight) && rawWeight > 25 ? Math.round(rawWeight) : 70;
      const rawSex = req.body?.sex ?? profileInput.sex;
      const sex = rawSex === 'male' ? 'Erkek' : 'Kadın';
      const rawAge = Number(req.body?.age ?? profileInput.age);
      const age = Number.isFinite(rawAge) && rawAge > 10 ? Math.round(rawAge) : 28;
      const rawHeight = Number(req.body?.heightCm ?? profileInput.heightCm);
      const heightCm = Number.isFinite(rawHeight) && rawHeight > 100 ? Math.round(rawHeight) : 170;

      if (!getGeminiClient() && !getGroqConfig()) {
        res.status(503).json({
          code: 'API_NOT_CONFIGURED',
          error: 'AI servisi şu an yapılandırılmamış. Süreyi ve kaloriyi elle girebilirsin.',
        });
        return;
      }

      const prompt = [
        `Kullanıcı profili: ${weightKg} kg, ${heightCm} cm, ${age} yaş, ${sex}.`,
        `Yapılan spor/aktivite: "${text}"`,
      ].join('\n');

      const aiRes = await runTextJsonWithFallbacks({
        systemInstruction: WORKOUT_PARSE_SYSTEM_INSTRUCTION,
        promptText: prompt,
        schema: WORKOUT_PARSE_SCHEMA,
        primaryTimeoutMs: TEXT_TIMEOUT_MS,
      });

      const parsed = parseModelJson<{ items?: unknown[] }>(aiRes.text.trim());
      const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
      const items = rawItems
        .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
        .map((it) => {
          const name =
            typeof it.name === 'string' && it.name.trim() ? it.name.trim() : text.slice(0, 48);
          const durationMinutes = Math.max(
            5,
            Math.min(480, Math.round(Number(it.durationMinutes) || 30))
          );
          const caloriesBurned = Math.max(
            10,
            Math.min(4000, Math.round(Number(it.caloriesBurned) || 150))
          );
          const intensity =
            typeof it.intensity === 'string' && VALID_WORKOUT_INTENSITIES.has(it.intensity)
              ? (it.intensity as 'hafif' | 'orta' | 'yuksek')
              : 'orta';
          const category =
            typeof it.category === 'string' && VALID_WORKOUT_CATEGORIES.has(it.category)
              ? (it.category as 'kardiyo' | 'kuvvet' | 'esneklik' | 'gunluk')
              : 'kardiyo';
          const note = typeof it.note === 'string' ? it.note.trim().slice(0, 140) : '';
          return { name, durationMinutes, intensity, category, caloriesBurned, note };
        })
        .slice(0, 6);

      if (items.length === 0) {
        res.status(422).json({
          error: 'Aktivite çözümlenemedi. Biraz daha açık yazabilir ya da elle ekleyebilirsin.',
        });
        return;
      }

      res.json({
        items,
        source: 'ai',
        usedModel: aiRes.usedModel,
        provider: aiRes.provider,
      });
    } catch (err) {
      sendAiRouteError(
        res,
        err,
        'AI şu an yanıt veremedi. Tekrar deneyebilir ya da elle ekleyebilirsin.'
      );
    }
  });

  // ---------------------------------------------------------------------------
  // Live Web Recipe Grounding (isolated to this route to preserve search quota)
  // ---------------------------------------------------------------------------
  interface WebRecipeCacheEntry {
    expiresAt: number;
    payload: {
      cevap: string;
      recipes: ChatRecipeSuggestion[];
      verifiedFromWeb: boolean;
      sourceNote?: string;
      webSearchQueries: string[];
      searchSuggestions: Array<{ query: string; url: string }>;
      usedModel?: string;
      provider?: 'groq' | 'gemini' | 'local';
    };
  }

  const WEB_RECIPE_CACHE_MAX = 200;
  const webRecipeCache = new Map<string, WebRecipeCacheEntry>();

  const getCachedWebRecipe = (key: string): WebRecipeCacheEntry['payload'] | null => {
    const entry = webRecipeCache.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      webRecipeCache.delete(key);
      return null;
    }
    return entry.payload;
  };

  const setCachedWebRecipe = (key: string, payload: WebRecipeCacheEntry['payload']) => {
    const now = Date.now();
    if (webRecipeCache.size >= WEB_RECIPE_CACHE_MAX) {
      for (const [k, v] of webRecipeCache.entries()) {
        if (v.expiresAt <= now) {
          webRecipeCache.delete(k);
        }
      }
      if (webRecipeCache.size >= WEB_RECIPE_CACHE_MAX) {
        const oldestKey = webRecipeCache.keys().next().value;
        if (oldestKey) webRecipeCache.delete(oldestKey);
      }
    }
    webRecipeCache.set(key, {
      expiresAt: now + WEB_RECIPE_CACHE_TTL_MS,
      payload,
    });
  };

  const WEB_RECIPES_SCHEMA: Record<string, unknown> = {
    type: 'object',
    properties: {
      cevap: {
        type: 'string',
        description: 'Kısa, samimi ve Türkçe 1-3 cümlelik özet.',
      },
      recipes: {
        type: 'array',
        description: 'En fazla 3 uygulanabilir Türkçe tarif önerisi.',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            summary: { type: 'string' },
            prepMinutes: { type: 'number' },
            calories: { type: 'number' },
            protein: { type: 'number' },
            carbs: { type: 'number' },
            fat: { type: 'number' },
            estimatedCostTry: { type: 'number' },
            ingredients: { type: 'array', items: { type: 'string' } },
            missingIngredients: { type: 'array', items: { type: 'string' } },
            steps: { type: 'array', items: { type: 'string' } },
            period: {
              type: 'string',
              enum: ['kahvalti', 'ogle', 'aksam', 'ara_ogun'],
            },
            sourceIndex: {
              type: 'number',
              description: 'Kullandığın web kaynağının sırası (0 tabanlı). URL uydurma.',
            },
          },
          required: [
            'name',
            'prepMinutes',
            'calories',
            'protein',
            'carbs',
            'fat',
            'ingredients',
            'steps',
          ],
        },
      },
    },
    required: ['cevap', 'recipes'],
  };

  app.post('/api/ai/web-recipes', requireAiAccess, aiRateLimit, async (req, res) => {
    try {
      const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
      const rawExplicitUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';

      if ((!rawQuery && !rawExplicitUrl) || rawQuery.length > 500 || rawExplicitUrl.length > 1000) {
        res.status(400).json({
          error: 'Lütfen aranacak tarif için kısa bir ifade veya geçerli bir tarif bağlantısı gir.',
        });
        return;
      }

      if (rawExplicitUrl && !isSafeHttpUrl(rawExplicitUrl)) {
        res.status(400).json({
          error: 'Yalnızca herkese açık http veya https tarif bağlantıları destekleniyor.',
        });
        return;
      }

      const detectedUrl = rawExplicitUrl || extractExplicitRecipeUrl(rawQuery);
      const queryText = rawQuery || `${detectedUrl} tarifini özetle ve makrolarını çıkar`;

      const ctx = req.body?.context && typeof req.body.context === 'object' ? req.body.context : {};
      const allergies = Array.isArray(ctx.allergies)
        ? ctx.allergies
            .filter((a: unknown): a is string => typeof a === 'string' && a.trim().length > 0)
            .slice(0, 20)
        : [];
      const pantryItems: PantryItem[] = Array.isArray(ctx.pantryItems)
        ? ctx.pantryItems
            .slice(0, 40)
            .filter((p: unknown): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
            .map((p: Record<string, unknown>, idx: number) => ({
              id: typeof p.id === 'string' ? p.id : `p-${idx}`,
              name: typeof p.name === 'string' ? p.name.trim() : '',
              qtyLabel: typeof p.qtyLabel === 'string' ? p.qtyLabel : '',
              priceTry: Number(p.priceTry) || 0,
              addedDate: typeof p.addedDate === 'string' ? p.addedDate : '',
            }))
            .filter((p: PantryItem) => p.name.length > 0)
        : [];

      const remainingCalories = Number(ctx.remainingCalories);
      const remainingProtein = Number(ctx.remainingProtein);
      const remainingBudgetTry = Number(ctx.remainingBudgetTry);

      const cacheKey = buildWebRecipeCacheKey({
        query: queryText,
        allergies,
        pantryItems,
        url: detectedUrl,
      });

      const cached = getCachedWebRecipe(cacheKey);
      if (cached) {
        res.json({
          ...cached,
          cached: true,
        });
        return;
      }

      const pantryNames = pantryItems.map((p) => p.name).slice(0, 30);
      const systemInstruction = [
        'Sen SofraFiş için çalışan Türkçe beslenme ve tarif asistanısın.',
        'Gerçek, güvenilir Türkçe/uluslararası yemek tarif sitelerinden (ör. yemek.com, nefisyemektarifleri.com, lezzet.com.tr, bbcgoodfood.com vb.) araştırıp uygulanabilir en fazla 3 tarif döndür.',
        'ASLA uydurma URL veya kaynak yazma. Web kaynağı doğrulaması sistem tarafından ayrıca yapılacaktır.',
        'Her tarif için 1 porsiyon gerçekçi kalori, protein, karbonhidrat, yağ (4P + 4K + 9Y ile tutarlı), hazırlama süresi (dk), yaklaşık maliyet (TL), tüm malzemeler ve adım adım yapılış ver.',
        allergies.length > 0
          ? `KESİN KURAL: Kullanıcının şu alerjileri/kısıtları var, bunları içeren HİÇBİR tarif önerme: ${allergies.join(', ')}.`
          : '',
      ]
        .filter(Boolean)
        .join('\n');

      const promptLines = [
        `İstek: ${queryText}`,
        detectedUrl ? `İncelenecek tarif bağlantısı: ${detectedUrl}` : '',
        pantryNames.length > 0 ? `Evdeki dolap malzemeleri: ${pantryNames.join(', ')}` : 'Evdeki dolap listesi boş.',
        Number.isFinite(remainingCalories) && remainingCalories > 0
          ? `Kalan günlük kalori: yaklaşık ${Math.round(remainingCalories)} kcal`
          : '',
        Number.isFinite(remainingProtein) && remainingProtein > 0
          ? `Kalan günlük protein hedefi: yaklaşık ${Math.round(remainingProtein)} g`
          : '',
        Number.isFinite(remainingBudgetTry) && remainingBudgetTry > 0
          ? `Kalan aylık mutfak bütçesi: yaklaşık ${Math.round(remainingBudgetTry)} TL`
          : '',
      ].filter(Boolean);
      const promptText = promptLines.join('\n');

      const ai = getGeminiClient();
      const groq = getGroqConfig();

      if (!ai && !groq) {
        res.status(503).json({
          code: 'API_NOT_CONFIGURED',
          error: 'Web tarif araması için GEMINI_API_KEY veya GROQ_API_KEY tanımlı değil.',
        });
        return;
      }

      // 1) Primary: Gemini Interactions API with isolated google_search (+ url_context if URL given)
      if (ai) {
        const groundedModels = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'];
        const tools: Array<{ type: 'google_search' } | { type: 'url_context' }> = [
          { type: 'google_search' },
        ];
        if (detectedUrl) {
          tools.push({ type: 'url_context' });
        }

        for (const model of groundedModels) {
          try {
            console.log(
              `[AI][WebRecipes][Gemini] Model: ${model} (tools=${tools.map((t) => t.type).join('+')}, timeout=${UPSTREAM_GROUNDED_TIMEOUT_MS}ms)`
            );
            const interaction = await ai.interactions.create(
              {
                model,
                store: false,
                system_instruction: systemInstruction,
                input: promptText,
                tools,
                response_format: {
                  type: 'text',
                  mime_type: 'application/json',
                  schema: WEB_RECIPES_SCHEMA,
                },
              },
              {
                timeout: UPSTREAM_GROUNDED_TIMEOUT_MS,
                maxRetries: 0,
              }
            );

            const interactionLike = interaction as {
              output_text?: string;
              outputs?: Array<{ type?: string; text?: string }>;
              steps?: unknown;
              grounding_metadata?: { web_search_queries?: unknown };
              groundingMetadata?: { webSearchQueries?: unknown };
            };
            const rawText = extractInteractionText(interactionLike);
            if (!rawText) {
              throw new Error(`Empty web recipe response from ${model}`);
            }

            const parsed = parseModelJson<{ cevap?: unknown; recipes?: unknown }>(rawText);
            const verifiedCitations = extractVerifiedCitationsFromSteps(interactionLike.steps);
            const webSearchQueries = extractSearchQueriesFromSteps(
              interactionLike.steps,
              interactionLike.grounding_metadata?.web_search_queries ??
                interactionLike.groundingMetadata?.webSearchQueries
            );
            const searchSuggestions = buildSearchSuggestionLinks(webSearchQueries);
            const verifiedFromWeb = verifiedCitations.length > 0;

            const recipes = sanitizeWebRecipes({
              rawRecipes: parsed.recipes,
              verifiedCitations,
              verifiedFromWeb,
              allergies,
              pantryItems,
            });

            if (recipes.length === 0) {
              throw new Error(`No allergy-safe recipes returned from ${model}`);
            }

            const cevap =
              typeof parsed.cevap === 'string' && parsed.cevap.trim()
                ? parsed.cevap.trim().slice(0, 600)
                : verifiedFromWeb
                  ? 'Web kaynaklarından doğrulanan tarifleri senin için hazırladım.'
                  : 'İsteğine uygun tarifleri hazırladım.';

            const payload: WebRecipeCacheEntry['payload'] = {
              cevap,
              recipes,
              verifiedFromWeb,
              sourceNote: verifiedFromWeb ? undefined : WEB_RECIPE_UNVERIFIED_NOTE,
              webSearchQueries,
              searchSuggestions,
              usedModel: model,
              provider: 'gemini',
            };

            if (verifiedFromWeb) {
              setCachedWebRecipe(cacheKey, payload);
            }

            res.json({
              ...payload,
              cached: false,
            });
            return;
          } catch (err) {
            console.log(
              `[AI][WebRecipes][Gemini] ${model} başarısız, sonraki adıma geçiliyor:`,
              err instanceof Error ? err.message.slice(0, 140) : String(err)
            );
          }
        }
      }

      // 2) Multi-provider Fallback (Groq-first -> Gemini standard without google_search)
      const fallbackRes = await runTextJsonWithFallbacks({
        systemInstruction: `${systemInstruction}\nNot: Canlı web aramasına şu an erişilemiyor; kendi bilginle en iyi tarifleri öner ve kesinlikle URL ekleme.`,
        promptText,
        schema: WEB_RECIPES_SCHEMA,
        primaryTimeoutMs: TEXT_TIMEOUT_MS,
      });

      const parsedFallback = parseModelJson<{ cevap?: unknown; recipes?: unknown }>(
        fallbackRes.text
      );
      const fallbackRecipes = sanitizeWebRecipes({
        rawRecipes: parsedFallback.recipes,
        verifiedCitations: [],
        verifiedFromWeb: false,
        allergies,
        pantryItems,
      });

      if (fallbackRecipes.length === 0) {
        res.status(422).json({
          error: 'Şu an uygun tarif üretilemedi. Farklı bir arama veya malzeme deneyebilirsin.',
        });
        return;
      }

      const fallbackCevap =
        typeof parsedFallback.cevap === 'string' && parsedFallback.cevap.trim()
          ? parsedFallback.cevap.trim().slice(0, 600)
          : 'Canlı web kaynağına şu an ulaşılamadı; isteğine uygun AI önerilerini hazırladım.';

      res.json({
        cevap: fallbackCevap,
        recipes: fallbackRecipes,
        verifiedFromWeb: false,
        sourceNote: WEB_RECIPE_UNVERIFIED_NOTE,
        webSearchQueries: [],
        searchSuggestions: [],
        usedModel: fallbackRes.usedModel,
        provider: fallbackRes.provider,
        cached: false,
      });
    } catch (err) {
      sendAiRouteError(
        res,
        err,
        'Web tarif araması şu an tamamlanamadı. Biraz sonra tekrar deneyebilirsin.'
      );
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SofraFiş server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
