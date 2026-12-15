import type { MemoryPhoto, MemoryPost } from '../../shared/memory-posts.ts'
import type { MediaDraft } from './media.ts'

export type CreationType = 'route' | 'outing' | 'memory' | 'equipment' | 'rig'
export type FeedMode = 'home' | 'search' | 'place'

export function memoryPhotos(post: {photos: readonly MemoryPhoto[]}): MediaDraft[] {
  return post.photos.map(({ id, filename, time, lat, lon, width, height }) => ({
    key: id, media_id: id, filename,
    metadata: {
      time: time ?? undefined, lat: lat ?? undefined, lon: lon ?? undefined,
      width: width ?? undefined, height: height ?? undefined
    }
  }))
}

export function photoHeightRatio(photo: Pick<MemoryPhoto, 'width' | 'height'>) {
  const { width, height } = photo
  return width && height && width > 0 && height > 0 ? height / width : 0
}

// 以容器宽度的百分比计算位置，保留原排序，下一张放入较短的一列。
export function memoryBoard(posts: readonly MemoryPost[], measured: Record<string, number>) {
  const gap = 2, width = (100 - gap) / 2
  const heights = [0, 0]
  const tiles = posts.map(post => {
    const photo = post.photos[0]
    const ratio = photoHeightRatio(photo) || measured[photo.id] || 1
    const column = heights[0] <= heights[1] ? 0 : 1
    const top = heights[column]
    heights[column] += width * ratio + gap
    return { post, photo, style: {
      width: width + '%', left: column * (width + gap) + '%', marginTop: top + '%', aspectRatio: '1 / ' + ratio
    } }
  })
  return { tiles, height: Math.max(0, ...heights.map(h => h - gap)) + '%' }
}

export function memoryPageQuery(mode: FeedMode, filters: string, query: string, offset: number) {
  const params = new URLSearchParams(mode === 'home' || mode === 'place' ? filters : '')
  if (mode === 'search') params.set('q', query.trim())
  params.set('limit', '24')
  params.set('offset', String(offset))
  return '/records/posts?' + params
}

// 斜滑时略偏向换图，避免起手时的轻微纵向偏移带动列表。
export function slideAxis(dx: number, dy: number) {
  if (Math.hypot(dx, dy) < 8) return
  return Math.abs(dy) > Math.abs(dx) * 1.25 ? 'vertical' : 'horizontal'
}

export function slideTarget(index: number, count: number, dx: number, width: number, elapsed: number) {
  const flick = Math.abs(dx) > 14 && Math.abs(dx) / Math.max(1, elapsed) > 0.45
  const shift = flick || Math.abs(dx) > width * 0.2 ? -Math.sign(dx) : 0
  return Math.max(0, Math.min(count - 1, index + shift))
}
