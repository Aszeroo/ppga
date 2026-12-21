import { z } from 'zod'

/**
 * Client-shared schema modules import this side-effect module BEFORE creating
 * any Zod schema. Zod v4's JIT compiler probes `Function("")` on first parse;
 * under the production CSP (`script-src 'self' 'unsafe-inline'`, no
 * `'unsafe-eval'`) that swallowed probe is still reported as a browser
 * securitypolicyviolation on pages that bundle Zod. Disabling JIT up front
 * removes the probe; validation behaviour is unchanged.
 */
z.config({ jitless: true })

export { z }
