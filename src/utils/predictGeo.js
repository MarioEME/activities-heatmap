// Helpers for the race-prediction page: positions along the route, aid-station paste parsing, pace formatting.

// route: { d: metres[], e: metres[], ll: [lat, lon][] | null }
export function at(route, dist) {
  const d = route.d
  if (!d?.length) return null
  const x = Math.max(0, Math.min(d[d.length - 1], dist))
  let lo = 0, hi = d.length - 1
  while (hi - lo > 1) { const m = (lo + hi) >> 1; d[m] <= x ? (lo = m) : (hi = m) }
  const span = d[hi] - d[lo] || 1, f = Math.max(0, Math.min(1, (x - d[lo]) / span))
  const ele = route.e[lo] + (route.e[hi] - route.e[lo]) * f
  const ll = route.ll ? [route.ll[lo][0] + (route.ll[hi][0] - route.ll[lo][0]) * f, route.ll[lo][1] + (route.ll[hi][1] - route.ll[lo][1]) * f] : null
  return { ele, lat: ll?.[0], lon: ll?.[1] }
}

// Parses lines such as "12.5 4 Aid station" / "25; 5; Name; w" into [{ km, minutes, name, water, food }]
// Flags: "saco"/"bag" = drop bag station; a word containing "food/comida/sol" turns food on; "nowater/semagua" turns water off. Default: water yes, food no.
export function parseAid(text) {
  const out = []
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const m = line.match(/^(\d+(?:[.,]\d+)?)\s*(?:km)?[\s;,\t]+(\d+(?:[.,]\d+)?)\s*(?:min)?(?:[\s;,\t]+(.*))?$/i)
    if (!m) continue
    const rest = (m[3] || '').trim()
    out.push({
      km: Number(m[1].replace(',', '.')), minutes: Number(m[2].replace(',', '.')),
      desc: rest.replace(/\b(food|comida|solid\w*|saco|bag|dropbag|nowater|sem\s?agua|sem\s?água)\b/gi, '').replace(/[;,]+\s*$/g, '').trim(),
      bagItems: [], food: /\b(food|comida|solid\w*)\b/i.test(rest), bag: /\b(saco|bag|dropbag)\b/i.test(rest), water: !/\b(nowater|sem\s?agua|sem\s?água)\b/i.test(rest),
    })
  }
  return out.filter((a) => a.km > 0).sort((a, b) => a.km - b.km)
}

export const hm = (s) => { const m = Math.round(s / 60); return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` }
export const hms = (s) => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h}:${String(m).padStart(2, '0')}` : `${m}'` }
export const paceStr = (secPerKm) => { if (!Number.isFinite(secPerKm) || secPerKm <= 0) return '–'; const m = Math.floor(secPerKm / 60); const s = Math.round(secPerKm % 60); return s === 60 ? `${m + 1}:00` : `${m}:${String(s).padStart(2, '0')}` }

// Moving pace (s/km) over a trailing window of `w` steps of 100 m: smooth line for the chart / colours for the map
export function paceSeries(trace, win = 5) {
  const tm = trace.tm, n = tm.length - 1, out = []
  for (let i = 0; i <= n; i++) {
    const a = Math.max(0, i - Math.floor(win / 2)), b = Math.min(n, a + win), a2 = Math.max(0, b - win)
    out.push(((tm[b] - tm[a2]) / Math.max(1, (b - a2) * trace.step)) * 1000)
  }
  return out
}
