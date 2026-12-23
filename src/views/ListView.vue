<script setup>
// List tab (wide screens): every activity as a plain sortable table.
import { ref, computed, watch } from 'vue'
import { useActivitiesStore, colorForType } from '../stores/activities'
import EditActivityModal from '../components/EditActivityModal.vue'
import Icon from '../components/Icon.vue'
import { fmtAvgPace } from '../utils/sport'
import { checkActivity, familyOf, FAMILY_RE } from '../utils/suspicious'
import { listOnlySuspicious } from '../utils/viewPrefs'
import { useInfiniteList } from '../utils/infiniteList'
import { t, intlLocale } from '../i18n'

const store = useActivitiesStore()
const sortKey = ref('date')
const sortDir = ref(-1)
const editing = ref(null)
const tagNameById = computed(() => new Map(store.tagDefs.map((d) => [d.id, d.name])))
const tagNames = (a) => (a.tags || []).map((id) => tagNameById.value.get(id)).filter(Boolean)
const sourceLabel = (a) => (a.source === 'manual' ? t('common.manualGpx') : 'Strava')

function removeActivity(a) {
  if (window.confirm(t('act.confirmRemove', { name: a.name }))) store.removeActivity(a.id)
}
function sortBy(key) {
  if (key === 'tags') return
  if (sortKey.value === key) sortDir.value *= -1
  else { sortKey.value = key; sortDir.value = key === 'date' ? -1 : 1 }
}

// --- suspicious types ---
const check = computed(() => {
  const m = new Map()
  for (const a of store.activities) { const r = checkActivity(a).reasons; if (r.length) m.set(a.id, r) }
  return m
})
const suspiciousCount = computed(() => check.value.size)
const typeFilter = ref('')
const typeOptions = computed(() => store.availableTypes.filter((d) => d.count > 0))

// real type name for a family: the most used existing type of that family, else a default name
function typeForFamily(fam) {
  const hit = store.availableTypes.find((d) => FAMILY_RE[fam].test(d.name) && d.count > 0) || store.availableTypes.find((d) => FAMILY_RE[fam].test(d.name))
  return hit ? hit.name : t('fix.family.' + fam)
}
const suggestionOf = (a) => {
  const r = (check.value.get(a.id) || []).find((x) => x.suggest)
  return r ? typeForFamily(r.suggest) : null
}
const reasonText = (r) => t('fix.reason.' + r.code, r.params)
function applySuggestion(a) { const ty = suggestionOf(a); if (ty) store.updateActivities([a.id], { type: ty }) }

// --- selection + bulk edits ---
const selected = ref(new Set())
const selCount = computed(() => selected.value.size)
function toggleSel(id) { const n = new Set(selected.value); n.has(id) ? n.delete(id) : n.add(id); selected.value = n }
const bulkType = ref(''), bulkAdd = ref(''), bulkRemove = ref('')
function clearSel() { selected.value = new Set() }
function bulkApply(patch) { store.updateActivities([...selected.value], patch) }
function onBulkType() { if (bulkType.value) bulkApply({ type: bulkType.value }); bulkType.value = '' }
function onBulkAdd() { if (bulkAdd.value) bulkApply({ addTags: [bulkAdd.value] }); bulkAdd.value = '' }
function onBulkRemove() { if (bulkRemove.value) bulkApply({ removeTags: [bulkRemove.value] }); bulkRemove.value = '' }
function applySuggestionsToSelected() {
  const groups = new Map()
  for (const a of store.activities) {
    if (!selected.value.has(a.id)) continue
    const ty = suggestionOf(a)
    if (ty) groups.set(ty, [...(groups.get(ty) || []), a.id])
  }
  for (const [ty, ids] of groups) store.updateActivities(ids, { type: ty })
}

