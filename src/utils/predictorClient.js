// Talks to the predictor server (a Node process the person runs; see /server).
// The address is asked once and kept in the browser. Only activity summaries
// (duration, distance, climb...) are sent, never the GPS tracks.
const KEY = 'ah-predictor-url'
export const PROTOCOL = 2

export function savedServerUrl() {
  try { return localStorage.getItem(KEY) || '' } catch (e) { return '' }
}
export function saveServerUrl(url) {
  try { url ? localStorage.setItem(KEY, url) : localStorage.removeItem(KEY) } catch (e) { /* ignore */ }
}

export function normalizeUrl(raw) {
  let u = String(raw || '').trim().replace(/\/+$/, '')
  if (!u) return ''
  if (!/^https?:\/\//i.test(u)) u = (/^(localhost|127\.|\[::1\])/i.test(u) ? 'http://' : 'https://') + u
  return u
}

async function call(url, path, init, ms = 15000) {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), ms)
  try {
    const r = await fetch(url + path, { ...init, signal: ctl.signal })
    const body = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(body.error || `HTTP ${r.status}`)
    return body
  } finally { clearTimeout(timer) }
}

// -> { ok: true } | { ok: false, reason: 'unreachable' | 'protocol' | 'other', detail }
export async function checkServer(url) {
  try {
    const h = await call(url, '/health', {}, 4000)
    if (h.name !== 'activities-predictor') return { ok: false, reason: 'other', detail: 'not a predictor server' }
    if (h.protocol !== PROTOCOL) return { ok: false, reason: 'protocol', detail: `server ${h.protocol}, app ${PROTOCOL}` }
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: 'unreachable', detail: e.message }
  }
}

export function activityFeatures(a) {
  return {
    id: a.id, name: a.name, type: a.type,
    date: a.date instanceof Date ? a.date.getTime() : a.date ? Date.parse(a.date) : null,
    movingTime: a.movingTime, distanceKm: a.distanceKm,
    elevationGain: a.elevationGain ?? null, hasTrack: !!a.hasTrack, hasHr: a.avgHr != null,
  }
}

export function runDiagnostic(url, payload) {
  return call(url, '/diagnostic', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }, 30000)
}

export function runPredict(url, payload) {
  return call(url, '/predict', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }, 120000)
}
export function runBacktest(url, payload) {
  return call(url, '/backtest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }, 180000)
}
