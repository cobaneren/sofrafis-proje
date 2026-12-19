export interface PartialJsonStringField {
  found: boolean;
  value: string;
  complete: boolean;
}

/**
 * Incrementally extracts the decoded string value of a JSON field (e.g. `"cevap"`)
 * while chunks are still arriving over an SSE stream.
 */
export function extractJsonStringFieldProgress(
  rawBuffer: string,
  fieldName = 'cevap'
): PartialJsonStringField {
  if (!rawBuffer) {
    return { found: false, value: '', complete: false };
  }

  // Strip optional leading thinking tags if any model emits them before JSON
  const cleaned = rawBuffer.replace(/<think>[\s\S]*?<\/think>/gi, '');
  const escapedKey = fieldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const keyMatch = new RegExp(`"${escapedKey}"\\s*:\\s*"`).exec(cleaned);
  if (!keyMatch) {
    return { found: false, value: '', complete: false };
  }

  let idx = keyMatch.index + keyMatch[0].length;
  let value = '';
  let complete = false;

  while (idx < cleaned.length) {
    const ch = cleaned[idx];
    if (ch === '"') {
      complete = true;
      break;
    }

    if (ch === '\\') {
      if (idx + 1 >= cleaned.length) {
        // Incomplete escape sequence at chunk boundary; wait for next chunk
        break;
      }
      const next = cleaned[idx + 1];
      if (next === 'n') {
        value += '\n';
        idx += 2;
      } else if (next === 'r') {
        value += '\r';
        idx += 2;
      } else if (next === 't') {
        value += '\t';
        idx += 2;
      } else if (next === 'b') {
        value += '\b';
        idx += 2;
      } else if (next === 'f') {
        value += '\f';
        idx += 2;
      } else if (next === '"' || next === '\\' || next === '/') {
        value += next;
        idx += 2;
      } else if (next === 'u') {
        if (idx + 5 >= cleaned.length) {
          // Incomplete \uXXXX sequence at chunk boundary
          break;
        }
        const hex = cleaned.slice(idx + 2, idx + 6);
        const codePoint = Number.parseInt(hex, 16);
        if (Number.isFinite(codePoint)) {
          value += String.fromCharCode(codePoint);
          idx += 6;
        } else {
          value += next;
          idx += 2;
        }
      } else {
        value += next;
        idx += 2;
      }
      continue;
    }

    value += ch;
    idx += 1;
  }

  return { found: true, value, complete };
}
