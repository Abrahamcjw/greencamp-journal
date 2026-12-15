import { catchPageSize, type CatchPage, type CatchRecord } from '../../shared/catches.ts'
import { rankedSpecies } from '../../shared/species.ts'
import type { DateRange } from './memoryLocation.ts'
import type { UsageSource } from '../equipment/detail.ts'
export { rankedSpecies }

export type Field = keyof CatchPage['counts'] | 'state' | 'family'
export type Filters = Partial<Record<Field, string[]>> & DateRange
export type Choice = { id: string; name: string }

export function choiceDraft(value: Filters, field: Field): Filters {
  return {...value, [field]: [...(value[field] ?? [])]}
}

export function catchSearchLocation(post: Pick<CatchRecord, 'marker_name' | 'marker_removed_at' | 'spot_snapshot' | 'group_name'>) {
  if (!post.marker_removed_at && post.marker_name) return post.marker_name
  return post.spot_snapshot?.name || post.marker_name || post.group_name
}

export function catchParams(value: Filters, query: string, markerId?: string, page = 1, limit = catchPageSize, source?:UsageSource) {
  const params = new URLSearchParams({
    offset: String((page - 1) * limit), limit: String(limit), order: 'desc',
    offset_minutes: String(-new Date().getTimezoneOffset())
  })
  if (query.trim()) params.set('q', query.trim())
  if (markerId) params.set('marker_id', markerId)
  if (source?.equipmentId) params.set('equipment_id', source.equipmentId)
  if (source?.rigId) params.set('rig_id', source.rigId)
  if (value.from) params.set('from', value.from)
  if (value.to) params.set('to', value.to)
  for (const key of ['owner_id', 'preset_species_id', 'group_id'] as const) {
    for (const id of value[key] ?? []) params.append(key, id)
  }
  if (source?.speciesId) params.set('preset_species_id', source.speciesId)
  return params
}

export function choiceLabel(ids: string[] = [], choices: Choice[], label: string) {
  if (!ids.length) return '全部' + label
  return ids.length === 1 ? choices.find(item => item.id === ids[0])?.name ?? '1 个' + label : ids.length + ' 个' + label
}

export function filterAtlas(query: string, filters: Filters, unlocked: ReadonlySet<string>) {
  const counts: Record<'state' | 'family', Record<string, number>> = {state: {}, family: {}}
  let collected = 0
  const items = rankedSpecies(query).filter(fish => {
    const state = unlocked.has(fish.id) ? 'unlocked' : 'locked'
    const byState = !filters.state?.length || filters.state.includes(state)
    const byFamily = !filters.family?.length || filters.family.includes(fish.family)
    if (byState) counts.family[fish.family] = (counts.family[fish.family] ?? 0) + 1
    if (byFamily) counts.state[state] = (counts.state[state] ?? 0) + 1
    if (byState && byFamily && state === 'unlocked') collected++
    return byState && byFamily
  })
  if (!query.trim() && collected > 0 && collected < items.length) {
    items.sort((a, b) => Number(unlocked.has(b.id)) - Number(unlocked.has(a.id)))
  }
  return {items, counts, collected}
}
