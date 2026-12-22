<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { trackKeyboard } from './ui/keyboard.ts'
import { api } from './api/client.ts'
import { mediaError } from './ui/media.ts'
import { createMemoryPublisher } from './ui/memoryPublisher.ts'
import type { IconName } from './ui/icons.ts'
import { backNavLabel, createNavState, homeTab, moduleFromHash, popNav, pushNav, replaceRootNav, tabHash, type RootTab } from './ui/navigationStack.ts'
import PageBar from './components/PageBar.vue'
import { pageCount } from './ui/navigation.ts'
import type { DetailTarget } from './equipment/detail.ts'
import type { LibraryKind, LibraryScope } from './equipment/library.ts'
import type { TrailScope } from '../shared/trails.ts'
import { listPageSize } from '../shared/pagination.ts'
import AppIcon from './components/AppIcon.vue'
import IosTabBar, { type MapTrayAction, type TrayActionItem } from './components/IosTabBar.vue'
import GlobalMenuSheet from './components/GlobalMenuSheet.vue'

const demo=import.meta.env.MODE==='demo'
const OutingsView=defineAsyncComponent(()=>import('./preview/OutingsView.vue'))
const createTrip=ref(0),importRoute=ref(demo&&location.hash==='#import'?1:0),tripRoute=ref('')
function startTrip(route=''){
  tripRoute.value=route
  createTrip.value++
  if(route)pushModule('outings')
  else selectTab('outings')
}
const equipSubTab = ref<LibraryKind>('equipment')

function parseHash(): RootTab {
  const h = moduleFromHash(location.hash)
  if (h === 'rigs') { equipSubTab.value = 'rig'; return 'equipment' }
  if (h === 'equipment') { equipSubTab.value = 'equipment'; return 'equipment' }
  return h
}

const nav = ref(createNavState(parseHash()))
const activeTab = computed<RootTab>(() => {
  const c = nav.value.current
  if (c === 'rigs') return 'equipment'
  return c as RootTab
})
const backLabel = computed(() => backNavLabel(nav.value))
const menuOpen = ref(false)
const mapTray = reactive({ open: false, satellite: false, locating: false })
const moduleTrayOpen = ref(false)
const pendingMarker = ref<{ markerId: string; groupId: string; page: number } | null>(null)
const mapView = ref<{ allGroups?: () => void; reload?: () => void; openSearch?: () => void; setTray?: (open: boolean) => void; toggleTray?: () => void; runTrayAction?: (action: MapTrayAction) => void; loading?: boolean }>()
const recordsView = ref<InstanceType<typeof MemoriesView>>()
const pendingCreate = ref<'equipment' | 'rig' | null>(null)
const trailsView = ref<InstanceType<typeof TrailsView>>()
const libraryPaging = ref({page: 1, total: 0})
const paging = libraryPaging
type Source = { routePoint?:import('./map/routeMap.ts').RoutePoint; postId?:string; memories?: {id:string; name:string}; library?: LibraryScope & {kind: LibraryKind}; trails?: TrailScope; equipment?: DetailTarget; key?:number }
let visit = 0
const sources = ref<Source[]>([])
const source = computed(() => sources.value[nav.value.stack.length])
function openTrails(target: TrailScope) {
  pushModule('trails', {trails:target})
}
function cancelCreate() {
  selectTab('records')
  void nextTick(() => recordsView.value?.create())
}
const equipmentView = ref<InstanceType<typeof EquipmentView>>()
const screenRef = ref<HTMLElement>()
const keyboardOpen = ref(false)
const hiddenByTab = reactive<Record<RootTab, boolean>>({ outings:false, map: false, records: false, trails: false, equipment: false })
const tabBarHidden = computed(() => menuOpen.value || keyboardOpen.value || hiddenByTab[activeTab.value])