// --- inline edits ---
function setType(a, ev) { const v = ev.target.value; if (v && v !== a.type) store.updateActivities([a.id], { type: v }) }
function addTag(a, ev) { const v = ev.target.value; ev.target.value = ''; if (v) store.updateActivities([a.id], { addTags: [v] }) }
function dropTag(a, id) { store.updateActivities([a.id], { removeTags: [id] }) }
const tagsOf = (a) => (a.tags || []).map((id) => ({ id, name: tagNameById.value.get(id) })).filter((x) => x.name)
const freeTags = (a) => store.tagDefs.filter((d) => !(a.tags || []).includes(d.id))

const rows = computed(() => {
  const list = store.activities.filter((a) => (!listOnlySuspicious.value || check.value.has(a.id)) && (!typeFilter.value || a.type === typeFilter.value))
  const key = sortKey.value
  const dir = sortDir.value
  list.sort((a, b) => {
    let av = a[key], bv = b[key]
    if (av == null && bv == null) return 0
    if (av == null) return 1
    if (bv == null) return -1
    if (av instanceof Date) { av = av.getTime(); bv = bv.getTime() }
    if (typeof av === 'string') return av.localeCompare(bv, intlLocale()) * dir
    return (av - bv) * dir
  })
  return list
})
const { limit, sentinel, reset } = useInfiniteList(computed(() => rows.value.length), 80)
const visible = computed(() => rows.value.slice(0, limit.value))
watch([sortKey, sortDir, listOnlySuspicious, typeFilter], reset)
const allSelected = computed(() => rows.value.length > 0 && rows.value.every((a) => selected.value.has(a.id)))
function toggleAll() { selected.value = allSelected.value ? new Set() : new Set(rows.value.map((a) => a.id)) }

function fmtDuration(sec) {
  if (!sec) return '—'
  const h = Math.floor(sec / 3600)
  const m = Math.round((sec % 3600) / 60)
  return h > 0 ? `${h}h${String(m).padStart(2, '0')}` : `${m}min`
}
const columns = ['date', 'name', 'type', 'tags', 'source', 'distanceKm', 'elevationGain', 'movingTime', 'elapsedTime', 'avgSpeedKmh']
</script>

