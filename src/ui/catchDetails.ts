import { catchStamp, type CatchRecord } from '../../shared/catches.ts'
import { validCoordinate } from '../../shared/coordinates.ts'
import { toDatetimeLocal } from '../../shared/time.ts'
import { markerKinds, type Marker } from '../map/types.ts'

export function ownerInitial(name?: string | null) {
  return Array.from(name?.trim() || '佚名')[0]
}

// EXIF offsets preserve the local day of capture. File modification times arrive in UTC.
function stamp(value?: string | null) {
  const parsed = catchStamp(value)
  if (!parsed) return null
  const local = parsed.value.endsWith('Z') ? toDatetimeLocal(parsed.value) : parsed.value
  const day = local.slice(0, 10)
  const [year, month, date] = day.split('-')
  return {
    day, year, short: Number(month) + '.' + Number(date),
    full: year + '年' + month + '月' + date + '日',
    clock: local.slice(11, 16)
  }
}

export function catchTime(start?: string | null, end?: string | null) {
  const a = stamp(start), b = stamp(end)
  if (!a || b && a.year !== b.year) return { date: '', time: '' }
  if (b && a.day !== b.day) {
    return { date: a.full + ' 至 ' + b.full, time: [a.clock, b.clock].filter(Boolean).join('--') }
  }
  return { date: a.full, time: b?.clock && b.clock !== a.clock ? a.clock + '--' + b.clock : a.clock }
}

export function catchDay(post: CatchRecord) {
  const start = stamp(post.occurred_at), end = stamp(post.ended_at)
  return !start || end && start.year !== end.year ? '' : start.short
}

export function photoClock(post: CatchRecord, index: number) {
  if (post.photos.length < 2) return ''
  const current = stamp(post.photos[index]?.time)
  const start = stamp(post.occurred_at), end = stamp(post.ended_at)
  if (!current?.clock || !start || end && start.year !== end.year) return ''
  return (end && start.day !== end.day ? current.short + ' ' : '') + current.clock
}

export function unlockDate(post: CatchRecord) {
  return stamp(post.occurred_at)?.day.replaceAll('-', '.') || ''
}

export function catchCover(record: CatchRecord) {
  const id = record.cover_media_id || record.media_ids[0]
  return id ? { key: id, media_id: id } : undefined
}

function compareNewest(a: CatchRecord, b: CatchRecord) {
  const t1 = catchStamp(a.occurred_at), t2 = catchStamp(b.occurred_at)
  if (t1 && t2 && t1.ms !== t2.ms) return t2.ms - t1.ms
  if (!!t1 !== !!t2) return t1 ? -1 : 1
  return (b.created_at || '').localeCompare(a.created_at || '')
}

export function catchStats(input: readonly CatchRecord[]) {
  const records = [...input].sort(compareNewest)
  const owners = new Map<string, { id: string; name: string; count: number; unlocked: string }>()
  let first: CatchRecord | null = null
  let longest: CatchRecord | null = null
  let heaviest: CatchRecord | null = null
  for (const item of records) {
    const date = unlockDate(item)
    if (date) first = item
    if (item.length_cm != null && item.length_cm > (longest?.length_cm ?? -1)) longest = item
    if (item.weight_g != null && item.weight_g > (heaviest?.weight_g ?? -1)) heaviest = item
    const id = item.owner_id || ''
    const owner = owners.get(id) || { id, name: item.owner_name || '佚名', count: 0, unlocked: '' }
    owner.count++
    if (date) owner.unlocked = date
    owners.set(id, owner)
  }
  const weight = heaviest?.weight_g
  const pb = longest ? 'PB ' + longest.length_cm + 'cm'
    : weight != null ? 'PB ' + (weight >= 1000 ? (weight / 1000).toFixed(2) + 'kg' : weight + 'g') : ''
  return { records, first, longest, heaviest, owners: [...owners.values()], pb }
}

export function catchMarker(item: CatchRecord): Marker | undefined {
  const { marker_id: id, marker_kind: kind, marker_lat: lat, marker_lon: lon } = item
  if (item.marker_removed_at || !id || !kind || !markerKinds[kind] || !item.marker_name || !item.marker_color ||
    lat == null || lon == null || !validCoordinate({ lat, lon })) return
  return {
    id, kind, lat, lon, name: item.marker_name, color: item.marker_color,
    group_id: item.marker_group_id || '', thumbnail_media_id: null, removed_at: null
  }
}

export function catchMarkers(records: readonly CatchRecord[]) {
  const markers = new Map<string, Marker>()
  for (const item of records) {
    if (item.marker_id && markers.has(item.marker_id)) continue
    const marker = catchMarker(item)
    if (marker) markers.set(marker.id, marker)
  }
  return [...markers.values()]
}