const SCROLL_SELECTOR = '.ui-scroll, .dh-scroll, .overlay-list'
function captureScrolls(): number[] {
  if (!screenRef.value) return []
  return Array.from(screenRef.value.querySelectorAll<HTMLElement>(SCROLL_SELECTOR)).map(el => el.scrollTop)
}
function restoreScrolls(saved: number[] | null) {
  if (!saved || !saved.length) return
  const apply = () => {
    if (!screenRef.value) return
    const els = Array.from(screenRef.value.querySelectorAll<HTMLElement>(SCROLL_SELECTOR))
    els.forEach((el, i) => { if (saved[i] !== undefined) el.scrollTop = saved[i] })
  }
  void nextTick(() => {
    apply()
    requestAnimationFrame(apply)
  })
}
function syncUrl(next: RootTab, push: boolean) {
  const url = new URL(location.href)
  url.hash = tabHash(next)
  const state = { agyModule: next, agyDepth: nav.value.stack.length }
  if (push) history.pushState(state, '', url)
  else history.replaceState(state, '', url)
}
function selectTab(next: RootTab) {
  pendingCreate.value = null
  moduleTrayOpen.value = false
  if (next !== 'map' && mapTray.open) {
    mapTray.open = false
    mapView.value?.setTray?.(false)
  }
  sources.value = []
  nav.value = replaceRootNav(next)
  syncUrl(next, false)
}
function pushModule(next: RootTab, context: Source = {}) {
  if (next === activeTab.value) {
    if(!context.trails&&!context.equipment&&!context.postId)return
    sources.value[nav.value.stack.length] = {...context,key:++visit}
    return
  }
  moduleTrayOpen.value = false
  const scrolls = captureScrolls()
  sources.value.splice(nav.value.stack.length + 1)
  sources.value[nav.value.stack.length + 1] = {...context,key:++visit}
  nav.value = pushNav(nav.value, next, scrolls)
  syncUrl(next, true)
}
function goBack() {
  if (!nav.value.stack.length) { selectTab(activeTab.value);return }
  nav.value = popNav(nav.value)
  syncUrl(activeTab.value, false)
  restoreScrolls(nav.value.restoredScrolls)
}
function onPopState() {
  if (nav.value.stack.length) {
    nav.value = popNav(nav.value)
    restoreScrolls(nav.value.restoredScrolls)
    return
  }
  sources.value = []
  nav.value = replaceRootNav(parseHash())
}

// Native iOS left-edge swipe back gesture
let edgeSwipe: { x: number; y: number; time: number } | null = null
function onEdgeTouchStart(e: TouchEvent) {
  if (!nav.value.stack.length || e.touches.length !== 1) return
  if (screenRef.value?.querySelector('.ui-panel, .gear-detail, .catch-detail, .creation-screen, .memory-options, .ios-sheet-backdrop, .confirm-overlay, [aria-modal="true"]')) return
  const t = e.touches[0]
  if (t.clientX <= 24) edgeSwipe = { x: t.clientX, y: t.clientY, time: performance.now() }
}
function onEdgeTouchEnd(e: TouchEvent) {
  if (!edgeSwipe || e.changedTouches.length !== 1) { edgeSwipe = null; return }
  const t = e.changedTouches[0]
  const dx = t.clientX - edgeSwipe.x, dy = Math.abs(t.clientY - edgeSwipe.y), dt = performance.now() - edgeSwipe.time
  edgeSwipe = null
  if (dx > 68 && dy < 60 && dt < 500) goBack()
}
function openMarkerOnMap(target: { markerId: string; groupId: string; page: number }) {
  moduleTrayOpen.value = false
  pendingMarker.value = target
  pushModule('map')
}
function openEquipmentTarget(target: DetailTarget) {
  moduleTrayOpen.value = false
  pushModule('equipment', {equipment:target})
}

function createOther(type: 'equipment' | 'rig' | 'route' | 'outing') {
  if(type==='outing')return startTrip()
  if(type==='route'){importRoute.value++;selectTab('trails');return}
  selectTab('equipment')
  pendingCreate.value = type
}

// The module may be loading on first use or already cached by KeepAlive.
watch([pendingCreate, equipmentView], () => {
  const type = pendingCreate.value
  if (!type || !equipmentView.value) return
  equipmentView.value.setSubTab?.(type === 'rig' ? 'rig' : 'equipment')
  equipmentView.value.onFabAction?.()
  pendingCreate.value = null
}, { flush: 'post' })

