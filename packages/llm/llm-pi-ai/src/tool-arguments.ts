/**
 * Raw JSON text of completed tool-call arguments. The harness keeps the text that the model
 * streamed, but pi-ai reports only the parsed arguments when a call ends.
 *
 * @module dsh-llm-pi-ai/tool-arguments
 */

import type { ToolCall } from '@earendil-works/pi-ai'

/**
 * Choose the raw JSON text of a completed tool call.
 * @param streamed - the call's argument deltas joined in arrival order.
 * @param parsed - the arguments pi-ai reports when the call ends.
 * @returns `streamed` when it encodes `parsed` without loss, whatever its whitespace, escapes, and
 *   number notation; otherwise `parsed` re-serialized, which makes the assembler reject a stream
 *   that carried different deltas.
 */
export function completedArguments(streamed: string, parsed: ToolCall['arguments']): string {
  const serialized = JSON.stringify(parsed)
  if (streamed === serialized) return serialized
  let value: unknown
  try {
    value = JSON.parse(streamed)
  } catch {
    // SyntaxError: no deltas arrived, or the streamed text is not valid JSON.
    return serialized
  }
  if (JSON.stringify(value) === serialized && parsesWithoutLoss(streamed)) return streamed
  return serialized
}

/**
 * Whether `JSON.parse` keeps everything that a text states. It keeps only the last of several members
 * with the same key, and it rounds a number that has more precision or range than a double.
 * @param text - valid JSON text whose root is an object.
 * @returns false when an object repeats a key or a number prints as a different value after parsing.
 */
function parsesWithoutLoss(text: string): boolean {
  const outerKeys: Set<string>[] = []
  let keys = new Set<string>()
  let stringStart = 0
  for (let at = 0; at < text.length; at += 1) {
    const char = text.charAt(at)
    if (char === '"') {
      stringStart = at
      at = closingQuote(text, at)
    } else if (char === ':') {
      // The string before a colon is a key. Decoding it makes "a" and "\u0061" the same key.
      const key = JSON.parse(text.slice(stringStart, at)) as string
      if (keys.has(key)) return false
      keys.add(key)
    } else if (char === '{') {
      outerKeys.push(keys)
      keys = new Set()
    } else if (char === '}') {
      keys = outerKeys.pop() as Set<string>
    } else if (/\d/.test(char)) {
      // A minus sign before the number is skipped because parsing never changes the sign.
      const start = at
      while (/[-+.\deE]/.test(text.charAt(at + 1))) at += 1
      const token = text.slice(start, at + 1)
      if (decimalValue(String(Number(token))) !== decimalValue(token)) return false
    }
  }
  return true
}

/** Index of the quote that closes the string opened at `start`. */
function closingQuote(text: string, start: number): number {
  let at = start + 1
  while (text.charAt(at) !== '"') at += text.charAt(at) === '\\' ? 2 : 1
  return at
}

/** Spell an unsigned decimal number in one way, so that `1.50e1` and `15` both give `15e0`. */
function decimalValue(token: string): string {
  const [mantissa, exponent = '0'] = token.toLowerCase().split('e') as [string, string?]
  const [integer, fraction = ''] = mantissa.split('.') as [string, string?]
  const digits = (integer + fraction).replace(/^0+/, '')
  // A loop, because the regex /0+$/ takes quadratic time on a long run of inner zeros.
  let end = digits.length
  while (digits.charAt(end - 1) === '0') end -= 1
  if (end === 0) return '0'
  return `${digits.slice(0, end)}e${Number(exponent) - fraction.length + digits.length - end}`
}
