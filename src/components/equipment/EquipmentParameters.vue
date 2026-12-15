<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  lureFamilies, parameterKeys, parameterRules, parameterLabels, type EquipmentType
} from '../../../shared/equipment.ts'
import { confirmedSpecification, specificationDraft, type Specification } from '../../equipment/edit.ts'
import { displayOption, parameterUnits } from '../../equipment/model.ts'
import { mediaError } from '../../ui/media.ts'
import AppIcon from '../AppIcon.vue'
import CreationField from '../CreationField.vue'
import CustomParameters from './CustomParameters.vue'
import EquipmentStep from './EquipmentStep.vue'
import ParameterInput from './ParameterInput.vue'
import EquipmentChoice from './EquipmentChoice.vue'

const props = defineProps<{ type: EquipmentType; initial: Specification }>()
const emit = defineEmits<{ back: []; confirm: [value: Specification] }>()
const draft = ref(specificationDraft(props.initial))
const values = draft.value.parameters
const fields = computed(() => parameterKeys(props.type, values)
  .filter(key => !['lure_family', 'lure_type'].includes(key))
  .map(key => ({ key, label: parameterLabels[key], rule: parameterRules[props.type][key] })))
const choices = computed(() => fields.value.filter(p => 'options' in p.rule))
const inputs = computed(() => fields.value.filter(p => !('options' in p.rule)))
const editing = ref('')
const family = ref(''), subtype = ref(''), branch = ref('')
const optionItems = computed(() => {
  const rule = parameterRules[props.type][editing.value]
  const options = rule && 'options' in rule ? rule.options.map(id => ({ id, label: displayOption(id) })) : []
  return [...options, { id: '', label: '未设置' }]
})
const error = computed(() => {
  try {
    confirmedSpecification(props.type, draft.value, props.initial.parameters)
    return ''
  } catch (e) {
    return mediaError(e)
  }
})

function editFamily() {
  family.value = String(values.lure_family ?? '')
  subtype.value = String(values.lure_type ?? '')
  editing.value = 'lure_family'
}

function selectSubtype(id: string) {
  family.value = branch.value
  subtype.value = id
  branch.value = ''
}

function chooseValue(id: string) {
  if (id) values[editing.value] = id
  else delete values[editing.value]
  editing.value = ''
}

function applyFamily() {
  if (family.value) {
    values.lure_family = family.value
    values.lure_type = subtype.value
  } else if (!subtype.value) {
    delete values.lure_family
    delete values.lure_type
  }
  editing.value = ''
}
</script>

<template>
  <EquipmentStep v-show="!editing" title="技术规格" :disabled="!!error" :error="error" @back="emit('back')"
    @confirm="emit('confirm', confirmedSpecification(type, draft, initial.parameters))">
    <div v-if="type === 'lure'" class="hig-list">
      <CreationField label="拟饵类型" :value="[values.lure_family, displayOption(values.lure_type)].filter(Boolean).join(' · ')"
        @click="editFamily" />
    </div>
    <div v-if="fields.length" class="gear-specification">
      <ParameterInput v-for="{ key, label, rule } in inputs" :key="key" :label="label" :unit="parameterUnits[key]"
        :model-value="String(values[key] ?? '')" :numeric="'min' in rule" :maxlength="'text' in rule ? rule.text : undefined"
        @update:model-value="values[key] = $event" />
      <CreationField v-for="field in choices" :key="field.key" :label="field.label"
        :value="displayOption(values[field.key])" @click="editing = field.key" />
    </div>
    <CustomParameters v-model="draft.custom_parameters" />
  </EquipmentStep>
  <EquipmentChoice v-if="branch" :title="branch" :options="lureFamilies[branch].map(id => ({id, label:id}))"
    :initial="family === branch ? subtype : undefined" @back="branch = ''" @confirm="selectSubtype" />
  <EquipmentStep v-else-if="editing === 'lure_family'" title="拟饵类型" @back="editing = ''" @confirm="applyFamily">
    <div class="hig-list">
      <CreationField v-for="(_, name) in lureFamilies" :key="name" :label="name"
        :value="name === family ? subtype : ''" @click="branch = name" />
      <button type="button" class="hig-row catch-owner-choice" :aria-pressed="!family" @click="family = ''; subtype = ''">
        <strong>未设置</strong>
        <span class="creation-number" :class="{ 'is-selected': !family }">
          <AppIcon v-if="!family" name="check" />
        </span>
      </button>
    </div>
  </EquipmentStep>
  <EquipmentChoice v-else-if="editing" :title="parameterLabels[editing]" :options="optionItems"
    :initial="String(values[editing] ?? '')" @back="editing = ''" @confirm="chooseValue" />
</template>
