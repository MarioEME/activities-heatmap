<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { useActivitiesStore } from '../stores/activities'
import { t } from '../i18n'
import { savedServerUrl, saveServerUrl, normalizeUrl, checkServer, activityFeatures, runPredict, runBacktest } from '../utils/predictorClient'
import { seriesFromBytes } from '../utils/predictorSeries'
import PredictMap from '../components/PredictMap.vue'
import PredictChart from '../components/PredictChart.vue'
import PredictPlan from '../components/PredictPlan.vue'
import { parseAid } from '../utils/predictGeo'
import { setLeaveGuard } from '../utils/leaveGuard'
import { loadPlans, localPlans, savePlan, deletePlan, thinRoute } from '../utils/racePlans'
import { sourceFileExtension } from '../utils/gpxExport'
import { isPaceSport } from '../utils/sport'
import { checkActivity } from '../utils/suspicious'
import { listOnlySuspicious } from '../utils/viewPrefs'
import { isPhone } from '../utils/isPhone'

const store = useActivitiesStore()

// --- server connection (asked in a popup the first time) ---
const serverUrl = ref(savedServerUrl())
const urlDraft = ref(serverUrl.value || 'http://localhost:8787')
const askServer = ref(false)
const online = ref(false)
const connError = ref('')

async function connect(url) {
  connError.value = ''
  const u = normalizeUrl(url)
  const r = await checkServer(u)
  if (r.ok) { serverUrl.value = u; saveServerUrl(u); online.value = true; askServer.value = false; return true }
  online.value = false
  connError.value = r.reason === 'protocol' ? t('predict.errProtocol', { detail: r.detail }) : r.reason === 'other' ? t('predict.errOther', { detail: r.detail }) : t('predict.errUnreachable', { detail: r.detail })
  return false
}
function disconnect() { serverUrl.value = ''; saveServerUrl(''); online.value = false }
onMounted(async () => { if (serverUrl.value) await connect(serverUrl.value); else askServer.value = true })

// --- route to predict, settings ---
const routeName = ref(''), route = ref(null) // { d, e } (metres) — no coordinates are kept
const routeSource = ref('') // activity id chosen in the list
const routeErr = ref('')
const tempC = ref('')
// aid stations: replace the old "stop every X km". Each: { km, minutes, name, water, food }
const FORM_KEY = 'ah-predict-form'
function loadForm() { try { return JSON.parse(localStorage.getItem(FORM_KEY) || '{}') } catch (e) { return {} } }
const saved = loadForm()
const aid = ref([]) // not remembered between visits: it belongs to a race (see saved plans)
const raceType = ref(saved.raceType || 'auto')
const athlete = ref({ weightKg: '', carbsPerHour: '', fluidPerHour: '', sodiumPerHour: '', gelCarbsG: '', foodCarbsG: '', bottleMl: '', caffeineMgPerKg: '', solids: 'auto', ...(saved.athlete || {}) })
watch([raceType, athlete], () => { try { localStorage.setItem(FORM_KEY, JSON.stringify({ raceType: raceType.value, athlete: athlete.value })) } catch (e) { /* ignore */ } }, { deep: true })
const aidPaste = ref(''), showPaste = ref(false)
function addAid() { const last = aid.value[aid.value.length - 1]; aid.value.push({ km: last ? Math.round((Number(last.km) + 10) * 10) / 10 : 10, minutes: 3, name: '', water: true, food: false, bag: false }) }
function removeAid(i) { aid.value.splice(i, 1) }
function applyPaste() { const rows = parseAid(aidPaste.value); if (rows.length) { aid.value = rows; showPaste.value = false; aidPaste.value = '' } }
const validAid = computed(() => aid.value.filter((a) => Number(a.km) > 0).map((a) => ({ km: Number(a.km), minutes: Number(a.minutes) || 0, name: a.name || '', water: a.water !== false, food: !!a.food, bag: !!a.bag })).sort((x, y) => x.km - y.km))
const showInfo = ref(false)
const hoverM = ref(null), tab = ref('activity')
const leftOpen = ref(true)

