import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase.ts';
import { formatAiModelLabel, type AiProviderName } from './aiModelLabels.ts';

export { formatAiModelLabel, type AiProviderName };

export const AI_OWNER_EMAIL = 'erncobn@gmail.com';

export interface AiAccessStatus {
  authenticated: boolean;
  allowed: boolean;
  role: 'owner' | 'allowed' | 'blocked' | 'guest';
  email?: string;
  code?: string;
  error?: string;
}

export interface AiAllowlistRecord {
  emailHash: string;
  email: string;
  note: string | null;
  addedByUid: string;
  addedByEmail: string;
  createdAtMs: number;
}

export class AiClientError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(code: string, status: number, message: string) {
    super(message);
    this.name = 'AiClientError';
    this.code = code;
    this.status = status;
  }
}

export function normalizeAllowlistEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmailAddress(email: string): boolean {
  const normalized = normalizeAllowlistEmail(email);
  if (!normalized || normalized.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized);
}

export function isAiOwnerUser(
  user: { email?: string | null; emailVerified?: boolean } | null | undefined
): boolean {
  if (!user || user.emailVerified !== true || !user.email) return false;
  return normalizeAllowlistEmail(user.email) === AI_OWNER_EMAIL;
}

export async function hashAllowlistEmail(email: string): Promise<string> {
  const normalized = normalizeAllowlistEmail(email);
  const bytes = new TextEncoder().encode(normalized);
  if (typeof globalThis.crypto?.subtle?.digest === 'function') {
    const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  throw new Error('SHA-256 hashing unavailable in this environment.');
}

export async function getBearerTokenOrThrow(): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new AiClientError(
      'AUTH_REQUIRED',
      401,
      'AI özelliklerini kullanmak için Google hesabınla giriş yapmalısın.'
    );
  }
  return user.getIdToken();
}

const MAX_TRANSIENT_RETRIES = 1;
const BACKOFF_BASE_MS = 350;

function sleepWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function isTransientRetryableResponse(resp: Response): Promise<{ retry: boolean; retryAfterMs?: number }> {
  if (resp.status !== 429 && resp.status !== 503) {
    return { retry: false };
  }
  const cloned = resp.clone();
  const payload = (await cloned.json().catch(() => ({}))) as { code?: string };
  // Never burn backoff retries when quota is already exhausted or upstream failed fast
  if (payload.code === 'QUOTA_EXCEEDED' || payload.code === 'DAILY_QUOTA_EXCEEDED') {
    return { retry: false };
  }
  const retryAfterHeader = Number(resp.headers.get('retry-after'));
  const retryAfterMs =
    Number.isFinite(retryAfterHeader) && retryAfterHeader > 0 && retryAfterHeader <= 2
      ? Math.round(retryAfterHeader * 1000)
      : undefined;
  return { retry: true, retryAfterMs };
}

