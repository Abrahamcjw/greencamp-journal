import { gcjToWgs, isAmenityType, validCoordinate, wgsToGcj, type AmenityType, type Coordinate, type NearbyAmenity, type PlaceCategory, type PlaceResult } from '../shared/coordinates.ts'
import type { Env } from './env.ts'
import { AppError, json } from './errors.ts'

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>

interface AmapTip {
  id?: string | string[]
  name?: string
  district?: string
  address?: string | string[]
  location?: string | string[]
  typecode?: string
}

interface AmapPoi {
  id?: string
  name?: string
  type?: string
  location?: string
  pname?: string
  cityname?: string
  adname?: string
  address?: string | string[]
  distance?: string | number
  tel?: string | string[]
}

const AMENITY_QUERY: Record<AmenityType, { label: string; types?: string; keywords?: string; defaultRadius: number }> = {
  parking: { label: '停车场', types: '150900', defaultRadius: 3000 },
  toilet: { label: '公共厕所', types: '200300', defaultRadius: 3000 },
  store: { label: '便利店', types: '060200|060400', defaultRadius: 3000 },
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] }
  properties?: {
    osm_id?: number | string
    osm_type?: string
    osm_key?: string
    osm_value?: string
    name?: string
    country?: string
    state?: string
    city?: string
    county?: string
    district?: string
    street?: string
  }
}

interface OsmItem {
  place_id?: number | string
  lat?: string
  lon?: string
  name?: string
  class?: string
  type?: string
  display_name?: string
}

function inferCategory(text: string): PlaceCategory {
  const s = text.toLowerCase()
  if (/停车|parking/.test(s)) return 'parking'
  if (/露营|营地|camp/.test(s)) return 'camp'
  if (/水库|湖|河|江|溪|湾|塘|湿地|水系|水库|water|river|lake|reservoir|bay|wetland|stream/.test(s)) return 'water'
  if (/公园|景区|风景区|山|森林|绿地|park|nature|forest|peak|garden/.test(s)) return 'park'
  return 'pin'
}

function joinUnique(parts: (string | undefined)[]): string {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of parts) {
    const text = raw?.trim()
    if (!text || seen.has(text)) continue
    seen.add(text)
    out.push(text)
  }
  return out.join(' · ')
}

async function queryAmapTips(q: string, key: string, center: Coordinate | null, fetcher: Fetcher): Promise<PlaceResult[]> {
  const params = new URLSearchParams({
    key,
    keywords: q,
    datatype: 'poi',
  })
  if (center && validCoordinate(center)) {
    const gcj = wgsToGcj(center)
    params.set('location', `${gcj.lon.toFixed(5)},${gcj.lat.toFixed(5)}`)
  }
  const res = await fetcher(`https://restapi.amap.com/v3/assistant/inputtips?${params.toString()}`, {
    signal: AbortSignal.timeout(2500),
  })
  if (!res.ok) throw new Error('AMAP_TIPS_HTTP_' + res.status)
  const data = (await res.json()) as { status?: string; tips?: AmapTip[] }
  if (data.status !== '1' || !Array.isArray(data.tips)) throw new Error('AMAP_TIPS_STATUS')
  const items: PlaceResult[] = []
  for (const tip of data.tips) {
    const name = tip.name?.trim()
    if (!name || typeof tip.location !== 'string') continue
    const loc = tip.location.split(',')
    if (loc.length !== 2) continue
    const gcj = { lat: Number(loc[1]), lon: Number(loc[0]) }
    if (!validCoordinate(gcj)) continue
    const wgs = gcjToWgs(gcj)
    const addrField = typeof tip.address === 'string' ? tip.address : ''
    const address = joinUnique([tip.district, addrField])
    const tipId = typeof tip.id === 'string' && tip.id ? tip.id : `${wgs.lat.toFixed(5)},${wgs.lon.toFixed(5)}`
    items.push({
      id: 'amap:' + tipId,
      name,
      address,
      lat: wgs.lat,
      lon: wgs.lon,
      source: 'amap',
      category: inferCategory(`${tip.typecode ?? ''} ${name}`),
    })
    if (items.length >= 8) break
  }
  return items
}

