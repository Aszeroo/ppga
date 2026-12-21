import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import 'server-only'

import { readOwnProfile } from '../../../../lib/sup/profile'
import { existingHandles } from '../../../../lib/sup/provision'
import { ProvisioningClient } from './ProvisioningClient'

/**
 * Phase 0 task 9 (ADMIN-01): the provisioning page is a server entry point so
 * the role-dependent admin-only link can be hidden from teachers (admin +
 * teacher are allowed here per decision D4, matching `ppg_provision_finalize`).
 * Phase 1 ADMIN-05: the page also loads the existing handles under the
 * caller's session JWT so the client preview can flag duplicates against real
 * accounts BEFORE the admin confirms the create. The admin subtree layout
 * enforces the server-side role gate before this page renders; the client
 * component holds only the paste/single forms and POSTs to the guarded route.
 */
export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('metadata')
  return {
    title: t('pages.adminProvisioning.title'),
    description: t('pages.adminProvisioning.description'),
  }
}

export default async function ProvisioningPage() {
  const profile = await readOwnProfile()
  const role = profile.status === 'ok' ? profile.row?.role : undefined
  const handles = role === 'admin' || role === 'teacher' ? await existingHandles() : []
  return <ProvisioningClient canViewUsers={role === 'admin'} existingHandles={handles} />
}
