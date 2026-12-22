<script setup>
import { ref, computed, onMounted } from 'vue'
import { useActivitiesStore } from '../stores/activities'
import { t } from '../i18n'
import { savedServerUrl, saveServerUrl, normalizeUrl, checkServer, activityFeatures, runDiagnostic } from '../utils/predictorClient'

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

// --- target + settings ---
const hours = ref(14), minutes = ref(0), distance = ref(100), climb = ref(5000)
const types = ref([]) // empty = all
const windowMonths = ref(36), halfLife = ref(12)
const excludedIds = ref([]), includeIds = ref([])

const busy = ref(false), result = ref(null), error = ref('')

async function run() {
  if (!online.value) { askServer.value = true; return }
  busy.value = true; error.value = ''
  try {
    const durationSec = (Number(hours.value) || 0) * 3600 + (Number(minutes.value) || 0) * 60
    result.value = await runDiagnostic(serverUrl.value, {
      activities: store.activities.map(activityFeatures),
      target: { durationSec, distanceKm: Number(distance.value), elevationGain: climb.value === '' ? null : Number(climb.value) },
      settings: { windowMonths: Number(windowMonths.value), halfLifeMonths: Number(halfLife.value), types: types.value, excludedIds: excludedIds.value, includeIds: includeIds.value },
    })
  } catch (e) { error.value = e.message; online.value = false }
  finally { busy.value = false }
}
function exclude(id) { if (!excludedIds.value.includes(id)) excludedIds.value.push(id); run() }
function restore(id) { excludedIds.value = excludedIds.value.filter((x) => x !== id); run() }
function include(id) { if (!includeIds.value.includes(id)) includeIds.value.push(id); run() }
function toggleType(name) { types.value = types.value.includes(name) ? types.value.filter((x) => x !== name) : [...types.value, name] }

const maxBin = computed(() => Math.max(1, ...(result.value?.bins || []).map((b) => b.count)))
const pct = (x) => Math.round(x * 100)
const h1 = (x) => (Math.round(x * 10) / 10).toString()
const warnText = (w) => {
  switch (w.code) {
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
      <span class="spacer"></span>
      <span class="conn mono" :class="{ on: online }">{{ online ? t('predict.connected') : t('predict.offline') }}</span>
      <button class="btn" @click="askServer = true">{{ t('predict.server') }}</button>
    </div>
    <p class="hint">{{ t('predict.intro') }}</p>

    <section class="card form">
      <h3>{{ t('predict.target') }}</h3>
      <div class="row">
        <label>{{ t('predict.hours') }}<input type="number" min="0" v-model.number="hours" /></label>
        <label>{{ t('predict.minutes') }}<input type="number" min="0" max="59" v-model.number="minutes" /></label>
        <label>{{ t('predict.distance') }}<input type="number" min="1" step="0.1" v-model.number="distance" /></label>
        <label>{{ t('predict.climb') }}<input type="number" min="0" v-model.number="climb" /></label>
      </div>
      <div class="row types">
        <span class="lbl">{{ t('predict.types') }}</span>
        <button class="chip" :class="{ on: !types.length }" @click="types = []">{{ t('predict.allTypes') }}</button>
        <button v-for="ty in store.availableTypes" :key="ty.name" class="chip" :class="{ on: types.includes(ty.name) }" @click="toggleType(ty.name)">{{ ty.name }}</button>
      </div>
      <h3>{{ t('predict.settings') }}</h3>
      <div class="row">
        <label>{{ t('predict.windowMonths') }}<input type="number" min="1" v-model.number="windowMonths" /></label>
        <label>{{ t('predict.halfLife') }}<input type="number" min="1" v-model.number="halfLife" /></label>
        <button class="btn primary" :disabled="busy" @click="run">{{ busy ? t('predict.running') : t('predict.run') }}</button>
      </div>
      <p v-if="error" class="err">{{ error }}</p>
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
        <table>
          <thead><tr><th>{{ t('predict.colName') }}</th><th class="n">h</th><th class="n">km</th><th class="n">D+</th><th class="n">{{ t('predict.similarity') }}</th><th class="n">{{ t('predict.age') }}</th><th class="n">{{ t('predict.weight') }}</th><th></th></tr></thead>
          <tbody>
            <tr v-for="r in result.contributors" :key="r.id">
              <td class="nm">{{ r.name }}<small class="mono">{{ r.date }}{{ r.forced ? ' ✱' : '' }}</small></td>
              <td class="n mono">{{ h1(r.hours) }}</td><td class="n mono">{{ h1(r.distanceKm) }}</td><td class="n mono">{{ r.elevationGain != null ? Math.round(r.elevationGain) : '–' }}</td>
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
.predict-page { flex: 1; min-width: 0; padding: 24px 32px 40px; max-width: 900px; overflow-y: auto; display: flex; flex-direction: column; gap: 14px; }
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
@media (max-width: 720px) { .predict-page { padding: 16px 12px 28px; } .stats { grid-template-columns: repeat(2, 1fr); } th:nth-child(n+5):nth-child(-n+6), td:nth-child(n+5):nth-child(-n+6) { display: none; } }
</style>
