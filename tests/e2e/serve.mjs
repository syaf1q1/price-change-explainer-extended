// Starts the built server for the browser tests with a fresh data folder and the sample data.
import { spawn } from 'node:child_process'
import { mkdtempSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const port = process.argv[2] || '3456'
const entry = resolve('.output/server/index.mjs')
if (!existsSync(entry)) { console.error('Run "npm run build" first'); process.exit(1) }
const child = spawn(process.execPath, [entry], {
  stdio: 'inherit',
  env: {
    ...process.env, PORT: port, HOST: '127.0.0.1', NODE_ENV: 'production', APP_MODE: 'server',
    DATA_DIR: mkdtempSync(join(tmpdir(), 'pcx-e2e-')), USE_SAMPLE_DATA: 'true', DEMO_ACCOUNTS: 'true',
    SAMPLE_DATA_DIR: resolve('sample_data'), SETUP_TOKEN: 'e2e-setup-token-0123456789', LLM_API_KEY: '', LOG_LEVEL: 'warn',
  },
})
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { child.kill(); process.exit(0) })
child.on('exit', code => process.exit(code ?? 0))