// --- race plan: edits, saved plans, unsaved-work guard ---
const planEvents = ref(null) // null = as generated; otherwise the edited intake list
const viewOriginal = ref(false)
const origEvents = computed(() => prediction.value?.plan?.events || [])
const shownEvents = computed(() => (viewOriginal.value || !planEvents.value ? origEvents.value : planEvents.value))
function editEvents(arr) { planEvents.value = arr }
function resetEvents() { planEvents.value = null; viewOriginal.value = false }
const plans = ref(localPlans()), showPlans = ref(false), showSave = ref(false)
const currentPlanId = ref(''), planName = ref(''), savedSnap = ref(''), saveNote = ref('')
const snapshot = () => JSON.stringify([routeName.value, route.value?.d?.length || 0, aid.value, athlete.value, raceType.value, tempC.value, planEvents.value, prediction.value?.time?.p50 || 0, planName.value])
const dirty = computed(() => !!route.value && snapshot() !== savedSnap.value)
onMounted(() => { setLeaveGuard(() => dirty.value); loadPlans().then((p) => { plans.value = p }) })
onBeforeUnmount(() => setLeaveGuard(null))
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
function openSave() { if (!route.value) return; if (!planName.value) planName.value = routeName.value.replace(/\.(gpx|fit|tcx)$/i, ''); saveNote.value = ''; showSave.value = true }
async function doSave(asNew) {
  if (!planName.value.trim()) return
  const id = asNew || !currentPlanId.value ? uid() : currentPlanId.value
  const p = prediction.value
  const r = await savePlan({
    id, name: planName.value.trim(), routeName: routeName.value, route: thinRoute(route.value),
    aid: aid.value.map((a) => ({ ...a })), athlete: { ...athlete.value }, raceType: raceType.value, tempC: tempC.value,
    original: p ? { time: p.time, checkpoints: p.checkpoints, trace: p.trace, plan: p.plan, route: p.route } : null,
    events: planEvents.value,
  })
  plans.value = localPlans(); currentPlanId.value = id; savedSnap.value = snapshot(); showSave.value = false
  if (!r.local && !r.cloud) error.value = t('predict.saveFailed')
  else if (!r.cloud) error.value = t('predict.savedLocalOnly')
  else error.value = ''
}
function resetAll() {
  route.value = null; routeName.value = ''; routeSource.value = ''; prediction.value = null; result.value = null; backtestRes.value = null
  aid.value = []; planEvents.value = null; viewOriginal.value = false; currentPlanId.value = ''; planName.value = ''; savedSnap.value = ''; hoverM.value = null
}
function newPlan() { if (dirty.value && !window.confirm(t('predict.leaveConfirm'))) return; resetAll(); showPlans.value = false }
function openPlan(p) {
  if (dirty.value && !window.confirm(t('predict.leaveConfirm'))) return
  resetAll()
  route.value = p.route; routeName.value = p.routeName || p.name
  aid.value = (p.aid || []).map((a) => ({ ...a })); athlete.value = { ...athlete.value, ...(p.athlete || {}) }; raceType.value = p.raceType || 'auto'; tempC.value = p.tempC ?? ''
  prediction.value = p.original ? { ...p.original } : null
  planEvents.value = p.events || null; currentPlanId.value = p.id; planName.value = p.name
  tab.value = prediction.value ? 'plan' : 'activity'
  savedSnap.value = snapshot(); showPlans.value = false; error.value = ''
}
async function removePlan(p) { if (!window.confirm(t('predict.deletePlan', { name: p.name }))) return; await deletePlan(p.id); plans.value = localPlans(); if (currentPlanId.value === p.id) currentPlanId.value = '' }
const fmtDate = (ms) => new Date(ms).toLocaleDateString()
const types = ref([]) // empty = all
const windowMonths = ref(36), halfLife = ref(12), maxDetailed = ref(60)
const excludedIds = ref([]), includeIds = ref([])

const busy = ref(false), progress = ref(''), result = ref(null), prediction = ref(null), backtestRes = ref(null), error = ref('')

const routeChoices = computed(() => store.activities.filter((a) => a.hasTrack && a.sourceFile).slice().sort((x, y) => (y.date || 0) - (x.date || 0)).slice(0, 300))