const fabSpec = computed<{ icon: IconName; label: string; primary?: boolean }>(() => {
  if (activeTab.value === 'outings') return {icon:'plus',label:'发起出行',primary:true}
  if (activeTab.value === 'map') return { icon: 'search', label: '搜索位置或标点', primary: false }
  if (activeTab.value === 'records') return { icon: 'search', label: '搜索回忆', primary: false }
  if (activeTab.value === 'trails') return {icon:'search', label:'搜索路线'}
  return { icon: 'search', label: equipSubTab.value === 'rig' ? '搜索装备清单' : '搜索装备', primary: false }
})

const showPages = computed(() => activeTab.value === 'equipment' && pageCount(paging.value.total, listPageSize) > 1)
watch(showPages, visible => { if (!visible && activeTab.value === 'equipment') moduleTrayOpen.value = false })
function setListPage(page:number) { equipmentView.value?.setPage(page) }

const currentTrayOpen = computed(() => activeTab.value === 'map' ? mapTray.open : moduleTrayOpen.value)
const currentTrayItems = computed<TrayActionItem[]>(() => {
  const canCreate = authenticated.value
  if (activeTab.value === 'map') {
    const out: TrayActionItem[] = []
    if (canCreate) {
      out.push({ id: 'mark', label: '标记当前位置', icon: 'pin', primary: true, disabled: mapTray.locating })
      out.push({ id: 'photo', label: '照片定位', icon: 'album', disabled: mapTray.locating })
    }
    out.push({ id: 'layers', label: mapTray.satellite ? '切回标准地图' : '切换卫星图层', icon: 'layers', pressed: mapTray.satellite })
    out.push({ id: 'locate', label: '定位', icon: 'loc', disabled: mapTray.locating })
    return out
  }
  if (activeTab.value === 'records') {
    const out: TrayActionItem[] = []
    if (canCreate && !source.value?.memories) out.push({ id: 'create', label: '新建', icon: 'plus', primary: true })
    if (!source.value?.memories) out.push({ id: 'layout', label: '双列图版', icon: 'grid', pressed: recordsView.value?.board })
    out.push({ id: 'sort', label: '排序，当前' + (recordsView.value?.sortLabel ?? '最迟'), icon: 'sort' })
    return out
  }
  return []
})
const hasTray = computed(() => showPages.value || currentTrayItems.value.length > 0)

function onToggleTray() {
  if (activeTab.value === 'map') mapView.value?.toggleTray?.()
  else if (hasTray.value) moduleTrayOpen.value = !moduleTrayOpen.value
}
function onSetTray(open: boolean) {
  if (activeTab.value === 'map') mapView.value?.setTray?.(open)
  else moduleTrayOpen.value = open && hasTray.value
}
function onTrayAction(id: string) {
  if (activeTab.value === 'map') {
    mapView.value?.runTrayAction?.(id as MapTrayAction)
    return
  }
  if (activeTab.value === 'records') {
    if (id === 'create') recordsView.value?.create()
    if (id === 'layout') recordsView.value?.toggleLayout()
    if (id === 'sort') recordsView.value?.sort()
  }
}

// 地图首次加载时，搜索按钮会先于地图组件出现。
let pendingMapSearch = false
watch([activeTab, mapView], ([tab, view]) => {
  if (tab !== 'map') pendingMapSearch = false
  else if (pendingMapSearch && view?.openSearch) {
    pendingMapSearch = false
    view.openSearch()
  }
}, { flush: 'post' })

function onTabFab() {
  if(activeTab.value==='outings')return startTrip()
  if (activeTab.value !== 'records') moduleTrayOpen.value = false
  if (activeTab.value === 'map') {
    if (mapView.value?.openSearch) mapView.value.openSearch()
    else pendingMapSearch = true
  } else if (activeTab.value === 'trails') trailsView.value?.toggleSearch?.()
  else if (activeTab.value === 'equipment') equipmentView.value?.toggleSearch?.()
  else if (activeTab.value === 'records') recordsView.value?.toggleSearch()
}

