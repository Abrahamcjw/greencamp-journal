<script setup lang="ts">
import { markerDisplayColor } from '../../shared/markers.ts'
import { ref, watch } from 'vue'
import { mapReads } from '../map/api.ts'
import type { GlobalSearchResult } from '../map/types.ts'
import AppIcon from './AppIcon.vue'
import GlassButton from './GlassButton.vue'
import GlassSearch from './GlassSearch.vue'
import IosBottomSheet from './IosBottomSheet.vue'
import { navModuleLabels, type NavModule } from '../ui/navigationStack.ts'

export type AppModule = NavModule

const props = defineProps<{
  open: boolean
  active: AppModule
  appearanceMode: 'system' | 'light' | 'dark'
  publicRead?: boolean
  showMapActions?: boolean
  loading?: boolean
}>()

const emit = defineEmits<{
  close: []
  openPost:[id:string]
  openEquipment:[target:{id:string;kind:'equipment'|'rig'}]
  openTrails: [{trailId:string}]
  openMarker: [{ markerId: string; groupId: string; page: number }]
  toggleAppearance: []
  logout: []
  showAllMarkers: []
  reload: []
}>()

const demo=import.meta.env.MODE==='demo'
const page = ref<'menu' | 'settings'>('menu')
const query = ref('')
const searching = ref(false)
const results = ref<GlobalSearchResult | null>(null)
const statsText = ref('')
let timer: ReturnType<typeof setTimeout> | undefined
let controller: AbortController | undefined

async function loadStats() {
  try {
    const s = await mapReads.summary()
    const parts: string[] = []
    if (s.markers) parts.push(`${s.markers} 处标点`)
    if (s.trails) parts.push(s.trails+' 条路线')
    if (s.equipment) parts.push(`${s.equipment} 件装备`)
    if (s.rigs) parts.push(s.rigs+' 份清单')
    statsText.value = parts.join(' · ') || 'greencamp journal'
  } catch {
    if (!statsText.value) statsText.value = 'greencamp journal'
  }
}

watch(() => props.open, v => {
  if (v) {
    page.value = 'menu'
    query.value = ''
    results.value = null
    void loadStats()
  } else {
    clearTimeout(timer)
    controller?.abort()
  }
})

watch(query, raw => {
  clearTimeout(timer)
  controller?.abort()
  const q = raw.trim()
  if (!q) { results.value = null; searching.value = false; return }
  searching.value = true
  timer = setTimeout(async () => {
    controller = new AbortController()
    try {
      results.value = await mapReads.search(q, controller.signal)
    } catch {
      // ignore abort
    } finally {
      searching.value = false
    }
  }, 200)
})


const appearanceLabel = () =>
  props.appearanceMode === 'light' ? '浅色' : props.appearanceMode === 'dark' ? '深色' : '跟随系统'

const hasResults = () => {
  const r = results.value
  if (!r) return false
  return r.posts.length + r.markers.length + r.trails.length + r.rigs.length + r.equipment.length + r.records.length > 0
}

function jumpMarker(markerId: string, groupId: string, tab: number) {
  emit('openMarker', { markerId, groupId, page: tab })
  emit('close')
}
</script>

