export interface Coordinate { lat:number; lon:number }
export type PlaceCategory = 'water' | 'park' | 'parking' | 'camp' | 'pin'
export interface PlaceResult extends Coordinate { id:string; name:string; address:string; source:'amap'|'osm'; category?:PlaceCategory }
export const AMENITY_TYPES = ['parking', 'toilet', 'store'] as const
export type AmenityType = (typeof AMENITY_TYPES)[number]
export function isAmenityType(value:string):value is AmenityType {
  return (AMENITY_TYPES as readonly string[]).includes(value)
}
export interface NearbyAmenity extends Coordinate {
  id:string
  name:string
  address:string
  distance_m:number
  amenity:AmenityType
  type_label:string
  source:'amap'
  tel?:string
}
export interface NearbyPhoto extends Coordinate {
  id: string
  name: string
  distance_m: number
  amenity: 'camera'
  photos: number
}
export type NearbyPlace = NearbyAmenity | NearbyPhoto

export function validCoordinate(p:Coordinate):boolean {
  return Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&Math.abs(p.lat)<=90&&Math.abs(p.lon)<=180
}
const pi=Math.PI,a=6378245,ee=0.006693421622965943
function outside({lat,lon}:Coordinate){return lon<72.004||lon>137.8347||lat<0.8293||lat>55.8271}
function offset({lat,lon}:Coordinate):Coordinate {
  const x=lon-105,y=lat-35
  const base=(20*Math.sin(6*x*pi)+20*Math.sin(2*x*pi))*2/3
  const dy=-100+2*x+3*y+.2*y*y+.1*x*y+.2*Math.sqrt(Math.abs(x))+base+(20*Math.sin(y*pi)+40*Math.sin(y*pi/3))*2/3+(160*Math.sin(y*pi/12)+320*Math.sin(y*pi/30))*2/3
  const dx=300+x+2*y+.1*x*x+.1*x*y+.1*Math.sqrt(Math.abs(x))+base+(20*Math.sin(x*pi)+40*Math.sin(x*pi/3))*2/3+(150*Math.sin(x*pi/12)+300*Math.sin(x*pi/30))*2/3
  const r=lat*pi/180,m=1-ee*Math.sin(r)**2,s=Math.sqrt(m)
  return {lat:dy*180/(a*(1-ee)/(m*s)*pi),lon:dx*180/(a/s*Math.cos(r)*pi)}
}
export function wgsToGcj(p:Coordinate):Coordinate {
  if(!validCoordinate(p))throw new RangeError('坐标无效')
  if(outside(p))return {...p}
  const d=offset(p)
  return {lat:p.lat+d.lat,lon:p.lon+d.lon}
}
export function gcjToWgs(p:Coordinate):Coordinate {
  if(!validCoordinate(p))throw new RangeError('坐标无效')
  if(outside(p))return {...p}
  let q={...p}
  for(let i=0;i<12;i++){
    const estimate=wgsToGcj(q),dy=estimate.lat-p.lat,dx=estimate.lon-p.lon
    q={lat:q.lat-dy,lon:q.lon-dx}
    if(Math.max(Math.abs(dx),Math.abs(dy))<1e-9)break
  }
  return q
}
// Explicit latitude-first input; Amap / GCJ-02 prefix identifies the datum, not a different field order.
export function parseCoordinate(input:string):Coordinate|null {
  const match=/^\s*(?:(高德|amap|gcj[- ]?02|wgs[- ]?84)\s*[:：]?\s*)?([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*[,，\s]\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*$/i.exec(input)
  if(!match)return null
  const p={lat:Number(match[2]),lon:Number(match[3])}
  if(!validCoordinate(p))return null
  return match[1]&&!/^wgs/i.test(match[1])?gcjToWgs(p):p
}
export function amapNavigation(p:Coordinate,name:string,mode:'car'|'walk'='car',from?:Coordinate&{name?:string}):string {
  const target=wgsToGcj(p)
  const url=new URL('https://uri.amap.com/navigation')
  const params:Record<string,string>={to:target.lon+','+target.lat+','+name,mode,coordinate:'gaode',callnative:'1'}
  if(from&&validCoordinate(from)){
    const orig=wgsToGcj(from)
    params.from=orig.lon+','+orig.lat+','+(from.name||'起点')
  }
  url.search=new URLSearchParams(params).toString()
  return url.href
}
export function distanceKm(a:Coordinate,b:Coordinate):number {
  const rad=Math.PI/180,dLat=(b.lat-a.lat)*rad,dLon=(b.lon-a.lon)*rad
  const s=Math.sin(dLat/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(dLon/2)**2
  return 6371*2*Math.atan2(Math.sqrt(s),Math.sqrt(1-s))
}
export function formatDistance(km:number):string {
  if(!Number.isFinite(km)||km<0)return ''
  if(km<1)return Math.max(10,Math.round(km*100)*10)+' m'
  if(km<100)return km.toFixed(1)+' km'
  return Math.round(km)+' km'
}
export function amapAppRoute(p:Coordinate,name:string,platform:'ios'|'android',from?:Coordinate&{name?:string}):string {
  const target=wgsToGcj(p)
  const url=new URL(platform==='ios'?'iosamap://path':'amapuri://route/plan/')
  const params:Record<string,string>={sourceApplication:'绿色营地',dlat:String(target.lat),dlon:String(target.lon),dname:name,dev:'0',t:'0'}
  if(from&&validCoordinate(from)){
    const orig=wgsToGcj(from)
    params.slat=String(orig.lat)
    params.slon=String(orig.lon)
    params.sname=from.name||'起点'
  }
  url.search=new URLSearchParams(params).toString()
  return url.href
}
