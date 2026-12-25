// Saved race plans. Kept in this browser (localStorage) and, when signed in to Dropbox, in /race-plans.json
// so they follow the person. A plan stores the route (thinned), the inputs, the plan as the predictor
// generated it ("original") and the person's edits to the intake list.
import { useAuthStore } from '../stores/auth'

const KEY = 'ah-race-plans'
const rd = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : [] } catch (e) { return [] } }
const wr = (plans) => { try { localStorage.setItem(KEY, JSON.stringify(plans)); return true } catch (e) { return false } }

// keeps one point every >= 100 m (the first and last always)
export function thinRoute(route) {
  const d = [], e = [], ll = []
  let last = -Infinity
  for (let i = 0; i < route.d.length; i++) {
    if (route.d[i] - last >= 100 || i === route.d.length - 1) { d.push(route.d[i]); e.push(route.e[i]); if (route.ll) ll.push([Math.round(route.ll[i][0] * 1e5) / 1e5, Math.round(route.ll[i][1] * 1e5) / 1e5]); last = route.d[i] }
  }
  return { d, e, ll: route.ll ? ll : null }
}

const byDate = (a, b) => (b.savedAt || 0) - (a.savedAt || 0)
const merge = (a, b) => { const m = new Map(); for (const p of [...a, ...b]) { const o = m.get(p.id); if (!o || (p.savedAt || 0) > (o.savedAt || 0)) m.set(p.id, p) } return [...m.values()].sort(byDate) }

let cache = null
export function localPlans() { return (cache ||= rd().sort(byDate)) }

// local + Dropbox merged (newer wins); a failure to reach Dropbox just leaves the local list
export async function loadPlans() {
  let remote = null
  try { remote = await useAuthStore().loadRacePlans() } catch (e) { console.warn('[activities-heatmap] race plans:', e) }
  cache = merge(rd(), remote || [])
  wr(cache)
  return cache
}

async function persist(plans) {
  cache = plans
  const okLocal = wr(plans)
  let okCloud = true
  try { await useAuthStore().syncRacePlans(plans) } catch (e) { okCloud = false }
  return { local: okLocal, cloud: okCloud }
}

export async function savePlan(plan) {
  const all = localPlans().filter((p) => p.id !== plan.id)
  return persist([{ ...plan, savedAt: Date.now() }, ...all].sort(byDate))
}
export async function deletePlan(id) { return persist(localPlans().filter((p) => p.id !== id)) }
