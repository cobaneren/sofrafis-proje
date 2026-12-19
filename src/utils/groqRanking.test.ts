import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isGroqNonChatModel,
  isGroqSmallLastResortModel,
  rankGroqChatModels,
  supportsGroqReasoningEffort,
} from './groqRanking.ts';

describe('Groq task-based speed & quality hierarchy', () => {
  it('excludes whisper, tts, guard, vision, and other non-chat models strictly', () => {
    const ranked = rankGroqChatModels([
      'whisper-large-v3',
      'playai-tts',
      'meta-llama/llama-guard-4-12b',
      'llama-3.2-90b-vision-preview',
      'llama-3.1-8b-instant',
      'qwen/qwen3.8-27b',
    ]);

    assert.equal(isGroqNonChatModel('whisper-large-v3'), true);
    assert.equal(isGroqNonChatModel('playai-tts'), true);
    assert.equal(isGroqNonChatModel('meta-llama/llama-guard-4-12b'), true);
    assert.equal(isGroqNonChatModel('llama-3.2-90b-vision-preview'), true);
    assert.deepEqual(ranked, ['qwen/qwen3.8-27b', 'llama-3.1-8b-instant']);
  });

  it('prioritizes qwen/qwen3.8-27b, openai/gpt-oss-120b, openai/gpt-oss-20b first', () => {
    const ranked = rankGroqChatModels([
      'gemma2-9b-it',
      'llama-3.1-8b-instant',
      'mixtral-8x7b-32768',
      'llama-3.3-70b-versatile',
      'openai/gpt-oss-20b',
      'openai/gpt-oss-120b',
      'qwen/qwen3.8-27b',
    ]);

    assert.deepEqual(ranked, [
      'qwen/qwen3.8-27b',
      'openai/gpt-oss-120b',
      'openai/gpt-oss-20b',
      'llama-3.3-70b-versatile',
      'mixtral-8x7b-32768',
      'llama-3.1-8b-instant',
      'gemma2-9b-it',
    ]);
  });

  it('places other 70B+ and 32B models above 8B/9B small models', () => {
    const ranked = rankGroqChatModels([
      'gemma2-9b-it',
      'llama-3.1-8b-instant',
      'custom-32b-instruct',
      'custom-70b-chat',
    ]);

    assert.equal(ranked[0], 'custom-70b-chat');
    assert.equal(ranked[1], 'custom-32b-instruct');
    assert.equal(isGroqSmallLastResortModel(ranked[2]), true);
    assert.equal(isGroqSmallLastResortModel(ranked[3]), true);
  });

  it('detects reasoning_effort support accurately', () => {
    assert.equal(supportsGroqReasoningEffort('qwen/qwen3.8-27b'), true);
    assert.equal(supportsGroqReasoningEffort('openai/gpt-oss-120b'), true);
    assert.equal(supportsGroqReasoningEffort('openai/gpt-oss-20b'), true);
    assert.equal(supportsGroqReasoningEffort('llama-3.3-70b-versatile'), false);
  });
});
