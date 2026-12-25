<script setup>
// Nutrition / fluids / sodium plan returned by the predictor, laid out leg by leg between aid stations.
import { t } from '../i18n'
import { hm } from '../utils/predictGeo'

defineProps({ plan: { type: Object, required: true } })
const kmf = (k) => (Math.round(k * 10) / 10).toString()
const place = (km, name) => (name ? `${name} (${kmf(km)})` : kmf(km))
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
const kindLabel = (k) => t('plan.k_' + k)
</script>

<template>
  <div class="plan">
    <p class="hint">{{ t('plan.type') }}: <b>{{ t('plan.type_' + plan.raceType) }}</b> · {{ t('plan.every', { n: plan.rates.intervalMin }) }} · {{ plan.solids ? t('plan.withSolids') : t('plan.gelsOnly') }}</p>
    <section class="tiles">
      <div class="tile"><b class="mono">{{ plan.rates.carbsPerHour }}</b><span>{{ t('plan.carbsH') }}</span></div>
      <div class="tile"><b class="mono">{{ plan.rates.fluidPerHour }}</b><span>{{ t('plan.fluidH') }}</span></div>
      <div class="tile"><b class="mono">{{ plan.rates.sodiumPerHour }}</b><span>{{ t('plan.sodiumH') }}</span></div>
      <div class="tile" :title="t('plan.energyHint')"><b class="mono">{{ plan.energy.kcal }}</b><span>{{ t('plan.kcal', { pct: Math.round(plan.energy.coverage * 100) }) }}</span></div>
    </section>

    <ul v-if="plan.warnings.length" class="warns"><li v-for="(w, i) in plan.warnings" :key="i">{{ warn(w) }}</li></ul>

    <h4>{{ t('plan.legs') }}</h4>
    <div class="scroll">
      <table>
        <thead><tr><th>{{ t('plan.leg') }}</th><th class="n">{{ t('plan.start') }}</th><th class="n">{{ t('plan.dur') }}</th><th class="n">{{ t('plan.gels') }}</th><th class="n">{{ t('plan.food') }}</th><th class="n">{{ t('plan.atAid') }}</th><th class="n">{{ t('plan.drink') }}</th><th class="n">ml</th><th class="n">Na mg</th><th class="n">{{ t('plan.carbs') }}</th></tr></thead>
        <tbody>
          <tr v-for="(l, i) in plan.legs" :key="i">
            <td class="nm">{{ place(l.fromKm, l.from) }} → {{ place(l.toKm, l.to) }}</td>
            <td class="n mono">{{ hm(l.startS) }}</td><td class="n mono">{{ hm(l.durationS) }}</td>
            <td class="n mono">{{ l.gels || '' }}</td><td class="n mono">{{ l.foodPortions || '' }}</td><td class="n mono">{{ l.stationCarbsG ? l.stationCarbsG + ' g' : '' }}</td>
            <td class="n mono">{{ l.drinkCarbsG }} g</td><td class="n mono">{{ l.fluidMl }}</td><td class="n mono">{{ l.sodiumMg }}</td><td class="n mono"><b>{{ l.carbsG }} g</b></td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="hint">{{ t('plan.drinkHint', { g: plan.rates.drinkCarbsPerHour, c: plan.rates.drinkGPer500ml }) }} {{ t('plan.items', { gel: plan.items.gelCarbsG, food: plan.items.foodCarbsG }) }}</p>

    <h4>{{ t('plan.timeline') }}</h4>
    <ol class="tl">
      <li v-for="(e, i) in plan.events" :key="i"><span class="mono tm">{{ hm(e.tS) }}</span><span class="mono km">km {{ kmf(e.km) }}</span><span>{{ kindLabel(e.kind) }}</span><span class="mono g">{{ e.carbsG }} g</span></li>
      <li v-for="(c, i) in plan.caffeine" :key="'c' + i" class="caf"><span class="mono tm">{{ hm(c.tS) }}</span><span class="mono km">km {{ kmf(c.km) }}</span><span>{{ t('plan.caffeine') }}</span><span class="mono g">{{ c.mg }} mg</span></li>
      <li v-if="!plan.events.length" class="muted">{{ t('plan.noEvents') }}</li>
    </ol>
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
.tl li { display: grid; grid-template-columns: 64px 76px 1fr auto; gap: 8px; padding: 4px 0; border-top: 1px solid var(--border); }
.tl .tm { font-weight: 600; } .tl .km, .tl .g, .muted { color: var(--text-muted); } .tl .caf { color: var(--text-dim); }
@media (max-width: 720px) { .tiles { grid-template-columns: repeat(2, 1fr); } }
</style>
