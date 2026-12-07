// The only place the AI service is called (PR-12): from the server, never from the browser.
// Timeout and retries, per-user rate limit, daily cost cap, and a run-log entry for every call
// (logs/run_log.jsonl in the data folder: input, output, tokens, time, cost; never the key).
import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import OpenAI from 'openai'
import { getDb, nowIso, todayMY } from './db'
import { dataDir, setting, settingNumber } from './config'
import { hit } from './ratelimit'

export class LlmError extends Error {
  constructor(message: string, public code: 'no_key' | 'rate_limited' | 'cost_cap' | 'timeout' | 'rejected_key' | 'failed') { super(message) }
}

export type Transport = (system: string, user: string, model: string, signal: AbortSignal) => Promise<{ text: string, tokensIn: number, tokensOut: number }>

let testTransport: Transport | null = null
/** Tests use a stand-in model so they cost nothing and need no key. */
export function setTransport(t: Transport | null): void { testTransport = t }

export function runLogPath(): string {
  const d = process.env.RUN_LOG_DIR ? process.env.RUN_LOG_DIR : join(dataDir(), 'logs')
  mkdirSync(d, { recursive: true })
  return join(d, 'run_log.jsonl')
}

export function costUsd(tokensIn: number, tokensOut: number): number {
  return (tokensIn * settingNumber('LLM_PRICE_IN_PER_MTOK') + tokensOut * settingNumber('LLM_PRICE_OUT_PER_MTOK')) / 1_000_000
}

export function spentToday(): number {
  const r = getDb().prepare('SELECT COALESCE(SUM(CAST(cost_usd AS REAL)), 0) AS s FROM ai_calls WHERE day = ?').get(todayMY()) as { s: number }
  return r.s
}

function friendly(err: unknown): LlmError {
  const e = err as { status?: number, name?: string, message?: string }
  if (e?.name === 'AbortError' || /timed? ?out|abort/i.test(e?.message ?? '')) return new LlmError('The AI service did not answer in time', 'timeout')
  if (e?.status === 401 || e?.status === 403) return new LlmError('The AI service rejected the key (wrong, revoked or no access)', 'rejected_key')
  if (e?.status === 429) return new LlmError('The AI service is busy or the account has no credit left', 'failed')
  return new LlmError('The AI service could not be reached', 'failed')
}

async function openaiTransport(system: string, user: string, model: string, signal: AbortSignal) {
  const client = new OpenAI({ apiKey: setting('LLM_API_KEY'), baseURL: setting('LLM_BASE_URL') || undefined, maxRetries: 0 })
  const req: OpenAI.Chat.ChatCompletionCreateParamsNonStreaming = {
    model, response_format: { type: 'json_object' },
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
  }
  if (!/^(o\d|gpt-5)/.test(model)) req.temperature = 0
  else if (setting('LLM_REASONING_EFFORT')) req.reasoning_effort = setting('LLM_REASONING_EFFORT') as OpenAI.ReasoningEffort
  const resp = await client.chat.completions.create(req, { signal })
  return { text: resp.choices[0]?.message?.content ?? '', tokensIn: resp.usage?.prompt_tokens ?? 0, tokensOut: resp.usage?.completion_tokens ?? 0 }
}

export interface LlmResult { text: string, model: string, tokensIn: number, tokensOut: number, seconds: number, costUsd: number }

export async function chatJson(opts: { system: string, user: string, promptVersion: string, tag: string, userId: number | null, model?: string, deadlineMs?: number }): Promise<LlmResult> {
  const model = opts.model || setting('LLM_MODEL')!
  if (!testTransport && !setting('LLM_API_KEY')) throw new LlmError('No AI key is set', 'no_key')
  if (opts.userId !== null) {
    const wait = hit(`ai:${opts.userId}`, settingNumber('LLM_USER_CALLS_PER_HOUR'), 3600_000)
    if (wait) throw new LlmError(`You have asked the AI many times this hour; try again in ${Math.ceil(wait / 60)} minutes`, 'rate_limited')
  }
  if (spentToday() >= settingNumber('LLM_DAILY_COST_CAP_USD')) throw new LlmError('Today\'s AI budget is used up; the answer without AI is shown', 'cost_cap')
  const deadline = Date.now() + (opts.deadlineMs ?? settingNumber('LLM_TIMEOUT_SECONDS') * 1000)
  const retries = settingNumber('LLM_MAX_RETRIES')
  const started = performance.now()
  let lastErr: LlmError | null = null
  for (let attempt = 0; attempt <= retries; attempt++) {
    const left = deadline - Date.now()
    if (left < 2000) break
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), left)
    try {
      const r = await (testTransport ?? openaiTransport)(opts.system, opts.user, model, ctl.signal)
      clearTimeout(timer)
      const res: LlmResult = { text: r.text, model, tokensIn: r.tokensIn, tokensOut: r.tokensOut, seconds: (performance.now() - started) / 1000, costUsd: costUsd(r.tokensIn, r.tokensOut) }
      record(opts, res, null)
      return res
    }
    catch (e) {
      clearTimeout(timer)
      lastErr = friendly(e)
      if (lastErr.code === 'rejected_key') break
    }
  }
  const err = lastErr ?? new LlmError('The AI service did not answer in time', 'timeout')
  record(opts, { text: '', model, tokensIn: 0, tokensOut: 0, seconds: (performance.now() - started) / 1000, costUsd: 0 }, err.message)
  throw err
}

function record(opts: { user: string, promptVersion: string, tag: string, userId: number | null }, r: LlmResult, error: string | null): void {
  getDb().prepare('INSERT INTO ai_calls (ts, day, user_id, model, prompt_version, tokens_in, tokens_out, seconds, cost_usd, ok, error) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(nowIso(), todayMY(), opts.userId, r.model, opts.promptVersion, r.tokensIn, r.tokensOut, Math.round(r.seconds * 100) / 100, r.costUsd.toFixed(6), error ? 0 : 1, error)
  let input: unknown = opts.user
  try { input = JSON.parse(opts.user.slice(opts.user.indexOf('{'))) }
  catch { /* keep text */ }
  appendFileSync(runLogPath(), JSON.stringify({
    ts: nowIso(), tag: opts.tag, model: r.model, prompt_version: opts.promptVersion, tokens_in: r.tokensIn, tokens_out: r.tokensOut,
    seconds: Math.round(r.seconds * 100) / 100, cost_usd: Number(r.costUsd.toFixed(6)), error, input, output: r.text,
  }) + '\n')
}

/** One tiny request to check a key (setup pop-up). */
export async function testKey(key: string, model: string): Promise<{ ok: boolean, message: string }> {
  try {
    const client = new OpenAI({ apiKey: key, baseURL: setting('LLM_BASE_URL') || undefined, maxRetries: 0, timeout: 15000 })
    await client.models.retrieve(model)
    return { ok: true, message: `Key works and can use ${model}` }
  }
  catch (e) {
    const err = e as { status?: number }
    if (err.status === 401) return { ok: false, message: 'The key was rejected. Check it at platform.openai.com/api-keys' }
    if (err.status === 403 || err.status === 404) return { ok: false, message: `The key works but cannot use the model ${model}` }
    return { ok: false, message: 'The AI service could not be reached. Check the internet connection' }
  }
}
