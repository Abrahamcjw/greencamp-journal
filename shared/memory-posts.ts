import { validDate } from './time.ts'

export interface MemoryPostCreate {
  marker_id?: string | null
  photo_marker_ids?: (string | null)[]
  date?: string | null
  body?: string
  media_ids: string[]
  cover_media_id?: string
}

export type MemoryPostPatch = Partial<MemoryPostCreate> & { liked?: boolean }

export interface MemoryPhoto {
  id: string
  filename: string | null
  time: string | null
  width: number | null
  height: number | null
  lat: number | null
  lon: number | null
}

export interface LocatedPhoto extends MemoryPhoto {
  marker_id: string | null
  marker_name: string | null
}

export interface MemoryPost extends Required<Omit<MemoryPostCreate, 'photo_marker_ids'>> {
  trails?: {id:string;name:string}[]
  photos: LocatedPhoto[]
  id: string
  marker_name: string | null
  created_at: string
  liked: boolean
  like_count: number
  fuzzy: boolean
}

export interface MemoryPostPage {
  items: MemoryPost[]
  total: number
  has_more: boolean
  next_offset: number
}

export const memoryPostFields = ['marker_id', 'photo_marker_ids', 'date', 'body', 'media_ids', 'cover_media_id'] as const
export const memoryPostPatchFields = [...memoryPostFields, 'liked'] as const

export function isMemoryPostId(id: unknown): id is string {
  return typeof id === 'string' && id.length <= 128 && !!id.trim()
}

export function memoryPostError(data: Record<string, unknown>, creating: boolean): string | null {
  if (data.marker_id != null && !isMemoryPostId(data.marker_id)) return '标点编号无效'
  if (data.date != null && !validDate(data.date)) return '回忆日期无效'
  if (data.body !== undefined && typeof data.body !== 'string') return '回忆正文无效'
  if (data.liked !== undefined && (creating || typeof data.liked !== 'boolean')) return '喜欢状态无效'
  if (data.cover_media_id !== undefined && !isMemoryPostId(data.cover_media_id)) return '封面编号无效'
  const ids = data.media_ids
  const places = data.photo_marker_ids
  if (places !== undefined && (data.marker_id !== undefined || !Array.isArray(ids) ||
      !Array.isArray(places) || places.length !== ids.length ||
      places.some(id => id !== null && !isMemoryPostId(id)))) return '请逐张指定图片地点'
  if (creating || ids !== undefined) {
    if (!Array.isArray(ids) || !ids.length) return '回忆至少要有一张图片'
    if (!ids.every(isMemoryPostId) || new Set(ids).size !== ids.length) return '图片编号无效或重复'
    if (data.cover_media_id !== undefined && !ids.includes(data.cover_media_id)) return '封面须选用本篇图片'
  }
  return null
}
