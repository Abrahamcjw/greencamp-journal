import { distanceKm, validCoordinate, type Coordinate } from '../../shared/coordinates.ts'
import type { Marker } from '../map/types.ts'
import type { MediaDraft } from './media.ts'
import { validDate } from '../../shared/time.ts'

export type MemorySourceMarker = Pick<Marker, 'id' | 'name'>

export const memoryScopes = { all: '全部回忆', regular: '普通回忆', fuzzy: '模糊的记忆' }
export interface MemoryFilterValue {
  scope?: keyof typeof memoryScopes
  from?: string
  to?: string
  markerIds?: string[]
  mode?: 'area' | 'manual' | 'all'
  areaView?: { center: [number, number]; zoom: number }
}

export function photoLocations(photos: readonly MediaDraft[]): Coordinate[] {
  const points: Coordinate[] = []
  for (const photo of photos) {
    const {lat, lon} = photo.metadata ?? {}
    if (lat != null && lon != null && validCoordinate({ lat, lon })) points.push({lat, lon})
  }
  return points
}

export function photoDistance(points: readonly Coordinate[], marker: Coordinate) {
  let distance = Infinity
  for (const point of points) distance = Math.min(distance, distanceKm(point, marker) * 1000)
  return distance
}

// Each marker is offered once if any photo is close enough. No automatic choice.
export function nearbyMarkers(photos: readonly MediaDraft[], markers: readonly Marker[]) {
  const points = photoLocations(photos)
  if (!points.length) return []
  const result: { marker: Marker; distance: number }[] = []
  for (const marker of markers) {
    if (marker.removed_at || !validCoordinate(marker)) continue
    const distance = photoDistance(points, marker)
    if (distance <= 200) result.push({ marker, distance })
  }
  return result
}

export function toggleLocation(ids: readonly string[], id: string, ensureSelected = false) {
  if (!ids.includes(id)) return [...ids, id]
  return ensureSelected ? [...ids] : ids.filter(item => item !== id)
}

export function memoryFilterParams(value: MemoryFilterValue, sourceMarkerId?: string | null) {
  const params = new URLSearchParams()
  if (!sourceMarkerId) params.set('scope', value.scope ?? 'all')
  if (value.from) params.set('from', value.from)
  if (value.to) params.set('to', value.to)
  const ids = sourceMarkerId ? [sourceMarkerId] : value.markerIds
  if (ids && !ids.length) params.set('marker_id', '')
  else for (const id of new Set(ids)) params.append('marker_id', id)
  return params
}

export function memoryFilterSummary(value: MemoryFilterValue, markers: readonly MemorySourceMarker[], sourceMarkerId?: string | null) {
  const ids = sourceMarkerId ? [sourceMarkerId] : value.markerIds
  const label = ids?.length === 1 && (sourceMarkerId || value.mode !== 'area')
    ? markers.find(m => m.id === ids[0])?.name : undefined
  return {
    title: label || (ids ? ids.length + ' 个标点' : memoryScopes[value.scope ?? 'all']),
    time: rangeLabel(value)
  }
}

export function isoDay(day: Date) {
  return [String(day.getFullYear()).padStart(4, '0'), String(day.getMonth() + 1).padStart(2, '0'), String(day.getDate()).padStart(2, '0')].join('-')
}

export type DateRange = Pick<MemoryFilterValue, 'from' | 'to'>

export function datePresets(today = new Date()): { label: string; range: DateRange }[] {
  const year = today.getFullYear(), month = today.getMonth()
  const day = (offset: number) => isoDay(new Date(year, month, today.getDate() + offset))
  const end = day(0)
  return [
    { label: '全部时间', range: {} },
    { label: '今天', range: { from: end, to: end } },
    { label: '昨天', range: { from: day(-1), to: day(-1) } },
    { label: '最近 7 天', range: { from: day(-6), to: end } },
    { label: '最近 30 天', range: { from: day(-29), to: end } },
    { label: '本月', range: { from: isoDay(new Date(year, month, 1)), to: end } },
    { label: '上月', range: { from: isoDay(new Date(year, month - 1, 1)), to: isoDay(new Date(year, month, 0)) } },
    { label: '今年', range: { from: isoDay(new Date(year, 0, 1)), to: end } }
  ]
}

export function calendarLabel(day: string, year = true) {
  const [y, m, d] = day.split('-')
  return (year ? y + '年' : '') + Number(m) + '月' + Number(d) + '日'
}

export function presetDates({from, to}: DateRange) {
  if (!from || !to) return ''
  if (from === to) return calendarLabel(from, false)
  const crossYear = from.slice(0, 4) !== to.slice(0, 4)
  return calendarLabel(from, crossYear) + ' – ' + calendarLabel(to, crossYear)
}

export function rangeDays({from, to}: DateRange) {
  // ISO date-only strings use UTC, so local clock changes do not affect the day count.
  return from && to ? (Date.parse(to) - Date.parse(from)) / 86400000 + 1 : 0
}

export function rangeLabel({from, to}: DateRange) {
  if (!from && !to) return '全部时间'
  if (!from || !to || from === to) return from || to || ''
  return from + ' 至 ' + to
}

export function validRange({from, to}: DateRange, today: string) {
  if (!from && !to) return true
  return validDate(from) && validDate(to) && from <= to && to <= today
}

export function monthDays(month: Date) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1)
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0)
  return {
    start: isoDay(first), end: isoDay(last),
    offset: (first.getDay() + 6) % 7,
    days: Array.from({length: last.getDate()}, (_, i) => isoDay(new Date(month.getFullYear(), month.getMonth(), i + 1)))
  }
}
