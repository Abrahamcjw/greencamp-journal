<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { CatchRecord } from '../../../shared/catches.ts'
import type { RigItem } from '../../../shared/rigs.ts'
import type { Equipment, Owner } from '../../equipment/model.ts'
import { loadChoices, reconcileLinks, selectionDraft, toggleChoice, type CatchSelection, type CatchStep } from '../../ui/catchComposer.ts'
import { rankedSpecies } from '../../ui/catchFilters.ts'
import { mediaError } from '../../ui/media.ts'
import GlassButton from '../GlassButton.vue'
import GlassSearch from '../GlassSearch.vue'
import OwnerChoice from '../equipment/OwnerChoice.vue'
import EquipmentLibrary from '../equipment/EquipmentLibrary.vue'
import SlidingTabs from '../SlidingTabs.vue'
import SpeciesCard from './SpeciesCard.vue'

const props = defineProps<{
  step: CatchStep
  initial: CatchSelection
  primary: boolean
  owners: readonly Owner[]
  post?: CatchRecord
}>()
const emit = defineEmits<{
  back: [selection: CatchSelection]
  confirm: [selection: CatchSelection]
  ownerCreated: [owner: Owner]
}>()
const selection = ref(selectionDraft(props.initial))
const title = computed(() => props.step === 'species' ? '选择鱼种' : '装备及钓组')
const query = ref('')
const species = computed(() => rankedSpecies(query.value))
const tabs = [{ id: 'gear', label: '装备' }, { id: 'rigs', label: '钓组' }] as const
const tab = ref<'gear' | 'rigs'>('gear')
const gear = ref<Equipment[]>([])
const rigs = ref<RigItem[]>([])
const selected = computed(() => tab.value === 'gear' ? selection.value.equipmentIds : selection.value.rigIds)
const count = computed(() => selection.value.equipmentIds.length + selection.value.rigIds.length)
const loading = ref(false), failure = ref('')
const unavailable = ref(0)
const canConfirm = computed(() => {
  if (props.step === 'species') return !!selection.value.speciesId
  return !count.value || (!loading.value && !failure.value)
})
const removed = computed(() => tab.value === 'gear'
  ? props.post?.equipment.filter(e => e.removed_at).map(e => e.title)
  : props.post?.rigs.filter(r => r.removed_at).map(r => r.name))
const request = new AbortController()
async function load() {
  if (loading.value) return
  loading.value = true
  failure.value = ''
  try {
    const [equipment, techniques] = await Promise.all([
      loadChoices<typeof gear.value[number]>('/equipment/dex?slim=1', request.signal),
      loadChoices<RigItem>('/rigs', request.signal)
    ])
    if (request.signal.aborted) return
    unavailable.value = reconcileLinks(selection.value, equipment, techniques, props.post)
    gear.value = equipment
    rigs.value = techniques
  } catch (error) {
    if (!request.signal.aborted) failure.value = mediaError(error)
  } finally { loading.value = false }
}
onMounted(() => { if (props.step === 'links') void load() })
onBeforeUnmount(() => request.abort())
</script>

<template>
  <OwnerChoice v-if="step === 'owner'" :owners="owners" :initial="selection.ownerId"
    @created="emit('ownerCreated', $event)" @back="emit('back', selection)"
    @confirm="emit('confirm', { ...selection, ownerId: $event })" />
  <section v-else class="creation-screen" role="dialog" aria-modal="true" :aria-label="title" @keydown.esc.stop="emit('back', selection)">
    <header class="creation-header">
      <GlassButton icon="back" label="返回" @click="emit('back', selection)" />
      <h2>{{ title }}</h2>
    </header>
    <div v-if="step === 'species'" class="creation-source catch-choice-search">
      <GlassSearch v-model="query" placeholder="搜索俗名、别名、学名或科名" />
    </div>
    <SlidingTabs v-else-if="step === 'links'" v-model="tab" :options="tabs" label="装备及钓组" />
    <div v-if="step === 'species'" :key="query" class="creation-scroll">
      <div class="photo-gallery cols-2">
        <SpeciesCard v-for="fish in species" :key="fish.id" :species="fish"
          :selected="selection.speciesId === fish.id" @open="selection.speciesId = fish.id" />
      </div>
      <p v-if="!species.length" class="creation-more ui-muted">未找到匹配的鱼种</p>
    </div>
    <p v-else-if="loading" class="creation-more ui-muted" role="status">正在读取…</p>
    <div v-else-if="failure" class="creation-more">
      <p role="alert" class="ui-error">{{ failure }}</p>
      <GlassButton variant="secondary" label="重新读取" @click="load" />
    </div>
    <EquipmentLibrary v-else :key="tab" :kind="tab === 'gear' ? 'equipment' : 'rig'"
      :initial="tab === 'gear' ? gear : rigs" :selected="selected" @choose="toggleChoice(selected, $event.id)">
      <p v-if="unavailable" class="ui-muted memory-fuzzy-note" role="status">已取消 {{ unavailable }} 项失效的装备或钓组选择</p>
      <template #after>
        <p v-if="removed?.length" class="ui-muted memory-fuzzy-note">已保留历史关联 · {{ removed.join('、') }}</p>
      </template>
    </EquipmentLibrary>
    <footer class="creation-footer">
      <div class="creation-actions">
        <span v-if="step === 'links'" class="ui-muted" aria-live="polite">已选 {{ count }} 项</span>
        <GlassButton variant="primary" :label="primary ? '下一步' : '确认'" :disabled="!canConfirm" @click="emit('confirm', selection)" />
      </div>
    </footer>
  </section>
</template>