async function queryAmap(q: string, key: string, fetcher: Fetcher): Promise<PlaceResult[]> {
  const params = new URLSearchParams({
    key,
    keywords: q,
    offset: '8',
    page: '1',
    extensions: 'base',
  })
  const res = await fetcher(`https://restapi.amap.com/v3/place/text?${params.toString()}`, {
    signal: AbortSignal.timeout(2500),
  })
  if (!res.ok) throw new Error('AMAP_HTTP_' + res.status)
  const data = (await res.json()) as { status?: string; pois?: AmapPoi[] }
  if (data.status !== '1' || !Array.isArray(data.pois)) throw new Error('AMAP_STATUS')
  const items: PlaceResult[] = []
  for (const poi of data.pois) {
    const name = poi.name?.trim()
    const loc = poi.location?.split(',')
    if (!name || !loc || loc.length !== 2) continue
    const gcj = { lat: Number(loc[1]), lon: Number(loc[0]) }
    if (!validCoordinate(gcj)) continue
    const wgs = gcjToWgs(gcj)
    const addrField = typeof poi.address === 'string' ? poi.address : ''
    const address = joinUnique([poi.pname, poi.cityname, poi.adname, addrField])
    items.push({
      id: 'amap:' + (poi.id || `${wgs.lat.toFixed(5)},${wgs.lon.toFixed(5)}`),
      name,
      address,
      lat: wgs.lat,
      lon: wgs.lon,
      source: 'amap',
      category: inferCategory(`${poi.type ?? ''} ${name}`),
    })
  }
  return items
}

async function queryPhoton(q: string, center: Coordinate | null, fetcher: Fetcher): Promise<PlaceResult[]> {
  const params = new URLSearchParams({ q, limit: '8' })
  if (center && validCoordinate(center)) {
    params.set('lat', String(center.lat))
    params.set('lon', String(center.lon))
  }
  const res = await fetcher(`https://photon.komoot.io/api/?${params.toString()}`, {
    headers: { 'User-Agent': 'GreencampJournal/1.0 (+https://camping.606935.xyz)' },
    signal: AbortSignal.timeout(2500),
  })
  if (!res.ok) throw new Error('PHOTON_HTTP_' + res.status)
  const data = (await res.json()) as { features?: PhotonFeature[] }
  if (!Array.isArray(data.features)) return []
  const items: PlaceResult[] = []
  for (const f of data.features) {
    const coords = f.geometry?.coordinates
    const p = f.properties
    if (!coords || coords.length < 2 || !p) continue
    const coord = { lat: Number(coords[1]), lon: Number(coords[0]) }
    if (!validCoordinate(coord)) continue
    const name = p.name?.trim() || p.street?.trim() || p.city?.trim()
    if (!name) continue
    const address = joinUnique([p.state, p.city, p.county, p.district, p.street === name ? undefined : p.street])
    items.push({
      id: 'photon:' + String(p.osm_type ?? 'n') + String(p.osm_id ?? `${coord.lat.toFixed(5)},${coord.lon.toFixed(5)}`),
      name,
      address,
      lat: coord.lat,
      lon: coord.lon,
      source: 'osm',
      category: inferCategory(`${p.osm_key ?? ''} ${p.osm_value ?? ''} ${name}`),
    })
  }
  return items
}

