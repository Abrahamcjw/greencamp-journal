import { catchTimeRange, catchWriteError, type CatchRecord, type CatchWrite } from '../../shared/catches.ts'
import { api } from '../api/client.ts'
import { editorWriter, type DraftReceipt } from './draftWriter.ts'
import type { Owner } from '../equipment/model.ts'
import type { createMapWriter } from '../map/api.ts'
import type { PageResult } from '../map/types.ts'
import { mediaIds, uploadDraft, type MediaDraft } from './media.ts'
import { memoryPhotos } from './memoryFeed.ts'

export type CatchStep = 'species' | 'links' | 'owner'
export interface CatchSelection {
  speciesId: string
  ownerId: string | null
  equipmentIds: string[]
  rigIds: string[]
}
export interface CatchDraft extends CatchSelection, DraftReceipt {
  photos: MediaDraft[]
  marker: { id: string; name: string } | null
  note: string
  length: string
  weight: string
}

export function catchDraft(post?: CatchRecord): CatchDraft {
  return {
    photos: post ? memoryPhotos(post) : [],
    // A text name or a legacy catalogue id does not confirm a preset.
    speciesId: post?.preset_species_id ?? '',
    ownerId: post?.owner_id ?? null,
    equipmentIds: [...(post?.equipment_ids ?? [])], rigIds: [...(post?.rig_ids ?? [])],
    marker: post?.marker_id ? { id: post.marker_id, name: post.marker_name || '原标点' } : null,
    note: post?.note ?? '', length: post?.length_cm?.toString() ?? '', weight: post?.weight_g?.toString() ?? ''
  }
}

export interface CatchOwners { items: Owner[]; last_owner_id: string | null }
export function defaultOwner(owners: CatchOwners, post?: CatchRecord) {
  if (post) return post.owner_id
  return owners.items.find(owner => owner.id === owners.last_owner_id)?.id ?? null
}

export function selectionDraft(draft: CatchSelection): CatchSelection {
  return { speciesId: draft.speciesId, ownerId: draft.ownerId, equipmentIds: [...draft.equipmentIds], rigIds: [...draft.rigIds] }
}

// Primary steps retain their pending choices when going back. Secondary pages commit only on confirmation.
export function applySelection(draft: CatchDraft, step: CatchStep, selection: CatchSelection) {
  if (step === 'species') draft.speciesId = selection.speciesId
  else if (step === 'owner') draft.ownerId = selection.ownerId
  else {
    draft.equipmentIds = [...selection.equipmentIds]
    draft.rigIds = [...selection.rigIds]
  }
}

export function toggleChoice(ids: string[], id: string) {
  const index = ids.indexOf(id)
  if (index < 0) ids.push(id)
  else ids.splice(index, 1)
}

// Only a complete response for both lists can establish that a new selection is unavailable.
export function reconcileLinks(selection: CatchSelection, gear: readonly {id: string}[], rigs: readonly {id: string}[], post?: CatchRecord) {
  const retain = (ids: string[], choices: readonly {id: string}[], original: string[] = []) => {
    const valid = new Set([...original, ...choices.map(item => item.id)])
    return ids.filter(id => valid.has(id))
  }
  const before = selection.equipmentIds.length + selection.rigIds.length
  selection.equipmentIds = retain(selection.equipmentIds, gear, post?.equipment_ids)
  selection.rigIds = retain(selection.rigIds, rigs, post?.rig_ids)
  return before - selection.equipmentIds.length - selection.rigIds.length
}

export async function loadChoices<T extends { removed_at?: string | null }>(
  path: '/rigs' | '/equipment/dex?slim=1', signal: AbortSignal, client: Pick<typeof api, 'request'> = api
) {
  const items: T[] = []
  let offset = 0
  const base = path + (path.includes('?') ? '&' : '?') + 'limit=200&offset='
  for (;;) {
    const page = await client.request<PageResult<T>>(base + offset, { signal })
    items.push(...page.items.filter(item => !item.removed_at))
    if (!page.has_more) return items
    if (!(page.next_offset > offset)) throw new Error('列表读取不完整，请重试')
    offset = page.next_offset
  }
}

function sameIds(ids: readonly string[], original: readonly string[]) {
  return ids.length === original.length && ids.every((id, i) => id === original[i])
}

export function draftTime(draft: CatchDraft, post?: CatchRecord) {
  if (post && draft.photos.length === post.media_ids.length) {
    // Reordering the same photos does not replace a historical timestamp.
    const selected = new Set(draft.photos.map(photo => photo.media_id))
    if (post.media_ids.every(id => selected.has(id))) {
      return { occurred_at: post.occurred_at, ended_at: post.ended_at }
    }
  }
  return catchTimeRange(draft.photos.map(photo => photo.metadata?.time))
}

function measurement(value: string) {
  return value.trim() === '' ? null : Number(value)
}

function fields(draft: CatchDraft) {
  return {
    preset_species_id: draft.speciesId, owner_id: draft.ownerId, marker_id: draft.marker?.id ?? null,
    equipment_ids: [...draft.equipmentIds], rig_ids: [...draft.rigIds],
    note: draft.note, length_cm: measurement(draft.length), weight_g: measurement(draft.weight)
  }
}

export function catchError(draft: CatchDraft, owners: readonly Owner[], post?: CatchRecord) {
  if (!draft.photos.length) return '渔获至少需要一张图片'
  if (draft.ownerId && !owners.some(owner => owner.id === draft.ownerId)) return '请选择有效角色'
  return catchWriteError({ ...fields(draft), media_ids: draft.photos.map(photo => photo.key) }, !post)
}

export async function saveCatch(
  draft: CatchDraft, owners: readonly Owner[], post: CatchRecord | undefined,
  write: ReturnType<typeof createMapWriter>, upload = uploadDraft
) {
  const error = catchError(draft, owners, post)
  if (error) throw new Error(error)
  for (const [i, photo] of draft.photos.entries()) {
    if (!photo.media_id) draft.photos[i] = await upload(photo)
  }
  const images = mediaIds(draft.photos)
  const body: Partial<CatchWrite> = { ...fields(draft), media_ids: images }
  if (post) {
    // Unchanged references may point to historical objects. Leave their snapshots and times intact.
    if (sameIds(images, post.media_ids)) delete body.media_ids
    if (sameIds(draft.equipmentIds, post.equipment_ids)) delete body.equipment_ids
    if (sameIds(draft.rigIds, post.rig_ids)) delete body.rig_ids
    if (body.marker_id === post.marker_id) delete body.marker_id
    if (body.owner_id === post.owner_id) delete body.owner_id
  }
  if (body.media_ids) body.offset_minutes = -new Date().getTimezoneOffset()
  if (post) return write<{ id: string }>('/catches/' + encodeURIComponent(post.id), 'PATCH', body)
  return editorWriter(write, draft)<{ id: string }>('/catches', 'POST', body)
}
