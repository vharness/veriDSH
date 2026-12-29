/** Which streamed argument texts a completed tool call keeps, and which it replaces. */

import { describe, expect, it } from 'vitest'
import type { ToolCall } from '@earendil-works/pi-ai'
import { completedArguments } from '../src/tool-arguments.ts'

function parse(text: string): ToolCall['arguments'] {
  return JSON.parse(text) as ToolCall['arguments']
}

describe('completedArguments', () => {
  it.each([
    ['spaces', '{"value": "a", "list": [1, 2]}'],
    ['indentation', '{\n\t"value" : {\r\n\t\t"list": [ ]\n\t}\n}\n'],
    ['escapes', String.raw`{"\u0076alue":"\u00e9\/"}`],
    ['trailing zeros and exponents', '{"list":[1.0,-1.50e1,1E3,1e+2,100e-2,0.10,0.00000015]}'],
    ['zeros', '{"list":[-0,0.0,0e999999]}'],
    ['integers around 2^53', '{"list": [9007199254740991, 9007199254740992, -9007199254740994]}'],
    ['the limits of a double', '{"list": [5e-324, 1.7976931348623157e308, 1e21, 0.30000000000000004]}'],
    ['integer keys out of order', '{"2":"b","1":"a"}'],
    ['one key in several objects', '{"a": {"a": 1}, "b": [{"a": 1}, {"a": 2}]}'],
    ['JSON inside a string', String.raw`{"value": "{\"a\": 1, \"a\": 9007199254740993}\\"}`],
    ['an escaped quote before digits', String.raw`{"value": "\"9007199254740993"}`],
    ['a __proto__ key', '{"__proto__": 1}'],
  ])('keeps text that differs only in formatting: %s', (_name, text) => {
    expect(JSON.stringify(parse(text))).not.toBe(text)
    expect(completedArguments(text, parse(text))).toBe(text)
  })

  it.each([
    ['different values', '{"a":1,"a":2}'],
    ['equal values', '{"a":1,"a":1}'],
    ['different spellings', String.raw`{"a":1,"\u0061":2}`],
    ['a nested object between them', '{"a":{"b":1},"a":2}'],
    ['a nested object', '{"list":[{"a":1,"b":2,"a":3}]}'],
    ['a __proto__ key', '{"__proto__":1,"__proto__":2}'],
  ])('replaces text that repeats a key: %s', (_name, text) => {
    const replaced = completedArguments(text, parse(text))
    expect(replaced).toBe(JSON.stringify(parse(text)))
    expect(replaced).not.toBe(text)
  })

  it.each([
    '9007199254740993', '-9007199254740993', '9007199254740993.0', '123456789012345678901234567890',
    '0.12345678901234567890', '1e400', '-1E400', '1e-400',
  ])('replaces text with a number that prints as another value after parsing: %s', (number) => {
    const text = `{"list":[1,${number}]}`
    const replaced = completedArguments(text, parse(text))
    expect(replaced).toBe(JSON.stringify(parse(text)))
    expect(replaced).not.toBe(text)
  })

  it.each([
    ['no deltas', ''],
    ['invalid JSON', String.raw`{"value":"\usepackage"}`],
    ['another value', '{"value": "streamed"}'],
  ])('replaces text that does not parse to the reported arguments: %s', (_name, text) => {
    expect(completedArguments(text, { value: 'final' })).toBe('{"value":"final"}')
  })
})
