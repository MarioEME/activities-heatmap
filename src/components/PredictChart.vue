<script setup>
// Elevation profile with the predicted pace, aid stations marked. Hover reports the distance so the map can follow.
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { t } from '../i18n'
import { at, paceSeries, paceStr, hm } from '../utils/predictGeo'

const props = defineProps({
  route: { type: Object, required: true }, trace: { type: Object, default: null },
  stations: { type: Array, default: () => [] }, hover: { type: Number, default: null },
})
const emit = defineEmits(['hover'])
const W = ref(900)
const H = 220, L = 46, R = 46, TOP = 10, B = 24
const root = ref(null)
let ro = null
onMounted(() => { ro = new ResizeObserver(() => { const w = root.value?.clientWidth; if (w > 100) W.value = w }); ro.observe(root.value) })
onBeforeUnmount(() => ro?.disconnect())
const total = computed(() => props.route.d[props.route.d.length - 1])
const x = (m) => L + (m / total.value) * (W.value - L - R)

const prof = computed(() => {
  const pts = [], n = Math.min(400, Math.max(40, Math.round(total.value / 100)))
  for (let i = 0; i <= n; i++) { const m = (total.value * i) / n; pts.push([m, at(props.route, m).ele]) }
  return pts
})
const eRange = computed(() => { const v = prof.value.map((p) => p[1]); const lo = Math.min(...v), hi = Math.max(...v); const pad = Math.max(10, (hi - lo) * 0.1); return [lo - pad, hi + pad] })
const ey = (e) => TOP + (1 - (e - eRange.value[0]) / (eRange.value[1] - eRange.value[0])) * (H - TOP - B)
const area = computed(() => `M${x(0)},${H - B} ` + prof.value.map(([m, e]) => `L${x(m).toFixed(1)},${ey(e).toFixed(1)}`).join(' ') + ` L${x(total.value)},${H - B} Z`)

const pace = computed(() => (props.trace ? paceSeries(props.trace, 8) : null))
const pRange = computed(() => {
  if (!pace.value) return [0, 1]
  const s = pace.value.slice().sort((a, b) => a - b)
  return [s[Math.floor(s.length * 0.02)] * 0.95, s[Math.floor(s.length * 0.98)] * 1.05]
})
const py = (p) => TOP + ((Math.min(pRange.value[1], Math.max(pRange.value[0], p)) - pRange.value[0]) / (pRange.value[1] - pRange.value[0])) * (H - TOP - B) // slower = lower
const paceLine = computed(() => (pace.value ? pace.value.map((p, i) => `${i ? 'L' : 'M'}${x(i * props.trace.step).toFixed(1)},${py(p).toFixed(1)}`).join(' ') : ''))
const kmTicks = computed(() => {
  const km = total.value / 1000, step = km > 120 ? 20 : km > 60 ? 10 : km > 25 ? 5 : km > 10 ? 2 : 1
  const out = []; for (let k = 0; k <= km; k += step) out.push(k); return out
})
const paceTicks = computed(() => (pace.value ? [0, 0.5, 1].map((f) => pRange.value[0] + (pRange.value[1] - pRange.value[0]) * f) : []))

const svg = ref(null)
const cur = ref(null) // metres
function move(ev) {
  const r = svg.value.getBoundingClientRect()
  const px = ((ev.clientX - r.left) / r.width) * W.value
  const m = Math.max(0, Math.min(total.value, ((px - L) / (W.value - L - R)) * total.value))
  cur.value = m; emit('hover', m)
}
function leave() { cur.value = null; emit('hover', null) }
const shown = computed(() => cur.value ?? props.hover)
const info = computed(() => {
  const m = shown.value
  if (m == null) return null
  const i = Math.min(props.trace ? props.trace.tm.length - 1 : 0, Math.round(m / (props.trace?.step || 100)))
  return { km: m / 1000, ele: at(props.route, m).ele, pace: pace.value ? pace.value[i] : null, clock: props.trace ? props.trace.t[i] : null }
})
</script>

<template>
  <div ref="root" class="pc">
    <div class="info mono">
      <template v-if="info">
        <span>km {{ info.km.toFixed(1) }}</span><span>{{ Math.round(info.ele) }} m</span>
        <span v-if="info.pace">{{ paceStr(info.pace) }} /km</span><span v-if="info.clock != null">{{ hm(info.clock) }}</span>
      </template>
      <span v-else class="muted">{{ t('predict.chartHint') }}</span>
    </div>
    <svg ref="svg" :viewBox="`0 0 ${W} ${H}`" @mousemove="move" @mouseleave="leave" @touchmove.prevent="move($event.touches[0])" @touchend="leave">
      <g class="grid"><line v-for="k in kmTicks" :key="k" :x1="x(k * 1000)" :x2="x(k * 1000)" :y1="TOP" :y2="H - B" /></g>
      <path :d="area" class="area" />
      <path v-if="paceLine" :d="paceLine" class="pace" />
      <g v-for="s in stations" :key="s.km"><line v-if="s.km * 1000 < total" class="aid" :x1="x(s.km * 1000)" :x2="x(s.km * 1000)" :y1="TOP" :y2="H - B" /></g>
      <g class="axis">
        <text v-for="k in kmTicks" :key="'k' + k" :x="x(k * 1000)" :y="H - 7" text-anchor="middle">{{ k }}</text>
        <text :x="L - 6" :y="ey(eRange[1]) + 10" text-anchor="end">{{ Math.round(eRange[1]) }}</text>
        <text :x="L - 6" :y="ey(eRange[0])" text-anchor="end">{{ Math.round(eRange[0]) }}</text>
        <text v-for="(p, i) in paceTicks" :key="'p' + i" :x="W - R + 6" :y="py(p) + (i === 0 ? 10 : i === 2 ? 0 : 4)" class="pt">{{ paceStr(p) }}</text>
      </g>
      <line v-if="shown != null" class="cursor" :x1="x(shown)" :x2="x(shown)" :y1="TOP" :y2="H - B" />
    </svg>
    <p class="legend"><i class="sw e"></i>{{ t('predict.elevation') }} <template v-if="trace"><i class="sw p"></i>{{ t('predict.paceLine') }}</template> <template v-if="stations.length"><i class="sw a"></i>{{ t('predict.aid') }}</template></p>
  </div>
</template>

<style scoped>
.pc { display: flex; flex-direction: column; gap: 4px; }
.info { display: flex; gap: 14px; font-size: 12.5px; min-height: 18px; color: var(--text); } .muted { color: var(--text-muted); }
svg { width: 100%; height: 220px; display: block; touch-action: none; }
.area { fill: var(--surface-alt); stroke: var(--text-muted); stroke-width: 1.2; vector-effect: non-scaling-stroke; }
.pace { fill: none; stroke: #1d6fe0; stroke-width: 2; vector-effect: non-scaling-stroke; stroke-linejoin: round; }
.grid line { stroke: var(--border); stroke-width: 1; vector-effect: non-scaling-stroke; }
.aid { stroke: #f59e0b; stroke-width: 2; stroke-dasharray: 4 3; vector-effect: non-scaling-stroke; }
.cursor { stroke: var(--text); stroke-width: 1; vector-effect: non-scaling-stroke; }
.axis text { font-size: 11px; fill: var(--text-muted); } .axis .pt { fill: #1d6fe0; }
.legend { margin: 0; font-size: 11.5px; color: var(--text-muted); display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.sw { display: inline-block; width: 12px; height: 4px; border-radius: 2px; } .sw.e { background: var(--text-muted); } .sw.p { background: #1d6fe0; } .sw.a { background: #f59e0b; }
</style>