async function queryOsm(q: string, center: Coordinate | null, fetcher: Fetcher): Promise<PlaceResult[]> {
  const params = new URLSearchParams({
    format: 'jsonv2',
    q,
    limit: '8',
    addressdetails: '1',
    'accept-language': 'zh-CN,zh,en',
  })
  if (center && validCoordinate(center)) {
    const d = 0.5
    params.set('viewbox', `${center.lon - d},${center.lat + d},${center.lon + d},${center.lat - d}`)
  }
  const res = await fetcher(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
    headers: { 'User-Agent': 'GreencampJournal/1.0 (+https://camping.606935.xyz)' },
    signal: AbortSignal.timeout(3000),
  })
  if (!res.ok) throw new Error('OSM_HTTP_' + res.status)
  const list = (await res.json()) as OsmItem[]
  if (!Array.isArray(list)) return []
  const items: PlaceResult[] = []
  for (const item of list) {
    const coord = { lat: Number(item.lat), lon: Number(item.lon) }
    if (!validCoordinate(coord)) continue
    const display = (item.display_name ?? '').trim()
    const parts = display.split(',').map(s => s.trim()).filter(Boolean)
    const name = item.name?.trim() || parts[0] || q
    const address = parts.length > 1 ? parts.slice(parts[0] === name ? 1 : 0).join(' · ') : display
    items.push({
      id: 'osm:' + String(item.place_id ?? `${coord.lat.toFixed(5)},${coord.lon.toFixed(5)}`),
      name,
      address,
      lat: coord.lat,
      lon: coord.lon,
      source: 'osm',
      category: inferCategory(`${item.class ?? ''} ${item.type ?? ''} ${name}`),
    })
  }
  return items
}

export async function geocodePlaces(request: Request, env: Env, fetcher: Fetcher = fetch): Promise<Response> {
  const url = new URL(request.url)
  const q = (url.searchParams.get('q') ?? '').trim()
  if (!q) return json({ items: [] })
  if ([...q].length > 80) throw new AppError(400, 'INVALID_INPUT', '搜索关键词过长')

  const latParam = url.searchParams.get('lat')
  const lonParam = url.searchParams.get('lon')
  const center =
    latParam !== null && lonParam !== null && latParam !== '' && lonParam !== ''
      ? { lat: Number(latParam), lon: Number(lonParam) }
      : null
  const validCenter = center && validCoordinate(center) ? center : null

  const cache = typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined
  const gridLat = validCenter ? (Math.round(validCenter.lat * 5) / 5).toFixed(1) : ''
  const gridLon = validCenter ? (Math.round(validCenter.lon * 5) / 5).toFixed(1) : ''
  const cacheKey = cache ? new Request(`https://geocode.cache.local/v3?q=${encodeURIComponent(q)}&lat=${gridLat}&lon=${gridLon}`) : null
  if (cache && cacheKey) {
    const hit = await cache.match(cacheKey)
    if (hit) return new Response(hit.body, hit)
  }

  const respond = (items: PlaceResult[]) => {
    const payload = JSON.stringify({ items })
    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300, stale-while-revalidate=600' }
    if (cache && cacheKey && items.length) {
      void Promise.resolve(cache.put(cacheKey, new Response(payload, { headers }))).catch(() => {})
    }
    return new Response(payload, { status: 200, headers })
  }

  const amapKey = env.AMAP_KEY?.trim()
  let anySucceeded = false
  if (amapKey) {
    try {
      const items = await queryAmapTips(q, amapKey, validCenter, fetcher)
      anySucceeded = true
      if (items.length) return await respond(items)
    } catch {}
    try {
      const items = await queryAmap(q, amapKey, fetcher)
      anySucceeded = true
      if (items.length) return await respond(items)
    } catch {}
  }

  try {
    const items = await queryPhoton(q, validCenter, fetcher)
    anySucceeded = true
    if (items.length) return await respond(items)
  } catch {}

  try {
    const items = await queryOsm(q, validCenter, fetcher)
    return await respond(items)
  } catch {
    if (anySucceeded) return json({ items: [] })
    throw new AppError(502, 'GEOCODE_UNAVAILABLE', '地图地点搜索暂时不可用')
  }
}

