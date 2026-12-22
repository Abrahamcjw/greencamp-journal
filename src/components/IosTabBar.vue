<script setup lang="ts">
import { capsule } from '../ui/glassExperiment'
import { computed } from 'vue'
import { trayGeometry } from '../ui/tabMotion.ts'
import { useTabGesture } from '../ui/useTabGesture.ts'
import AppIcon from './AppIcon.vue'
import GlassButton from './GlassButton.vue'
import type { IconName } from '../ui/icons.ts'
import { navModuleLabels, demoTabs, rootTabs, type RootTab } from '../ui/navigationStack.ts'

export type MapTrayAction = 'mark' | 'photo' | 'layers' | 'locate'
export interface TrayActionItem {
  id: string
  label: string
  icon: IconName
  primary?: boolean
  pressed?: boolean
  disabled?: boolean
}

const props = defineProps<{
  active: RootTab
  actionIcon?: IconName
  actionLabel?: string
  actionPrimary?: boolean
  hidden?: boolean
  hasTray: boolean
  trayOpen?: boolean
  trayItems?: readonly TrayActionItem[]
}>()

const emit = defineEmits<{
  select: [RootTab]
  action: []
  toggleTray: []
  setTray: [boolean]
  trayAction: [string]
}>()

const expanded = computed(() => props.hasTray && !!props.trayOpen && !props.hidden)

const tabIcons: Record<RootTab, IconName> = {
  outings:'car', records: 'album', map: 'compass', trails: 'hike', equipment: 'backpack'
}
const tabs = (import.meta.env.MODE==='demo'? demoTabs : rootTabs).map(id => ({ id, label: navModuleLabels[id], icon: tabIcons[id] }))

const { barRef, slotWidth, motion, lensStyle, events, onTabClick } =
  useTabGesture(tabs, () => props.active, id => emit('select', id), {
    variableWidth: () => !!layout.value,
    available: () => props.hasTray, open: () => expanded.value,
    toggle: () => emit('toggleTray'), set: open => emit('setTray', open)
  })

const dock = motion!
// Keep the moving selection, hit areas and tray anchor in the same coordinates.
const layout = computed(() => {
  const sw = slotWidth.value
  if (!capsule || sw < 49) return null
  const extra = Math.min(38, (sw - 44) * tabs.length)
  const step = sw - extra / tabs.length
  const pos = Math.min(tabs.length - 1, Math.max(0, dock.current.value))
  const widths = tabs.map((_, i) => step + extra * Math.max(0, 1 - Math.abs(i - pos)))
  return {
    columns: widths.map(w => w + 'px').join(' '),
    lens: { width: (step + extra) + 'px', transform: 'translateX(' + pos * step + 'px)' },
    anchor: step * (dock.origin.value + .5) + extra / 2
  }
})
const shellStyle = computed(() => {
  const sw = slotWidth.value
  if (!sw) return {}
  const circles = props.trayItems?.filter(item => !item.primary).length ?? 0
  return trayGeometry(dock.panel.value, sw * tabs.length + 8, 4 + (layout.value?.anchor ?? (dock.origin.value + .5) * sw),
    props.actionIcon ? 66 : 0, circles, tabs[dock.origin.value].id)
})

// Leave horizontal movement to PageBar and capture only a vertical pull.
let swipe: { id: number; x: number; y: number; start: number; vertical: boolean } | null = null
function onTrayDown(e: PointerEvent) {
  if (e.isPrimary && e.button === 0) {
    swipe = { id: e.pointerId, x: e.clientX, y: e.clientY, start: dock.panel.value, vertical: false }
  }
}
function onTrayMove(e: PointerEvent) {
  if (!swipe || swipe.id !== e.pointerId) return
  const dy = e.clientY - swipe.y
  if (!swipe.vertical) {
    const dx = e.clientX - swipe.x
    if (Math.hypot(dx, dy) < 5) return
    if (Math.abs(dx) >= Math.abs(dy)) { swipe = null; return }
    swipe.vertical = true
    const tray = e.currentTarget as HTMLElement
    tray.setPointerCapture(e.pointerId)
  }
  dock.pull(swipe.start - dy / 92)
}
function onTrayUp(e: PointerEvent) {
  if (!swipe || swipe.id !== e.pointerId) return
  const state = swipe
  swipe = null
  if (state.vertical) {
    const close = e.type === 'pointerup' && e.clientY - state.y > 14
    dock.settle(!close && expanded.value)
    if (close) emit('setTray', false)
  }
}
</script>

<template>
  <nav class="ios-tabbar-wrap" :class="{ 'is-hidden': hidden }" :inert="hidden" aria-label="主导航">
    <div class="ios-tabbar-shell" :style="shellStyle">
      <span class="ios-dock-glass" aria-hidden="true"></span>
      <div
        class="ios-tray-collapse"
        :class="{ 'is-open': expanded }"
        :aria-hidden="!expanded"
        :inert="!expanded"
        @pointerdown="onTrayDown"
        @pointermove="onTrayMove"
        @pointerup="onTrayUp"
        @pointercancel="onTrayUp"
        @lostpointercapture.self="onTrayUp"
      >
        <div class="ios-tray-inner">
          <div class="ios-map-tray-row" role="toolbar" aria-label="快捷工具">
            <slot name="pagination" />
            <GlassButton
              v-for="item in trayItems"
              :key="item.id"
              :label="item.label"
              :icon="item.icon"
              :variant="item.primary ? 'primary' : undefined"
              :pressed="item.pressed"
              :disabled="item.disabled"
              @click="emit('trayAction', item.id)"
            />
          </div>
        </div>
      </div>

      <div class="ios-tabbar-row">
        <div
          ref="barRef"
          class="ios-tabbar" :class="{ capsule: layout }" :style="{gridTemplateColumns: layout?.columns ?? `repeat(${tabs.length},minmax(0,1fr))`}"
          role="tablist"
          v-on="events"
        >
          <span class="ios-tabbar-lens" :style="layout?.lens ?? lensStyle" aria-hidden="true"></span>
          <button
            v-for="(tab, idx) in tabs"
            :key="tab.id"
            type="button"
            role="tab"
            class="ios-tabbar-item" :aria-label="tab.label"
            :style="dock.itemStyle(idx)"
            :aria-selected="active === tab.id"
            :aria-expanded="tab.id === active && hasTray ? expanded : undefined"
            @click="onTabClick(tab.id)"
            @keydown.enter.prevent="tab.id === active && hasTray ? emit('toggleTray') : emit('select', tab.id)"
            @keydown.space.prevent="tab.id === active && hasTray ? emit('toggleTray') : emit('select', tab.id)"
          >
            <span v-if="tab.id === active && hasTray" class="ios-tabbar-pullcue" aria-hidden="true"></span>
            <AppIcon :name="tab.icon" />
            <span>{{ tab.label }}</span>
          </button>
        </div>
        <button
          v-if="actionIcon"
          type="button"
          class="ios-tabbar-fab"
          :class="{ 'is-primary': actionPrimary }"
          :aria-label="actionLabel || '快捷操作'"
          @click="emit('action')"
        >
          <AppIcon :name="actionIcon" />
        </button>
      </div>
    </div>
  </nav>
</template>
