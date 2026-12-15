<script setup lang="ts">
import { computed, ref } from 'vue'
import { isEquipmentType, type EquipmentType } from '../../../shared/equipment.ts'
import {
  rigSlots, rigSlotLabels, type RigComponent, type RigItem, type RigSlot
} from '../../../shared/rigs.ts'
import { editorWriter } from '../../ui/draftWriter.ts'
import { createEquipmentWriter, equipmentWrites, uploadEquipmentPhotos } from '../../equipment/api.ts'
import { rigLabel, rigOptions, types } from '../../equipment/library.ts'
import {
  changeType, equipmentBody, makeDraft, parameterRows, photoDraft, typeLabels, type EquipmentDetail, type Owner
} from '../../equipment/model.ts'
import { currentSlot, rigBody, rigDraft, rigFields, type Specification } from '../../equipment/edit.ts'
import { mapWrites } from '../../map/api.ts'
import { mediaError, normalizeRoles, removeDraft, type MediaDraft } from '../../ui/media.ts'
import { memoryPhotos } from '../../ui/memoryFeed.ts'
import ConfirmDialog from '../ConfirmDialog.vue'
import CreationDate from '../CreationDate.vue'
import CreationEditor from '../CreationEditor.vue'
import CreationField from '../CreationField.vue'
import CreationPhotoPicker from '../CreationPhotoPicker.vue'
import GlassButton from '../GlassButton.vue'
import CustomParameters from './CustomParameters.vue'
import EquipmentChoice from './EquipmentChoice.vue'
import EquipmentParameters from './EquipmentParameters.vue'
import OwnerChoice from './OwnerChoice.vue'
import ParameterInput from './ParameterInput.vue'
import RigSlotPicker from './RigSlotPicker.vue'

const props = defineProps<{ kind: 'equipment' | 'rig'; detail?: EquipmentDetail; rig?: RigItem; owners: readonly Owner[] }>()
const emit = defineEmits<{ close: []; saved: [id: string]; ownerCreated: [owner: Owner] }>()
const isRig = props.kind === 'rig'
const stockEdit=import.meta.env.MODE==='demo'&&!!props.detail
const editing = !!(props.detail || props.rig)
const title = (editing ? '编辑' : '新建') + (isRig ? '清单' : '装备')
const gear = ref(makeDraft('pack', null, props.detail?.equipment))
const rig = ref(rigDraft(props.rig))
const record = isRig ? rig : gear
const photos = ref<MediaDraft[]>(props.rig
  ? normalizeRoles(memoryPhotos(props.rig).map(p => ({ ...p, role: p.media_id === props.rig?.cover_media_id ? 'main' : 'angle' })))
  : (props.detail?.media ?? []).map(photoDraft))
const initial = JSON.stringify([record.value, photos.value])
const step = ref<'photos' | 'add' | 'edit' | 'category' | 'owner' | 'parameters' | 'type' | 'slot'>(editing ? 'edit' : 'photos')
const scroll = ref(0), busy = ref(false), error = ref(''), confirmLeave = ref(false)
const primary = ref(false), chosen = ref<string>()
const field = ref<RigSlot>('pack')
const extras = ref<Owner[]>([])
const owners = computed(() => [...new Map([...props.owners, ...extras.value].map(p => [p.id, p])).values()])
const currentOwner = computed(() => owners.value.find(o => o.id === gear.value.owner_id))
const categories = types.map(({id,name}) => ({id, label:name}))
const rigChoices = rigOptions.map(({id,name}) => ({id, label:name}))
const specLabel = computed(() => {
  const count = parameterRows(gear.value).length
  return count ? count + ' 项' : '未设置'
})
const available = computed(() => rigSlots(rig.value.rig_type))
const problem = computed(() => {
  try {
    if (isRig) {
      rigFields(rig.value)
    } else {
      if (!gear.value.title.trim() && !gear.value.brand.trim() && !gear.value.model.trim()) return '请填写名称、品牌或型号'
      equipmentBody(gear.value, props.detail?.equipment)
    }
    return ''
  } catch (e) { return mediaError(e) }
})
const write = editorWriter(createEquipmentWriter())
const gearSave = equipmentWrites(write), rigSave = mapWrites(write)
const stored = new Map<EquipmentType, Specification['parameters']>()

function openCategory(first: boolean) {
  primary.value = first
  if (!first) chosen.value = gear.value.equipment_type
  step.value = 'category'
}

function selectCategory(id: string) {
  if (!isEquipmentType(id)) return
  const draft = gear.value
  stored.set(draft.equipment_type, draft.parameters)
  changeType(draft, id)
  if (stored.has(id)) draft.parameters = stored.get(id)!
  chosen.value = id
  step.value = 'edit'
}

function acceptPhotos(next: MediaDraft[]) {
  error.value = ''
  if (step.value === 'add') {
    photos.value = normalizeRoles([...photos.value, ...next])
    step.value = 'edit'
  } else {
    photos.value = normalizeRoles(next)
    if (isRig) step.value = 'edit'
    else openCategory(true)
  }
}

function ownerCreated(owner: Owner) {
  extras.value.push(owner)
  emit('ownerCreated', owner)
}

function slotLabel(slot: RigSlot) {
  const items = currentSlot(rig.value, slot)
  if (items.length > 1) return items.length + ' 项'
  return items[0]?.title || items[0]?.manual_text || '未设置'
}

function applySlot(items: RigComponent[]) {
  rig.value.components = [...rig.value.components.filter(p => p.slot !== field.value), ...items]
  step.value = 'edit'
}