async function queryAmapAround(center: Coordinate, type: AmenityType, radius: number, key: string, fetcher: Fetcher): Promise<NearbyAmenity[]> {
  const cfg = AMENITY_QUERY[type]
  const gcjCenter = wgsToGcj(center)
  const params = new URLSearchParams({
    key,
    location: `${gcjCenter.lon.toFixed(6)},${gcjCenter.lat.toFixed(6)}`,
    radius: String(radius),
    sortrule: 'distance',
    offset: '12',
    page: '1',
    extensions: 'base',
  })
  if (cfg.types) params.set('types', cfg.types)
  if (cfg.keywords) params.set('keywords', cfg.keywords)

  const res = await fetcher(`https://restapi.amap.com/v3/place/around?${params.toString()}`, {
    signal: AbortSignal.timeout(3000),
  })
  if (!res.ok) throw new Error('AMAP_AROUND_HTTP_' + res.status)
  const data = (await res.json()) as { status?: string; info?: string; pois?: AmapPoi[] }
  if (data.status !== '1' || !Array.isArray(data.pois)) throw new Error('AMAP_AROUND_STATUS_' + (data.info ?? ''))

  const items: NearbyAmenity[] = []
  for (const poi of data.pois) {
    const name = poi.name?.trim()
    const loc = poi.location?.split(',')
    if (!name || !loc || loc.length !== 2) continue
    const gcj = { lat: Number(loc[1]), lon: Number(loc[0]) }
    if (!validCoordinate(gcj)) continue
    const wgs = gcjToWgs(gcj)
    const addrField = typeof poi.address === 'string' ? poi.address : ''
    const address = joinUnique([poi.adname, addrField]) || joinUnique([poi.cityname, poi.pname])
    const dist = Number(poi.distance)
    const distance_m = Number.isFinite(dist) && dist >= 0 ? Math.round(dist) : 0
    const rawType = typeof poi.type === 'string' ? poi.type.split(';').filter(Boolean).pop() : ''
    const tel = typeof poi.tel === 'string' && poi.tel.trim() ? poi.tel.trim() : undefined
    items.push({
      id: 'amap:' + (poi.id || `${wgs.lat.toFixed(5)},${wgs.lon.toFixed(5)}`),
      name,
      address,
      lat: wgs.lat,
      lon: wgs.lon,
      distance_m,
      amenity: type,
      type_label: rawType || cfg.label,
      source: 'amap',
      ...(tel ? { tel } : {}),
    })
  }
  return items
}

export async function nearbyAmenities(request: Request, env: Env, fetcher: Fetcher = fetch): Promise<Response> {
  const url = new URL(request.url)
  const lat = Number(url.searchParams.get('lat'))
  const lon = Number(url.searchParams.get('lon'))
  if (!url.searchParams.get('lat') || !url.searchParams.get('lon') || !validCoordinate({ lat, lon })) {
    throw new AppError(400, 'INVALID_COORDINATE', '请提供有效的经纬度坐标')
  }
  const rawType = (url.searchParams.get('type') ?? 'parking').trim()
  if (!isAmenityType(rawType)) {
    throw new AppError(400, 'INVALID_INPUT', '不支持的周边配套类型')
  }
  const rawRadius = url.searchParams.get('radius')
  const parsedRadius = rawRadius ? Number(rawRadius) : AMENITY_QUERY[rawType].defaultRadius
  const radius = Number.isFinite(parsedRadius) ? Math.max(500, Math.min(15000, Math.round(parsedRadius))) : AMENITY_QUERY[rawType].defaultRadius

  const amapKey = env.AMAP_KEY?.trim()
  if (!amapKey) {
    throw new AppError(503, 'AMAP_KEY_REQUIRED', '未配置高德 Web 服务 Key，暂无法搜索周边配套')
  }

  const cache = typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined
  const gridLat = (Math.round(lat * 200) / 200).toFixed(3)
  const gridLon = (Math.round(lon * 200) / 200).toFixed(3)
  const cacheKey = cache ? new Request(`https://nearby.cache.local/v1?lat=${gridLat}&lon=${gridLon}&type=${rawType}&radius=${radius}`) : null
  if (cache && cacheKey) {
    const hit = await cache.match(cacheKey)
    if (hit) return new Response(hit.body, hit)
  }

  try {
    const items = await queryAmapAround({ lat, lon }, rawType, radius, amapKey, fetcher)
    const body = { items, type: rawType, radius }
    const payload = JSON.stringify(body)
    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=600, stale-while-revalidate=600' }
    if (cache && cacheKey) {
      void Promise.resolve(cache.put(cacheKey, new Response(payload, { headers }))).catch(() => {})
    }
    return new Response(payload, { status: 200, headers })
  } catch {
    throw new AppError(502, 'NEARBY_UNAVAILABLE', '高德周边搜索暂时不可用，请稍后重试')
  }
}
