<script setup>
// Nutrition / fluids / sodium plan returned by the predictor. The timeline mixes the aid stations (fixed) with the
// intakes (editable one at a time in a small dialog). Leg table, water and bag contents derive from the intakes.
import { computed, ref } from 'vue'
import { t } from '../i18n'
import { hm } from '../utils/predictGeo'
import { legsFor, totalsOf, packsFor, kmAtTime, timeAtKm } from '../utils/planCalc'

const props = defineProps({
  plan: { type: Object, required: true }, // as generated
  events: { type: Array, required: true }, // shown (original or edited)
  trace: { type: Object, required: true },
  edited: { type: Boolean, default: false },
  viewOriginal: { type: Boolean, default: false },
  aid: { type: Array, default: () => [] }, // the aid station rows (live, from the form)
  aidStale: { type: Boolean, default: false }, // stations changed since the prediction
})
const emit = defineEmits(['update:events', 'toggle-original', 'reset', 'aid-save', 'aid-remove', 'bag-items', 'predict'])
const kmf = (k) => (Math.round(k * 10) / 10).toString()
const place = (km, name) => (name ? `${name} (${kmf(km)})` : kmf(km))
const legs = computed(() => legsFor(props.plan, props.events))
const tot = computed(() => totalsOf(legs.value))
const packs = computed(() => packsFor(props.plan, props.events, legs.value))
const editable = computed(() => !props.viewOriginal)
const warn = (w) => {
  switch (w.code) {
    case 'water-short': return t('plan.wWaterShort', { a: kmf(w.fromKm), b: kmf(w.toKm), need: w.need, cap: w.capacity, short: w.shortMl })
    case 'drink-concentration': return t('plan.wDrink', { g: w.gPer500 })
    case 'carbs-very-high': return t('plan.wVeryHigh', { n: w.carbsH })
    case 'aid-near-finish': return t('plan.wNearFinish', { km: kmf(w.km), min: w.remainingMin })
    case 'carbs-gut': return t('plan.wGut', { n: w.carbsH })
    default: return w.code
  }
}
const clock = (s) => { const m = Math.round(s / 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` }
const parseClock = (txt) => { const m = String(txt).trim().match(/^(\d+)(?:[:h](\d{1,2}))?$/); return m ? (Number(m[1]) * 60 + Number(m[2] || 0)) * 60 : null }
const totalS = computed(() => props.trace.t[props.trace.t.length - 1])
const kindLabel = (k) => t('plan.k_' + k)

// ---- timeline: aid stations + intakes (+ caffeine), by time ----
const waterFrom = computed(() => Object.fromEntries((props.plan.water || []).map((w) => [w.fromKm, w])))
const stationRows = computed(() => props.aid.map((a, ai) => ({ a, ai })).filter((x) => Number(x.a.km) > 0).map(({ a, ai }) => {
  const km = Number(a.km), old = props.plan.stations.find((s) => Math.abs(s.km - km) < 0.05)
  return { type: 'aid', a, tS: old ? old.arriveS : timeAtKm(props.trace, km), km, s: { ...a, name: a.desc || a.name || '', minutes: Number(a.minutes) || 0 }, ai, w: waterFrom.value[km] }
}))
const rows = computed(() => {
  const out = [...stationRows.value]
  props.events.forEach((e, i) => out.push({ type: e.kind === 'note' ? 'note' : 'intake', tS: e.tS, km: e.km, e, i }))
  props.plan.caffeine.forEach((c) => out.push({ type: 'caf', tS: c.tS, km: c.km, c }))
  return out.sort((a, b) => a.tS - b.tS || (a.type === 'aid' ? -1 : 1))
})

// ---- one intake at a time in a dialog ----
const ed = ref(null) // { i (null = new), clock, km, kind, carbsG }
const sorted = (arr) => arr.slice().sort((a, b) => a.tS - b.tS)
function openEdit(i, note = false) {
  if (!editable.value) return
  if (i == null) {
    const lastS = props.events.length ? props.events[props.events.length - 1].tS : 0
    const s = Math.min(totalS.value, lastS + 20 * 60)
    ed.value = { i: null, clock: clock(s), km: kmf(kmAtTime(props.trace, s)), kind: note ? 'note' : 'gel', carbsG: note ? 0 : props.plan.items.gelCarbsG, text: '' }
  } else { const e = props.events[i]; ed.value = { i, clock: clock(e.tS), km: kmf(e.km), kind: e.kind, carbsG: e.carbsG, text: e.text || '' } }
}
function edClock() { const s = parseClock(ed.value.clock); if (s != null && s <= totalS.value) ed.value.km = kmf(kmAtTime(props.trace, s)) }
function edKm() { const km = Number(ed.value.km); if (km >= 0 && km * 1000 <= props.trace.step * (props.trace.t.length - 1)) ed.value.clock = clock(timeAtKm(props.trace, km)) }
function edKind() { if (ed.value.kind === 'note') { ed.value.carbsG = 0; return } ed.value.carbsG = ed.value.kind === 'gel' ? props.plan.items.gelCarbsG : props.plan.items.foodCarbsG }
function saveEd() {
  const x = ed.value, s = parseClock(x.clock)
  if (s == null || s > totalS.value || !(Number(x.carbsG) >= 0)) return
  const ev = { tS: s, km: kmAtTime(props.trace, s), kind: x.kind, carbsG: x.kind === 'note' ? 0 : Number(x.carbsG), items: 1, ...(x.kind === 'note' ? { text: x.text } : {}) }
  const arr = x.i == null ? [...props.events, ev] : props.events.map((e, j) => (j === x.i ? { ...e, ...ev } : e))
  emit('update:events', sorted(arr)); ed.value = null
}
function delEd() { emit('update:events', props.events.filter((_, j) => j !== ed.value.i)); ed.value = null }

// ---- aid station dialog (edits the form's aid list; the plan needs a new prediction to reflect it) ----
const ad = ref(null) // { ai (null = new), km, minutes, desc, water, food, bag, bagItems[], item }
function openAid(ai) {
  if (!editable.value) return
  const a = ai == null ? { km: Math.round(kmAtTime(props.trace, totalS.value / 2) * 10) / 10, minutes: 3, desc: '', water: true, food: false, bag: false, bagItems: [] } : props.aid[ai]
  ad.value = { ai, km: a.km, minutes: a.minutes, desc: a.desc || a.name || '', water: a.water !== false, food: !!a.food, bag: !!a.bag, bagItems: [...(a.bagItems || [])], item: '' }
}
function adAddItem() { const v = ad.value.item.trim(); if (v) { ad.value.bagItems.push(v); ad.value.item = '' } }
function saveAid() {
  const x = ad.value
  if (!(Number(x.km) > 0)) return
  adAddItem()
  emit('aid-save', { ai: x.ai, row: { km: Number(x.km), minutes: Number(x.minutes) || 0, desc: x.desc, water: x.water, food: x.food, bag: x.bag, bagItems: x.bag ? x.bagItems : [] } })
  ad.value = null
}
function delAid() { emit('aid-remove', ad.value.ai); ad.value = null }

// ---- drop bags ----
const bags = computed(() => stationRows.value.filter((r) => r.a.bag).map((r) => ({ ai: r.ai, atKm: Number(r.a.km), name: r.a.desc || '', items: r.a.bagItems || [], pack: packs.value.find((p) => Math.abs(p.atKm - Number(r.a.km)) < 0.05), toKm: (packs.value.find((p) => Math.abs(p.atKm - Number(r.a.km)) < 0.05) || {}).toKm })))
const newItem = ref({})
function addItem(b) { const v = (newItem.value[b.ai] || '').trim(); if (!v) return; emit('bag-items', { i: b.ai, items: [...b.items, v] }); newItem.value[b.ai] = '' }
function delItem(b, k) { emit('bag-items', { i: b.ai, items: b.items.filter((_, j) => j !== k) }) }
const suggest = (p) => [p.gels && t('plan.sGels', { n: p.gels }), p.food && t('plan.sFood', { n: p.food }), p.drinkCarbsG && t('plan.sDrink', { g: p.drinkCarbsG, ml: p.fluidMl })].filter(Boolean).join(' · ')
</script>

<template>
  <div class="plan">
    <div class="bar">
      <span class="hint">{{ t('plan.type') }}: <b>{{ t('plan.type_' + plan.raceType) }}</b> · {{ t('plan.every', { n: plan.rates.intervalMin }) }} · {{ plan.solids ? t('plan.withSolids') : t('plan.gelsOnly') }}</span>
      <span class="sp"></span>
      <span v-if="edited" class="badge">{{ t('plan.edited') }}</span>
      <button v-if="edited" class="btn sm" @click="emit('toggle-original')">{{ viewOriginal ? t('plan.viewEdited') : t('plan.viewOriginal') }}</button>
      <button v-if="edited && !viewOriginal" class="btn sm" @click="emit('reset')">{{ t('plan.reset') }}</button>
    </div>
    <p v-if="viewOriginal" class="hint orig">{{ t('plan.originalNote') }}</p>
    <section class="tiles">
      <div class="tile"><b class="mono">{{ plan.rates.carbsPerHour }}</b><span>{{ t('plan.carbsH') }}</span></div>
      <div class="tile"><b class="mono">{{ plan.rates.fluidPerHour }}</b><span>{{ t('plan.fluidH') }}</span></div>
      <div class="tile"><b class="mono">{{ plan.rates.sodiumPerHour }}</b><span>{{ t('plan.sodiumH') }}</span></div>
      <div class="tile" :title="t('plan.energyHint')"><b class="mono">{{ plan.energy.kcal }}</b><span>{{ t('plan.kcal', { pct: Math.round((tot.carbsG * 4 / Math.max(1, plan.energy.kcal)) * 100) }) }}</span></div>
    </section>

    <ul v-if="plan.warnings.length" class="warns"><li v-for="(w, i) in plan.warnings" :key="i">{{ warn(w) }}</li></ul>

    <p v-if="aidStale" class="stale">{{ t('plan.stale') }} <button class="btn sm" @click="emit('predict')">{{ t('predict.predict') }}</button></p>
    <div class="hd"><h4>{{ t('plan.timeline') }}</h4>
      <span v-if="editable" class="adds"><button class="btn sm" @click="openEdit(null)">+ {{ t('plan.addIntake') }}</button><button class="btn sm" @click="openAid(null)">+ {{ t('plan.addAid') }}</button><button class="btn sm" @click="openEdit(null, true)">+ {{ t('plan.addNote') }}</button></span></div>
    <ol class="tl">
      <li v-for="(r, k) in rows" :key="k" :class="r.type">
        <span class="mono tm">{{ hm(r.tS) }}</span><span class="mono km">km {{ kmf(r.km) }}</span>
        <template v-if="r.type === 'aid'">
          <span class="what"><b>{{ r.s.name || t('plan.aidStation') }}</b>
            <small>{{ r.s.minutes ? t('plan.stopMin', { n: r.s.minutes }) : t('plan.noStop') }}<template v-if="r.s.water"> · 💧 {{ r.w ? t('plan.carry', { ml: r.w.carryMl }) : t('predict.aidWater') }}</template><template v-if="r.s.bag"> · {{ t('predict.aidBag') }}<template v-if="(r.s.bagItems || []).length"> ({{ r.s.bagItems.length }})</template></template><template v-else-if="r.s.food"> · {{ t('predict.aidFood') }}</template></small></span>
          <span></span>
          <button v-if="editable" class="x" :title="t('common.edit')" @click="openAid(r.ai)">✎</button><span v-else></span>
        </template>
        <template v-else-if="r.type === 'intake'">
          <span class="what">{{ kindLabel(r.e.kind) }}</span><span class="mono g">{{ r.e.carbsG }} g</span>
          <button v-if="editable" class="x" :title="t('common.edit')" @click="openEdit(r.i)">✎</button><span v-else></span>
        </template>
        <template v-else-if="r.type === 'note'">
          <span class="what">{{ r.e.text || t('plan.addNote') }}</span><span></span>
          <button v-if="editable" class="x" :title="t('common.edit')" @click="openEdit(r.i)">✎</button><span v-else></span>
        </template>
        <template v-else><span class="what">{{ t('plan.caffeine') }}</span><span class="mono g">{{ r.c.mg }} mg</span><span></span></template>
      </li>
      <li v-if="!rows.length" class="muted">{{ t('plan.noEvents') }}</li>
    </ol>

    <h4>{{ t('plan.water') }}</h4>
    <p class="hint">{{ t('plan.waterHint') }}</p>
    <div class="scroll">
      <table>
        <thead><tr><th>{{ t('plan.leg') }}</th><th class="n">{{ t('plan.needMl') }}</th><th class="n">{{ t('plan.carryMl') }}</th></tr></thead>
        <tbody>
          <tr v-for="(w, i) in plan.water || []" :key="i" :class="{ bad: w.shortMl > 0 }">
            <td class="nm">{{ place(w.fromKm, w.from) }} → {{ place(w.toKm, w.to) }}</td>
            <td class="n mono">{{ w.needMl }}</td><td class="n mono"><b>{{ w.carryMl }}</b><small v-if="w.shortMl > 0"> (−{{ w.shortMl }})</small></td>
          </tr>
        </tbody>
      </table>
    </div>

    <h4>{{ t('plan.legs') }}</h4>
    <div class="scroll">
      <table>
        <thead><tr><th>{{ t('plan.leg') }}</th><th class="n">{{ t('plan.start') }}</th><th class="n">{{ t('plan.dur') }}</th><th class="n">{{ t('plan.gels') }}</th><th class="n">{{ t('plan.food') }}</th><th class="n">{{ t('plan.atAid') }}</th><th class="n">{{ t('plan.drink') }}</th><th class="n">ml</th><th class="n">Na mg</th><th class="n">{{ t('plan.carbs') }}</th></tr></thead>
        <tbody>
          <tr v-for="(l, i) in legs" :key="i">
            <td class="nm">{{ place(l.fromKm, l.from) }} → {{ place(l.toKm, l.to) }}</td>
            <td class="n mono">{{ hm(l.startS) }}</td><td class="n mono">{{ hm(l.durationS) }}</td>
            <td class="n mono">{{ l.gels || '' }}</td><td class="n mono">{{ l.foodPortions || '' }}</td><td class="n mono">{{ l.stationCarbsG ? l.stationCarbsG + ' g' : '' }}</td>
            <td class="n mono">{{ l.drinkCarbsG }} g</td><td class="n mono">{{ l.fluidMl }}</td><td class="n mono">{{ l.sodiumMg }}</td><td class="n mono"><b>{{ l.carbsG }} g</b></td>
          </tr>
        </tbody>
        <tfoot>
          <tr><td class="nm"><b>{{ t('plan.total') }}</b></td><td></td><td class="n mono"><b>{{ hm(tot.durationS) }}</b></td>
            <td class="n mono"><b>{{ tot.gels }}</b></td><td class="n mono"><b>{{ tot.foodPortions }}</b></td><td class="n mono"><b>{{ tot.stationCarbsG ? tot.stationCarbsG + ' g' : '' }}</b></td>
            <td class="n mono"><b>{{ tot.drinkCarbsG }} g</b></td><td class="n mono"><b>{{ tot.fluidMl }}</b></td><td class="n mono"><b>{{ tot.sodiumMg }}</b></td><td class="n mono"><b>{{ tot.carbsG }} g</b></td></tr>
        </tfoot>
      </table>
    </div>
    <p class="hint">{{ t('plan.drinkHint', { g: plan.rates.drinkCarbsPerHour, c: plan.rates.drinkGPer500ml }) }} {{ t('plan.items', { gel: plan.items.gelCarbsG, food: plan.items.foodCarbsG }) }}</p>

    <template v-if="bags.length">
      <h4>{{ t('plan.packs') }}</h4>
      <p class="hint">{{ t('plan.packsHint') }}</p>
      <div v-for="p in bags" :key="p.ai" class="bag">
        <b>{{ place(p.atKm, p.name) }}<template v-if="p.toKm"> → {{ kmf(p.toKm) }}</template></b>
        <p class="sug">{{ t('plan.suggested') }}: {{ p.pack ? suggest(p.pack) || '—' : '—' }}</p>
        <ul class="chips">
          <li v-for="(it, k) in p.items" :key="k">{{ it }}<button class="x" :title="t('common.remove')" @click="delItem(p, k)">✕</button></li>
        </ul>
        <form class="addit" @submit.prevent="addItem(p)"><input v-model="newItem[p.ai]" type="text" :placeholder="t('plan.addBagItem')" /><button class="btn sm">+</button></form>
      </div>
    </template>
    <p class="hint">{{ t('plan.disclaimer') }}</p>

    <div v-if="ad" class="modal" @click.self="ad = null">
      <form class="dialog" @submit.prevent="saveAid">
        <h3>{{ ad.ai == null ? t('plan.newAid') : t('plan.editAid') }}</h3>
        <div class="row">
          <label>km<input v-model.number="ad.km" type="number" min="0" step="0.1" class="mono" /></label>
          <label>{{ t('predict.aidMin') }}<input v-model.number="ad.minutes" type="number" min="0" step="0.5" class="mono" /></label>
        </div>
        <div class="row">
          <label class="ck"><input v-model="ad.water" type="checkbox" />{{ t('predict.aidWater') }}</label>
          <label class="ck"><input v-model="ad.food" type="checkbox" />{{ t('predict.aidFood') }}</label>
          <label class="ck"><input v-model="ad.bag" type="checkbox" />{{ t('predict.aidBag') }}</label>
        </div>
        <div class="row"><label class="wide">{{ t('predict.aidDesc') }}<input v-model="ad.desc" type="text" /></label></div>
        <div v-if="ad.bag" class="row col">
          <span class="lbl">{{ t('plan.bagContent') }}</span>
          <ul class="chips"><li v-for="(it, k) in ad.bagItems" :key="k">{{ it }}<button type="button" class="x" @click="ad.bagItems.splice(k, 1)">✕</button></li></ul>
          <div class="addit"><input v-model="ad.item" type="text" :placeholder="t('plan.addBagItem')" @keydown.enter.prevent="adAddItem" /><button type="button" class="btn sm" @click="adAddItem">+</button></div>
        </div>
        <p class="hint">{{ t('plan.aidNote') }}</p>
        <div class="row end">
          <button v-if="ad.ai != null" type="button" class="btn" @click="delAid">{{ t('common.remove') }}</button>
          <span class="sp"></span>
          <button type="button" class="btn" @click="ad = null">{{ t('common.cancel') }}</button>
          <button class="btn primary">{{ t('common.save') }}</button>
        </div>
      </form>
    </div>

    <div v-if="ed" class="modal" @click.self="ed = null">
      <form class="dialog" @submit.prevent="saveEd">
        <h3>{{ ed.kind === 'note' ? t('plan.noteTitle') : ed.i == null ? t('plan.newIntake') : t('plan.editIntake') }}</h3>
        <div class="row">
          <label>{{ t('plan.hourLbl') }}<input v-model="ed.clock" class="mono" @input="edClock" /></label>
          <label>km<input v-model="ed.km" type="number" min="0" step="0.1" class="mono" @input="edKm" /></label>
        </div>
        <div v-if="ed.kind !== 'note'" class="row">
          <label>{{ t('plan.kindLbl') }}<select v-model="ed.kind" @change="edKind"><option value="gel">{{ kindLabel('gel') }}</option><option value="food">{{ kindLabel('food') }}</option><option value="station">{{ kindLabel('station') }}</option></select></label>
          <label>{{ t('plan.carbs') }} (g)<input v-model.number="ed.carbsG" type="number" min="0" class="mono" /></label>
        </div>
        <div v-else class="row"><label class="wide">{{ t('plan.noteLbl') }}<input v-model="ed.text" type="text" :placeholder="t('plan.notePh')" /></label></div>
        <div class="row end">
          <button v-if="ed.i != null" type="button" class="btn" @click="delEd">{{ t('common.remove') }}</button>
          <span class="sp"></span>
          <button type="button" class="btn" @click="ed = null">{{ t('common.cancel') }}</button>
          <button class="btn primary">{{ t('common.save') }}</button>
        </div>
      </form>
    </div>
  </div>
</template>

<style scoped>
.plan { display: flex; flex-direction: column; gap: 10px; }
.hint { font-size: 12px; color: var(--text-muted); line-height: 1.5; margin: 0; }
h4 { margin: 6px 0 0; font-size: 13px; }
.tiles { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
.tile { background: var(--surface-alt); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 8px 10px; display: flex; flex-direction: column; gap: 2px; }
.tile b { font-size: 20px; } .tile span { font-size: 11px; color: var(--text-muted); }
.warns { margin: 0; padding: 8px 12px 8px 28px; background: var(--surface-alt); border: 1px solid var(--border); border-left: 3px solid #d97706; border-radius: var(--radius-md); font-size: 12.5px; line-height: 1.5; }
.scroll { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; font-size: 12px; }
th { text-align: left; font-weight: 600; color: var(--text-muted); font-size: 11px; padding: 4px 6px; white-space: nowrap; } td { padding: 5px 6px; border-top: 1px solid var(--border); white-space: nowrap; }
.n { text-align: right; } .nm { white-space: normal; min-width: 150px; }
.bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; } .sp { flex: 1; }
.badge { font-size: 11px; border: 1px solid var(--accent); color: var(--accent-strong); border-radius: 10px; padding: 1px 8px; }
.btn.sm { background: var(--surface-alt); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text); font: inherit; font-size: 12px; padding: 3px 9px; cursor: pointer; } .btn.add { align-self: flex-start; }
.orig { color: var(--accent-strong); }
tfoot td { border-top: 2px solid var(--border); }
.tl .km, .tl .g, .muted { color: var(--text-muted); } .tl .caf { color: var(--text-dim); }
@media (max-width: 720px) { .tiles { grid-template-columns: repeat(2, 1fr); } }
.modal { position: fixed; inset: 0; background: #0007; display: flex; align-items: center; justify-content: center; z-index: 3000; padding: 16px; }
.dialog { background: var(--panel-bg, var(--surface)); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 18px; width: 360px; max-width: 100%; box-shadow: var(--shadow); } .dialog h3 { margin: 0 0 6px; }

.hd { display: flex; align-items: center; justify-content: space-between; } .hd h4 { margin: 0; }
.tl { list-style: none; margin: 0; padding: 0; font-size: 13px; }
.tl li { display: grid; grid-template-columns: 52px 76px 1fr 56px 24px; gap: 8px; align-items: center; padding: 3px 0; border-top: 1px solid var(--border); }
.tl li.aid { background: var(--surface-alt); border-left: 3px solid #f59e0b; padding-left: 6px; border-radius: 3px; }
.tl .what small { display: block; color: var(--text-muted); font-size: 11px; font-weight: normal; }
.tl .tm { font-weight: 600; } .tl .g { text-align: right; }
tr.bad td { color: #b45309; }
.bag { border: 1px solid var(--border); border-radius: var(--radius-md); padding: 8px 10px; display: flex; flex-direction: column; gap: 6px; font-size: 12.5px; }
.sug { margin: 0; color: var(--text-dim); } .chips { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
.chips li { background: var(--surface-alt); border: 1px solid var(--border); border-radius: 12px; padding: 1px 4px 1px 10px; display: inline-flex; align-items: center; gap: 2px; }
.addit { display: flex; gap: 6px; } .addit input { flex: 1; min-width: 0; background: var(--surface-alt); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text); font: inherit; font-size: 12px; padding: 3px 7px; }
.row { display: flex; gap: 10px; flex-wrap: wrap; margin: 8px 0; } .row.end { justify-content: flex-end; align-items: center; } .row label { display: flex; flex-direction: column; gap: 2px; font-size: 12px; } .row label.ck { flex-direction: row; align-items: center; gap: 5px; } .row label.ck input { width: auto; } .row.col { flex-direction: column; gap: 6px; } .row label.wide, .row label.wide input { width: 100%; box-sizing: border-box; } .lbl { font-size: 12px; } .adds { display: flex; gap: 6px; flex-wrap: wrap; } .stale { margin: 0; padding: 6px 10px; border: 1px solid #d97706; border-radius: var(--radius-md); font-size: 12.5px; display: flex; gap: 10px; align-items: center; } .tl li.note .what { font-style: italic; }
.dialog input, .dialog select { background: var(--surface-alt); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text); font: inherit; padding: 4px 7px; width: 110px; }
.btn { background: var(--surface-alt); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text); font: inherit; font-size: 13px; padding: 5px 12px; cursor: pointer; } .btn.primary { background: var(--accent); color: #fff; border-color: var(--accent); }
</style>
