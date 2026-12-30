import { test, expect } from 'vitest'

import { decodeNextFlightScripts, extractJsonArrayAfterKey } from '../helpers/nextFlight'

test('decodes Next flight push chunks: bootstrap/formState ignored, data string and base64 binary kept', () => {
  const binary = 'YmluYXJ5LWNodW5r' // base64("binary-chunk")
  const scripts = [
    '(self.__next_f=self.__next_f||[]).push([0])',
    'self.__next_f.push([2,{"form":"state"}])',
    'self.__next_f.push([1,"data-chunk-"])',
    `self.__next_f.push([3,"${binary}"])`,
    'self.__next_f.push([1,"-tail"])',
  ]
  expect(decodeNextFlightScripts(scripts)).toBe('data-chunk-binary-chunk-tail')
})

test('parses multiple push calls in one combined bootstrap script', () => {
  const script =
    '(self.__next_f=self.__next_f||[]).push([0]);self.__next_f.push([1,"hello "]);self.__next_f.push([2,null]);self.__next_f.push([1,"world"])'
  expect(decodeNextFlightScripts([script])).toBe('hello world')
})

test('throws loudly on malformed scripts and unknown chunk types', () => {
  expect(() => decodeNextFlightScripts(['self.__next_f.push([4,"future"])'])).toThrow(/Unknown Next flight chunk type/)
  expect(() => decodeNextFlightScripts(['self.__next_f.push([1,42])'])).toThrow(/not a string/)
  expect(() => decodeNextFlightScripts(['self.__next_f.push([3,"not base64!"])'])).toThrow(/not valid base64/)
  expect(() => decodeNextFlightScripts(['self.__next_f.push([1,"unterminated"'])).toThrow(/Malformed/)
  expect(() => decodeNextFlightScripts(['self.__next_f.push({not json})'])).toThrow(/Malformed/)
})

test('extracts a JSON array after a key tolerating whitespace after the colon', () => {
  const stream =
    '0:{"game":{"title":"x"},"items" : [ {"order_index":1,"prompt_th":"P","payload":{}} ],"other":[]}'
  const items = extractJsonArrayAfterKey(stream, 'items')
  expect(items).toEqual([{ order_index: 1, prompt_th: 'P', payload: {} }])
  expect(extractJsonArrayAfterKey(stream, 'missing')).toBeNull()
})