async function loadRouteBytes(bytes, ext, name) {
  routeErr.value = ''
  const ser = await seriesFromBytes(bytes, ext, { withTime: false, coords: true })
  if (!ser) { route.value = null; prediction.value = null; routeErr.value = t('predict.errRoute'); return }
  prediction.value = null; hoverM.value = null
  route.value = { d: ser.d, e: ser.e, ll: ser.ll }; routeName.value = name // ll stays in the browser
}
async function onRouteFile(ev) {
  const f = ev.target.files?.[0]; ev.target.value = ''
  if (!f) return
  routeSource.value = ''
  const ext = (f.name.match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase()
  await loadRouteBytes(new Uint8Array(await f.arrayBuffer()), ext, f.name)
}
async function onRoutePick() {
  const a = store.activities.find((x) => String(x.id) === String(routeSource.value))
  if (!a) return
  const bytes = await store.fetchOriginalBytes(a.sourceFile)
  if (bytes) await loadRouteBytes(bytes, sourceFileExtension(a.sourceFile), a.name)
  else { route.value = null; routeErr.value = t('predict.errRoute') }
}
// activities in the window whose type looks wrong would pollute the model: say so and offer the List
const suspiciousInWindow = computed(() => {
  const maxAge = Number(windowMonths.value) * 30.4375 * 86400000, now = Date.now()
  return store.activities.filter((a) => a.date && now - new Date(a.date).getTime() <= maxAge && checkActivity(a).reasons.length).length
})
function openList() { listOnlySuspicious.value = true; window.location.hash = '#/list' }

const routeKm = computed(() => (route.value ? route.value.d[route.value.d.length - 1] / 1000 : 0))
const routeLoss = computed(() => { if (!route.value) return 0; let g = 0, last = route.value.e[0]; for (const x of route.value.e) { if (Math.abs(x - last) >= 3) { if (x < last) g += last - x; last = x } } return g })
const routeGain = computed(() => {
  if (!route.value) return 0
  let g = 0, last = route.value.e[0]
  for (const x of route.value.e) { if (Math.abs(x - last) >= 3) { if (x > last) g += x - last; last = x } }
  return g
})

// series of the most recent candidate activities (cached for the session)
const seriesCache = new Map()
async function withSeries() {
  const now = Date.now(), maxAge = Number(windowMonths.value) * 30.4375 * 86400000
  const wanted = store.activities
    .filter((a) => a.hasTrack && a.sourceFile && a.movingTime > 1200 && a.distanceKm >= 3 && a.date && now - new Date(a.date).getTime() <= maxAge && (!types.value.length || types.value.includes(a.type)) && !excludedIds.value.includes(a.id))
    .sort((x, y) => new Date(y.date) - new Date(x.date))
    .slice(0, Number(maxDetailed.value) || 60)
  const rows = store.activities.map(activityFeatures)
  let n = 0
  for (const a of wanted) {
    progress.value = t('predict.reading', { n: ++n, total: wanted.length })
    if (!seriesCache.has(a.id)) {
      let ser = null
      try {
        const bytes = await store.fetchOriginalBytes(a.sourceFile)
        if (bytes) ser = await seriesFromBytes(bytes, sourceFileExtension(a.sourceFile), { vmax: isPaceSport(a.type) ? 12 : 35 })
      } catch (e) { /* skip */ }
      seriesCache.set(a.id, ser)
    }
    const ser = seriesCache.get(a.id)
    if (ser) rows.find((r) => r.id === a.id).series = ser
    if (n % 5 === 0) await new Promise((r) => setTimeout(r, 0)) // keep the page responsive
  }
  progress.value = ''
  return rows
}

const settingsPayload = () => ({ windowMonths: Number(windowMonths.value), halfLifeMonths: Number(halfLife.value), types: types.value, excludedIds: excludedIds.value, includeIds: includeIds.value })

async function run() {
  if (!online.value) { askServer.value = true; return }
  if (!route.value) { error.value = t('predict.needRoute'); return }
  if (planEvents.value && !window.confirm(t('predict.discardEdits'))) return
  busy.value = true; error.value = ''; backtestRes.value = null
  try {
    const activities = await withSeries()
    progress.value = t('predict.computing')
    const out = await runPredict(serverUrl.value, {
      activities, route: { d: route.value.d, e: route.value.e }, settings: settingsPayload(),
      aid: validAid.value, raceType: raceType.value === 'auto' ? null : raceType.value, athlete: athlete.value,
      conditions: { tempC: tempC.value === '' ? null : Number(tempC.value) },
    })
    prediction.value = out.error ? null : out
    planEvents.value = null; viewOriginal.value = false
    result.value = out.diagnostic || null
    if (out.error) error.value = t('predict.errNoData')
  } catch (e) { error.value = e.message; online.value = false }
  finally { busy.value = false; progress.value = '' }
}
async function validate() {
  if (!online.value) { askServer.value = true; return }
  busy.value = true; error.value = ''
  try {
    const activities = await withSeries()
    progress.value = t('predict.computing')
    backtestRes.value = await runBacktest(serverUrl.value, { activities, settings: settingsPayload(), limit: 30 })
  } catch (e) { error.value = e.message }
  finally { busy.value = false; progress.value = '' }
}
function exclude(id) { if (!excludedIds.value.includes(id)) excludedIds.value.push(id); run() }
function restore(id) { excludedIds.value = excludedIds.value.filter((x) => x !== id); run() }
function include(id) { if (!includeIds.value.includes(id)) includeIds.value.push(id); run() }
function toggleType(name) { types.value = types.value.includes(name) ? types.value.filter((x) => x !== name) : [...types.value, name] }

const hhmm = (s) => { const m = Math.round(s / 60); return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` }
const pace = (s, km) => { const p = s / 60 / km; return `${Math.floor(p)}:${String(Math.round((p % 1) * 60)).padStart(2, '0')}` }
const paramRows = computed(() => {
  const m = prediction.value?.model
  if (!m) return []
  const T = prediction.value.time.p50 / 3600
  const slow = (1 - Math.exp(m.params.aT.mean * Math.log1p(T))) * 100
  return [
    { k: t('predict.pFlat'), v: `${m.flatKmh.toFixed(1)} km/h` },
    { k: t('predict.pFatigue', { h: Math.round(T) }), v: `-${slow.toFixed(0)} %` },
    { k: t('predict.pDescent'), v: `${(m.params.aDn.mean * 100).toFixed(1)} % / 1000 m D−` },
    { k: t('predict.pNoise'), v: `±${(m.sigmaDay * 100).toFixed(0)} %` },
    { k: t('predict.pData'), v: t('predict.pDataV', { a: m.nActivities, w: m.nWindows, h: m.trainedHours.toFixed(1) }) },
  ]
})

const maxBin = computed(() => Math.max(1, ...(result.value?.bins || []).map((b) => b.count)))
const pct = (x) => Math.round(x * 100)
const h1 = (x) => (Math.round(x * 10) / 10).toString()
const warnText = (w) => {
  switch (w.code) {
    case 'model-extrapolation': return t('predict.wModelExtrap', { pred: h1(w.predictedHours), trained: h1(w.trainedHours) })
    case 'extrapolation': return t('predict.wExtrapolation', { max: h1(w.maxHours), target: h1(w.targetHours), pct: pct(w.coverage) })
    case 'low-effective-n': return t('predict.wLowN', { n: h1(w.effectiveN) })
    case 'little-elevation': return t('predict.wLittleElev')
    case 'old-longer': return t('predict.wOldLonger', { h: h1(w.hours) })
    default: return t('predict.wNoData')
  }
}
</script>

<template>
  <div class="predict-page">
    <div class="toolbar">
      <h2>{{ t('nav.predict') }} <span class="beta mono">{{ t('predict.beta') }}</span></h2>
      <span class="info" tabindex="0" :title="t('predict.intro')" @click="showInfo = !showInfo">ⓘ</span>
      <span class="spacer"></span>
      <button class="btn sm" @click="showPlans = true">{{ t('predict.plans') }}<span v-if="plans.length" class="cnt"> {{ plans.length }}</span></button>
      <button class="btn sm" :disabled="!route" @click="openSave">{{ t('common.save') }}<span v-if="dirty" class="dot" :title="t('predict.unsaved')"></span></button>
      <button class="btn sm" :title="leftOpen ? t('predict.collapse') : t('predict.expand')" @click="leftOpen = !leftOpen">{{ leftOpen ? '«' : '»' }}</button>
      <span class="conn mono" :class="{ on: online }">{{ online ? t('predict.connected') : t('predict.offline') }}</span>
      <button class="btn" @click="askServer = true">{{ t('predict.server') }}</button>
    </div>
    <p v-if="showInfo" class="hint">{{ t('predict.intro') }}</p>


    <div class="cols" :class="{ collapsed: !leftOpen }">
    <div v-show="leftOpen" class="left">
    <p v-if="suspiciousInWindow" class="warns strange-note">
      {{ t('predict.suspicious', { n: suspiciousInWindow }) }}
      <button v-if="!isPhone" class="link" @click="openList">{{ t('predict.reviewTypes') }}</button>
    </p>
    <section class="card form">
      <h3>{{ t('predict.route') }}</h3>
      <div class="row">
        <label>{{ t('predict.routeFile') }}<input type="file" accept=".gpx,.fit,.tcx" @change="onRouteFile" /></label>
        <label>{{ t('predict.routeActivity') }}
          <select v-model="routeSource" @change="onRoutePick">
            <option value="">—</option>
            <option v-for="a in routeChoices" :key="a.id" :value="a.id">{{ a.name }} · {{ Math.round(a.distanceKm) }} km</option>
          </select>
        </label>
      </div>
      <p v-if="route" class="hint"><b>{{ routeName }}</b> · {{ routeKm.toFixed(1) }} km · D+ {{ Math.round(routeGain) }} m</p>
      <p v-if="routeErr" class="err">{{ routeErr }}</p>
      <h3>{{ t('predict.aidTitle') }}</h3>
      <p class="hint">{{ t('predict.aidHint') }}</p>
      <div v-for="(a, i) in aid" :key="i" class="aidrow">
        <label>km<input type="number" min="0" step="0.1" v-model.number="a.km" /></label>
        <label>{{ t('predict.aidMin') }}<input type="number" min="0" step="0.5" v-model.number="a.minutes" /></label>
        <label class="nmf">{{ t('predict.aidName') }}<input type="text" v-model="a.name" :placeholder="t('predict.aid')" /></label>
        <label class="ck"><input type="checkbox" v-model="a.water" />{{ t('predict.aidWater') }}</label>
        <label class="ck"><input type="checkbox" v-model="a.food" />{{ t('predict.aidFood') }}</label>
        <label class="ck" :title="t('predict.aidBagHint')"><input type="checkbox" v-model="a.bag" />{{ t('predict.aidBag') }}</label>
        <button class="link" :title="t('common.remove')" @click="removeAid(i)">✕</button>
      </div>
      <div class="row">
        <button class="btn" @click="addAid">+ {{ t('predict.aidAdd') }}</button>
        <button class="btn" @click="showPaste = !showPaste">{{ t('predict.aidPaste') }}</button>
      </div>
      <div v-if="showPaste" class="paste">
        <textarea v-model="aidPaste" rows="5" spellcheck="false" :placeholder="t('predict.aidPastePh')"></textarea>
        <button class="btn" @click="applyPaste">{{ t('predict.aidApply') }}</button>
      </div>
      <h3>{{ t('predict.conditions') }}</h3>
      <div class="row">
        <label>{{ t('predict.temp') }}<input type="number" v-model="tempC" placeholder="—" /></label>
        <label>{{ t('plan.raceType') }}
          <select v-model="raceType"><option value="auto">{{ t('plan.auto') }}</option><option value="road">{{ t('plan.type_road') }}</option><option value="trail">{{ t('plan.type_trail') }}</option><option value="ultra">{{ t('plan.type_ultra') }}</option></select>
        </label>
        <label>{{ t('plan.weight') }}<input type="number" min="30" v-model.number="athlete.weightKg" placeholder="70" /></label>
      </div>
      <details class="nut">
        <summary>{{ t('plan.advanced') }}</summary>
        <p class="hint">{{ t('plan.advancedHint') }}</p>
        <div class="row">
          <label>{{ t('plan.carbsH') }}<input type="number" min="0" v-model.number="athlete.carbsPerHour" placeholder="auto" /></label>
          <label>{{ t('plan.fluidH') }}<input type="number" min="0" v-model.number="athlete.fluidPerHour" placeholder="auto" /></label>
          <label>{{ t('plan.sodiumH') }}<input type="number" min="0" v-model.number="athlete.sodiumPerHour" placeholder="auto" /></label>
        </div>
        <div class="row">
          <label>{{ t('plan.gelG') }}<input type="number" min="0" v-model.number="athlete.gelCarbsG" placeholder="25" /></label>
          <label>{{ t('plan.foodG') }}<input type="number" min="0" v-model.number="athlete.foodCarbsG" placeholder="30" /></label>
          <label>{{ t('plan.bottle') }}<input type="number" min="0" v-model.number="athlete.bottleMl" placeholder="1000" /></label>
          <label>{{ t('plan.solids') }}
            <select v-model="athlete.solids"><option value="auto">{{ t('plan.auto') }}</option><option value="yes">{{ t('plan.yes') }}</option><option value="no">{{ t('plan.no') }}</option></select>
          </label>
          <label>{{ t('plan.caffeineKg') }}<input type="number" min="0" max="6" step="0.5" v-model.number="athlete.caffeineMgPerKg" placeholder="0" /></label>
        </div>
      </details>
      <div class="row types">
        <span class="lbl">{{ t('predict.types') }}</span>
        <button class="chip" :class="{ on: !types.length }" @click="types = []">{{ t('predict.allTypes') }}</button>
        <button v-for="ty in store.availableTypes" :key="ty.name" class="chip" :class="{ on: types.includes(ty.name) }" @click="toggleType(ty.name)">{{ ty.name }}</button>
      </div>
      <h3>{{ t('predict.settings') }}</h3>
      <div class="row">
        <label>{{ t('predict.windowMonths') }}<input type="number" min="1" v-model.number="windowMonths" /></label>
        <label>{{ t('predict.halfLife') }}<input type="number" min="1" v-model.number="halfLife" /></label>
        <label>{{ t('predict.maxDetailed') }}<input type="number" min="5" max="150" v-model.number="maxDetailed" /></label>
      </div>
      <div class="row">
        <button class="btn primary" :disabled="busy" @click="run">{{ busy ? (progress || t('predict.running')) : t('predict.predict') }}</button>
        <button class="btn" :disabled="busy" @click="validate">{{ t('predict.validate') }}</button>
      </div>
      <p v-if="error" class="err">{{ error }}</p>
    </section>

    <section v-if="prediction" class="card result">
      <h3>{{ t('predict.timeTitle') }}</h3>
      <div class="big mono">{{ hhmm(prediction.time.p50) }}</div>
      <p class="range mono">{{ t('predict.range') }}: {{ hhmm(prediction.time.p10) }} – {{ hhmm(prediction.time.p90) }} · {{ pace(prediction.time.p50, prediction.route.distanceKm) }} /km {{ t('predict.avg') }}</p>
      <p v-if="prediction.time.stopS" class="hint">{{ t('predict.includesStops', { t: hhmm(prediction.time.stopS) }) }}</p>
      <table class="cp">
        <thead><tr><th>km</th><th class="n">{{ t('predict.clock') }}</th><th class="n">{{ t('predict.range') }}</th></tr></thead>
        <tbody><tr v-for="c in prediction.checkpoints" :key="c.km"><td class="mono">{{ c.km % 1 ? c.km.toFixed(1) : c.km }}</td><td class="n mono"><b>{{ hhmm(c.p50) }}</b></td><td class="n mono">{{ hhmm(c.p10) }} – {{ hhmm(c.p90) }}</td></tr></tbody>
      </table>
      <h3 v-if="paramRows.length">{{ t('predict.model') }}</h3>
      <ul v-if="paramRows.length" class="params"><li v-for="r in paramRows" :key="r.k"><span>{{ r.k }}</span><b class="mono">{{ r.v }}</b></li></ul>
    </section>

    <section v-if="backtestRes" class="card">
      <h3>{{ t('predict.backtest') }}</h3>
      <p v-if="!backtestRes.summary" class="hint">{{ t('predict.btNone') }}</p>
      <template v-else>
        <section class="stats">
          <div class="stat"><b class="mono">{{ backtestRes.summary.n }}</b><span>{{ t('predict.btN') }}</span></div>
          <div class="stat"><b class="mono">{{ backtestRes.summary.medianAbsErrPct.toFixed(1) }}%</b><span>{{ t('predict.btMedian') }}</span></div>
          <div class="stat"><b class="mono">{{ backtestRes.summary.meanErrPct > 0 ? '+' : '' }}{{ backtestRes.summary.meanErrPct.toFixed(1) }}%</b><span>{{ t('predict.btBias') }}</span></div>
          <div class="stat"><b class="mono">{{ Math.round(backtestRes.summary.inside80 * 100) }}%</b><span>{{ t('predict.btInside') }}</span></div>
        </section>
        <table>
          <thead><tr><th>{{ t('predict.colName') }}</th><th class="n">km</th><th class="n">{{ t('predict.btActual') }}</th><th class="n">{{ t('predict.btPred') }}</th><th class="n">%</th></tr></thead>
          <tbody><tr v-for="r in backtestRes.rows" :key="r.id"><td class="nm">{{ r.name }}</td><td class="n mono">{{ r.km.toFixed(1) }}</td><td class="n mono">{{ hhmm(r.actual) }}</td><td class="n mono">{{ hhmm(r.p50) }} <small>({{ hhmm(r.p10) }}–{{ hhmm(r.p90) }})</small></td><td class="n mono" :class="{ out: !r.inside }">{{ r.errPct > 0 ? '+' : '' }}{{ r.errPct.toFixed(1) }}</td></tr></tbody>
        </table>
      </template>
    </section>

    <template v-if="result">
      <ul v-if="result.warnings.length" class="warns">
        <li v-for="(w, i) in result.warnings" :key="i">{{ warnText(w) }}</li>
      </ul>

      <section class="stats">
        <div class="stat"><b class="mono">{{ result.counts.used }}</b><span>{{ t('predict.used') }}</span></div>
        <div class="stat"><b class="mono">{{ result.counts.outside }}</b><span>{{ t('predict.outside') }}</span></div>
        <div class="stat"><b class="mono">{{ h1(result.effectiveN) }}</b><span>{{ t('predict.effN') }}</span></div>
        <div class="stat" :title="t('predict.coverageHint')"><b class="mono">{{ pct(result.coverage) }}%</b><span>{{ t('predict.coverage') }}</span></div>
      </section>

      <section class="card">
        <h3>{{ t('predict.bins') }}</h3>
        <div v-for="b in result.bins" :key="b.key" class="bin">
          <span class="bl mono">{{ b.label }}</span>
          <span class="bar"><i class="all" :style="{ width: (b.count / maxBin) * 100 + '%' }"></i><i class="win" :style="{ width: (b.inWindow / maxBin) * 100 + '%' }"></i></span>
          <span class="bn mono">{{ b.inWindow }} / {{ b.count }}</span>
        </div>
        <p class="legend"><i class="sw win"></i>{{ t('predict.inWindow') }} <i class="sw all"></i>{{ t('predict.all') }}</p>
      </section>

      <section class="card">
        <h3>{{ t('predict.contributors') }}</h3>
        <table class="contrib">
          <thead><tr><th>{{ t('predict.colDate') }}</th><th class="n"></th><th class="n">km</th><th class="n">D+</th><th class="n">{{ t('predict.similarity') }}</th><th class="n">{{ t('predict.age') }}</th><th class="n">{{ t('predict.weight') }}</th><th></th></tr></thead>
          <tbody v-for="r in result.contributors" :key="r.id">
            <tr class="ttl"><td colspan="8" :title="r.name">{{ r.name }}</td></tr>
            <tr class="dat">
              <td class="mono">{{ r.date }}{{ r.forced ? ' ✱' : '' }}</td>
              <td class="n mono">{{ h1(r.hours) }}h</td><td class="n mono">{{ h1(r.distanceKm) }}</td><td class="n mono">{{ r.elevationGain != null ? Math.round(r.elevationGain) : '–' }}</td>
              <td class="n mono">{{ pct(r.similarity) }}%</td><td class="n mono">{{ pct(r.age) }}%</td><td class="n mono"><b>{{ r.weight.toFixed(2) }}</b></td>
              <td><button class="link" @click="exclude(r.id)">{{ t('predict.exclude') }}</button></td>
            </tr>
          </tbody>
        </table>
        <p v-if="excludedIds.length" class="legend">{{ t('predict.excluded', { n: excludedIds.length }) }}
          <button v-for="id in excludedIds" :key="id" class="link" @click="restore(id)">{{ t('predict.restore') }} #{{ String(id).slice(0, 6) }}</button></p>
      </section>

      <section v-if="result.rescue.length" class="card">
        <h3>{{ t('predict.rescue') }}</h3>
        <p class="hint">{{ t('predict.rescueHint') }}</p>
        <ul class="rescue">
          <li v-for="r in result.rescue" :key="r.id"><span class="nm">{{ r.name }} <small class="mono">{{ r.date }} · {{ h1(r.hours) }} h · {{ h1(r.distanceKm) }} km</small></span><button class="link" @click="include(r.id)">{{ t('predict.include') }}</button></li>
        </ul>
      </section>
      <p class="hint">{{ t('predict.noteTime') }}</p>
    </template>

    </div>

    <div class="right">
      <div class="mapbox"><PredictMap :route="route" :trace="prediction?.trace || null" :stations="prediction ? validAid : []" :hover="hoverM" /></div>
      <section v-if="route" class="card panel">
        <div class="tabs">
          <button :class="{ on: tab === 'activity' }" @click="tab = 'activity'">{{ t('predict.tabActivity') }}</button>
          <button v-if="prediction?.plan" :class="{ on: tab === 'plan' }" @click="tab = 'plan'">{{ t('predict.tabPlan') }}</button>
        </div>
        <template v-if="tab === 'activity' || !prediction?.plan">
          <p class="pname"><b>{{ prediction ? t('predict.predicted') : '' }} {{ routeName }}</b></p>
          <div class="astats">
            <div><b class="mono">{{ routeKm.toFixed(1) }}</b><span>km</span></div>
            <div><b class="mono">{{ Math.round(routeGain) }}</b><span>D+ m</span></div>
            <div><b class="mono">{{ Math.round(routeLoss) }}</b><span>D− m</span></div>
            <template v-if="prediction">
              <div><b class="mono">{{ hhmm(prediction.time.p50) }}</b><span>{{ t('predict.time') }}</span></div>
              <div><b class="mono">{{ pace(prediction.time.p50, prediction.route.distanceKm) }}</b><span>/km</span></div>
              <div><b class="mono">{{ pace(prediction.time.p50 - prediction.time.stopS, prediction.route.distanceKm) }}</b><span>/km {{ t('predict.moving') }}</span></div>
              <div><b class="mono sm">{{ hhmm(prediction.time.p10) }}–{{ hhmm(prediction.time.p90) }}</b><span>{{ t('predict.range') }}</span></div>
              <div><b class="mono">{{ hhmm(prediction.time.stopS) }}</b><span>{{ t('predict.stops') }}</span></div>
            </template>
          </div>
          <PredictChart :route="route" :trace="prediction?.trace || null" :stations="prediction ? validAid : []" :hover="hoverM" @hover="hoverM = $event" />
        </template>
        <PredictPlan v-else :plan="prediction.plan" :events="shownEvents" :trace="prediction.trace" :edited="!!planEvents" :view-original="viewOriginal" @update:events="editEvents" @toggle-original="viewOriginal = !viewOriginal" @reset="resetEvents" />
      </section>
    </div>
    </div>

    <div v-if="showSave" class="modal" @click.self="showSave = false">
      <form class="dialog" @submit.prevent="doSave(false)">
        <h3>{{ t('predict.savePlan') }}</h3>
        <label>{{ t('predict.planName') }}<input v-model="planName" type="text" autofocus /></label>
        <p class="hint">{{ t('predict.saveHint') }}</p>
        <div class="row end">
          <button type="button" class="btn" @click="showSave = false">{{ t('common.cancel') }}</button>
          <button v-if="currentPlanId" type="button" class="btn" @click="doSave(true)">{{ t('predict.saveAsNew') }}</button>
          <button class="btn primary">{{ currentPlanId ? t('predict.overwrite') : t('common.save') }}</button>
        </div>
      </form>
    </div>

    <div v-if="showPlans" class="modal" @click.self="showPlans = false">
      <div class="dialog wide">
        <h3>{{ t('predict.plans') }}</h3>
        <p v-if="!plans.length" class="hint">{{ t('predict.noPlans') }}</p>
        <ul class="planlist">
          <li v-for="p in plans" :key="p.id" :class="{ cur: p.id === currentPlanId }">
            <span class="pn"><b>{{ p.name }}</b><small class="mono">{{ p.routeName }} · {{ p.original ? p.original.route.distanceKm.toFixed(1) + ' km · ' + hhmm(p.original.time.p50) + ' · ' : '' }}{{ fmtDate(p.savedAt) }}{{ p.events ? ' · ' + t('plan.edited') : '' }}</small></span>
            <button class="btn sm" @click="openPlan(p)">{{ t('predict.open') }}</button>
            <button class="link" @click="removePlan(p)">{{ t('common.remove') }}</button>
          </li>
        </ul>
        <div class="row end">
          <button class="btn" @click="newPlan">{{ t('predict.newPlan') }}</button>
          <button class="btn" @click="showPlans = false">{{ t('common.close') }}</button>
        </div>
      </div>
    </div>

    <div v-if="askServer" class="modal" @click.self="askServer = false">
      <form class="dialog" @submit.prevent="connect(urlDraft)">
        <h3>{{ t('predict.askServer') }}</h3>
        <p class="hint">{{ t('predict.askServerHint') }}</p>
        <label>{{ t('predict.serverUrl') }}<input v-model="urlDraft" type="text" autofocus spellcheck="false" /></label>
        <p v-if="connError" class="err">{{ connError }}</p>
        <div class="row end">
          <button v-if="serverUrl" type="button" class="btn" @click="disconnect(); askServer = false">{{ t('predict.disconnect') }}</button>
          <button type="button" class="btn" @click="askServer = false">{{ t('common.close') }}</button>
          <button class="btn primary">{{ t('predict.connect') }}</button>
        </div>
      </form>
    </div>
  </div>
</template>

<style scoped>
.predict-page { flex: 1; min-width: 0; min-height: 0; height: calc(100vh - var(--navbar-h)); padding: 14px 20px 16px; overflow: hidden; display: flex; flex-direction: column; gap: 10px; }
.cols.collapsed { grid-template-columns: minmax(0, 1fr); }
.btn.sm { padding: 4px 10px; font-size: 12.5px; } .cnt { color: var(--text-muted); } .dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: #d97706; margin-left: 6px; }
.dialog.wide { width: 520px; } .planlist { list-style: none; margin: 8px 0; padding: 0; max-height: 50vh; overflow-y: auto; } .planlist li { display: flex; align-items: center; gap: 8px; padding: 7px 0; border-top: 1px solid var(--border); } .planlist li.cur .pn b { color: var(--accent-strong); } .planlist .pn { flex: 1; min-width: 0; } .planlist small { display: block; color: var(--text-muted); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.info { cursor: help; font-size: 17px; color: var(--text-muted); } .info:hover { color: var(--text); }
.cols { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(340px, 460px) minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); gap: 16px; }
.left, .right { display: flex; flex-direction: column; gap: 14px; min-width: 0; min-height: 0; }
.left { overflow-y: auto; padding-right: 6px; }
.mapbox { flex: 1; min-height: 200px; }
.panel { flex: none; max-height: 52%; overflow-y: auto; padding: 8px 12px; }
.tabs { display: flex; gap: 4px; margin-bottom: 6px; border-bottom: 1px solid var(--border); }
.tabs button { background: none; border: none; border-bottom: 2px solid transparent; color: var(--text-dim); font: inherit; font-size: 13px; padding: 6px 12px; cursor: pointer; }
.tabs button.on { color: var(--text); border-bottom-color: var(--accent); font-weight: 600; }
.pname { margin: 0 0 8px; font-size: 13px; }
.astats { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 4px 8px; margin-bottom: 4px; }
.astats div { display: flex; flex-direction: column; gap: 1px; } .astats b { font-size: 16px; } .astats b.sm { font-size: 14px; line-height: 25px; } .astats span { font-size: 11px; color: var(--text-muted); }
.aidrow { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end; margin-bottom: 8px; padding-bottom: 8px; border-bottom: 1px dashed var(--border); }
.aidrow input[type='number'] { width: 70px; } .aidrow .nmf { flex: 1; min-width: 110px; } .aidrow .nmf input { width: 100%; box-sizing: border-box; }
label.ck { flex-direction: row; align-items: center; gap: 4px; padding-bottom: 6px; }
.paste { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; margin: 6px 0; } .paste textarea { width: 100%; box-sizing: border-box; background: var(--surface-alt); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text); font: 12.5px ui-monospace, monospace; padding: 6px 8px; }
.contrib .ttl td { padding: 7px 6px 0; border-top: 1px solid var(--border); font-size: 12.5px; max-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.contrib .dat td { padding: 1px 6px 6px; border-top: none; color: var(--text-dim); }
.nut { margin: 8px 0; font-size: 13px; } .nut summary { cursor: pointer; color: var(--text-dim); margin-bottom: 6px; }
@media (max-width: 1000px) { .predict-page { overflow-y: auto; height: auto; } .cols, .cols.collapsed { display: flex; flex-direction: column; } .left { overflow: visible; padding: 0; } .mapbox { flex: none; height: 320px; } .panel { max-height: none; } }
.toolbar { display: flex; align-items: center; gap: 12px; }
.toolbar h2 { font-size: 22px; margin: 0; }
.spacer { flex: 1; }
.beta { font-size: 11px; color: var(--text-muted); border: 1px solid var(--border); border-radius: 10px; padding: 1px 7px; vertical-align: middle; }
.conn { font-size: 12px; color: var(--text-muted); } .conn.on { color: var(--accent-strong); }
.hint { font-size: 12.5px; color: var(--text-muted); line-height: 1.5; margin: 0; }
.card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 14px 16px; }
.card h3 { margin: 0 0 8px; font-size: 14px; } .card h3:not(:first-child) { margin-top: 14px; }
.row { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-end; margin-bottom: 6px; }
.row.end { justify-content: flex-end; margin-top: 12px; }
label { display: flex; flex-direction: column; gap: 3px; font-size: 12px; color: var(--text-dim); }
input[type='number'], input[type='text'] { background: var(--surface-alt); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text); font: inherit; font-size: 14px; padding: 6px 8px; width: 110px; }
.dialog input[type='text'] { width: 100%; box-sizing: border-box; }
.types { gap: 6px; } .lbl { font-size: 12px; color: var(--text-dim); margin-right: 4px; }
.chip { background: var(--surface-alt); border: 1px solid var(--border); border-radius: 14px; color: var(--text-dim); font: inherit; font-size: 12px; padding: 3px 10px; cursor: pointer; }
.chip.on { background: var(--accent); border-color: var(--accent); color: #fff; }
.btn { background: var(--surface-alt); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text); font: inherit; font-size: 13px; padding: 7px 12px; cursor: pointer; }
.btn.primary { background: var(--accent); border-color: var(--accent); color: #fff; font-weight: 600; } .btn:disabled { opacity: .6; cursor: default; }
.link { background: none; border: none; color: var(--accent-strong); font: inherit; font-size: 12px; cursor: pointer; padding: 0 4px; }
.err { color: var(--danger); font-size: 12.5px; margin: 6px 0 0; }
.warns { margin: 0; padding: 10px 14px 10px 30px; background: var(--surface-alt); border: 1px solid var(--border); border-left: 3px solid #d97706; border-radius: var(--radius-md); font-size: 13px; line-height: 1.5; }
.stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
.stat { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 10px 12px; display: flex; flex-direction: column; gap: 2px; }
.stat b { font-size: 22px; } .stat span { font-size: 11.5px; color: var(--text-muted); }
.bin { display: grid; grid-template-columns: 70px 1fr 70px; align-items: center; gap: 8px; font-size: 12px; margin: 3px 0; }
.bar { position: relative; height: 12px; background: var(--surface-alt); border-radius: 6px; overflow: hidden; }
.bar i { position: absolute; left: 0; top: 0; bottom: 0; } .bar .all { background: var(--border); } .bar .win { background: var(--accent); }
.bn { text-align: right; color: var(--text-dim); }
.legend { font-size: 11.5px; color: var(--text-muted); margin: 8px 0 0; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.sw { width: 10px; height: 10px; border-radius: 3px; display: inline-block; } .sw.win { background: var(--accent); } .sw.all { background: var(--border); }
table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
th { text-align: left; font-weight: 600; color: var(--text-muted); font-size: 11.5px; padding: 4px 6px; } td { padding: 5px 6px; border-top: 1px solid var(--border); }
.n { text-align: right; } .nm small { display: block; color: var(--text-muted); font-size: 11px; }
.rescue { list-style: none; margin: 0; padding: 0; } .rescue li { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 5px 0; border-top: 1px solid var(--border); font-size: 13px; }
.modal { position: fixed; inset: 0; background: #0007; display: flex; align-items: center; justify-content: center; z-index: 3000; padding: 16px; }
.dialog { background: var(--panel-bg, var(--surface)); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 18px; width: 420px; max-width: 100%; box-shadow: var(--shadow); }
.dialog h3 { margin: 0 0 6px; }
@media (max-width: 720px) { .predict-page { padding: 12px 12px 24px; } .stats { grid-template-columns: repeat(2, 1fr); } th:nth-child(n+5):nth-child(-n+6), td:nth-child(n+5):nth-child(-n+6) { display: none; } }
select { background: var(--surface-alt); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text); font: inherit; font-size: 13px; padding: 6px 8px; max-width: 300px; }
input[type='file'] { font-size: 12px; max-width: 240px; }
.strange-note { list-style: none; padding-left: 14px; }
.big { font-size: 40px; font-weight: 700; line-height: 1.1; } .range { color: var(--text-dim); font-size: 13px; margin: 4px 0 8px; }
.params { list-style: none; margin: 0; padding: 0; } .params li { display: flex; justify-content: space-between; gap: 12px; padding: 4px 0; border-top: 1px solid var(--border); font-size: 13px; }
.cp { margin-top: 8px; max-width: 520px; } .out { color: var(--danger); } small { color: var(--text-muted); }
</style>
