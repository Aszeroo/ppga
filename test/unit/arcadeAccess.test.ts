import { test, expect } from 'vitest'

import { canShowArcadeHub, canShowChapterGame } from '../../lib/arcadeAccess'

test('dashboard arcade hub requires a learner with an open gate', () => {
  // Unconsented learner: gate read ok but no submission / override → hidden.
  expect(canShowArcadeHub({ status: 'ok', consent: false, submitted: false, override: false }, 'learner')).toBe(false)
  // Consented but Pre-Test pending: still hidden (links would dead-end).
  expect(canShowArcadeHub({ status: 'ok', consent: true, submitted: false, override: false }, 'learner')).toBe(false)
  // Consent is required even with a submitted Pre-Test or an audited override
  // (mirrors `ppg_learner_gated`: consent AND (submitted OR override)).
  expect(canShowArcadeHub({ status: 'ok', consent: false, submitted: true }, 'learner')).toBe(false)
  expect(canShowArcadeHub({ status: 'ok', consent: false, submitted: true, override: true }, 'learner')).toBe(false)
  expect(canShowArcadeHub({ status: 'ok', override: true }, 'learner')).toBe(false)
  expect(canShowArcadeHub({ status: 'ok', submitted: true }, 'learner')).toBe(false)
  // Consented AND (Pre-Test submitted OR audited override) opens the gate.
  expect(canShowArcadeHub({ status: 'ok', consent: true, submitted: true }, 'learner')).toBe(true)
  expect(canShowArcadeHub({ status: 'ok', consent: true, submitted: false, override: true }, 'learner')).toBe(true)
  expect(canShowArcadeHub({ status: 'ok', consent: true, submitted: true, override: true }, 'learner')).toBe(true)
  // Non-ok reads never expose the hub.
  for (const status of ['error', 'denied', 'unauthorized', 'not-configured']) {
    expect(canShowArcadeHub({ status, consent: true, submitted: true, override: true }, 'learner')).toBe(false)
  }
  // Staff roles never see the learner hub even with consent/submitted/override flags.
  expect(canShowArcadeHub({ status: 'ok', consent: true, submitted: true, override: true }, 'teacher')).toBe(false)
  expect(canShowArcadeHub({ status: 'ok', consent: true, submitted: true, override: true }, 'admin')).toBe(false)
  expect(canShowArcadeHub({ status: 'ok', consent: true, submitted: true }, undefined)).toBe(false)
})

test('chapter game card requires a learner and an accessible (ok) chapter state', () => {
  expect(canShowChapterGame({ chapterStatus: 'ok', role: 'learner' })).toBe(true)
  for (const chapterStatus of ['locked', 'denied', 'empty', 'error', 'unauthorized', 'not-configured']) {
    expect(canShowChapterGame({ chapterStatus, role: 'learner' }), chapterStatus).toBe(false)
  }
  expect(canShowChapterGame({ chapterStatus: 'ok', role: 'teacher' })).toBe(false)
  expect(canShowChapterGame({ chapterStatus: 'ok', role: 'admin' })).toBe(false)
  expect(canShowChapterGame({ chapterStatus: 'ok', role: undefined })).toBe(false)
})
