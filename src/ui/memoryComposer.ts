import { api, ApiError } from '../api/client.ts'
import { mediaIds, uploadDraft, type MediaDraft } from './media.ts'
import { nearbyMarkers, photoLocations } from './memoryLocation.ts'
import { memoryPhotos } from './memoryFeed.ts'
import { validDate, parseTimestamp, toDatetimeLocal } from '../../shared/time.ts'
import type { MemoryPost, MemoryPostCreate } from '../../shared/memory-posts.ts'
import type { Marker, MediaLibraryItem } from '../map/types.ts'

export type PhotoMarker = Pick<Marker, 'name' | 'id'>
export type DraftPhoto = MediaDraft & { marker?: PhotoMarker | null }

export interface MemoryDraft {
  key: string
  id?: string
  date: string | null
  dateEdited?: boolean
  photos: DraftPhoto[]
  coverKey?: string
  body: string
  pendingKey?: string
}

export function editMemory(post: MemoryPost): MemoryDraft {
  return {
    key: post.id, id: post.id, date: post.date, body: post.body,
    coverKey: post.cover_media_id, dateEdited: true,
    photos: memoryPhotos(post).map((photo,i) => {
      const {marker_id,marker_name} = post.photos[i]
      return {...photo, marker: marker_id ? {id:marker_id,name:marker_name || '原标点'} : null}
    })
  }
}

export function fromLibrary(item: MediaLibraryItem): MediaDraft {
  return {
    key: item.media_id, media_id: item.media_id, filename: item.filename,
    metadata: {
      width: item.width ?? undefined, height: item.height ?? undefined,
      time: item.time ?? undefined, lat: item.lat ?? undefined, lon: item.lon ?? undefined
    }
  }
}

export function photoDate(time?: string): string | null {
  if (!time || !validDate(time.slice(0, 10)) || !parseTimestamp(time)) return null
  // Keep the camera's calendar day. File modification times arrive in UTC.
  return time.endsWith('Z') ? toDatetimeLocal(time).slice(0, 10) : time.slice(0, 10)
}

export function refreshDate(draft: MemoryDraft) {
  if (draft.dateEdited || draft.id) return
  let first: string | null = null
  for (const photo of draft.photos) {
    const date = photoDate(photo.metadata?.time)
    if (date && (!first || date < first)) first = date
  }
  draft.date = first
}

export function appendPhotos(draft: MemoryDraft, photos: readonly MediaDraft[], markers: readonly Marker[]) {
  for (const photo of photos) {
    const nearest = nearbyMarkers([photo], markers).sort((a,b) =>
      a.distance - b.distance || a.marker.id.localeCompare(b.marker.id))[0]?.marker
    draft.photos.push({...photo, marker: nearest ? {id:nearest.id, name:nearest.name} : null})
  }
  refreshDate(draft)
}

export function photoPlaces(photos: readonly DraftPhoto[]) {
  const places = new Map<string, {key: string; name: string; photos: DraftPhoto[]}>()
  for (const photo of photos) {
    const point = photoLocations([photo])[0]
    const key = photo.marker ? 'marker:' + photo.marker.id : point ? 'gps:' + point.lat + ',' + point.lon : 'unset'
    const name = photo.marker?.name || (point ? '拍摄位置' : '地点未设置')
    let place = places.get(key)
    if (!place) {
      place = {key, name, photos: []}
      places.set(key,place)
    }
    place.photos.push(photo)
  }
  return [...places.values()]
}

export function postBody(draft: MemoryDraft): MemoryPostCreate {
  const ids = mediaIds(draft.photos)
  if (!ids.length) throw new Error('请至少选择一张图片')
  const locations = new Map<string,string|null>()
  for (const photo of draft.photos) {
    if (photo.media_id && !locations.has(photo.media_id)) locations.set(photo.media_id, photo.marker?.id ?? null)
  }
  const cover = draft.photos.find(photo => photo.key === draft.coverKey)?.media_id
  return {
    photo_marker_ids: ids.map(id => locations.get(id) ?? null), date: draft.date, body: draft.body,
    media_ids: ids, cover_media_id: cover ?? ids[0]
  }
}

export async function publishMemory(
  draft: MemoryDraft,
  upload = uploadDraft,
  client: Pick<typeof api, 'request'> = api,
  signal?: AbortSignal
) {
  if (!draft.photos.length) throw new Error('请至少选择一张图片')
  for (const [index, photo] of draft.photos.entries()) {
    if (!photo.media_id) {
      signal?.throwIfAborted()
      draft.photos[index] = await upload(photo, signal)
    }
  }
  signal?.throwIfAborted()
  const body = postBody(draft)
  draft.pendingKey ??= crypto.randomUUID()
  try {
    await client.request(draft.id ? '/records/posts/' + encodeURIComponent(draft.id) : '/records/posts', {
      method: draft.id ? 'PATCH' : 'POST', body, requestKey: draft.pendingKey, signal
    })
    draft.pendingKey = undefined
  } catch (error) {
    // A lost response may have followed a successful commit. Keep the key and payload for retry.
    if (error instanceof ApiError && [400, 404, 409, 422].includes(error.status)) draft.pendingKey = undefined
    throw error
  }
}
