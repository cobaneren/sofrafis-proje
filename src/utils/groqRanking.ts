const NON_CHAT_EXCLUDED_PATTERNS = [
  'whisper',
  'tts',
  'guard',
  'vision',
  'safeguard',
  'orpheus',
  'playai',
  'embed',
  'rerank',
  'moderation',
];

const SMALL_PARAM_REGEX = /(?:^|[^0-9x])(7b|8b|9b)\b/;

const EXACT_HIERARCHY_SCORES: Record<string, number> = {
  // 1. Sıra: Hız + Kalite Dengesi (Metin & Sohbet Öncelikli)
  'qwen/qwen3.8-27b': 10000,
  'qwen3.8-27b': 9900,
  // 2. Sıra
  'openai/gpt-oss-120b': 9500,
  // 3. Sıra
  'openai/gpt-oss-20b': 9000,
  // 4. Ek yüksek kapasiteli yedekler
  'llama-3.3-70b-versatile': 8000,
  'qwen/qwen3-32b': 7500,
  'deepseek-r1-distill-llama-70b': 7000,
  'llama-3.1-70b-versatile': 6900,
  'mixtral-8x7b-32768': 6500,
  // Son Çare (8B / 9B)
  'llama-3.1-8b-instant': 200,
  'gemma2-9b-it': 150,
};

export function isGroqNonChatModel(id: string): boolean {
  const lower = id.toLowerCase();
  return NON_CHAT_EXCLUDED_PATTERNS.some((pat) => lower.includes(pat));
}

export function isGroqSmallLastResortModel(id: string): boolean {
  const lower = id.toLowerCase();
  if (lower === 'mixtral-8x7b-32768' || lower.includes('8x7b')) return false;
  return SMALL_PARAM_REGEX.test(lower) || lower.includes('gemma');
}

export function supportsGroqReasoningEffort(id: string): boolean {
  const lower = id.toLowerCase();
  return (
    lower.includes('qwen') ||
    lower.includes('gpt-oss') ||
    lower.includes('deepseek-r1')
  );
}

export function scoreGroqModelQuality(id: string): number {
  const lower = id.trim().toLowerCase();
  if (!lower || isGroqNonChatModel(lower)) return -1;

  if (EXACT_HIERARCHY_SCORES[lower] !== undefined) {
    return EXACT_HIERARCHY_SCORES[lower];
  }

  // Son Çare: small models (8B / 9B / 7B / gemma)
  if (isGroqSmallLastResortModel(lower)) {
    if (/(?:^|[^0-9])9b\b/.test(lower)) return 140;
    if (/(?:^|[^0-9])8b\b/.test(lower)) return 120;
    if (/(?:^|[^0-9x])7b\b/.test(lower)) return 100;
    return 80;
  }

  // Other 70B+ models
  const paramMatch = lower.match(/(\d+)b\b/);
  const paramB = paramMatch ? Number(paramMatch[1]) : 0;
  if (paramB >= 70 || lower.includes('120b') || lower.includes('70b')) {
    return 6700 + Math.min(200, paramB);
  }

  // Other 27B / 32B / Mixtral models
  if (paramB >= 27 || lower.includes('32b') || lower.includes('27b') || lower.includes('mixtral')) {
    return 6000 + Math.min(350, paramB);
  }

  // Mid-tier models (e.g. 17b / 20b) stay above small 8B/9B last-resort models
  let score = 4000 + Math.min(1000, paramB * 20);
  if (lower.includes('versatile')) score += 200;
  if (lower.includes('instant') || lower.includes('mini')) score -= 100;
  return score;
}

/**
 * Task-Based Routing Groq chat hierarchy (speed + quality balance):
 * 1. `qwen/qwen3.8-27b`
 * 2. `openai/gpt-oss-120b`
 * 3. `openai/gpt-oss-20b`
 * 4. Fallbacks (`llama-3.3-70b-versatile`, `qwen/qwen3-32b`, 70B+/32B/Mixtral)
 * 5. Last resort: small 8B/9B models (`llama-3.1-8b-instant`, `gemma2-9b-it`)
 * Strictly excludes `whisper`, `tts`, `guard`, `vision`, and other non-chat models.
 */
export function rankGroqChatModels(modelIds: string[]): string[] {
  const uniqueChat = [...new Set(modelIds.map((m) => m.trim()).filter(Boolean))].filter(
    (id) => !isGroqNonChatModel(id)
  );

  const primaryModels = uniqueChat.filter((id) => !isGroqSmallLastResortModel(id));
  const smallModels = uniqueChat.filter((id) => isGroqSmallLastResortModel(id));

  primaryModels.sort((a, b) => scoreGroqModelQuality(b) - scoreGroqModelQuality(a));
  smallModels.sort((a, b) => scoreGroqModelQuality(b) - scoreGroqModelQuality(a));

  return [...primaryModels, ...smallModels];
}
