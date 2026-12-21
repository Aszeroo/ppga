import { getTranslations } from 'next-intl/server'

import { PageSkeleton } from '../../../../../components/Skeleton'

/** PERF-01: lesson reader loading skeleton (index rail + reading card). */
export default async function LessonLoading() {
  const t = await getTranslations('lesson')
  return <PageSkeleton variant="lesson" label={t('fallbackSuspense')} />
}
