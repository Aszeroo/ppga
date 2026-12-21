import '../zodSafe'
import { z } from 'zod'

/**
 * Admin query-string validation. The audit route used ad-hoc `Number(...)`
 * parsing; this Zod schema rejects `NaN`, empty strings, negatives, zero,
 * decimals and values over the 200-row cap with a 400 `invalid_input`.
 */
export const auditQuerySchema = z.object({
  limit: z
    .unknown()
    .transform((value) => {
      if (value === null || value === undefined) return '50'
      if (typeof value === 'number') return String(value)
      return value
    })
    .pipe(z.string().regex(/^\d+$/))
    .transform((value) => Number(value))
    .pipe(z.number().int().min(1).max(200)),
})

export type AuditQuery = z.infer<typeof auditQuerySchema>
