<script setup>
// Nutrition / fluids / sodium plan returned by the predictor. The intake list can be edited;
// the leg table and the bag contents are derived from it. "Original" shows what the predictor generated.
import { computed } from 'vue'
import { t } from '../i18n'
import { hm } from '../utils/predictGeo'
import { legsFor, totalsOf, packsFor, kmAtTime, timeAtKm } from '../utils/planCalc'

const props = defineProps({
  plan: { type: Object, required: true }, // as generated
  events: { type: Array, required: true }, // shown (original or edited)
  trace: { type: Object, required: true },
  edited: { type: Boolean, default: false },
  viewOriginal: { type: Boolean, default: false },
  bagExtras: { type: Object, default: () => ({}) }, // km -> free text typed for that drop bag
})
const emit = defineEmits(['update:events', 'toggle-original', 'reset', 'bag-extra'])
const kmf = (k) => (Math.round(k * 10) / 10).toString()
const place = (km, name) => (name ? `${name} (${kmf(km)})` : kmf(km))
const legs = computed(() => legsFor(props.plan, props.events))
const tot = computed(() => totalsOf(legs.value))
const packs = computed(() => packsFor(props.plan, props.events, legs.value))
const editable = computed(() => !props.viewOriginal)
const warn = (w) => {
  switch (w.code) {
    case 'leg-fluid': return t('plan.wLegFluid', { a: kmf(w.fromKm), b: kmf(w.toKm), need: w.need, cap: w.capacity })
    case 'no-water': return t('plan.wNoWater', { km: kmf(w.km) })
    case 'no-aid-fluid': return t('plan.wNoAid', { need: w.need, cap: w.capacity })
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
const sorted = (arr) => arr.slice().sort((a, b) => a.tS - b.tS)
function update(i, patch) { const arr = props.events.map((e, j) => (j === i ? { ...e, ...patch } : e)); emit('update:events', sorted(arr)) }
function setTime(i, txt) { const s = parseClock(txt); if (s == null || s < 0 || s > totalS.value) return; update(i, { tS: s, km: kmAtTime(props.trace, s) }) }
function setKm(i, v) { const km = Number(v); if (!(km >= 0) || km * 1000 > props.trace.step * (props.trace.t.length - 1)) return; update(i, { km, tS: timeAtKm(props.trace, km) }) }
function setKind(i, kind) { const g = kind === 'gel' ? props.plan.items.gelCarbsG : props.plan.items.foodCarbsG; update(i, { kind, carbsG: g }) }
function setG(i, v) { const g = Number(v); if (g >= 0) update(i, { carbsG: g }) }
function remove(i) { emit('update:events', props.events.filter((_, j) => j !== i)) }
function add() {
  const lastS = props.events.length ? props.events[props.events.length - 1].tS : 0
  const s = Math.min(totalS.value, lastS + 20 * 60)
  emit('update:events', sorted([...props.events, { tS: s, km: kmAtTime(props.trace, s), kind: 'gel', carbsG: props.plan.items.gelCarbsG, items: 1 }]))
}
const kindLabel = (k) => t('plan.k_' + k)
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

    <h4>{{ t('plan.timeline') }}</h4>
    <ol class="tl">
      <li v-for="(e, i) in events" :key="i" :class="{ ro: !editable }">
        <template v-if="editable">
          <input class="tm mono" :value="clock(e.tS)" @change="setTime(i, $event.target.value)" :title="t('plan.timeHint')" />
          <span class="kmw"><input class="kmi mono" type="number" min="0" step="0.1" :value="kmf(e.km)" @change="setKm(i, $event.target.value)" :title="t('plan.kmHint')" /> km</span>
          <select :value="e.kind" @change="setKind(i, $event.target.value)"><option value="gel">{{ kindLabel('gel') }}</option><option value="food">{{ kindLabel('food') }}</option><option value="station">{{ kindLabel('station') }}</option></select>
          <span class="g"><input type="number" min="0" :value="e.carbsG" @change="setG(i, $event.target.value)" /> g</span>
          <button class="x" :title="t('common.remove')" @click="remove(i)">✕</button>
        </template>
        <template v-else>
          <span class="mono tmx">{{ clock(e.tS) }}</span><span class="mono km">km {{ kmf(e.km) }}</span><span>{{ kindLabel(e.kind) }}</span><span class="mono g">{{ e.carbsG }} g</span><span></span>
        </template>
      </li>
      <li v-for="(c, i) in plan.caffeine" :key="'c' + i" class="caf" :class="{ ro: true }"><span class="mono tmx">{{ clock(c.tS) }}</span><span class="mono km">km {{ kmf(c.km) }}</span><span>{{ t('plan.caffeine') }}</span><span class="mono g">{{ c.mg }} mg</span><span></span></li>
      <li v-if="!events.length" class="muted">{{ t('plan.noEvents') }}</li>
    </ol>
    <button v-if="editable" class="btn sm add" @click="add">+ {{ t('plan.addIntake') }}</button>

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

    <template v-if="packs.length">
      <h4>{{ t('plan.packs') }}</h4>
      <p class="hint">{{ t('plan.packsHint') }}</p>
      <div class="scroll">
        <table>
          <thead><tr><th>{{ t('plan.packFrom') }}</th><th class="n">{{ t('plan.gels') }}</th><th class="n">{{ t('plan.food') }}</th><th class="n">{{ t('plan.drink') }}</th><th class="n">ml</th><th class="n">Na mg</th><th>{{ t('plan.bagExtra') }}</th></tr></thead>
          <tbody>
            <tr v-for="(p, i) in packs" :key="i">
              <td class="nm">{{ p.atKm === 0 ? t('plan.fromStart') : place(p.atKm, p.name) }} → {{ kmf(p.toKm) }}</td>
              <td class="n mono">{{ p.gels || '' }}</td><td class="n mono">{{ p.food || '' }}</td><td class="n mono">{{ p.drinkCarbsG }} g</td><td class="n mono">{{ p.fluidMl }}</td><td class="n mono">{{ p.sodiumMg }}</td>
              <td class="ex"><input v-if="p.atKm > 0" type="text" :value="bagExtras[p.atKm] || ''" :placeholder="t('predict.bagExtraPh')" @change="emit('bag-extra', { km: p.atKm, text: $event.target.value })" /></td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
    <p class="hint">{{ t('plan.disclaimer') }}</p>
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
.tl { list-style: none; margin: 0; padding: 0; font-size: 13px; }
.tl li { display: flex; align-items: center; gap: 8px; padding: 2px 0; border-top: 1px solid var(--border); }
.tl li.ro span { min-width: 0; }
.tl { display: grid; grid-template-columns: repeat(auto-fill, minmax(330px, 1fr)); column-gap: 22px; }
.tl input, .tl select, .ex input { background: var(--surface-alt); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text); font: inherit; font-size: 12px; padding: 2px 5px; min-width: 0; box-sizing: border-box; }
.tl .tm { width: 54px; } .tl .kmi { width: 60px; } .kmw { font-size: 11.5px; color: var(--text-muted); white-space: nowrap; } .tl select { width: 104px; } .ex input { width: 100%; min-width: 120px; } .ex { width: 30%; }
.tl .g input { width: 48px; } .tl .g { display: flex; align-items: center; gap: 3px; } .tl li.ro .km, .tl li.ro .g { white-space: nowrap; }
.tl .tmx { font-weight: 600; } .x { background: none; border: none; color: var(--text-muted); cursor: pointer; } .x:hover { color: var(--danger); }
.bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; } .sp { flex: 1; }
.badge { font-size: 11px; border: 1px solid var(--accent); color: var(--accent-strong); border-radius: 10px; padding: 1px 8px; }
.btn.sm { background: var(--surface-alt); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text); font: inherit; font-size: 12px; padding: 3px 9px; cursor: pointer; } .btn.add { align-self: flex-start; }
.orig { color: var(--accent-strong); }
tfoot td { border-top: 2px solid var(--border); }
.tl .km, .tl .g, .muted { color: var(--text-muted); } .tl .caf { color: var(--text-dim); }
@media (max-width: 720px) { .tiles { grid-template-columns: repeat(2, 1fr); } }
</style>
