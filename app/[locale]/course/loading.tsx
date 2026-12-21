import { getTranslations } from 'next-intl/server'

import { PageSkeleton } from '../../../components/Skeleton'

/** PERF-01: course map loading skeleton (reserves the 9-card stage grid). */
export default async function CourseLoading() {
  const t = await getTranslations('course')
  return <PageSkeleton variant="course" label={t('fallbackSuspense')} />
}