const EquipmentView = defineAsyncComponent(() => import('./views/EquipmentView.vue'))
const MapView = defineAsyncComponent(() => import('./views/MapView.vue'))
const TrailsView = defineAsyncComponent(() => import('./views/TrailsView.vue'))
const MemoriesView = defineAsyncComponent(() => import('./views/MemoriesView.vue'))
const preview = import.meta.env.DEV && new URLSearchParams(location.search).get('preview') === 'components'
const ComponentPreview = defineAsyncComponent(() => import('./views/ComponentPreview.vue'))

const authenticated = ref(false), publicRead = ref(false), showLogin = ref(false), checking = ref(true), busy = ref(false), error = ref('')
const username = ref(''), password = ref('')
type AppearanceMode = 'system' | 'light' | 'dark'
const storedTheme = (()=>{try{return localStorage.getItem('greencamp-appearance')}catch{return null}})()
const temporaryDemo=ref(false)
function retryDemo(){
  const url=new URL(location.href)
  url.searchParams.set('temporary','1')
  url.searchParams.set('retry',String(Date.now()))
  location.replace(url.href)
}
const appearanceMode = ref<AppearanceMode>(storedTheme === 'light' || storedTheme === 'dark' ? storedTheme : 'system')
const appearance = ref<'light' | 'dark'>('light')
const colorScheme = window.matchMedia('(prefers-color-scheme: dark)')

function updateAppearance() {
  appearance.value = appearanceMode.value === 'system' ? (colorScheme.matches ? 'dark' : 'light') : appearanceMode.value
  document.documentElement.dataset.appearance = appearance.value
  document.documentElement.dataset.theme = appearance.value
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', appearance.value === 'dark' ? '#10190F' : '#F7F8F4')
}
let stopKeyboard: (() => void) | undefined
function preventPageZoom(e: Event) { e.preventDefault() }
function cycleAppearance() {
  appearanceMode.value = appearanceMode.value === 'system' ? 'light' : appearanceMode.value === 'light' ? 'dark' : 'system'
  try {
    if (appearanceMode.value === 'system') localStorage.removeItem('greencamp-appearance')
    else localStorage.setItem('greencamp-appearance', appearanceMode.value)
  } catch {}
  updateAppearance()
}
onMounted(() => {
  updateAppearance()
  stopKeyboard = trackKeyboard(open => { keyboardOpen.value = open })
  colorScheme.addEventListener('change', updateAppearance)
  window.addEventListener('popstate', onPopState)
  document.addEventListener('gesturestart', preventPageZoom, { passive: false })
  document.addEventListener('gesturechange', preventPageZoom, { passive: false })
})
onUnmounted(() => {
  stopKeyboard?.()
  colorScheme.removeEventListener('change', updateAppearance)
  window.removeEventListener('popstate', onPopState)
  document.removeEventListener('gesturestart', preventPageZoom)
  document.removeEventListener('gesturechange', preventPageZoom)
})
onMounted(async () => {
  if (preview) { checking.value = false; return }
  try {
    const session = await api.request<{ authenticated: boolean; public_read?: boolean }>('/auth/session')
    if(import.meta.env.MODE==='demo'){
      temporaryDemo.value=(await import('../preview/local.js')).temporary
      if(!session.authenticated)error.value='本地试用会话未能启动'
    }
    authenticated.value = session.authenticated
    publicRead.value = session.public_read === true
  } catch (e) {
    if(demo){error.value='完整试用版启动失败，请重试。原有记录已保留。';return}
    error.value = mediaError(e)
  } finally {
    checking.value = false
  }
})
const publisher = createMemoryPublisher()
watch(authenticated, value => { if (!value) publisher.clear() })
onUnmounted(publisher.clear)

