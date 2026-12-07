// npm run capacity -- [base URL] [seconds]   (PR-15)
// Load test against a running copy with the sample data and demonstration accounts: 20 connections
// at once (10 procurement, 5 item manager, 5 supplier), each sending requests back to back with no
// pause, which is much heavier than 20 people clicking. Prints p50/p97.5/p99 response times and errors.
// Run the server with API_RATE_PER_MINUTE high enough, because all connections come from one address.
import autocannon from 'autocannon'

const base = process.argv[2] || 'http://127.0.0.1:3000'
const seconds = Number(process.argv[3] || 20)
const password = process.env.DEMO_PASSWORD || 'Demo-Sample-2026!'
const headers = { 'content-type': 'application/json', 'x-requested-with': 'pcx', origin: base }

async function login(email) {
  const r = await fetch(base + '/api/auth/login', { method: 'POST', headers, body: JSON.stringify({ email, password }) })
  if (!r.ok) throw new Error(`Sign-in failed for ${email}: ${r.status}. Use a copy with the sample data and demonstration accounts.`)
  return r.headers.get('set-cookie').split(';')[0]
}

function run(name, cookie, connections, paths) {
  return new Promise((resolve, reject) => {
    autocannon({
      url: base, connections, duration: seconds, headers: { cookie },
      requests: paths.map(p => ({ method: 'GET', path: p })),
    }, (err, res) => (err ? reject(err) : resolve({ name, res })))
  })
}

const [pro, mgr, sup] = await Promise.all([login('procurement@demo.test'), login('itemmanager@demo.test'), login('harmoni@demo.test')])
console.log(`Load test: ${base}, ${seconds} s, 20 connections`)
const results = await Promise.all([
  run('procurement', pro, 10, ['/api/products', '/api/products/200001', '/api/products/200003', '/api/products/200006']),
  run('item manager', mgr, 5, ['/api/manager/submissions?status=pending', '/api/manager/prices', '/api/issues']),
  run('supplier', sup, 5, ['/api/supplier/items', '/api/supplier/submissions']),
])
const rows = results.map(({ name, res }) => ({
  role: name, requests: res.requests.total, 'req/s': Math.round(res.requests.average), 'p50 ms': res.latency.p50, 'p97.5 ms': res.latency.p97_5, 'p99 ms': res.latency.p99,
  'max ms': res.latency.max, errors: res.errors + res.non2xx + res.timeouts,
}))
console.table(rows)
// autocannon reports p97.5 (no p95); p97.5 is the stricter figure, so it is used for the 1 s target
const worst = Math.max(...rows.map(r => r['p97.5 ms']))
console.log(JSON.stringify({ base, seconds, connections: 20, worstP975Ms: worst, totalErrors: rows.reduce((s, r) => s + r.errors, 0), rows }))
