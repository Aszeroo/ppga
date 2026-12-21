import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { TeacherChapterProgress } from '../../../../components/TeacherChapterProgress'

/** PPGA #86: the Teacher/Admin chapter-progress view (the review queue's
 * replacement). `force-dynamic` because the reads carry the session JWT. */
export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('metadata')
  return {
    title: t('pages.teacherProgress.title'),
    description: t('pages.teacherProgress.description'),
  }
}

export default async function TeacherProgressPage() {
  return <TeacherChapterProgress />
}
