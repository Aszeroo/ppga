import { getTranslations } from 'next-intl/server'

import { Link } from '../../lib/i18n/routing'

/**
 * LEARN-04: the Thai not-found state for routes under `[locale]`. Rendered
 * inside the locale layout (the Shell frame), so an invalid chapter, lesson,
 * chapter-test phase or a missing resource keeps the learner's navigation and
 * offers clear Thai copy plus links back to the Course map and the home page.
 */
export default async function LocaleNotFound() {
  const t = await getTranslations('notFound')
  return (
    <section className="ppg-page-wrap" aria-label={t('title')} data-ppg-not-found="true">
      <header className="ppg-chapter-head">
        <h1 className="ppg-heading ppg-heading-text">{t('title')}</h1>
      </header>
      <p className="ppg-card-text">{t('body')}</p>
      <p>
        <Link className="ppg-link" href="/course">{t('linkCourse')}</Link>
      </p>
      <p>
        <Link className="ppg-link" href="/">{t('linkHome')}</Link>
      </p>
    </section>
  )
}