export async function authorizedAiFetch(
  url: string,
  init: RequestInit & { timeoutMs?: number; noRetry?: boolean } = {}
): Promise<Response> {
  const token = await getBearerTokenOrThrow();
  const { timeoutMs = 25_000, noRetry = false, headers, signal: externalSignal, ...rest } = init;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  try {
    const mergedHeaders = new Headers(headers);
    mergedHeaders.set('Authorization', `Bearer ${token}`);
    if (!mergedHeaders.has('Content-Type') && rest.body) {
      mergedHeaders.set('Content-Type', 'application/json');
    }

    const maxRetries = noRetry ? 0 : MAX_TRANSIENT_RETRIES;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      const resp = await fetch(url, {
        ...rest,
        headers: mergedHeaders,
        signal: controller.signal,
      });

      if (attempt === maxRetries) {
        return resp;
      }

      const retryCheck = await isTransientRetryableResponse(resp);
      if (!retryCheck.retry) {
        return resp;
      }

      const jitter = Math.round(Math.random() * 150);
      const waitMs =
        retryCheck.retryAfterMs ?? Math.min(1_500, BACKOFF_BASE_MS * Math.pow(2, attempt) + jitter);
      await sleepWithAbort(waitMs, controller.signal);
    }

    return await fetch(url, {
      ...rest,
      headers: mergedHeaders,
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export async function readAiJsonOrThrow<T>(resp: Response, fallbackError: string): Promise<T> {
  const data = (await resp.json().catch(() => ({}))) as T & {
    error?: string;
    code?: string;
  };
  if (!resp.ok) {
    const msg = typeof data.error === 'string' && data.error.trim() ? data.error : fallbackError;
    const code = typeof data.code === 'string' ? data.code : `HTTP_${resp.status}`;
    throw new AiClientError(code, resp.status, msg);
  }
  return data;
}

export async function readAiStreamOrJson<T>(
  resp: Response,
  fallbackError: string,
  onDelta: (accumulatedText: string, deltaSlice: string) => void,
  onMeta?: (meta: { usedModel?: string; provider?: AiProviderName }) => void
): Promise<T> {
  if (!resp.ok) {
    return readAiJsonOrThrow<T>(resp, fallbackError);
  }

  const contentType = resp.headers.get('content-type') || '';
  if (!contentType.includes('text/event-stream') || !resp.body) {
    return readAiJsonOrThrow<T>(resp, fallbackError);
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let sseBuffer = '';
  let accumulated = '';
  let finalData: T | null = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    sseBuffer += decoder.decode(value, { stream: true });

    let newlineIdx = sseBuffer.indexOf('\n');
    while (newlineIdx !== -1) {
      const line = sseBuffer.slice(0, newlineIdx).trim();
      sseBuffer = sseBuffer.slice(newlineIdx + 1);
      newlineIdx = sseBuffer.indexOf('\n');

      if (!line.startsWith('data:')) continue;
      const jsonStr = line.slice(5).trim();
      if (!jsonStr) continue;

      let event: {
        type?: string;
        text?: string;
        data?: T;
        error?: string;
        usedModel?: string;
        provider?: AiProviderName;
      };
      try {
        event = JSON.parse(jsonStr) as {
          type?: string;
          text?: string;
          data?: T;
          error?: string;
          usedModel?: string;
          provider?: AiProviderName;
        };
      } catch {
        continue;
      }

      if (event.type === 'meta') {
        onMeta?.({ usedModel: event.usedModel, provider: event.provider });
      } else if (event.type === 'delta' && typeof event.text === 'string' && event.text.length > 0) {
        accumulated += event.text;
        onDelta(accumulated, event.text);
      } else if (event.type === 'done' && event.data !== undefined) {
        finalData = event.data;
      } else if (event.type === 'error') {
        throw new AiClientError('STREAM_ERROR', 502, event.error || fallbackError);
      }
    }
  }

  if (finalData !== null) {
    return finalData;
  }

  throw new AiClientError('STREAM_INCOMPLETE', 502, fallbackError);
}

export async function fetchAiAccessStatus(): Promise<AiAccessStatus> {
  const user = auth.currentUser;
  if (!user) {
    return {
      authenticated: false,
      allowed: false,
      role: 'guest',
      code: 'AUTH_REQUIRED',
      error: 'AI özelliklerini kullanmak için Google hesabınla giriş yapmalısın.',
    };
  }
  try {
    const token = await user.getIdToken();
    const resp = await fetch('/api/ai/access', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    if (!resp.ok) {
      return {
        authenticated: true,
        allowed: false,
        role: 'blocked',
        email: user.email ?? undefined,
        code: `HTTP_${resp.status}`,
        error: 'Erişim durumu şu an doğrulanamadı.',
      };
    }
    return (await resp.json()) as AiAccessStatus;
  } catch {
    return {
      authenticated: true,
      allowed: false,
      role: 'blocked',
      email: user.email ?? undefined,
      code: 'NETWORK_ERROR',
      error: 'Sunucuya bağlanılamadı.',
    };
  }
}

export async function listAiAllowlist(ownerEmail: string): Promise<AiAllowlistRecord[]> {
  const normalizedOwner = normalizeAllowlistEmail(ownerEmail);
  const path = 'ai_allowlist';
  try {
    const q = query(
      collection(db, path),
      where('addedByEmail', '==', normalizedOwner),
      limit(50)
    );
    const snap = await getDocs(q);
    const rows: AiAllowlistRecord[] = snap.docs.map((docSnap) => {
      const data = docSnap.data() as Record<string, unknown>;
      const createdAt = data.createdAt as { toMillis?: () => number } | undefined;
      return {
        emailHash: typeof data.emailHash === 'string' ? data.emailHash : docSnap.id,
        email: typeof data.email === 'string' ? data.email : '',
        note: typeof data.note === 'string' && data.note.trim() ? data.note.trim() : null,
        addedByUid: typeof data.addedByUid === 'string' ? data.addedByUid : '',
        addedByEmail: typeof data.addedByEmail === 'string' ? data.addedByEmail : '',
        createdAtMs: typeof createdAt?.toMillis === 'function' ? createdAt.toMillis() : 0,
      };
    });
    return rows.sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function grantAiAllowlistAccess(params: {
  ownerUid: string;
  ownerEmail: string;
  targetEmail: string;
  note?: string;
}): Promise<AiAllowlistRecord> {
  const normalizedTarget = normalizeAllowlistEmail(params.targetEmail);
  if (!isValidEmailAddress(normalizedTarget)) {
    throw new Error('Geçerli bir e-posta adresi gir.');
  }
  if (normalizedTarget === AI_OWNER_EMAIL) {
    throw new Error('Sahip hesabı zaten kalıcı olarak yetkili.');
  }

  const emailHash = await hashAllowlistEmail(normalizedTarget);
  const path = `ai_allowlist/${emailHash}`;
  const cleanNote = params.note?.trim() ? params.note.trim().slice(0, 80) : null;
  const normalizedOwner = normalizeAllowlistEmail(params.ownerEmail);

  try {
    await setDoc(doc(db, 'ai_allowlist', emailHash), {
      emailHash,
      email: normalizedTarget,
      note: cleanNote,
      addedByUid: params.ownerUid,
      addedByEmail: normalizedOwner,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      emailHash,
      email: normalizedTarget,
      note: cleanNote,
      addedByUid: params.ownerUid,
      addedByEmail: normalizedOwner,
      createdAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function revokeAiAllowlistAccess(emailHash: string): Promise<void> {
  const path = `ai_allowlist/${emailHash}`;
  try {
    await deleteDoc(doc(db, 'ai_allowlist', emailHash));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
