import { getTranslations } from 'next-intl/server'

import { PageSkeleton } from '../../components/Skeleton'

/** PERF-01: generic locale loading boundary (replaced by nested route skeletons). */
export default async function LocaleLoading() {
  const t = await getTranslations('gallery')
  return <PageSkeleton variant="page" label={t('fallbackSuspense')} />
}
