import { getTranslations } from 'next-intl/server'

import { PageSkeleton } from '../../../../components/Skeleton'

/** PERF-01: chapter/module loading skeleton (track + lesson-card heights). */
export default async function ModuleLoading() {
  const t = await getTranslations('lesson')
  return <PageSkeleton variant="module" label={t('fallbackSuspense')} />
}
