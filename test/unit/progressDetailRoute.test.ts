import { beforeEach, expect, test, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const readLearnerChapterProgress = vi.fn()

vi.mock('../../lib/sup/chapterProgress', () => ({
  readLearnerChapterProgress: (...args: unknown[]) => readLearnerChapterProgress(...args),
}))

import { NextRequest } from 'next/server'

import { GET } from '../../app/api/teacher/progress/[learnerId]/route'

const LEARNER = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'

function call(learnerId: string) {
  return GET(new NextRequest(`http://127.0.0.1:3000/api/teacher/progress/${learnerId}`), {
    params: Promise.resolve({ learnerId }),
  })
}

beforeEach(() => {
  readLearnerChapterProgress.mockReset()
})

test('the lazy progress detail route validates the learner id', async () => {
  const response = await call('not-a-uuid')
  expect(response.status).toBe(400)
  expect((await response.json()).code).toBe('invalid_learner')
  expect(readLearnerChapterProgress).not.toHaveBeenCalled()
})

test('the lazy progress detail route returns chapter rows for staff and maps errors', async () => {
  readLearnerChapterProgress.mockResolvedValueOnce({
    status: 'ok',
    chapters: [{ chapter_key: 'chapter-01', order_index: 1 }],
  })
  const ok = await call(LEARNER)
  expect(ok.status).toBe(200)
  const data = await ok.json()
  expect(data.ok).toBe(true)
  expect(data.chapters[0].chapter_key).toBe('chapter-01')

  readLearnerChapterProgress.mockResolvedValueOnce({ status: 'not-found' })
  expect((await call(LEARNER)).status).toBe(404)

  readLearnerChapterProgress.mockResolvedValueOnce({ status: 'unauthorized' })
  expect((await call(LEARNER)).status).toBe(401)

  readLearnerChapterProgress.mockResolvedValueOnce({ status: 'denied' })
  expect((await call(LEARNER)).status).toBe(403)

  readLearnerChapterProgress.mockResolvedValueOnce({ status: 'error' })
  expect((await call(LEARNER)).status).toBe(500)
})
