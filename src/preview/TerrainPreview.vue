<script setup lang="ts">
import {computed,ref,onUnmounted} from 'vue'
const scheme=window.matchMedia('(prefers-color-scheme: dark)')
const appearance=ref('light')
function updateTheme(){
  let saved=null
  try{saved=localStorage.getItem('greencamp-appearance')}catch{ /* Offline viewer without storage. */ }
  appearance.value=saved==='dark'||saved==='light'?saved:scheme.matches?'dark':'light'
  document.documentElement.dataset.appearance=appearance.value
  document.documentElement.dataset.theme=appearance.value
}
updateTheme()
scheme.addEventListener('change',updateTheme)
onUnmounted(()=>scheme.removeEventListener('change',updateTheme))
import TrailProfile from '../components/TrailProfile.vue'
import type {TrackPoint} from '../../shared/trails.ts'

type Preset={id:string;name:string;location:string;track:TrackPoint[];elevations:number[];speed:(number|null)[];distance_km:number;ascent_m:number}
const props=defineProps<{routes:Preset[]}>()
const home=location.protocol==='file:'?'http://127.0.0.1:5199/':'/'
const index=ref(0)
const route=computed(()=>props.routes[index.value])
const tabs=computed(()=>props.routes.map((r,i)=>({id:String(i),label:r.name.replace('探雪','').replace('临安','').replace('野路线','')})))
import LiquidGlassShell from '../ui/bdg/shells/LiquidGlassShell.vue'
import AppIcon from '../components/AppIcon.vue'
</script>

<template>
  <main class="ui-screen bdg-root" :data-appearance="appearance">
    <div class="ui-scroll">
      <LiquidGlassShell v-if="route" :title="route.name" :subtitle="route.location" :tabs="tabs" :active-tab-id="String(index)" @select-tab="index=Number($event)">
        <template #trailing-action>
          <a :href="home" class="ui-button ui-secondary project-home"><AppIcon name="home"/>完整项目</a>
        </template>
        <TrailProfile :key="route.id" :route-id="route.id" :track="route.track" :elevations="route.elevations" :speed="route.speed" :distance="route.distance_km" :ascent="route.ascent_m"/>
      </LiquidGlassShell>
    </div>
  </main>
</template>
<style scoped>
.project-home{color:var(--accent);font-size:14px;text-decoration:none;white-space:nowrap;padding-inline:12px}
.ui-scroll{padding:0;height:100%;overflow-y:auto;--accent-solid:var(--accent);--accent-subtle:var(--lg-accent-soft)}
.ui-scroll :deep(main){display:flex;flex-direction:column;gap:var(--section-gap)}
.ui-scroll :deep(header){padding-inline:max(16px,calc(50% - 320px))}
</style>
