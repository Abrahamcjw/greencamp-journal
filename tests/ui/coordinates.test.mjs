import { test } from 'node:test'
import assert from 'node:assert/strict'
import {validCoordinate,parseCoordinate,wgsToGcj,gcjToWgs,amapNavigation,amapAppRoute} from '../../shared/coordinates.ts'
import {inspectOriginal,readExif} from '../../src/map/exif.ts'

test('coordinate validation and explicit latitude-first parsing',()=>{
  assert.deepEqual(parseCoordinate('31.57，120.3'),{lat:31.57,lon:120.3})
  assert.deepEqual(parseCoordinate('WGS-84: 90 -180'),{lat:90,lon:-180})
  for(const text of ['91,120','31,181','31,120,3','NaN,0','高德: 120,31',''])assert.equal(parseCoordinate(text),null)
  assert.equal(validCoordinate({lat:NaN,lon:0}),false)
})
test('GCJ conversion round trip and navigation leave WGS unchanged',()=>{
  const p=Object.freeze({lat:31.57,lon:120.3}),gcj=wgsToGcj(p)
  assert.ok(Math.abs(gcj.lon-p.lon)>.001)
  const back=gcjToWgs(gcj)
  assert.ok(Math.abs(back.lat-p.lat)<1e-7&&Math.abs(back.lon-p.lon)<1e-7)
  assert.deepEqual(parseCoordinate('高德: '+gcj.lat+','+gcj.lon),back)
  const url=new URL(amapNavigation(p,'钓点','walk'))
  assert.equal(url.searchParams.get('to'),gcj.lon+','+gcj.lat+',钓点')
  assert.equal(url.searchParams.get('coordinate'),'gaode')
  assert.equal(url.searchParams.get('mode'),'walk')
  assert.deepEqual(p,{lat:31.57,lon:120.3})
  assert.deepEqual(wgsToGcj({lat:34,lon:-118}),{lat:34,lon:-118})
})
test('app route uses converted destination and driving mode on both platforms',()=>{
  const point={lat:31.57,lon:120.3},target=wgsToGcj(point)
  for(const [platform,protocol,host] of [['ios','iosamap:','path'],['android','amapuri:','route']]){
    const url=new URL(amapAppRoute(point,'钓点 & 岸边',platform))
    assert.equal(url.protocol,protocol)
    assert.equal(url.host,host)
    assert.equal(url.searchParams.get('dlat'),String(target.lat))
    assert.equal(url.searchParams.get('dlon'),String(target.lon))
    assert.equal(url.searchParams.get('dname'),'钓点 & 岸边')
    assert.equal(url.searchParams.get('dev'),'0')
    assert.equal(url.searchParams.get('t'),'0')
  }
})
function jpeg(little,ns='N',ew='E',denominator=1){
  const b=new ArrayBuffer(160),v=new DataView(b)
  v.setUint16(0,0xffd8);v.setUint16(2,0xffe1);v.setUint16(4,154);v.setUint32(6,0x45786966);v.setUint16(10,0)
  const t=12,u16=(p,x)=>v.setUint16(t+p,x,little),u32=(p,x)=>v.setUint32(t+p,x,little)
  u16(0,little?0x4949:0x4d4d);u16(2,42);u32(4,8);u16(8,1)
  function tag(p,id,type,count,value){u16(p,id);u16(p+2,type);u32(p+4,count);u32(p+8,value)}
  tag(10,0x8825,4,1,26);u16(26,4)
  tag(28,1,2,2,0);v.setUint8(t+36,ns.charCodeAt(0))
  tag(40,2,5,3,80)
  tag(52,3,2,2,0);v.setUint8(t+60,ew.charCodeAt(0))
  tag(64,4,5,3,104)
  for(const [offset,values] of [[80,[31,30,0]],[104,[120,15,0]]])values.forEach((x,i)=>{u32(offset+i*8,x);u32(offset+i*8+4,denominator)})
  return b
}
test('EXIF GPS supports both TIFF byte orders and hemisphere signs',()=>{
  assert.deepEqual(readExif(jpeg(true)),{lat:31.5,lon:120.25})
  assert.deepEqual(readExif(jpeg(false,'S','W')),{lat:-31.5,lon:-120.25})
})
test('missing, malformed, truncated or incomplete EXIF has no GPS',()=>{
  assert.deepEqual(readExif(new ArrayBuffer(0)),{})
  assert.deepEqual(readExif(jpeg(true).slice(0,50)),{})
  assert.deepEqual(readExif(jpeg(true,'X','E')), {})
  assert.deepEqual(readExif(jpeg(true,'N','E',0)), {})
})
test('HEIF Exif item resolves GPS, offsets and truncated data safely',()=>{
  const box=(type,...parts)=>{const body=Buffer.concat(parts),head=Buffer.alloc(8);head.writeUInt32BE(body.length+8);head.write(type,4);return Buffer.concat([head,body])}
  const ftyp=box('ftyp',Buffer.from('heic\0\0\0\0heic'))
  const infe=box('infe',Buffer.from([2,0,0,0,0,7,0,0]),Buffer.from('Exif'),Buffer.from([0]))
  const iinf=box('iinf',Buffer.from([0,0,0,0,0,1]),infe)
  const tiff=Buffer.from(jpeg(true)).subarray(12),item=Buffer.concat([Buffer.from([0,0,0,2,0,0]),tiff])
  const ilocBody=Buffer.from([0,0,0,0,0x44,0,0,1,0,7,0,0,0,1,0,0,0,0,0,0,0,0])
  let meta=box('meta',Buffer.alloc(4),iinf,box('iloc',ilocBody))
  ilocBody.writeUInt32BE(ftyp.length+meta.length+8,14);ilocBody.writeUInt32BE(item.length,18)
  meta=box('meta',Buffer.alloc(4),iinf,box('iloc',ilocBody))
  const file=Buffer.concat([ftyp,meta,box('mdat',item)])
  const asBuffer=b=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)
  assert.deepEqual(readExif(asBuffer(file)),{lat:31.5,lon:120.25})
  assert.deepEqual(readExif(asBuffer(file.subarray(0,file.length-5))),{})
  ilocBody.writeUInt32BE(0xffffffff,14)
  assert.deepEqual(readExif(asBuffer(Buffer.concat([ftyp,box('meta',Buffer.alloc(4),iinf,box('iloc',ilocBody)),box('mdat',item)]))),{})
})

