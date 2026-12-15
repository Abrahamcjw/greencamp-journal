<script setup lang="ts">
import { computed, ref } from 'vue'
import { outdoorTypes as equipmentTypes, typeLabels as labels } from '../../shared/equipment.ts'
import { type MediaDraft } from '../ui/media.ts'
import GlassButton from '../components/GlassButton.vue'
import MediaCard from '../components/MediaCard.vue'
import MediaEditor from '../components/MediaEditor.vue'

import GlassPanel from '../components/GlassPanel.vue'
import GlassSearch from '../components/GlassSearch.vue'

const dark=ref(false)
const equipment=ref<MediaDraft[]>([])
const map=ref<MediaDraft[]>([])
const query=ref('')
const visibleTypes=computed(()=>equipmentTypes.filter(type=>labels[type].includes(query.value.trim())))
</script>

<template>
  <main class="ui-screen" :data-appearance="dark?'dark':'light'">
    <GlassPanel title="公共组件预览" :back="false">
      <div class="ui-stack ui-workbench">
        <section class="ui-section">
          <h2>装备占位图</h2>
          <div class="ui-row"><GlassSearch v-model="query" /><GlassButton :label="dark?'浅色':'深色'" variant="secondary" :pressed="dark" @click="dark=!dark" /></div>
          <div class="ui-card-grid">
            <MediaCard v-for="type in visibleTypes" :key="type" :title="labels[type]" :equipment-type="type" />
          </div>
        </section>
        <section class="ui-section">
          <h2>装备媒体</h2>
          <MediaEditor v-model="equipment" mode="equipment" />
        </section>
        <section class="ui-section">
          <h2>地图媒体</h2>
          <MediaEditor v-model="map" mode="map" />
        </section>
      </div>
    </GlassPanel>
  </main>
</template>
