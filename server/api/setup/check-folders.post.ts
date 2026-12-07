import { defineEventHandler } from 'h3'
import { z } from 'zod'
import { join } from 'node:path'
import { body } from '../../utils/http'
import { guardSetup } from '../../utils/setup'
import { describeFolders } from '../../legacy/import'
import { sampleDir } from '../../utils/config'

const schema = z.object({ exportsDir: z.string().max(500).optional(), companyDir: z.string().max(500).optional(), useSample: z.boolean().optional(), setupToken: z.string().max(200).optional() })

export default defineEventHandler(async (event) => {
  const b = await body(event, schema)
  guardSetup(event, b.setupToken, true)
  if (b.useSample) return describeFolders(join(sampleDir(), 'exports'), join(sampleDir(), 'company_files'))
  return describeFolders(b.exportsDir?.trim() || null, b.companyDir?.trim() || null)
})
