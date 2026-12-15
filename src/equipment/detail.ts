import type { CatchRecord } from '../../shared/catches.ts'
import { rigSlotLabels, type RigItem, type RigSlot } from '../../shared/rigs.ts'
import { mapReads } from '../map/api.ts'
import { catchMarker } from '../ui/catchDetails.ts'
import { catchParams } from '../ui/catchFilters.ts'
import type { IconName } from '../ui/icons.ts'
import type { LibraryKind } from './library.ts'

export interface DetailTarget { kind: LibraryKind; id: string }
export interface UsageSource {
  name: string
  sourceName?: string
  speciesId?: string
  equipmentId?: string
  rigId?: string
  markerId?: string
  catchId?: string
}

export function photoActions(kind: DetailTarget['kind'], hasPhoto: boolean, readOnly: boolean) {
  const items: {id: string; icon: IconName; label: string}[] = []
  if (readOnly) return items
  items.push({id: 'edit', icon: 'edit', label: hasPhoto ? '编辑' : '编辑补图'})
  if (hasPhoto) items.push({id: 'cover', icon: 'album', label: '设为封面'})
  if (kind === 'equipment') items.push({id: 'status', icon: 'gear', label: '状态变化'})
  return items
}

export type DetailRow = {label: string; value: string; equipmentId?: string}
export function rigRows(rig: RigItem) {
  const rows: DetailRow[] = []
  // Historical rod and reel references remain visible. New rigs only configure terminal tackle.
  if (rig.rod_equipment_id) rows.push({label: '鱼竿', value: rig.rod_title || '原鱼竿', equipmentId: rig.rod_equipment_id})
  if (rig.reel_equipment_id) rows.push({label: '渔轮', value: rig.reel_title || '原渔轮', equipmentId: rig.reel_equipment_id})
  // A migrated rig can have saved parts outside today's editor choices.
  // The service removes incompatible parts on an explicit change of type.
  for (const slot of Object.keys(rigSlotLabels) as RigSlot[]) {
    if (slot === 'leader') {
      if (rig.rig_type === 'carolina' && rig.leader_length_cm != null) {
        rows.push({label: '前导线长度', value: rig.leader_length_cm + ' cm'})
      }
      if (rig.rig_type === 'dropshot' && rig.hook_distance_cm != null) {
        rows.push({label: '钩坠间距', value: rig.hook_distance_cm + ' cm'})
      }
    }
    const label = rigSlotLabels[slot]
    for (const part of rig.components) {
      if (part.slot !== slot) continue
      if (part.equipment_id) {
        rows.push({label, value: part.title || '原装备', equipmentId: part.equipment_id})
      } else if (part.manual_text?.trim()) rows.push({label, value: part.manual_text})
    }
  }
  return rows.concat(rig.custom_parameters)
}

export async function allCatchRecords(params: URLSearchParams, signal: AbortSignal, request = mapReads.catches) {
  const records = new Map<string, CatchRecord>()
  const query = new URLSearchParams(params)
  for (;;) {
    signal.throwIfAborted()
    const page = await request(query, signal)
    signal.throwIfAborted()
    for (const row of page.items) records.set(row.id, row)
    if (!page.has_more) return [...records.values()]
    if (!(page.next_offset > Number(query.get('offset')))) throw new Error('渔获记录读取不完整，请重试')
    query.set('offset', String(page.next_offset))
  }
}

export function usageRecords(target: DetailTarget, signal: AbortSignal, request = mapReads.catches) {
  const query = catchParams({}, '', undefined, 1, 200)
  query.set(target.kind === 'rig' ? 'rig_id' : 'equipment_id', target.id)
  return allCatchRecords(query, signal, request)
}

export function usageScope(records: readonly CatchRecord[]) {
  const counts = new Map<string, number>()
  const catchIds = new Set<string>()
  for (const item of records) {
    if (catchIds.has(item.id)) continue
    catchIds.add(item.id)
    const marker = catchMarker(item)
    if (marker) counts.set(marker.id, (counts.get(marker.id) ?? 0) + 1)
  }
  return {ids: [...counts.keys()], counts: Object.fromEntries(counts), total: catchIds.size, catchIds: [...catchIds]}
}