function photoTimes(original, zone = '') {
  const bytes = Buffer.alloc(140)
  const u16 = (at, n) => bytes.writeUInt16LE(n, at)
  const u32 = (at, n) => bytes.writeUInt32LE(n, at)
  function tag(at, id, type, count, offset) {
    u16(at, id); u16(at + 2, type); u32(at + 4, count); u32(at + 8, offset)
  }
  u16(0, 0x4949); u16(2, 42); u32(4, 8)
  u16(8, 2)
  tag(10, 0x0132, 2, 20, 80)
  bytes.write('2026:06:12 12:34:56', 80)
  tag(22, 0x8769, 4, 1, 40)
  if (original) {
    u16(40, zone ? 2 : 1)
    tag(42, 0x9003, 2, 20, 100)
    bytes.write(original, 100)
    if (zone) {
      tag(54, 0x9011, 2, 7, 120)
      bytes.write(zone, 120)
    }
  }
  return bytes
}

test('LOC-02 uses the original capture time and keeps a valid offset or local wall time', async () => {
  const stamp = '2024:02:29 23:59:59'
  for (const zone of ['+08:00', '-03:30', '', '+99:99']) {
    const file = new File([photoTimes(stamp, zone)], 'image.tif', { lastModified: 1000 })
    const expected = '2024-02-29T23:59:59' + (zone === '+99:99' ? '' : zone)
    assert.equal((await inspectOriginal(file)).time, expected)
  }
})

test('LOC-02 ignores TIFF modification dates and falls back to the original file for invalid EXIF', async () => {
  const modified = '2026-12-12T16:45:12.345Z'
  const cases = [null, '2025:02:29 12:00:00', '2026:13:01 12:00:00', '2026:04:31 00:00:00',
    '2026:04:30 24:00:00', '2026:04:30 12:60:00', '2026:04:30 12:00:60', 'unknown']
  for (const stamp of cases) {
    const file = new File([photoTimes(stamp)], 'image.tif', { lastModified: Date.parse(modified) })
    assert.equal((await inspectOriginal(file)).time, modified, String(stamp))
  }
})

test('LOC-02 leaves the time unset when both sources are invalid and retains GPS', async () => {
  for (const lastModified of [0, -1, NaN, Infinity, Number.MAX_SAFE_INTEGER, undefined]) {
    const file = { lastModified, arrayBuffer: async () => jpeg(true) }
    assert.deepEqual(await inspectOriginal(file), { lat: 31.5, lon: 120.25 })
  }
})
