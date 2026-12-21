import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const staffGate = vi.fn()
const createAttendanceSession = vi.fn()
const saveAttendance = vi.fn()

vi.mock('../../lib/sup/studentAdmin', () => ({
  staffGate: (...args: unknown[]) => staffGate(...args),
}))

vi.mock('../../lib/sup/attendance', () => ({
  createAttendanceSession: (...args: unknown[]) => createAttendanceSession(...args),
  saveAttendance: (...args: unknown[]) => saveAttendance(...args),
}))

import { NextRequest } from 'next/server'

import { POST } from '../../app/api/teacher/attendance/route'

const LEARNER_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const SESSION = 'cccccccc-cccc-cccc-cccc-cccccccccccc'

function request(body: unknown) {
  return new NextRequest('http://127.0.0.1:3000/api/teacher/attendance', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('teacher attendance route validation', () => {
  beforeEach(() => {
    staffGate.mockReset()
    createAttendanceSession.mockReset()
    saveAttendance.mockReset()
  })

  test('impossible calendar dates return 400 with Thai copy before touching the DB', async () => {
    const response = await POST(request({
      action: 'create',
      session_date: '2026-02-30',
      module_key: 'chapter-01',
    }))
    expect(response.status).toBe(400)
    const data = await response.json()
    expect(data.code).toBe('invalid_date')
    expect(data.detail).toContain('วันที่ไม่ถูกต้อง')
    expect(createAttendanceSession).not.toHaveBeenCalled()
  })

  test('duplicate learner rows return 400 with Thai copy and never save', async () => {
    const row = {
      learner_id: LEARNER_A,
      present: true,
      early_bird: false,
      early_submission: false,
      behavior_points: 5,
    }
    const response = await POST(request({
      action: 'save',
      session_id: SESSION,
      rows: [row, { ...row, behavior_points: 10 }],
    }))
    expect(response.status).toBe(400)
    const data = await response.json()
    expect(data.code).toBe('duplicate_learner')
    expect(data.detail).toContain('มีผู้เรียนซ้ำกัน')
    expect(saveAttendance).not.toHaveBeenCalled()
  })

  test('a missing chapter and malformed payload return Thai 400s', async () => {
    const missingChapter = await POST(request({
      action: 'create',
      session_date: '2026-11-20',
      module_key: '',
    }))
    expect(missingChapter.status).toBe(400)
    expect((await missingChapter.json()).code).toBe('module_required')

    const malformed = await POST(request({ action: 'save', session_id: SESSION, rows: 'nope' }))
    expect(malformed.status).toBe(400)
    const malformedData = await malformed.json()
    expect(malformedData.code).toBe('invalid_input')
    expect(malformedData.detail).toContain('ข้อมูลที่ส่งมาไม่ถูกต้อง')
  })

  test('locked behaviour / duplicate RPC errors map to Thai 400 responses', async () => {
    staffGate.mockResolvedValue({ kind: 'ok', role: 'teacher', userId: 'teacher-1' })
    saveAttendance.mockResolvedValueOnce({
      ok: false,
      status: 400,
      code: 'behavior_locked',
      detail: 'behavior_locked: locked at 5',
    })
    const locked = await POST(request({
      action: 'save',
      session_id: SESSION,
      rows: [{
        learner_id: LEARNER_A,
        present: true,
        early_bird: false,
        early_submission: false,
        behavior_points: 10,
      }],
    }))
    expect(locked.status).toBe(400)
    const lockedData = await locked.json()
    expect(lockedData.code).toBe('behavior_locked')
    expect(lockedData.detail).toContain('ถูกล็อกแล้ว')
    // The raw DB detail is never forwarded.
    expect(lockedData.detail).not.toContain('behavior_locked:')
  })
})

test('not-configured staff gate returns 503 with the safe code', async () => {
  staffGate.mockResolvedValue({ kind: 'not-configured' })
  const response = await POST(request({
    action: 'create',
    session_date: '2026-11-20',
    module_key: 'chapter-01',
  }))
  expect(response.status).toBe(503)
  expect((await response.json()).code).toBe('not_configured')
})
