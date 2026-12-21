import { z } from 'zod'

import { LOGIN_HANDLE_PATTERN } from '../loginHandle'

/**
 * PERF-01: the server-side auth request schemas live apart from
 * `lib/sup/auth.ts` so the middleware (which imports the session helpers from
 * `auth.ts`) no longer bundles Zod. The API routes keep validating with these
 * exact schemas.
 */

/** The login identifier scheme (see migration + README): a synthetic
 * `<handle>@ppga.local` email. Learners use their provisioned student-ID,
 * teachers/admin use `<role>@ppga.local`. We never require a real email. */
const studentIdLoginSchema = z
  .string()
  .trim()
  .min(3)
  .max(50)
  .regex(LOGIN_HANDLE_PATTERN)

export const loginFormSchema = z
  .object({
    identifier: studentIdLoginSchema,
    password: z.string().min(8).max(72),
  })
  .strict()

export const changePasswordFormSchema = z
  .object({
    newPassword: z.string().min(8).max(72),
    currentPassword: z.string().min(8).max(72),
  })
  .strict()

export const logoutFormSchema = z.object({ confirm: z.literal(true) }).strict()