<template>
  <IosBottomSheet :open="open" :label="page === 'menu' ? '菜单' : '设置'" :half-ratio="0.72" @close="emit('close')">
    <template #header>
      <GlassButton v-if="page === 'settings'" label="返回" icon="back" @click="page = 'menu'" />
      <GlassButton class="gm-close" label="关闭" icon="close" @click="emit('close')" />
    </template>

    <div v-if="page === 'menu'" class="gm-body">
          <!-- iOS 26 原生顶部居中头像与实时统计 -->
          <div v-if="!query.trim()" class="gm-profile">
            <span class="gm-avatar"><img src="/greencamp.svg" width="38" height="38" alt=""></span>
            <strong class="gm-profile-title">绿色营地{{demo?' · 本机试用':''}}</strong>
            <p class="gm-profile-stats">{{ statsText || 'greencamp journal' }}</p>
          </div>

          <GlassSearch v-model="query" :placeholder="'全局搜索标点、路线、清单、装备、' + navModuleLabels.records" />

          <template v-if="query.trim()">
            <p v-if="searching && !results" class="ui-muted eq-empty">正在搜索…</p>
            <template v-else-if="results && hasResults()">
              <section v-if="results.markers.length" class="gm-section">
                <h3 class="gm-section-title">标点 · {{ results.markers.length }}</h3>
                <div class="hig-list">
                  <button v-for="m in results.markers" :key="m.id" type="button" class="hig-row is-kv is-clickable" @click="jumpMarker(m.id, m.group_id, 0)">
                    <span class="gm-setting-lead">
                      <span class="map-pin-preview" :style="{ background: markerDisplayColor(m.color) }"><AppIcon :name="m.kind" /></span>
                      <strong>{{ m.name }}</strong>
                    </span>
                    <span class="hig-row-tail"><span>{{ m.group_name || '' }}</span><AppIcon name="back" class="hig-chevron" /></span>
                  </button>
                </div>
              </section>

              <section v-if="results.trails.length" class="gm-section">
                <h3 class="gm-section-title">路线 · {{ results.trails.length }}</h3>
                <div class="hig-list">
                  <button v-for="t in results.trails" :key="t.id" type="button" class="hig-row is-kv is-clickable" @click="emit('openTrails',{trailId:t.id});emit('close')">
                    <span class="gm-setting-lead"><AppIcon name="hike"/><strong>{{ t.name }}</strong></span><AppIcon name="back" class="hig-chevron"/>
                  </button>
                </div>
              </section>

              <section v-if="results.rigs.length" class="gm-section">
                <h3 class="gm-section-title">清单 · {{ results.rigs.length }}</h3>
                <div class="hig-list">
                  <button v-for="r in results.rigs" :key="r.id" type="button" class="hig-row is-kv is-clickable" @click="emit('openEquipment',{kind:'rig',id:r.id});emit('close')">
                    <span class="gm-setting-lead"><span class="gm-ios-icon" style="background:#34C759"><AppIcon name="link" /></span><strong>{{ r.name }}</strong></span>
                    <span class="hig-row-tail"><span>{{ r.subtitle }}</span><AppIcon name="back" class="hig-chevron" /></span>
                  </button>
                </div>
              </section>

              <section v-if="results.equipment.length" class="gm-section">
                <h3 class="gm-section-title">装备 · {{ results.equipment.length }}</h3>
                <div class="hig-list">
                  <button v-for="e in results.equipment" :key="e.id" type="button" class="hig-row is-kv is-clickable" @click="emit('openEquipment',{kind:'equipment',id:e.id});emit('close')">
                    <span class="gm-setting-lead"><span class="gm-ios-icon" style="background:#197553"><AppIcon name="backpack" /></span><strong>{{ e.title }}</strong></span>
                    <span class="hig-row-tail"><span>{{ e.brand }}</span><AppIcon name="back" class="hig-chevron" /></span>
                  </button>
                </div>
              </section>

              <section v-if="results.records.length || results.posts.length" class="gm-section">
                <h3 class="gm-section-title">{{ navModuleLabels.records }} · {{ results.records.length + results.posts.length }}</h3>
                <div class="hig-list">
                  <button v-for="p in results.posts" :key="p.id" type="button" class="hig-row is-kv is-clickable" @click="emit('openPost',p.id);emit('close')">
                    <span class="gm-setting-lead"><AppIcon name="album"/><strong>{{ p.body.slice(0,18) }}</strong></span>
                    <span class="hig-row-tail">{{p.date}}<AppIcon name="back" class="hig-chevron"/></span>
                  </button>
                  <button v-for="rec in results.records" :key="rec.marker_id" type="button" class="hig-row is-kv is-clickable" @click="jumpMarker(rec.marker_id, rec.group_id, 1)">
                    <span class="gm-setting-lead"><span class="gm-ios-icon" style="background:#FF2D55"><AppIcon name="album" /></span><strong>{{ rec.marker_name }}</strong></span>
                    <span class="hig-row-tail"><span>{{ rec.notes.slice(0, 18) }}</span><AppIcon name="back" class="hig-chevron" /></span>
                  </button>
                </div>
              </section>
            </template>
            <p v-else-if="!searching" class="ui-muted eq-empty">没有找到与「{{ query.trim() }}」相关的内容</p>
          </template>

          <template v-else>
            <section v-if="showMapActions" class="gm-section">
              <h3 class="gm-section-title">地图快捷</h3>
              <div class="hig-list">
                <button type="button" class="hig-row is-kv is-clickable gm-ios-row" @click="emit('showAllMarkers'); emit('close')">
                  <span class="gm-setting-lead"><span class="gm-ios-icon" style="background:#007AFF"><AppIcon name="layers" /></span><strong>显示全部位置</strong></span>
                  <AppIcon name="back" class="hig-chevron" />
                </button>
                <button type="button" class="hig-row is-kv is-clickable gm-ios-row" :disabled="loading" @click="emit('reload'); emit('close')">
                  <span class="gm-setting-lead"><span class="gm-ios-icon" style="background:#34C759"><AppIcon name="loc" /></span><strong>重新读取数据</strong></span>
                  <AppIcon name="back" class="hig-chevron" />
                </button>
              </div>
            </section>

            <section class="gm-section">
              <h3 class="gm-section-title">外观与账号</h3>
              <div class="hig-list">
                <button type="button" class="hig-row is-kv is-clickable gm-ios-row" @click="emit('toggleAppearance')">
                  <span class="gm-setting-lead">
                    <span class="gm-ios-icon" style="background:#197553"><AppIcon name="star" /></span>
                    <strong>外观</strong>
                  </span>
                  <span class="hig-row-tail"><span>{{ appearanceLabel() }}</span><AppIcon name="back" class="hig-chevron" /></span>
                </button>
                <button type="button" class="hig-row is-kv is-clickable gm-ios-row" :class="{ 'gm-danger': !publicRead }" @click="emit('logout'); emit('close')">
                  <span class="gm-setting-lead">
                    <span class="gm-ios-icon" :style="{ background: publicRead ? '#007AFF' : '#FF3B30' }"><AppIcon name="gear" /></span>
                    <strong>{{ demo ? '恢复示例数据' : publicRead ? '管理登录' : '退出登录' }}</strong>
                  </span>
                  <AppIcon name="back" class="hig-chevron" />
                </button>
              </div>
            </section>
          </template>
        </div>

        <div v-else class="gm-body">
          <section v-if="showMapActions" class="gm-section">
            <h3 class="gm-section-title">地图与数据</h3>
            <div class="hig-list">
              <button type="button" class="hig-row is-kv is-clickable gm-ios-row" @click="emit('showAllMarkers'); emit('close')">
                <span class="gm-setting-lead"><span class="gm-ios-icon" style="background:#007AFF"><AppIcon name="layers" /></span><strong>显示全部位置</strong></span>
                <AppIcon name="back" class="hig-chevron" />
              </button>
              <button type="button" class="hig-row is-kv is-clickable gm-ios-row" :disabled="loading" @click="emit('reload'); emit('close')">
                <span class="gm-setting-lead"><span class="gm-ios-icon" style="background:#34C759"><AppIcon name="loc" /></span><strong>重新读取数据</strong></span>
                <AppIcon name="back" class="hig-chevron" />
              </button>
            </div>
          </section>

          <section class="gm-section">
            <h3 class="gm-section-title">显示方式选项</h3>
            <div class="hig-list">
              <button type="button" class="hig-row is-kv is-clickable gm-ios-row" @click="emit('toggleAppearance')">
                <span class="gm-setting-lead"><span class="gm-ios-icon" style="background:#197553"><AppIcon name="star" /></span><strong>外观</strong></span>
                <span class="hig-row-tail"><span>{{ appearanceLabel() }}</span><AppIcon name="back" class="hig-chevron" /></span>
              </button>
            </div>
            <p class="gm-section-foot">支持在浅色、深色或跟随系统外观之间自动切换。</p>
          </section>

          <section class="gm-section">
            <h3 class="gm-section-title">账号</h3>
            <div class="hig-list">
              <button type="button" class="hig-row is-kv is-clickable gm-ios-row" :class="{ 'gm-danger': !publicRead }" @click="emit('logout'); emit('close')">
                <span class="gm-setting-lead">
                  <span class="gm-ios-icon" :style="{ background: publicRead ? '#007AFF' : '#FF3B30' }"><AppIcon name="gear" /></span>
                  <strong>{{ demo ? '恢复示例数据' : publicRead ? '管理登录' : '退出登录' }}</strong>
                </span>
                <AppIcon name="back" class="hig-chevron" />
              </button>
            </div>
          </section>
        </div>
  </IosBottomSheet>
</template>
