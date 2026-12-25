<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useActivitiesStore } from './stores/activities'
import { useAuthStore } from './stores/auth'
import { t, locale } from './i18n'
import UploadScreen from './components/UploadScreen.vue'
import NavBar from './components/NavBar.vue'
import FilterPopup from './components/FilterPopup.vue'
import ConflictModal from './components/ConflictModal.vue'
import SourcePickerModal from './components/SourcePickerModal.vue'
import HeatmapView from './views/HeatmapView.vue'
import ActivitiesView from './views/ActivitiesView.vue'
import GearView from './views/GearView.vue'
import TrashView from './views/TrashView.vue'
import TagsView from './views/TagsView.vue'
import TypesView from './views/TypesView.vue'
import StatsView from './views/StatsView.vue'
import PredictView from './views/PredictView.vue'
import { scheduleEfforts } from './utils/effortsService'
import ListView from './views/ListView.vue'
import { isPhone } from './utils/isPhone'
import { confirmLeave, isDirty } from './utils/leaveGuard'

const store = useActivitiesStore()
const authStore = useAuthStore()
// Each tab has its own address (#/list, #/map...), so it can be bookmarked and
// the browser's back / forward buttons move between tabs. A hash is used because
// the app is a static site: no server rewrite is needed and the Dropbox sign-in
// redirect (which ignores the hash) keeps working.
const SLUGS = { activities: 'feed', list: 'list', heatmap: 'map', stats: 'stats', gear: 'gear', tags: 'tags', types: 'types', predict: 'predict', trash: 'trash' }
const tabFromHash = () => {
  const slug = window.location.hash.replace(/^#\/?/, '')
  return Object.keys(SLUGS).find((k) => SLUGS[k] === slug) || null
}
const tab = ref(tabFromHash() || 'activities')
const hashFor = (v) => `${window.location.pathname}${window.location.search}#/${SLUGS[v]}`
// the table list does not exist on phones: show the feed instead
watch([tab, isPhone], () => { if (tab.value === 'list' && isPhone.value) { tab.value = 'activities'; window.history.replaceState(null, '', hashFor('activities')) } }, { immediate: true })
function onPop() {
  const v = tabFromHash()
  if (v && v !== tab.value) {
    if (!confirmLeave()) { window.history.pushState(null, '', hashFor(tab.value)); return }
    tab.value = v
  }
}
// tab changes made from the nav bar go through the unsaved-work check
const tabModel = computed({ get: () => tab.value, set: (v) => { if (v !== tab.value && !confirmLeave()) return; tab.value = v } })
onMounted(() => {
  if (!tabFromHash()) window.history.replaceState(null, '', hashFor(tab.value))
  window.addEventListener('popstate', onPop)
  window.addEventListener('hashchange', onPop)
})
onBeforeUnmount(() => { window.removeEventListener('popstate', onPop); window.removeEventListener('hashchange', onPop) })
watch(tab, (v) => { if (tabFromHash() !== v) window.history.pushState(null, '', hashFor(v)) })

const showApp = computed(() => store.status === 'ready')
// authStore.init() owns ALL boot-time loading now — there is no local-only
// restore path any more (signed-out data never persists), so this is the
// only "please wait" state left.
const restoring = computed(() => authStore.status === 'checking')

onMounted(() => {
  authStore.init()
})

// Copying original files to Dropbox can take minutes; closing/reloading in
// the middle would leave some of them behind, so ask first.
function warnBeforeLeaving(e) {
  if (!store.uploadProgress && !isDirty()) return
  e.preventDefault()
  e.returnValue = ''
}
onMounted(() => window.addEventListener('beforeunload', warnBeforeLeaving))
onBeforeUnmount(() => window.removeEventListener('beforeunload', warnBeforeLeaving))

// default tags the person never renamed follow the language
watch(locale, () => { if (store.status === 'ready') store.localizeDefaultTags() })

// drawing the "área de passagem" rectangle needs the map visible, so jump to
// the Heatmap tab automatically if the user starts drawing from elsewhere
watch(() => store.drawingArea, (active) => {
  if (active) tab.value = 'heatmap'
})

// "Ver no mapa" in the activities list: go to the Heatmap tab
watch(() => store.focusRequest, (r) => { if (r) tab.value = 'heatmap' })
// any change to the set of activities (import, delete, restore) refreshes the aggregated heatmap
watch(() => store.activities, () => store.scheduleHeatmapRebuild(), { flush: 'post' })
// ...and the derived data: best efforts (stats) and equipment totals are kept up to date automatically
watch(() => [store.activities, store.status, authStore.status], () => scheduleEfforts(store, authStore), { flush: 'post' })
let gearTimer = null
watch(
  () => [store.gearMeta.dirty, store.gearMeta.recalculatedAt, store.gearDefs.length, store.status],
  () => {
    clearTimeout(gearTimer)
    if (store.status !== 'ready' || !store.gearDefs.length) return
    if (!store.gearMeta.dirty && store.gearMeta.recalculatedAt) return
    gearTimer = setTimeout(() => store.recalculateGear().catch(() => {}), 1500)
  },
  { flush: 'post' },
)

// Persist filter changes (debounced). This is a no-op while signed out —
// see activities.js persistFilters() — dragging a distance slider still
// shouldn't trigger a write on every pixel while signed in, so we wait for
// a short pause before saving.
let filterSaveTimer = null
watch(
  () => store.filters,
  () => {
    if (store.status !== 'ready') return
    clearTimeout(filterSaveTimer)
    filterSaveTimer = setTimeout(() => store.persistFilters(), 500)
  },
  { deep: true }
)
</script>

<template>
  <div class="shell">
    <template v-if="showApp">
      <NavBar v-model:tab="tabModel" />
      <main class="content">
        <HeatmapView v-show="tab === 'heatmap'" />
        <KeepAlive max="3">
          <ActivitiesView v-if="tab === 'activities'" />
          <ListView v-else-if="tab === 'list'" />
          <StatsView v-else-if="tab === 'stats'" />
        </KeepAlive>
        <GearView v-if="tab === 'gear'" />
        <TagsView v-if="tab === 'tags'" />
        <TypesView v-if="tab === 'types'" />
        <PredictView v-if="tab === 'predict'" />
        <TrashView v-if="tab === 'trash'" />
      </main>
      <FilterPopup v-if="store.filtersOpen" />
    </template>
    <div v-else-if="restoring" class="restoring-screen">
      <span class="dot" /> {{ t('app.connecting') }}
    </div>
    <UploadScreen v-else />
    <ConflictModal v-if="authStore.conflict" />
    <SourcePickerModal v-if="store.sourcePickerOpen" />
    <div v-if="store.inboxNotice" class="inbox-toast" role="status">
      <span>{{ store.inboxNotice }}</span>
      <button class="inbox-x" :aria-label="t('common.close')" @click="store.inboxNotice = ''">✕</button>
    </div>
  </div>
</template>

<style scoped>
.inbox-toast {
  position: fixed; left: 50%; bottom: 20px; transform: translateX(-50%);
  z-index: 2000; display: flex; align-items: center; gap: 10px;
  background: #2b2b2b; color: #fff; padding: 9px 14px; border-radius: 8px;
  font-size: 13px; box-shadow: 0 4px 16px rgba(0,0,0,.25); max-width: calc(100vw - 32px);
}
.inbox-x { background: transparent; border: none; color: inherit; cursor: pointer; padding: 0 2px; }

.shell {
  overflow-x: clip;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  background: var(--bg);
}
.content {
  flex: 1;
  min-height: 0;
  display: flex;
}
.restoring-screen {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--text-muted);
  font-size: 13.5px;
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--accent);
  animation: pulse 1s ease-in-out infinite;
}
@keyframes pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.4; transform: scale(0.7); }
}
</style>
