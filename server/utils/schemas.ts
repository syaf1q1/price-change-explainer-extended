// Server-side validation schemas (PR-10). The pages check the same rules, but only these count.
import { z } from 'zod'
import { REASON_CODES } from './reasons'
import { PRICE_PATTERN } from './money'

const text = (max: number) => z.string().trim().max(max)
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2027-01-01').refine((s) => {
  const d = new Date(s + 'T00:00:00Z')
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}, 'This date does not exist')

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter your e-mail address').max(200),
  password: z.string().min(1, 'Enter your password').max(200),
})

export const submissionSchema = z.object({
  material: z.string().regex(/^\d{1,18}$/, 'Choose an item'),
  price: z.string().trim().regex(PRICE_PATTERN, 'Enter a price such as 12.50 (up to 5 decimals)').refine(s => Number(s) > 0, 'The price must be more than 0'),
  currency: z.enum(['MYR', 'USD', 'EUR', 'CNY', 'SGD', 'JPY', 'THB', 'TWD', 'KRW', 'VND', 'GBP'], 'Choose a currency'),
  per: z.union([z.literal(1), z.literal(100), z.literal(1000)], 'Choose 1, 100 or 1000 units'),
  effectiveDate: isoDate,
  reasonCode: z.enum(Object.keys(REASON_CODES) as [string, ...string[]], 'Choose a reason type'),
  reason: text(500).min(10, 'Explain the reason in at least 10 characters'),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, 'Reload the page and try again'),
})

export const decisionSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  note: text(500).optional().default(''),
}).refine(d => d.decision === 'approve' || d.note.length >= 5, { message: 'Give the supplier a reason for the rejection (at least 5 characters)', path: ['note'] })

export const createUserSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid e-mail address').max(200),
  name: text(100).min(2, 'Enter a name'),
  role: z.enum(['supplier', 'item_manager', 'procurement', 'admin']),
  vendor: z.string().regex(/^\d{1,10}$/).optional().nullable(),
  password: z.string().min(12, 'Use at least 12 characters').max(128),
}).refine(u => (u.role === 'supplier') === !!u.vendor, { message: 'A supplier account needs its SAP vendor; other roles must not have one', path: ['vendor'] })

export const userUpdateSchema = z.object({
  disabled: z.boolean().optional(),
  unlock: z.boolean().optional(),
  resetPassword: z.string().min(12).max(128).optional(),
})

export const changePasswordSchema = z.object({
  current: z.string().min(1).max(200),
  next: z.string().min(12, 'Use at least 12 characters').max(128),
})

export const explainSchema = z.object({
  asOf: isoDate.optional(),
  fresh: z.boolean().optional().default(false),
})

export const setupSchema = z.object({
  setupToken: z.string().max(200).optional(),
  apiKey: z.string().trim().max(300).optional(),
  model: z.string().trim().regex(/^[A-Za-z0-9._:-]{1,80}$/).optional(),
  useSample: z.boolean().default(false),
  exportsDir: text(500).optional(),
  companyDir: text(500).optional(),
  adminName: text(100).min(2, 'Enter the administrator\'s name'),
  adminEmail: z.string().trim().toLowerCase().email('Enter a valid e-mail address').max(200),
  adminPassword: z.string().min(12, 'Use at least 12 characters').max(128),
})

/** Readable message from a zod error: first problem per field. */
export function zodMessages(e: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {}
  for (const i of e.issues) {
    const k = String(i.path[0] ?? 'form')
    if (!out[k]) out[k] = i.message
  }
  return out
}