<template>
  <div class="list-page">
    <div class="toolbar">
      <h2>{{ t('nav.list') }}</h2>
      <span class="mono count">{{ rows.length }}</span>
      <span class="spacer"></span>
      <select v-model="typeFilter" class="ctl" :aria-label="t('fix.typeFilter')">
        <option value="">{{ t('fix.allTypes') }}</option>
        <option v-for="d in typeOptions" :key="d.name" :value="d.name">{{ d.name }} ({{ d.count }})</option>
      </select>
      <button class="strange-btn" :class="{ on: listOnlySuspicious }" :title="t('fix.strangeHint')" @click="listOnlySuspicious = !listOnlySuspicious">
        ⚠ {{ t('fix.onlyStrange') }} <b class="mono">{{ suspiciousCount }}</b>
      </button>
    </div>

    <div v-if="selCount" class="bulk">
      <b class="mono">{{ t('fix.selected', { n: selCount }) }}</b>
      <select v-model="bulkType" class="ctl" @change="onBulkType"><option value="">{{ t('fix.setType') }}</option><option v-for="d in store.availableTypes" :key="d.name" :value="d.name">{{ d.name }}</option></select>
      <select v-model="bulkAdd" class="ctl" @change="onBulkAdd"><option value="">{{ t('fix.addTag') }}</option><option v-for="d in store.tagDefs" :key="d.id" :value="d.id">{{ d.name }}</option></select>
      <select v-model="bulkRemove" class="ctl" @change="onBulkRemove"><option value="">{{ t('fix.removeTag') }}</option><option v-for="d in store.tagDefs" :key="d.id" :value="d.id">{{ d.name }}</option></select>
      <button class="ctl btn" @click="applySuggestionsToSelected">{{ t('fix.applySuggestions') }}</button>
      <button class="ctl btn" @click="clearSel">{{ t('fix.clear') }}</button>
    </div>

    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th class="sel-col"><input type="checkbox" :checked="allSelected" :aria-label="t('fix.selectAll')" @change="toggleAll" /></th>
            <th v-for="c in columns" :key="c" :class="[`col-${c}`, { active: sortKey === c, 'no-sort': c === 'tags' }]" @click="sortBy(c)">
              {{ t('act.col.' + c) }}<span v-if="sortKey === c" class="arrow">{{ sortDir === 1 ? '▲' : '▼' }}</span>
            </th>
            <th class="actions-head"></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="a in visible" :key="a.id" :class="{ strange: check.has(a.id), picked: selected.has(a.id) }">
            <td class="sel-col"><input type="checkbox" :checked="selected.has(a.id)" @change="toggleSel(a.id)" /></td>
            <td class="mono muted col-date">{{ a.dateLabel }}</td>
            <td class="name-cell" :title="a.description || a.name">
              <div class="nm">{{ a.name }}</div>
              <div v-for="r in check.get(a.id) || []" :key="r.code" class="why">
                ⚠ {{ reasonText(r) }}
                <button v-if="suggestionOf(a)" class="fix-btn" @click="applySuggestion(a)">{{ t('fix.makeIt', { type: suggestionOf(a) }) }}</button>
              </div>
            </td>
            <td>
              <select class="type-select" :style="{ '--c': colorForType(a.type) }" :value="a.type" :aria-label="t('act.col.type')" @change="setType(a, $event)">
                <option v-if="!store.availableTypes.some((d) => d.name === a.type)" :value="a.type">{{ a.type || '—' }}</option>
                <option v-for="d in store.availableTypes" :key="d.name" :value="d.name">{{ d.name }}</option>
              </select>
            </td>
            <td class="tags-cell">
              <span v-for="tg in tagsOf(a)" :key="tg.id" class="tag-pill">{{ tg.name }}<button class="tag-x" :title="t('fix.removeTag')" @click="dropTag(a, tg.id)">×</button></span>
              <select v-if="freeTags(a).length" class="tag-add" :aria-label="t('fix.addTag')" @change="addTag(a, $event)">
                <option value="">＋</option>
                <option v-for="d in freeTags(a)" :key="d.id" :value="d.id">{{ d.name }}</option>
              </select>
            </td>
            <td><span class="source-pill" :class="a.source">{{ sourceLabel(a) }}</span></td>
            <td class="mono num">{{ a.distanceKm != null ? a.distanceKm.toFixed(1) + ' km' : '—' }}</td>
            <td class="mono num">{{ a.elevationGain != null ? Math.round(a.elevationGain) + ' m' : '—' }}</td>
            <td class="mono num">{{ fmtDuration(a.movingTime) }}</td>
            <td class="mono num">{{ fmtDuration(a.elapsedTime) }}</td>
            <td class="mono num">{{ fmtAvgPace(a) }}</td>
            <td class="actions-cell">
              <button v-if="a.hasTrack" class="row-icon-btn" :title="t('act.showOnMap')" @click="store.focusOnMap(a.id)"><Icon name="map" :size="16" /></button>
              <button class="row-icon-btn" :title="t('act.editTitle')" @click="editing = a"><Icon name="edit" :size="16" /></button>
              <button class="row-icon-btn" :title="t('act.removeTitle')" @click="removeActivity(a)"><Icon name="trash" :size="16" /></button>
            </td>
          </tr>
        </tbody>
      </table>
      <p v-if="!rows.length" class="empty">{{ t('act.empty') }}</p>
    </div>
    <div ref="sentinel" class="sentinel"></div>

    <EditActivityModal v-if="editing" :activity="editing" @close="editing = null" />
  </div>
</template>

