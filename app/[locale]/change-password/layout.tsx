import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import type { ReactNode } from 'react'

/** Thai metadata for the client-rendered page under this route. */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('metadata')
  return {
    title: t('pages.changePassword.title'),
    description: t('pages.changePassword.description'),
  }
}

export default function PageLayout({ children }: { children: ReactNode }) {
  return <>{children}</>
}
