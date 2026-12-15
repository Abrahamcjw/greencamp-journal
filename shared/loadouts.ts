import { equipmentTypes, type EquipmentType } from './equipment.ts'

export type LoadoutSlot = Exclude<EquipmentType, 'accessory'>
export const loadoutSlots = equipmentTypes.filter((type): type is LoadoutSlot => type !== 'accessory')
export type LoadoutSelection = Partial<Record<LoadoutSlot, string | null>>

export const loadoutKinds = ['rod_reel', 'full_set'] as const
export type LoadoutKind = typeof loadoutKinds[number]
export const loadoutKindLabels: Record<LoadoutKind, string> = {
  rod_reel: '竿轮配',
  full_set: '出钓套装'
}
export const rodReelSlots: readonly LoadoutSlot[] = ['rod', 'reel', 'main_line']

export function isLoadoutSlot(value: unknown): value is LoadoutSlot {
  return loadoutSlots.some(slot => slot === value)
}
export function isLoadoutKind(value: unknown): value is LoadoutKind {
  return loadoutKinds.some(kind => kind === value)
}
export function slotsForLoadoutKind(kind: LoadoutKind): readonly LoadoutSlot[] {
  return kind === 'rod_reel' ? rodReelSlots : loadoutSlots
}