<style scoped>
.list-page { flex: 1; display: flex; flex-direction: column; min-width: 0; padding: 24px 32px 0; }
.toolbar { display: flex; align-items: baseline; gap: 12px; margin-bottom: 16px; }
.toolbar h2 { font-size: 22px; }
.count { color: var(--text-muted); font-size: 12.5px; }
.table-wrap { border: 1px solid var(--border); border-radius: var(--radius-md); margin-bottom: 24px; overflow-x: auto; background: var(--surface); }
table { width: 100%; border-collapse: collapse; font-size: 13px; }
thead th {
  position: sticky; top: 0; z-index: 1; background: var(--surface); text-align: left; padding: 10px 12px;
  font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted);
  border-bottom: 1px solid var(--border); white-space: nowrap; cursor: pointer; user-select: none;
}
thead th.no-sort { cursor: default; }
thead th.active { color: var(--accent-strong); }
.arrow { margin-left: 4px; font-size: 9px; }
tbody tr { border-bottom: 1px solid var(--surface-alt); }
tbody tr:hover { background: var(--surface-alt); }
td { padding: 7px 12px; color: var(--text-dim); vertical-align: middle; }
.muted { color: var(--text-muted); }
.col-date { white-space: nowrap; }
.name-cell { color: var(--text); font-weight: 500; max-width: 340px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.num { text-align: right; white-space: nowrap; }
thead th.col-distanceKm, thead th.col-elevationGain, thead th.col-movingTime, thead th.col-elapsedTime, thead th.col-avgSpeedKmh { text-align: right; }
.type-pill { display: inline-block; font-size: 11px; padding: 1px 9px; border-radius: 10px; color: var(--c); border: 1px solid var(--c); white-space: nowrap; }
.tag-pill { display: inline-block; font-size: 11px; background: var(--surface-alt); border-radius: 10px; padding: 1px 8px; margin-right: 4px; color: var(--text-dim); }
.source-pill { font-size: 11px; color: var(--text-muted); }
.source-pill.strava { color: #FC5200; }
.actions-head { width: 1%; }
.actions-cell { text-align: right; white-space: nowrap; }
.row-icon-btn { background: transparent; border: none; color: var(--text-dim); padding: 5px; border-radius: 4px; cursor: pointer; line-height: 0; }
.row-icon-btn:hover { background: var(--surface-alt); color: var(--accent-strong); }
.empty { padding: 32px; text-align: center; color: var(--text-muted); font-size: 13px; }
.spacer { flex: 1; }
.toolbar { align-items: center; flex-wrap: wrap; }
.ctl { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text); font: inherit; font-size: 12.5px; padding: 6px 8px; }
.ctl.btn { cursor: pointer; }
.strange-btn { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text-dim); font: inherit; font-size: 12.5px; padding: 6px 10px; cursor: pointer; }
.strange-btn.on { background: #d97706; border-color: #d97706; color: #fff; }
.bulk { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: -4px 0 12px; padding: 8px 12px; background: var(--surface-alt); border: 1px solid var(--border); border-radius: var(--radius-md); font-size: 12.5px; }
.sel-col { width: 1%; padding-right: 0 !important; }
tr.strange { background: color-mix(in srgb, #d97706 8%, transparent); }
tr.picked { background: color-mix(in srgb, var(--accent) 12%, transparent); }
.name-cell { white-space: normal; max-width: 420px; }
.name-cell .nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.why { font-size: 11.5px; color: #b45309; font-weight: 400; margin-top: 2px; }
.fix-btn { margin-left: 6px; background: transparent; border: 1px solid #d97706; color: #b45309; border-radius: 10px; font: inherit; font-size: 11px; padding: 0 8px; cursor: pointer; }
.fix-btn:hover { background: #d97706; color: #fff; }
.type-select { appearance: none; background: transparent; border: 1px solid var(--c); color: var(--c); border-radius: 10px; font: inherit; font-size: 11px; padding: 1px 8px; cursor: pointer; max-width: 150px; }
.tags-cell { white-space: normal; min-width: 150px; }
.tag-x { background: none; border: none; color: var(--text-muted); cursor: pointer; padding: 0 0 0 4px; font-size: 12px; line-height: 1; }
.tag-x:hover { color: var(--danger); }
.tag-add { appearance: none; background: transparent; border: 1px dashed var(--border-strong, var(--border)); color: var(--text-muted); border-radius: 10px; font: inherit; font-size: 11px; width: 34px; padding: 0 4px; cursor: pointer; }
</style>
