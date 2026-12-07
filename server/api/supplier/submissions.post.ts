import { defineEventHandler, setResponseStatus } from 'h3'
import { requireUser } from '../../utils/auth'
import { body } from '../../utils/http'
import { submissionSchema } from '../../utils/schemas'
import { createSubmission } from '../../utils/workflow'

export default defineEventHandler(async (event) => {
  const user = requireUser(event, ['supplier'])
  const s = await body(event, submissionSchema)
  const r = createSubmission(event, user, s)
  setResponseStatus(event, r.duplicate ? 200 : 201)
  return r
})
