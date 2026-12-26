// Leg table and bag contents derived from the plan's intake events, so editing the events
// updates everything. Fluids and sodium are time based and come with the plan.

const evG = (e) => Number(e.carbsG) || 0

// plan.legs (one per stretch between stations) + events [{ tS, km, kind: gel|food|station, carbsG }]
export function legsFor(plan, events) {
  const last = plan.legs.length - 1
  return plan.legs.map((l, j) => {
    const ev = events.filter((e) => e.km >= l.fromKm && (e.km < l.toKm || (j === last && e.km <= l.toKm)))
    const gels = ev.filter((e) => e.kind === 'gel').length
    const food = ev.filter((e) => e.kind === 'food').length
    const stationCarbsG = Math.round(ev.filter((e) => e.kind === 'station').reduce((s, e) => s + evG(e), 0))
    const eventsG = ev.reduce((s, e) => s + evG(e), 0)
    return { ...l, gels, foodPortions: food, stationCarbsG, carbsG: Math.round(eventsG + l.drinkCarbsG) }
  })
}

export function totalsOf(legs) {
  const sum = (k) => legs.reduce((s, l) => s + (l[k] || 0), 0)
  return { durationS: sum('durationS'), gels: sum('gels'), foodPortions: sum('foodPortions'), stationCarbsG: sum('stationCarbsG'), drinkCarbsG: sum('drinkCarbsG'), fluidMl: sum('fluidMl'), sodiumMg: sum('sodiumMg'), carbsG: sum('carbsG') }
}

const nearestStation = (plan, km) => {
  let best = -1, bd = 0.3
  plan.stations.forEach((s, i) => { const d = Math.abs(s.km - km); if (d <= bd) { bd = d; best = i } })
  return best
}

// What to carry from the start and from each drop bag until the next one.
// Food taken at an ordinary station is provided there, so it is not carried; at a bag station it comes from the bag.
export function packsFor(plan, events, legs) {
  const bags = plan.stations.filter((s) => s.bag)
  if (!bags.length) return []
  const bounds = [{ km: 0, name: '' }, ...bags.map((b) => ({ km: b.km, name: b.name }))]
  return bounds.map((b, i) => {
    const toKm = i + 1 < bounds.length ? bounds[i + 1].km : Infinity
    const ls = legs.filter((l) => l.fromKm >= b.km - 1e-6 && l.toKm <= toKm + 1e-6)
    const ev = events.filter((e) => e.km >= b.km - 1e-6 && e.km < toKm - 1e-6 && (e.kind !== 'station' || plan.stations[nearestStation(plan, e.km)]?.bag))
    const sum = (k) => ls.reduce((s, l) => s + (l[k] || 0), 0)
    return {
      atKm: b.km, name: b.name, toKm: toKm === Infinity ? plan.legs[plan.legs.length - 1].toKm : toKm,
      gels: ev.filter((e) => e.kind === 'gel').length,
      food: ev.filter((e) => e.kind === 'food' || e.kind === 'station').length,
      ownCarbsG: Math.round(ev.reduce((s, e) => s + evG(e), 0)),
      drinkCarbsG: sum('drinkCarbsG'), fluidMl: sum('fluidMl'), sodiumMg: sum('sodiumMg'),
    }
  })
}

// km reached at elapsed time tS, from the trace (elapsed seconds at each 100 m step)
export function kmAtTime(trace, tS) {
  const t = trace.t
  let lo = 0, hi = t.length - 1
  while (lo < hi) { const m = (lo + hi) >> 1; if (t[m] >= tS) hi = m; else lo = m + 1 }
  return (lo * trace.step) / 1000
}

// elapsed seconds when reaching km (inverse of kmAtTime), interpolated between 100 m steps
export function timeAtKm(trace, km) {
  const x = (km * 1000) / trace.step, n = trace.t.length - 1
  const i = Math.max(0, Math.min(n - 1, Math.floor(x))), f = Math.max(0, Math.min(1, x - i))
  return Math.round(trace.t[i] + (trace.t[i + 1] - trace.t[i]) * f)
}
