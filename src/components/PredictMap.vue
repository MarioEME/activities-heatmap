<script setup>
// Map of the route to predict. Before a prediction: the plain GPX line. After it: the "predicted activity",
// the line coloured by predicted pace, with start/finish and the aid stations marked.
import { ref, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import L from 'leaflet'
import { t } from '../i18n'
import { at, paceSeries, paceStr } from '../utils/predictGeo'

const props = defineProps({
  route: { type: Object, default: null }, // { d, e, ll }
  trace: { type: Object, default: null }, // prediction.trace
  stations: { type: Array, default: () => [] }, // [{ km, name, minutes }]
  hover: { type: Number, default: null }, // metres along the route (chart hover)
})
const el = ref(null)
let map = null, layer = null, hoverMk = null

function colorFor(ratio) {
  const x = Math.max(0, Math.min(1, (ratio - 0.85) / 0.6)) // 0 fast .. 1 slow
  return `hsl(${Math.round(135 - 135 * x)} 75% 42%)`
}
function draw() {
  if (!map) return
  layer?.remove(); layer = L.layerGroup().addTo(map)
  const r = props.route
  if (!r?.ll?.length) return
  const full = L.polyline(r.ll, { color: '#1d6fe0', weight: 4, opacity: props.trace ? 0 : 0.95 }).addTo(layer)
  if (props.trace) {
    const ps = paceSeries(props.trace, 5), n = ps.length - 1
    const sorted = ps.slice().sort((a, b) => a - b), med = sorted[Math.floor(sorted.length / 2)] || 1
    const seg = 4 // 400 m pieces
    for (let i = 0; i < n; i += seg) {
      const j = Math.min(n, i + seg)
      const pts = []
      for (let k = i; k <= j; k++) { const p = at(r, k * props.trace.step); pts.push([p.lat, p.lon]) }
      const avg = (props.trace.tm[j] - props.trace.tm[i]) / ((j - i) * props.trace.step) * 1000
      L.polyline(pts, { color: colorFor(avg / med), weight: 5, opacity: 0.95, lineCap: 'butt' }).bindTooltip(`${paceStr(avg)} /km`, { sticky: true }).addTo(layer)
    }
  }
  const dot = (p, c, label) => L.circleMarker([p.lat, p.lon], { radius: 7, color: '#fff', weight: 2.5, fillColor: c, fillOpacity: 1 }).bindTooltip(label).addTo(layer)
  const end = r.d[r.d.length - 1]
  dot(at(r, 0), '#16a34a', t('predict.start'))
  dot(at(r, end), '#111827', t('predict.finish'))
  for (const s of props.stations) {
    if (!(s.km > 0) || s.km * 1000 >= end) continue
    const p = at(r, s.km * 1000)
    L.marker([p.lat, p.lon], {
      icon: L.divIcon({ className: 'aid-pin', html: `<span>${Math.round(s.km * 10) / 10}</span>`, iconSize: [30, 30], iconAnchor: [15, 15] }),
    }).bindTooltip(`${s.name || t('predict.aid')} · km ${s.km}${s.minutes ? ` · ${s.minutes} min` : ''}`).addTo(layer)
  }
  map.fitBounds(full.getBounds().pad(0.1), { animate: false })
}
function drawHover() {
  if (!map) return
  if (props.hover == null || !props.route?.ll) { hoverMk?.remove(); hoverMk = null; return }
  const p = at(props.route, props.hover)
  if (!hoverMk) hoverMk = L.circleMarker([p.lat, p.lon], { radius: 7, color: '#fff', weight: 2.5, fillColor: '#1d6fe0', fillOpacity: 1, interactive: false }).addTo(map)
  else hoverMk.setLatLng([p.lat, p.lon])
}
onMounted(async () => {
  await nextTick()
  map = L.map(el.value, { zoomControl: true, attributionControl: true }).setView([40, -8], 5)
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap', className: 'tiles-osm' }).addTo(map)
  draw()
  new ResizeObserver(() => map?.invalidateSize()).observe(el.value)
})
onBeforeUnmount(() => { map?.remove(); map = null })
watch(() => [props.route, props.trace, props.stations], draw, { deep: true })
watch(() => props.hover, drawHover)
</script>

<template>
  <div class="pmap">
    <div ref="el" class="m"></div>
    <div v-if="!route?.ll" class="empty">{{ t('predict.mapEmpty') }}</div>
    <div v-if="trace" class="legend"><span>{{ t('predict.fast') }}</span><i></i><span>{{ t('predict.slow') }}</span></div>
  </div>
</template>

<style scoped>
.pmap { position: relative; height: 100%; min-height: 320px; background: var(--surface-alt); border-radius: var(--radius-md); overflow: hidden; border: 1px solid var(--border); }
.m { position: absolute; inset: 0; z-index: 0; }
.empty { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; text-align: center; padding: 20px; font-size: 13px; color: var(--text-muted); z-index: 500; pointer-events: none; }
.legend { position: absolute; left: 10px; bottom: 10px; z-index: 600; display: flex; align-items: center; gap: 6px; font-size: 11px; background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 2px 9px; color: var(--text-dim); }
.legend i { width: 70px; height: 7px; border-radius: 4px; background: linear-gradient(90deg, hsl(135 75% 42%), hsl(70 75% 42%), hsl(0 75% 42%)); }
:global(.aid-pin) { background: transparent; }
:global(.aid-pin span) { display: flex; align-items: center; justify-content: center; width: 30px; height: 30px; box-sizing: border-box; border-radius: 50%; background: #f59e0b; color: #1f1300; border: 2.5px solid #fff; font: 700 10.5px/1 system-ui, sans-serif; box-shadow: 0 1px 4px #0006; }
</style>