async function login() {
  if (busy.value) return
  busy.value = true; error.value = ''
  try {
    const r = await api.request<{ authenticated: boolean }>('/auth/login', { method: 'POST', body: { username: username.value, password: password.value } })
    authenticated.value = r.authenticated; showLogin.value = false; password.value = ''
  } catch (e) { error.value = mediaError(e) } finally { busy.value = false }
}
async function logout() {
  if(import.meta.env.MODE==='demo'){
    if(confirm('清除本浏览器中的试用记录和照片，恢复示例数据？'))await (await import('../preview/local.js')).reset()
    return
  }
  if (!authenticated.value) { showLogin.value = true; return }
  if (busy.value) return
  busy.value = true; error.value = ''
  try {
    await api.request('/auth/logout', { method: 'POST' })
    authenticated.value = false
    publicRead.value = (await api.request<{ public_read?: boolean }>('/auth/session')).public_read === true
    showLogin.value = false
    selectTab(homeTab)
  } catch (e) { error.value = mediaError(e) } finally { busy.value = false }
}
</script>

<template>
  <ComponentPreview v-if="preview" />
  <main v-else ref="screenRef" class="ui-screen" :data-appearance="appearance" @touchstart.passive="onEdgeTouchStart" @touchend.passive="onEdgeTouchEnd">
    <div v-if="temporaryDemo" class="ui-muted demo-notice" role="status">临时试用 · 修改仅在当前页面有效，原有数据已保留</div>
    <KeepAlive v-if="(authenticated || publicRead) && !showLogin" :max="6">
      <EquipmentView
        v-if="activeTab === 'equipment'"
        :key="source?.equipment || source?.library ? 'equipment-'+source.key : 'equipment'"
        ref="equipmentView"
        :page-tray-open="showPages && currentTrayOpen"
        :public-read="!authenticated && publicRead"
        :back-label="backLabel"
        :initial-tab="source?.library?.kind ?? equipSubTab"
        :scope="source?.library"
        :open-target="source?.equipment"
        @nav-back="goBack"
        @menu="menuOpen = true"
        @cancel-create="cancelCreate"
        @open-trails="openTrails"
        @paging="libraryPaging = $event"
        @tray="onSetTray"
        @chrome-hidden="hiddenByTab.equipment = $event"
        @sub-tab-change="equipSubTab = $event"
        @expired="authenticated = false; selectTab(homeTab); if (!publicRead) error = '会话已过期，请重新登录'"
      />
      <OutingsView v-else-if="demo && activeTab==='outings'" :create="createTrip" :route="tripRoute"
        :back-label="backLabel" @back="goBack" @menu="menuOpen=true" @started="createTrip=0"
        @trail="openTrails({trailId:$event})" @item="openEquipmentTarget({kind:'equipment',id:$event})"
        @post="pushModule('records',{postId:$event})" @chrome="hiddenByTab.outings=$event"/>
      <TrailsView :create="importRoute" @started="importRoute=0" @outing="startTrip" v-else-if="activeTab === 'trails'" ref="trailsView"
        :key="source?.trails ? 'trails-' + source.key : 'trails'" :source="source?.trails"
        :public-read="!authenticated" :back-label="backLabel" @nav-back="goBack" @menu="menuOpen = true"
        @route-point="pushModule('map',{routePoint:$event})" @open-marker="openMarkerOnMap" @open-equipment="openEquipmentTarget"
        @chrome-hidden="hiddenByTab.trails = $event"
        @expired="authenticated = false; selectTab(homeTab); if (!publicRead) error = '会话已过期，请重新登录'"
      />
      <MemoriesView
        v-else-if="activeTab === 'records'"
        :key="source?.postId || source?.memories ? 'records-' + source.key : 'records'"
        :source-marker="source?.memories" :source-post="source?.postId" :back-label="backLabel"
        :publisher="publisher"
        @back="goBack"
        ref="recordsView"
        :public-read="!authenticated && publicRead"
        @menu="menuOpen = true"
        @create-other="createOther"
        @open-trails="openTrails"
        @dismiss-tray="moduleTrayOpen = false"
        @chrome-hidden="hiddenByTab.records = $event"
        @expired="authenticated = false; selectTab(homeTab); if (!publicRead) error = '会话已过期，请重新登录'"
      />
      <MapView
        v-else
        :key="source?.key ? 'map-' + source.key : 'map'"
        @open-memories="pushModule('records', {memories: $event})"
        @open-library="pushModule('equipment', {library: $event})"
        @open-trails="openTrails"
        ref="mapView"
        :keyboard-open="keyboardOpen"
        :public-read="!authenticated && publicRead"
        :appearance-mode="appearanceMode"
        :route-point="source?.routePoint" :open-target="pendingMarker" :from-trail="nav.stack.at(-1)?.module === 'trails'"
        :back-label="backLabel"
        @nav-back="goBack"
        @consumed-target="pendingMarker = null"
        @menu="menuOpen = true"
        @equipment="pushModule('equipment')"
        @toggle-appearance="cycleAppearance"
        @logout="logout"
        @chrome-hidden="hiddenByTab.map = $event"
        @tray-state="Object.assign(mapTray, $event)"
        @expired="authenticated = false; if (!publicRead) error = '会话已过期，请重新登录'"
      />
    </KeepAlive>
    <div v-else-if="checking" class="map-login"><p class="ui-muted">正在读取会话…</p></div>
    <div v-else-if="demo" class="map-login ui-stack">
      <p role="alert">{{error||'试用会话已结束'}}</p>
      <button class="ui-button ui-primary" @click="retryDemo">用临时数据打开完整项目</button>
    </div>
    <form v-else class="ios-login-screen"  @submit.prevent="login">
      <div class="ios-login-card">
        <div class="ios-login-hero">
          <span class="gm-avatar"><img src="/greencamp.svg" width="38" height="38" alt=""></span>
          <h1>绿色营地</h1>
          <p class="ui-muted">记录徒步与露营的每一天</p>
        </div>
        <div class="hig-list">
          <label class="hig-row"><span>账号</span><input v-model="username" autocomplete="username" placeholder="输入账号" required :disabled="busy"></label>
          <label class="hig-row"><span>密码</span><input v-model="password" type="password" autocomplete="current-password" placeholder="输入密码" required :disabled="busy"></label>
        </div>
        <p v-if="error" class="ui-error" role="alert">{{ error }}</p>
        <button type="submit" class="ui-button ui-primary ios-login-submit" :disabled="busy || !username || !password">{{ busy ? '正在登录…' : '登录' }}</button>
        <button v-if="publicRead" type="button" class="ui-button ios-login-ghost" @click="showLogin = false; error = ''">返回浏览</button>
      </div>
    </form>

    <IosTabBar
      v-if="(authenticated || publicRead) && !showLogin"
      :active="activeTab"
      :action-icon="fabSpec.icon"
      :action-label="fabSpec.label"
      :action-primary="fabSpec.primary"
      :hidden="tabBarHidden"
      :has-tray="hasTray"
      :tray-open="currentTrayOpen"
      :tray-items="currentTrayItems"
      @select="selectTab"
      @action="onTabFab"
      @toggle-tray="onToggleTray"
      @set-tray="onSetTray"
      @tray-action="onTrayAction"
    >
      <template #pagination>
        <PageBar v-if="showPages" :key="activeTab === 'equipment' ? equipSubTab : activeTab"
          :total="paging.total" :page="paging.page" :page-size="listPageSize" @update:page="setListPage" />
      </template>
    </IosTabBar>

    <GlobalMenuSheet
      v-if="(authenticated || publicRead) && !showLogin"
      :open="menuOpen"
      :active="activeTab"
      :appearance-mode="appearanceMode"
      :public-read="!authenticated && publicRead"
      :show-map-actions="activeTab === 'map'"
      :loading="mapView?.loading"
      @close="menuOpen = false"
      @open-equipment="openEquipmentTarget"
      @open-post="pushModule('records',{postId:$event})"
      @open-trails="openTrails"
      @open-marker="openMarkerOnMap"
      @toggle-appearance="cycleAppearance"
      @logout="logout"
      @show-all-markers="mapView?.allGroups?.()"
      @reload="mapView?.reload?.()"
    />
    <p v-if="authenticated && error" class="map-toast ui-glass" role="alert">{{ error }}</p>
  </main>
</template>
