import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { extractJsonStringFieldProgress } from './streamingJson.ts';

describe('extractJsonStringFieldProgress', () => {
  it('extracts partial text safely across escape and unicode chunk boundaries', () => {
    const chunk1 = '{"cevap":"Bugün 500 kcal\\';
    const r1 = extractJsonStringFieldProgress(chunk1);
    assert.deepEqual(r1, {
      found: true,
      value: 'Bugün 500 kcal',
      complete: false,
    });

    const chunk2 = `${chunk1}nYarım porsiyon \\"tavuk\\" iyi olur.\\u00`;
    const r2 = extractJsonStringFieldProgress(chunk2);
    assert.deepEqual(r2, {
      found: true,
      value: 'Bugün 500 kcal\nYarım porsiyon "tavuk" iyi olur.',
      complete: false,
    });

    const chunk3 = '{"cevap":"Bugün 500 kcal\\nYarım porsiyon \\"tavuk\\" iyi olur.\\u0021","oneriYemek":null}';
    const r3 = extractJsonStringFieldProgress(chunk3);
    assert.deepEqual(r3, {
      found: true,
      value: 'Bugün 500 kcal\nYarım porsiyon "tavuk" iyi olur.!',
      complete: true,
    });
  });

  it('ignores <think> blocks before the JSON payload', () => {
    const buf = '<think>hızlı hesapla</think>\n{"cevap":"Hazır!"}';
    assert.deepEqual(extractJsonStringFieldProgress(buf), {
      found: true,
      value: 'Hazır!',
      complete: true,
    });
  });
});
