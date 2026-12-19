export type AiProviderName = 'groq' | 'gemini' | 'local';

const MODEL_DISPLAY_LABELS: Record<string, string> = {
  'gemini-4-hydrogen': 'Gemini 4 Hydrogen',
  'gemini-3.5-flash-lite': 'Gemini 3.5 Lite',
  'gemini-3.8-flash': 'Gemini 3.8 Flash',
  'gemini-3.5-flash': 'Gemini 3.5 Flash',
  'qwen/qwen3.8-27b': 'Qwen 3.8 (27B)',
  'qwen3.8-27b': 'Qwen 3.8 (27B)',
  'openai/gpt-oss-120b': 'GPT-OSS (120B)',
  'openai/gpt-oss-20b': 'GPT-OSS (20B)',
  'llama-3.3-70b-versatile': 'Llama 3.3 (70B)',
  'qwen/qwen3-32b': 'Qwen 3 (32B)',
  'deepseek-r1-distill-llama-70b': 'DeepSeek R1 (70B)',
  'llama-3.1-70b-versatile': 'Llama 3.1 (70B)',
  'mixtral-8x7b-32768': 'Mixtral (8x7B)',
  'llama-3.1-8b-instant': 'Llama 3.1 (8B)',
  'gemma2-9b-it': 'Gemma 2 (9B)',
  'local_catalog': 'Yerel Katalog',
};

/**
 * Converts internal API model identifiers into concise user-friendly labels.
 */
export function formatAiModelLabel(modelId?: string | null): string | null {
  if (!modelId || typeof modelId !== 'string') return null;
  const trimmed = modelId.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (MODEL_DISPLAY_LABELS[lower]) {
    return MODEL_DISPLAY_LABELS[lower];
  }

  // Fallback clean formatting for dynamically discovered models
  const withoutOrg = trimmed.includes('/') ? trimmed.split('/').pop() || trimmed : trimmed;
  return withoutOrg
    .replace(/-instruct$|-versatile$|-instant$/i, '')
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}
