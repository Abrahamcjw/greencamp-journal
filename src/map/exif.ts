import { validCoordinate } from '../../shared/coordinates.ts'
import { captureExif } from '../../shared/media-identity.ts'
import type { MediaMetadata } from '../ui/media.ts'

type Tags=Map<number,{type:number;count:number;offset:number}>
// JPEG APP1 Exif and standalone TIFF. Every TIFF offset is relative to the TIFF header.
function tiff(view:DataView):MediaMetadata {
  if(view.byteLength<8)return {}
  const order=view.getUint16(0),little=order===0x4949
  if(!little&&order!==0x4d4d)return {}
  const u16=(p:number)=>view.getUint16(p,little),u32=(p:number)=>view.getUint32(p,little)
  if(u16(2)!==42)return {}
  const fits=(p:number,n:number)=>p>=0&&n>=0&&p+n<=view.byteLength
  function tags(p:number):Tags {
    const out:Tags=new Map()
    if(!fits(p,2))return out
    const count=u16(p)
    if(!fits(p+2,count*12))return out
    for(let i=0;i<count;i++){
      const e=p+2+12*i,type=u16(e+2),count=u32(e+4)
      const size=({1:1,2:1,3:2,4:4,5:8} as Record<number,number>)[type]
      if(!size)continue
      const bytes=size*count,offset=bytes<=4?e+8:u32(e+8)
      if(fits(offset,bytes))out.set(u16(e),{type,count,offset})
    }
    return out
  }
  function pointer(root:Tags,key:number){
    const tag=root.get(key)
    return tag?.type===4&&tag.count===1?tags(u32(tag.offset)):new Map() as Tags
  }
  function ascii(root:Tags,key:number){
    const tag=root.get(key)
    if(!tag||tag.type!==2||tag.count>128)return ''
    return String.fromCharCode(...new Uint8Array(view.buffer,view.byteOffset+tag.offset,tag.count)).replace(/\0.*$/,'').trim()
  }
  function angle(root:Tags,key:number){
    const tag=root.get(key)
    if(!tag||tag.type!==5||tag.count!==3)return NaN
    const values=[0,1,2].map(i=>u32(tag.offset+i*8)/u32(tag.offset+i*8+4))
    if(values.some(v=>!Number.isFinite(v))||values[1]>=60||values[2]>=60)return NaN
    return values[0]+values[1]/60+values[2]/3600
  }
  const root=tags(u32(4)),gps=pointer(root,0x8825),ext=pointer(root,0x8769)
  // LOC-02 uses DateTimeOriginal. TIFF DateTime can refer to later edits.
  const time = ascii(ext, 0x9003)
  const capture = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}:\d{2}:\d{2})$/.exec(time)
  const result: MediaMetadata = captureExif({
    exif_uid: ascii(ext, 0xa420),
    exif_original: capture ? capture.slice(1, 4).join('-') + 'T' + capture[4] : undefined,
    exif_offset: ascii(ext, 0x9011),
    exif_subsec: ascii(ext, 0x9291),
    exif_serial: ascii(ext, 0xa431),
    exif_make: ascii(root, 0x010f),
    exif_model: ascii(root, 0x0110)
  })
  if (result.exif_original) result.time = result.exif_original + (result.exif_offset ?? '')
  const ns=ascii(gps,1),ew=ascii(gps,3)
  const coordinate={lat:angle(gps,2)*(ns==='S'?-1:1),lon:angle(gps,4)*(ew==='W'?-1:1)}
  if(['N','S'].includes(ns)&&['E','W'].includes(ew)&&validCoordinate(coordinate))Object.assign(result,coordinate)
  return result
}
function heif(buffer:ArrayBuffer):MediaMetadata {
  const v=new DataView(buffer),end=v.byteLength
  type Box={type:string;start:number;end:number}
  const text=(p:number,n:number)=>String.fromCharCode(...new Uint8Array(buffer,p,n))
  function boxes(start:number,limit:number):Box[]{
    const result:Box[]=[]
    for(let p=start;p+8<=limit;){
      let size=v.getUint32(p),header=8
      if(size===1){if(p+16>limit)break;size=Number(v.getBigUint64(p+8));header=16}
      else if(size===0)size=limit-p
      if(!Number.isSafeInteger(size)||size<header||p+size>limit)break
      result.push({type:text(p+4,4),start:p+header,end:p+size});p+=size
    }
    return result
  }
  const top=boxes(0,end)
  if(!top.some(b=>b.type==='ftyp'))return {}
  const meta=top.find(b=>b.type==='meta')
  if(!meta||meta.start+4>meta.end)return {}
  const children=boxes(meta.start+4,meta.end),iinf=children.find(b=>b.type==='iinf'),iloc=children.find(b=>b.type==='iloc')
  if(!iinf||!iloc||iinf.start+6>iinf.end||iloc.start+8>iloc.end)return {}
  const iinfVersion=v.getUint8(iinf.start),entries=boxes(iinf.start+(iinfVersion===0?6:8),iinf.end)
  let id:number|undefined
  for(const entry of entries){
    if(entry.type!=='infe'||entry.start+4>entry.end)continue
    const version=v.getUint8(entry.start),p=entry.start+4
    if(version===2&&p+8<=entry.end&&text(p+4,4)==='Exif')id=v.getUint16(p)
    if(version===3&&p+10<=entry.end&&text(p+6,4)==='Exif')id=v.getUint32(p)
  }
  if(id===undefined)return {}
  let p=iloc.start,version=v.getUint8(p);p+=4
  if(version>2)return {}
  const sizes=v.getUint8(p++),sizes2=v.getUint8(p++),offsetSize=sizes>>4,lengthSize=sizes&15,baseSize=sizes2>>4,indexSize=version===0?0:sizes2&15
  function number(n:number){
    if(n>8||p+n>iloc!.end)throw new Error('invalid iloc')
    let value=0
    for(let i=0;i<n;i++)value=value*256+v.getUint8(p++)
    if(!Number.isSafeInteger(value))throw new Error('invalid iloc')
    return value
  }
  const count=number(version<2?2:4)
  if(count>100000)return {}
  for(let i=0;i<count;i++){
    const item=number(version<2?2:4),method=version>0?number(2)&15:0,reference=number(2),base=number(baseSize),extentCount=number(2)
    const parts:Uint8Array[]=[];let total=0
    for(let j=0;j<extentCount;j++){
      if(indexSize)number(indexSize)
      const offset=number(offsetSize),length=number(lengthSize)
      if(item!==id)continue
      const idat=children.find(b=>b.type==='idat'),origin=method===0?0:method===1? idat?.start:undefined
      if(reference!==0||origin===undefined||!length||origin+base+offset+length>(method===1?idat!.end:end))return {}
      total+=length;if(total>end)return {}
      parts.push(new Uint8Array(buffer,origin+base+offset,length))
    }
    if(item===id){
      if(total<4)return {}
      const data=new Uint8Array(total);let at=0
      for(const part of parts){data.set(part,at);at+=part.length}
      const offset=new DataView(data.buffer).getUint32(0),start=4+offset
      if(start>=total)return {}
      return tiff(new DataView(data.buffer,start,total-start))
    }
  }
  return {}
}
// PNG eXIf and WebP EXIF chunks carry the same TIFF directory as JPEG APP1.
function chunkExif(view: DataView, webp: boolean): MediaMetadata {
  for (let p = webp ? 12 : 8; p + 8 <= view.byteLength;) {
    const size = view.getUint32(webp ? p + 4 : p, webp)
    const type = view.getUint32(webp ? p : p + 4)
    const end = p + 8 + size
    if (end + (webp ? size % 2 : 4) > view.byteLength) break
    if (type === (webp ? 0x45584946 : 0x65584966)) {
      const prefix = size >= 6 && view.getUint32(p + 8) === 0x45786966 && view.getUint16(p + 12) === 0
      const start = p + 8 + (prefix ? 6 : 0)
      return tiff(new DataView(view.buffer, start, end - start))
    }
    p = end + (webp ? size % 2 : 4)
  }
  return {}
}
export function readExif(buffer:ArrayBuffer):MediaMetadata {
  try{
    const v=new DataView(buffer)
    if(v.byteLength<2)return {}
    if(v.byteLength>=12 && v.getUint32(0)===0x52494646 && v.getUint32(8)===0x57454250)return chunkExif(v,true)
    if(v.byteLength>=8 && v.getUint32(0)===0x89504e47 && v.getUint32(4)===0x0d0a1a0a)return chunkExif(v,false)
    if(v.getUint16(0)!==0xffd8)return v.byteLength>=8&&v.getUint32(4)===0x66747970?heif(buffer):tiff(v)
    let p=2
    while(p+4<=v.byteLength){
      if(v.getUint8(p)!==255)break
      while(p<v.byteLength&&v.getUint8(p)===255)p++
      if(p>=v.byteLength)break
      const code=v.getUint8(p++)
      if(code===0xda||code===0xd9)break
      if(code===1||(code>=0xd0&&code<=0xd7))continue
      if(p+2>v.byteLength)break
      const size=v.getUint16(p)
      if(size<2||p+size>v.byteLength)break
      if(code===0xe1&&size>=8&&v.getUint32(p+2)===0x45786966&&v.getUint16(p+6)===0)
        return tiff(new DataView(buffer,p+8,size-8))
      p+=size
    }
    return {}
  }catch{return {}}
}

export async function inspectOriginal(file: File, bytes?: ArrayBuffer): Promise<MediaMetadata> {
  const meta = readExif(bytes ?? await file.arrayBuffer())
  if (!meta.time && Number.isFinite(file.lastModified) && file.lastModified > 0) {
    const modified = new Date(file.lastModified)
    // A post's calendar date must fit YYYY-MM-DD.
    if (Number.isFinite(modified.getTime()) && modified.getUTCFullYear() <= 9999) {
      meta.time = modified.toISOString()
    }
  }
  return meta
}
