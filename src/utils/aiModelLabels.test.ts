import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatAiModelLabel } from './aiModelLabels.ts';

describe('formatAiModelLabel', () => {
  it('maps core Gemini and Groq model IDs to exact user-friendly labels', () => {
    assert.equal(formatAiModelLabel('gemini-4-hydrogen'), 'Gemini 4 Hydrogen');
    assert.equal(formatAiModelLabel('gemini-3.5-flash-lite'), 'Gemini 3.5 Lite');
    assert.equal(formatAiModelLabel('qwen/qwen3.8-27b'), 'Qwen 3.8 (27B)');
    assert.equal(formatAiModelLabel('openai/gpt-oss-120b'), 'GPT-OSS (120B)');
    assert.equal(formatAiModelLabel('openai/gpt-oss-20b'), 'GPT-OSS (20B)');
  });

  it('returns null for empty inputs and formats unknown IDs cleanly', () => {
    assert.equal(formatAiModelLabel(undefined), null);
    assert.equal(formatAiModelLabel(''), null);
    assert.equal(formatAiModelLabel('meta-llama/llama-4-scout'), 'Llama 4 Scout');
  });
});
