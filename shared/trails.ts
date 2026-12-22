export const linkLabels = {markers:'标点', posts:'回忆', equipment:'装备', lists:'装备清单'} as const
export type LinkKind = keyof typeof linkLabels
export const linkKinds = Object.keys(linkLabels) as LinkKind[]
export type TrackPoint = [lon:number, lat:number]
export type TrailLink = {id:string; name:string; group_id?:string; lat?:number; lon?:number; color?:string; cover?:string; removed?:number}
export type Trail = {
  id:string; name:string; url:string; notes:string; revision:number
  speed?:(number|null)[]; heart?:(number|null)[]; location:string; track:TrackPoint[] | null; elevations:number[] | null; distance_km:number | null; ascent_m:number | null
  unlocked_on:string | null; hikers:string; media_ids:string[]
} & Record<LinkKind,TrailLink[]>
export type TrailScope = {markerId?:string; equipmentId?:string; rigId?:string; postId?:string; name?:string; trailId?:string}

export function trailUrl(value:string) {
  const text = value.trim()
  if (!/^https:\/\//i.test(text) || /[\s\\]/.test(text)) return ''
  try {
    const url = new URL(text)
    if (url.username || url.password || url.port || url.pathname === '/') return ''
    if (!/^(?:[a-z0-9-]+\.)*2bulu\.com$/i.test(url.hostname)) return ''
    return url.href
  } catch { return '' }
}

export function trailQuery(scope:TrailScope = {}, q = '') {
  const params = new URLSearchParams()
  if (q.trim()) params.set('q', q.trim())
  for (const key of ['markerId','equipmentId','rigId','postId','trailId'] as const) {
    if (scope[key]) params.set(key, scope[key])
  }
  return '/trails?' + params
}
