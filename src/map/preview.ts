import type { MemoryPostPage } from '../../shared/memory-posts.ts'
import { type MarkerKind } from '../../shared/markers.ts'
import { api } from '../api/client.ts'
import { equipmentReads } from '../equipment/api.ts'
import { applyLibraryScope, libraryParams, type LibraryScope } from '../equipment/library.ts'
import { allCatchRecords, usageScope } from '../equipment/detail.ts'
import { catchParams } from '../ui/catchFilters.ts'
import type { MediaDraft } from '../ui/media.ts'
import { memoryPageQuery, memoryPhotos } from '../ui/memoryFeed.ts'
import { memoryFilterParams } from '../ui/memoryLocation.ts'
import { navModuleLabels } from '../ui/navigationStack.ts'
import type { Marker } from './types.ts'

const tabs = [
  {kind: 'memory', label: navModuleLabels.records, icon: 'album'},
  {kind: 'trail', label: '路线', icon: 'hike'},
  {kind: 'equipment', label: '装备', icon: 'backpack'},
  {kind: 'rig', label: '清单', icon: 'link'},
] as const
export type PreviewTab = typeof tabs[number]
export type MapSource = Pick<LibraryScope, 'equipmentId' | 'rigId' | 'speciesId' | 'name'>

export function markerTabs(kind: MarkerKind) {
  return tabs
}

export function markerPage(kind: MarkerKind, page: number) {
  return Number.isInteger(page) && page > 0 && page <= markerTabs(kind).length ? page : 0
}

export function markerScope(marker: Pick<Marker, 'id' | 'name'>, source?: MapSource): LibraryScope {
  const point = {markerId: marker.id, name: marker.name}
  if (!source) return point
  const {equipmentId, rigId, speciesId} = source
  return {...point, equipmentId, rigId, speciesId, sourceName: source.name}
}

export async function refreshMapSource(source: MapSource, signal: AbortSignal) {
  // Count all matching catches, including those without a marker. A selected point only narrows the detail.
  const params = catchParams({}, '', undefined, 1, 200, source)
  return usageScope(await allCatchRecords(params, signal))
}

const previewLimit = 9
const angles = [-4.2, 3.4, -2.6, 4.0, -3.5, 2.4, -2.0, 3.6, -3.1]
export function polaroidStyle(index: number, total: number) {
  return {'--tilt': (total === 1 ? -1 : angles[index % angles.length]) + 'deg'}
}

export async function previewPhotos(kind: PreviewTab['kind'], scope: LibraryScope, signal: AbortSignal) {
  if (!scope.markerId) return []
  const photos = new Map<string, MediaDraft>()
  function add(photo?: MediaDraft) {
    if (photo?.media_id && !photos.has(photo.media_id)) photos.set(photo.media_id, photo)
  }
  if (kind === 'memory') {
    const filters = memoryFilterParams({}, scope.markerId)
    const page = await api.request<MemoryPostPage>(memoryPageQuery('home', filters.toString(), '', 0), {signal})
    for (const post of page.items) {
      memoryPhotos({photos:post.photos.filter(photo => photo.marker_id === scope.markerId)}).forEach(add)
      if (photos.size >= previewLimit) break
    }
  } else if (kind === 'trail') return []
  else {
    const params = applyLibraryScope(libraryParams({}, '', 24), scope)
    const page = await equipmentReads().browse(kind, params, signal)
    for (const item of page.items) {
      const id = 'cover_media_id' in item ? item.cover_media_id || item.media_ids[0] : item.main_media_id
      if (id) add({key: id, media_id: id})
    }
  }
  return [...photos.values()].slice(0, previewLimit)
}
