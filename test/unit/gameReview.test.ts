import { test, expect } from 'vitest'

import { describeGameAnswer } from '../../components/games/gameReview'
import type { GameItem } from '../../lib/games'

const storyItem: Pick<GameItem, 'payload'> = {
  payload: {
    kind: 'story_order',
    scene_title_th: 'Scene',
    slots: [
      { key: 's1', label_th: 'Opening' },
      { key: 's2', label_th: 'Problem' },
      { key: 's3', label_th: 'Closing' },
      { key: 's4', label_th: 'Call to action' },
    ],
    cards: [
      { key: 'a', text_th: 'Say hello' },
      { key: 'b', text_th: 'Name the problem' },
      { key: 'c', text_th: 'Summarise' },
      { key: 'd', text_th: 'Invite action' },
    ],
  },
}

const hotspotItem: Pick<GameItem, 'payload'> = {
  payload: {
    kind: 'hotspot',
    surface: 'ribbon',
    headline_th: 'Insert tab',
    groups: [
      {
        key: 'insert',
        label_th: 'Insert tab',
        hotspots: [
          { key: 'pictures', label_th: 'Pictures (image)' },
          { key: 'table', label_th: 'Table (grid)' },
        ],
      },
      {
        key: 'home',
        label_th: 'Home tab',
        hotspots: [
          { key: 'new_slide', label_th: 'New Slide' },
          { key: 'layout', label_th: 'Layout' },
        ],
      },
    ],
  },
}

test('describeGameAnswer decodes story_order assignments into slot labels and card text', () => {
  expect(describeGameAnswer(storyItem, 'story_order', 's1=a|s2=b|s3=c|s4=d')).toEqual({
    kind: 'pairs',
    pairs: [
      { key: 's1', label: 'Opening', value: 'Say hello' },
      { key: 's2', label: 'Problem', value: 'Name the problem' },
      { key: 's3', label: 'Closing', value: 'Summarise' },
      { key: 's4', label: 'Call to action', value: 'Invite action' },
    ],
  })
  // Canonical order is restored even when the answer string keys are reversed.
  expect(describeGameAnswer(storyItem, 'story_order', 's2=b|s1=a')).toEqual({
    kind: 'pairs',
    pairs: [
      { key: 's1', label: 'Opening', value: 'Say hello' },
      { key: 's2', label: 'Problem', value: 'Name the problem' },
    ],
  })
  // Unknown keys, duplicate cards and malformed syntax never leak raw codes.
  expect(describeGameAnswer(storyItem, 'story_order', 's1=a|s2=zz')).toEqual({ kind: 'unknown' })
  expect(describeGameAnswer(storyItem, 'story_order', 's9=a')).toEqual({ kind: 'unknown' })
  expect(describeGameAnswer(storyItem, 'story_order', 's1=a|s2=a')).toEqual({ kind: 'unknown' })
  expect(describeGameAnswer(storyItem, 'story_order', 's1=__wrong|s2=__wrong')).toEqual({
    kind: 'unknown',
  })
  expect(describeGameAnswer(storyItem, 'story_order', '')).toEqual({ kind: 'empty' })
  expect(describeGameAnswer(storyItem, 'story_order', 'not-an-answer')).toEqual({
    kind: 'unknown',
  })
})

test('describeGameAnswer decodes hotspot picks into group and hotspot labels', () => {
  expect(describeGameAnswer(hotspotItem, 'hotspot', 'pick=table')).toEqual({
    kind: 'pairs',
    pairs: [{ key: 'table', label: 'Insert tab', value: 'Table (grid)' }],
  })
  expect(describeGameAnswer(hotspotItem, 'hotspot', 'pick=new_slide')).toEqual({
    kind: 'pairs',
    pairs: [{ key: 'new_slide', label: 'Home tab', value: 'New Slide' }],
  })
  expect(describeGameAnswer(hotspotItem, 'hotspot', 'pick=missing')).toEqual({
    kind: 'unknown',
  })
  expect(describeGameAnswer(hotspotItem, 'hotspot', 'pick=__wrong')).toEqual({
    kind: 'unknown',
  })
  expect(describeGameAnswer(hotspotItem, 'hotspot', 's1=a')).toEqual({ kind: 'unknown' })
  expect(describeGameAnswer(hotspotItem, 'hotspot', '')).toEqual({ kind: 'empty' })
  expect(describeGameAnswer(undefined, 'hotspot', 'pick=table')).toEqual({ kind: 'unknown' })
})
