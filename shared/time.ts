// P2-2: Native iPhone-style relative time formatting, grouping, and datetime-local helpers.

export function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function pad2(n: number) {
  return String(n).padStart(2, '0')
}

export function parseTimestamp(value?: string | null): Date | null {
  if (!value) return null
  const trimmed = value.trim()
  if (!trimmed) return null
  // Handle YYYY-MM-DD (date-only) as local midday to avoid timezone day-shift
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed)
  if (dateOnly) {
    return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]), 12, 0, 0)
  }
  // Handle EXIF "YYYY:MM:DD HH:mm:ss"
  const exif = /^(\d{4}):(\d{2}):(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(trimmed)
  if (exif) {
    return new Date(Number(exif[1]), Number(exif[2]) - 1, Number(exif[3]), Number(exif[4] ?? 12), Number(exif[5] ?? 0), Number(exif[6] ?? 0))
  }
  const d = new Date(trimmed)
  return Number.isNaN(d.getTime()) ? null : d
}

export function hasClockTime(value?: string | null): boolean {
  if (!value) return false
  return /[T ]\d{2}:\d{2}/.test(value.trim())
}

function dayStart(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

export function formatRelativeTime(value?: string | null, now = new Date()): string {
  const d = parseTimestamp(value)
  if (!d) return ''
  const diffDays = Math.round((dayStart(now) - dayStart(d)) / 86400000)
  const clock = hasClockTime(value) ? ` ${pad2(d.getHours())}:${pad2(d.getMinutes())}` : ''
  if (diffDays === 0) return clock ? `今天${clock}` : '今天'
  if (diffDays === 1) return clock ? `昨天${clock}` : '昨天'
  if (diffDays > 1 && diffDays < 7) return `${diffDays}天前${clock}`
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日${clock}`
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`
}

export function timeGroupKey(value?: string | null, now = new Date()): { key: string; label: string } {
  const d = parseTimestamp(value)
  if (!d) return { key: '0000-00', label: '更早' }
  const diffDays = Math.round((dayStart(now) - dayStart(d)) / 86400000)
  if (diffDays === 0) return { key: '9999-today', label: '今天' }
  if (diffDays === 1) return { key: '9998-yesterday', label: '昨天' }
  if (diffDays > 1 && diffDays < 7) return { key: '9997-week', label: '本周' }
  const ym = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`
  return { key: ym, label: `${d.getFullYear()}年${d.getMonth() + 1}月` }
}

export function toDatetimeLocal(value?: string | null): string {
  const d = parseTimestamp(value) ?? new Date()
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

export function fromDatetimeLocal(value?: string | null): string | null {
  if (!value || !value.trim()) return null
  const d = parseTimestamp(value)
  return d ? d.toISOString() : null
}

export function validTimestamp(value?: string | null): boolean {
  if (!value || !value.trim()) return false
  return parseTimestamp(value) !== null
}

export interface TimeSeed {
  year: number
  season: string
  period: '早口' | '午口' | '晚口' | '夜口'
  label: string
}

// Fixed offset keeps the result independent of the host timezone. Default: UTC+08:00.
export function timeSeed(value: string | null | undefined, offsetMinutes = 480): TimeSeed | null {
  if (!value || !Number.isInteger(offsetMinutes) || Math.abs(offsetMinutes) > 840 || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return null
  if (!validDate(value.slice(0, 10))) return null
  const timestamp = Date.parse(value)
  if (!Number.isFinite(timestamp)) return null
  const date = new Date(timestamp + offsetMinutes * 60000)
  const year = date.getUTCFullYear()
  const season = ['隆冬','暮冬','初春','仲春','暮春','初夏','盛夏','暮夏','初秋','仲秋','暮秋','初冬'][date.getUTCMonth()]!
  const hour = date.getUTCHours()
  const period = hour >= 5 && hour < 11 ? '早口' : hour >= 11 && hour < 15 ? '午口' : hour >= 15 && hour < 19 ? '晚口' : '夜口'
  return {year,season,period,label:`${year} · ${season} · ${period}`}
}
