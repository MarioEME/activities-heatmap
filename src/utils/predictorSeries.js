// Compact (distance, altitude, time) series of one activity, for the predictor service.
// No coordinates leave the browser: only cumulative distance (m), altitude (m) and
// elapsed time (s), about one point every 50 m. Read from the original file on demand.
import { readSegments } from './elevationProfile'

const R = 6371008.8
function hav(a, b) {
  const rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)))
}

// -> { d, e, t, ll } (ll = [lat, lon] per point, only when asked; it stays in the browser)
// or null or null (no altitude / too short)
export async function seriesFromBytes(bytes, ext, { withTime = true, vmax = 12, coords = false } = {}) {
  const segments = await readSegments(bytes, ext)
  if (!segments) return null
  const d = [], e = [], t = [], ll = []
  let dist = 0, lastKept = -Infinity, prev = null, prevT = null, t0 = null, withEle = 0, total = 0
  for (const seg of segments) {
    prev = null
    for (const p of seg) {
      total++
      if (p.ele == null || !Number.isFinite(p.ele)) { continue }
      withEle++
      const tm = p.time ? Date.parse(p.time) / 1000 : NaN
      if (withTime && !Number.isFinite(tm)) { prev = null; continue }
      if (prev) {
        const dd = hav(prev, p)
        if (withTime) {
          const dt = tm - prevT
          if (dt <= 0) continue
          if (dd / dt > vmax * 1.6) continue // GPS glitch
        }
        dist += dd
      }
      if (t0 == null) t0 = tm
      if (dist - lastKept >= 50 || !d.length) {
        d.push(Math.round(dist)); e.push(Math.round(p.ele * 10) / 10)
        if (withTime) t.push(Math.round(tm - t0))
        if (coords) ll.push([Math.round(p.lat * 1e5) / 1e5, Math.round(p.lon * 1e5) / 1e5])
        lastKept = dist
      }
      prev = p; prevT = tm
    }
  }
  if (d.length < 12 || withEle < total * 0.5 || dist < 1500) return null
  return { d, e, t: withTime ? t : null, ll: coords ? ll : null }
}
