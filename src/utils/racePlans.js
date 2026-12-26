// Saved race plans. Source of truth: Dropbox (/race-plans/<id>.json + /race-plans/index.json) when signed in;
// this browser keeps a cache (and is the only store when signed out). The list works from the small index
// (id, name, route, km, time, date), a plan's full content is fetched when opened.
import { useAuthStore } from '../stores/auth'

const IDX_KEY = 'ah-race-plans-idx', BODY_KEY = 'ah-race-plan:', LEGACY_KEY = 'ah-race-plans'
const rd = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d } catch (e) { return d } }
const wr = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true } catch (e) { return false } }
const signedIn = () => useAuthStore().status === 'signed-in'

// keeps one point every >= 100 m (the first and last always)
export function thinRoute(route) {
  const d = [], e = [], ll = []
  let last = -Infinity
  for (let i = 0; i < route.d.length; i++) {
    if (route.d[i] - last >= 100 || i === route.d.length - 1) { d.push(route.d[i]); e.push(route.e[i]); if (route.ll) ll.push([Math.round(route.ll[i][0] * 1e5) / 1e5, Math.round(route.ll[i][1] * 1e5) / 1e5]); last = route.d[i] }
  }
  return { d, e, ll: route.ll ? ll : null }
}

export const metaOf = (p) => ({
  id: p.id, name: p.name, routeName: p.routeName || '', savedAt: p.savedAt || 0,
  km: p.original?.route?.distanceKm ?? (p.route?.d ? p.route.d[p.route.d.length - 1] / 1000 : 0),
  timeS: p.original?.time?.p50 ?? null, edited: !!p.events,
})
const byDate = (a, b) => (b.savedAt || 0) - (a.savedAt || 0)
let index = null
const setIndex = (list) => { index = list.slice().sort(byDate); wr(IDX_KEY, index); return index }
export function localIndex() { return (index ||= rd(IDX_KEY, []).sort(byDate)) }

async function migrateLegacy() {
  // old formats: one localStorage array / one Dropbox file with whole plans
  const found = []
  const old = rd(LEGACY_KEY, null)
  if (Array.isArray(old)) found.push(...old)
  if (signedIn()) { try { const r = await useAuthStore().racePlanLegacy(); if (Array.isArray(r)) found.push(...r) } catch (e) { /* ignore */ } }
  if (!found.length) return false
  const have = new Set(localIndex().map((m) => m.id))
  for (const p of found) if (p?.id && !have.has(p.id)) { wr(BODY_KEY + p.id, p); localIndex().push(metaOf(p)); have.add(p.id) }
  setIndex(localIndex())
  try { localStorage.removeItem(LEGACY_KEY) } catch (e) { /* ignore */ }
  return true
}

// local + Dropbox merged (newer wins). Plans that exist only here are pushed to Dropbox.
export async function loadIndex() {
  const migrated = await migrateLegacy()
  if (!signedIn()) return localIndex()
  const auth = useAuthStore()
  try {
    const remote = (await auth.racePlanIndex()) || []
    const m = new Map(remote.map((x) => [x.id, x]))
    const toPush = []
    for (const l of localIndex()) { const r = m.get(l.id); if (!r || (l.savedAt || 0) > (r.savedAt || 0)) { m.set(l.id, l); toPush.push(l.id) } }
    const merged = setIndex([...m.values()])
    for (const id of toPush) { const body = rd(BODY_KEY + id, null); if (body) await auth.racePlanPut(body, merged) }
    if (migrated) { await auth.racePlanPut(null, merged); await auth.racePlanLegacyDone() }
  } catch (e) { console.warn('[activities-heatmap] race plans:', e) }
  return localIndex()
}

export async function getPlan(id) {
  const meta = localIndex().find((m) => m.id === id)
  const cached = rd(BODY_KEY + id, null)
  if (cached && (!meta || (cached.savedAt || 0) >= (meta.savedAt || 0))) return cached
  if (signedIn()) { try { const p = await useAuthStore().racePlanGet(id); if (p) { wr(BODY_KEY + id, p); return p } } catch (e) { /* ignore */ } }
  return cached
}

export async function savePlan(plan) {
  const full = { ...plan, savedAt: Date.now() }
  const local = wr(BODY_KEY + full.id, full)
  const list = setIndex([metaOf(full), ...localIndex().filter((m) => m.id !== full.id)])
  let cloud = false
  if (signedIn()) { try { await useAuthStore().racePlanPut(full, list); cloud = true } catch (e) { console.warn(e) } }
  return { local, cloud, signedIn: signedIn() }
}

export async function deletePlan(id) {
  try { localStorage.removeItem(BODY_KEY + id) } catch (e) { /* ignore */ }
  const list = setIndex(localIndex().filter((m) => m.id !== id))
  if (signedIn()) { try { await useAuthStore().racePlanRemove(id, list) } catch (e) { console.warn(e) } }
}
