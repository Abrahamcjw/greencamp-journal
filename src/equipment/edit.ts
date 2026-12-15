import { customParameters, parameterKeys, parameterRules, validParameters, type EquipmentType } from '../../shared/equipment.ts'
import { listTypes, rigMultiple, rigSlots, type RigComponent, type RigItem, type RigSlot, type RigWrite } from '../../shared/rigs.ts'
import { mediaIds, type MediaDraft } from '../ui/media.ts'
import type { Equipment, EquipmentDraft } from './model.ts'

export type Specification = Pick<EquipmentDraft, 'parameters' | 'custom_parameters'>

export function specificationDraft(item: Specification): Specification {
  return { parameters: { ...item.parameters }, custom_parameters: item.custom_parameters.map(p => ({ ...p })) }
}

// During selection keep hidden draft values accessible if the user switches back.
export function confirmedSpecification(type: EquipmentType, draft: Specification, original?: Specification['parameters']): Specification {
  const values = draft.parameters
  const parameters: Specification['parameters'] = {}
  const keys = parameterKeys(type, values)
  if (type === 'lure' && !values.lure_family && values.lure_type) keys.push('hook_size', 'diving_depth_m')
  for (const key of keys) {
    const raw = values[key]
    const value = typeof raw === 'string' ? raw.trim() : raw
    if (value === undefined || value === null || value === '') continue
    const rule = parameterRules[type][key]
    parameters[key] = 'min' in rule ? Number(value) : value
  }
  if (type === 'lure' && !values.lure_family && !values.lure_type && original) {
    for (const key of ['hook_size', 'diving_depth_m']) {
      if (Object.hasOwn(original, key) && original[key] === values[key]) parameters[key] = original[key]
    }
  }
  if (!validParameters(type, parameters, original)) throw new Error('请检查规格数值和选项')
  const custom = customParameters(draft.custom_parameters)
  if (!custom) throw new Error('请填写自定义参数的名称和值')
  return { parameters, custom_parameters: custom }
}

export interface RigDraft {
  name: string
  notes: string
  rig_type: string
  components: RigComponent[]
  leader_length_cm: string
  hook_distance_cm: string
  custom_parameters: EquipmentDraft['custom_parameters']
}

export function rigDraft(rig?: RigItem): RigDraft {
  return {
    name: rig?.name ?? '', notes: rig?.notes ?? '', rig_type: rig?.rig_type ?? 'general',
    components: rig?.components.map(p => ({ ...p })) ?? [],
    leader_length_cm: rig?.leader_length_cm?.toString() ?? '',
    hook_distance_cm: rig?.hook_distance_cm?.toString() ?? '',
    custom_parameters: rig?.custom_parameters.map(p => ({ ...p })) ?? []
  }
}

export function currentSlot(draft: RigDraft, slot: RigSlot) {
  const options = draft.components.filter(p => p.slot === slot)
  return rigMultiple(draft.rig_type, slot) ? options : options.slice(0, 1)
}

export function selectEquipment(items: RigComponent[], slot: RigSlot, multiple: boolean, equipment: Equipment) {
  const index = items.findIndex(p => p.equipment_id === equipment.id)
  if (index >= 0) items.splice(index, 1)
  else {
    if (!multiple) items.splice(0)
    items.push({ slot, equipment_id: equipment.id, title: equipment.title })
  }
}

function distance(input: string) {
  if (!input.trim()) return null
  const value = Number(input)
  if (!Number.isFinite(value) || value < 0) throw new Error('请填写非负厘米数')
  return value
}

export function rigFields(draft: RigDraft) {
  const { rig_type, custom_parameters } = draft
  const name = draft.name.trim()
  if (!name) throw new Error('请填写清单名称')
  const custom = customParameters(custom_parameters)
  if (!custom) throw new Error('请填写自定义参数的名称和值')
  const components: RigComponent[] = []
  for (const slot of rigSlots(rig_type)) {
    for (const item of currentSlot(draft, slot)) {
      if (item.equipment_id) components.push({ slot, equipment_id: item.equipment_id })
      else if (item.manual_text?.trim()) components.push({ slot, manual_text: item.manual_text.trim() })
    }
  }
  return {
    name, rig_type: rig_type || null, notes: draft.notes, components, custom_parameters: custom,
    leader_length_cm: rig_type === 'carolina' ? distance(draft.leader_length_cm) : null,
    hook_distance_cm: rig_type === 'dropshot' ? distance(draft.hook_distance_cm) : null
  }
}

export function rigBody(draft: RigDraft, photos: readonly MediaDraft[], original?: RigItem): RigWrite {
  const ids = mediaIds(photos)
  if (!ids.length && !listTypes.some(t=>t===draft.rig_type)) throw new Error('清单至少需要一张图片')
  const body: RigWrite = { ...rigFields(draft), media_ids: ids, cover_media_id: photos.find(p => p.role === 'main')?.media_id ?? ids[0] }
  // Editing an old rig's images or notes must leave its historical links intact.
  if (original && original.rig_type === draft.rig_type &&
      JSON.stringify(draft.components) === JSON.stringify(original.components)) delete body.components
  return body
}
