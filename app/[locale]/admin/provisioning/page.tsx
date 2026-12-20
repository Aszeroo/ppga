import 'server-only'

import { readOwnProfile } from '../../../../lib/sup/profile'
import { ProvisioningClient } from './ProvisioningClient'

/**
 * Phase 0 task 9 (ADMIN-01): the provisioning page is a server entry point so
 * the role-dependent admin-only link can be hidden from teachers (admin +
 * teacher are allowed here per decision D4, matching `ppg_provision_finalize`).
 * The admin subtree layout enforces the server-side role gate before this
 * page renders; the client component holds only the paste/single forms and
 * POSTs to the guarded route.
 */
export const dynamic = 'force-dynamic'

export default async function ProvisioningPage() {
  const profile = await readOwnProfile()
  const role = profile.status === 'ok' ? profile.row?.role : undefined
  return <ProvisioningClient canViewUsers={role === 'admin'} />
}
