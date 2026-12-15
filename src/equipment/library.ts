import type { RigItem } from '../../shared/rigs.ts'
import { listTypes, rigTypeLabels } from '../../shared/rigs.ts'
import { outdoorTypes, equipmentStatuses, typeLabels, statusLabels } from '../../shared/equipment.ts'
import type { Equipment } from './model.ts'
import type { PageResult } from '../map/types.ts'

export type LibraryKind = 'equipment' | 'rig'
export interface LibraryScope {
  markerId: string
  name: string
  equipmentId?: string
  rigId?: string
  speciesId?: string
  sourceName?: string
}
export function applyLibraryScope(params: URLSearchParams, scope?: LibraryScope) {
  if (scope) {
    params.set('marker_id', scope.markerId)
    if (scope.equipmentId) params.set('equipment_id', scope.equipmentId)
    if (scope.rigId) params.set('rig_id', scope.rigId)
    if (scope.speciesId) params.set('preset_species_id', scope.speciesId)
  }
  return params
}
export type LibraryItem = Equipment | RigItem
export type LibraryField = 'owner_id' | 'status' | 'equipment_type' | 'rig_type'
export type LibraryFilters = Partial<Record<LibraryField, string[]>>
export type LibraryPage = PageResult<LibraryItem> & {
  counts: Partial<Record<LibraryField, Record<string, number>>>
  suggestions?: string[]
}
export const types = outdoorTypes.map(id => ({id, name: typeLabels[id]}))
export const statuses = equipmentStatuses.map(id => ({id, name: statusLabels[id]}))
export const rigOptions = [...listTypes.map(id => ({id, name: rigTypeLabels[id]}))]
export const anonymous = {id: 'unassigned', name: '佚名'}

export function libraryParams(filters: LibraryFilters, query: string, limit: number, offset = 0) {
  const params = new URLSearchParams({limit: String(limit), offset: String(offset)})
  if (query.trim()) params.set('q', query.trim())
  for (const [key, ids] of Object.entries(filters)) {
    for (const id of ids) params.append(key, id)
  }
  return params
}

export function formatYuan(minor: number | null) {
  if (minor == null) return ''
  return '¥' + (minor / 100).toFixed(minor % 100 === 0 ? 0 : 2)
}

export function equipmentTitle(e: Pick<Equipment, 'title' | 'variant_name'>) {
  return [e.title, e.variant_name].filter(Boolean).join(' · ')
}

export function rigLabel(type: string) {
  if (!type) return '未设置'
  return Object.hasOwn(rigTypeLabels, type) ? rigTypeLabels[type as keyof typeof rigTypeLabels] : type
}
