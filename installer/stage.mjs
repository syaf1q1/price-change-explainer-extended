// Puts the installer's files together in installer/build (after "npm run build").
// The Node runtime (node.exe) is added by the release workflow from nodejs.org.
import { cpSync, rmSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const out = 'installer/build'
if (!existsSync('.output/server/index.mjs')) { console.error('Run "npm run build" first'); process.exit(1) }
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
cpSync('.output/server', join(out, 'server'), { recursive: true })
cpSync('.output/public', join(out, 'public'), { recursive: true })
cpSync('sample_data', join(out, 'sample_data'), { recursive: true, filter: s => !s.endsWith('.mjs') })
cpSync('installer/launcher.mjs', join(out, 'launcher.mjs'))
const size = (d) => readdirSync(d).reduce((s, f) => { const p = join(d, f); const st = statSync(p); return s + (st.isDirectory() ? size(p) : st.size) }, 0)
console.log(`Staged ${out}: ${(size(out) / 1048576).toFixed(1)} MB (plus node.exe)`)