function back() {
  if (busy.value) return
  if (!editing) {
    if (isRig) step.value = 'photos'
    else openCategory(true)
  } else if (JSON.stringify([record.value, photos.value]) !== initial) confirmLeave.value = true
  else emit('close')
}

async function save() {
  if (busy.value || problem.value) return
  error.value = ''
  busy.value = true
  try {
    const media = await uploadEquipmentPhotos(photos.value, next => { photos.value = next })
    const result = isRig
      ? await rigSave.saveRig(props.rig?.id, rigBody(rig.value, media, props.rig))
      : await gearSave.save(props.detail?.equipment.id, gear.value, media, props.detail?.equipment)
    emit('saved', result.id)
  } catch (e) { error.value = mediaError(e) }
  finally { busy.value = false }
}
</script>

<template>
  <CreationPhotoPicker v-if="step === 'photos' || step === 'add'" :title="title" :allow-empty="step === 'photos'"
    :initial-photos="step === 'photos' ? photos : undefined" :existing-photos="step === 'add' ? photos : undefined"
    @next="acceptPhotos" @back="step === 'add' ? step = 'edit' : emit('close')" />
  <EquipmentChoice v-else-if="step === 'category'" title="装备分类" :options="categories" :initial="chosen" :primary="primary"
    @back="chosen = $event; step = primary ? 'photos' : 'edit'" @confirm="selectCategory" />
  <OwnerChoice v-else-if="step === 'owner'" :owners="owners" :initial="gear.owner_id" allow-anonymous
    @created="ownerCreated" @back="step = 'edit'" @confirm="gear.owner_id = $event || null; step = 'edit'" />
  <EquipmentParameters v-else-if="step === 'parameters'" :type="gear.equipment_type" :initial="gear"
    @back="step = 'edit'" @confirm="Object.assign(gear, $event); step = 'edit'" />
  <EquipmentChoice v-else-if="step === 'type'" title="清单类型" :options="rigChoices" :initial="rig.rig_type"
    @back="step = 'edit'" @confirm="rig.rig_type = $event; step = 'edit'" />
  <RigSlotPicker v-else-if="step === 'slot'" :type="rig.rig_type" :field="field" :initial="currentSlot(rig, field)"
    @back="step = 'edit'" @confirm="applySlot" />
  <CreationEditor v-else v-model="record.notes" v-model:photos="photos" v-model:scroll="scroll"
    :title="title" :busy="busy" :error="error" text-label="描述" placeholder="添加描述…"
    @back="back" @add="step = 'add'" @remove="photos = removeDraft(photos, $event, true)">
    <template #fields>
      <fieldset class="gear-form" :disabled="busy">
        <label class="gear-input" v-if="isRig">
          <span>名称</span><input v-model="rig.name" class="gear-box" placeholder="填写清单名称">
        </label>
        <template v-else>
          <label class="gear-input">
            <span>名称</span><input v-model="gear.title" maxlength="160" class="gear-box" placeholder="留空时使用品牌和型号">
          </label>
          <div class="gear-pair">
            <label class="gear-input"><span>品牌</span><input v-model="gear.brand" class="gear-box" placeholder="选填"></label>
            <label class="gear-input"><span>型号</span><input v-model="gear.model" class="gear-box" placeholder="选填"></label>
          </div>
          <label v-if="!stockEdit" class="gear-input">
            <span>价格</span>
            <span class="gear-box"><span aria-hidden="true">¥</span><input v-model="gear.price" aria-label="价格" inputmode="decimal" placeholder="选填"></span>
          </label>
          <label class="gear-input"><span>购买渠道</span><input v-model="gear.purchase_url" type="url" class="gear-box" placeholder="链接（选填）"></label>
        </template>
      </fieldset>
    </template>
    <template #date>
      <template v-if="!isRig">
        <CreationField label="装备分类" :value="typeLabels[gear.equipment_type]" :disabled="busy" @click="openCategory(false)" />
        <CreationField v-if="!stockEdit" label="角色" :value="currentOwner?.name ?? '佚名'" :disabled="busy" @click="step = 'owner'" />
        <CreationField label="技术规格" :value="specLabel" :disabled="busy" @click="step = 'parameters'" />
        <CreationDate input-id="equipment-purchase-date" v-model="gear.purchased_at" label="购入日期" :disabled="busy" />
      </template>
      <CreationField v-else label="清单类型" :value="rigLabel(rig.rig_type)" :disabled="busy" @click="step = 'type'" />
    </template>
    <template v-if="isRig" #extra>
      <div class="gear-specification">
        <template v-for="slot in available" :key="slot">
          <CreationField :label="rigSlotLabels[slot]" :value="slotLabel(slot)" :disabled="busy" @click="field = slot; step = 'slot'" />
        </template>
      </div>
      <CustomParameters v-model="rig.custom_parameters" :disabled="busy" />
    </template>
    <template #status>
      <p v-if="problem" class="ui-muted" role="status">{{ problem }}</p>
    </template>
    <template #actions>
      <GlassButton :disabled="busy || !!problem" variant="primary" :label="busy ? '正在保存…' : '保存'" @click="save" />
    </template>
    <template #dialog>
      <ConfirmDialog v-if="confirmLeave" title="放弃修改？" message="退出后将清除本次未保存的修改。"
        @cancel="confirmLeave = false" @confirm="emit('close')" />
    </template>
  </CreationEditor>
</template>
