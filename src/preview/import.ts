import type { TrackPoint } from '../../shared/trails.ts'
import { validCoordinate } from '../../shared/coordinates.ts'
export type Imported={speed:(number|null)[];heart:(number|null)[];name:string;track:TrackPoint[];elevations:number[]|null}
async function kmzText(file:File){
  const bytes=new Uint8Array(await file.arrayBuffer()),v=new DataView(bytes.buffer)
  let end=bytes.length-22
  while(end>=Math.max(0,bytes.length-65557)&&v.getUint32(end,true)!==0x06054b50)end--
  if(end<Math.max(0,bytes.length-65557))throw Error('KMZ 目录无效')
  let offset=v.getUint32(end+16,true)
  const count=v.getUint16(end+10,true)
  for(let i=0;i<count;i++){
    if(offset+46>bytes.length||v.getUint32(offset,true)!==0x02014b50)throw Error('KMZ 目录无效')
    const method=v.getUint16(offset+10,true),length=v.getUint32(offset+20,true),size=v.getUint32(offset+24,true)
    const nameLength=v.getUint16(offset+28,true),extra=v.getUint16(offset+30,true),comment=v.getUint16(offset+32,true),local=v.getUint32(offset+42,true)
    const name=new TextDecoder().decode(bytes.slice(offset+46,offset+46+nameLength))
    offset+=46+nameLength+extra+comment
    if(!name.toLowerCase().endsWith('.kml'))continue
    if(size>8*1024*1024||local+30>bytes.length||v.getUint32(local,true)!==0x04034b50)throw Error('KMZ 文件无效或超出 Demo 限制')
    const start=local+30+v.getUint16(local+26,true)+v.getUint16(local+28,true)
    if(start+length>bytes.length)throw Error('KMZ 文件不完整')
    const entry=bytes.slice(start,start+length)
    if(method===0)return new TextDecoder().decode(entry)
    if(method!==8)throw Error('此 KMZ 压缩方式暂不支持')
    const reader=new Blob([entry]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
    const chunks:Uint8Array[]=[];let total=0
    try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>8*1024*1024){await reader.cancel();throw Error('KMZ 解压内容超出 Demo 限制')}chunks.push(value)}}finally{reader.releaseLock()}
    const buffer=new Uint8Array(total);let p=0;for(const chunk of chunks){buffer.set(chunk,p);p+=chunk.length}return new TextDecoder().decode(buffer)
  }
  throw Error('KMZ 中没有 KML 文件')
}
function nodes(root:Document|Element,name:string){return Array.from(root.getElementsByTagNameNS('*',name))}
export async function readTrack(file:File):Promise<Imported>{
  if(file.size>8*1024*1024)throw Error('Demo 文件大小上限为 8 MB')
  const ext=file.name.split('.').pop()?.toLowerCase()
  if(ext!=='gpx'&&ext!=='kml'&&ext!=='kmz')throw Error('请选择 GPX、KML 或 KMZ 文件')
  const text=ext==='kmz'?await kmzText(file):await file.text()
  if(/<!DOCTYPE|<!ENTITY/i.test(text))throw Error('不支持含外部实体声明的文件')
  const doc=new DOMParser().parseFromString(text,'application/xml')
  if(nodes(doc,'parsererror').length)throw Error('轨迹文件格式无效')
  const raw:number[][]=[]
  const speed:(number|null)[]=[],heart:(number|null)[]=[]
  function sample(p:Element,key:string){
    const text=nodes(p,key)[0]?.textContent?.trim()
    const v=Number(text)
    return text&&Number.isFinite(v)&&v>=0&&(key!=='hr'||v>0)?v:null
  }
  if(ext==='gpx'){
    const segment=nodes(doc,'trkseg')[0]
    const points=segment?nodes(segment,'trkpt'):nodes(doc,'rtept')
    if(nodes(doc,'trkseg').length>1)throw Error('此 Demo 仅预览单条连续轨迹')
    for(const p of points){speed.push(sample(p,'speed'));heart.push(sample(p,'hr'));const x=p.getAttribute('lon'),y=p.getAttribute('lat'),z=nodes(p,'ele')[0]?.textContent;raw.push([x?.trim()?Number(x):NaN,y?.trim()?Number(y):NaN,z?.trim()?Number(z):NaN])}
  }else{
    const lines=nodes(doc,'LineString')
    if(lines.length!==1)throw Error('此 Demo 请选择包含一条 LineString 的文件')
    const coords=nodes(lines[0],'coordinates')[0]?.textContent?.trim()??''
    for(const tuple of coords.split(/\s+/)){const [x,y,z]=tuple.split(',');raw.push([x?.trim()?Number(x):NaN,y?.trim()?Number(y):NaN,z?.trim()?Number(z):NaN])}
  }
  if(raw.length<2||raw.length>20000||raw.some(([lon,lat])=>!validCoordinate({lon,lat})))throw Error('轨迹坐标无效或超出 Demo 点数限制（2–20000）')
  const track:TrackPoint[]=raw.map(p=>[p[0],p[1]])
  if(track.every(p=>p[0]===track[0][0]&&p[1]===track[0][1]))throw Error('轨迹没有有效长度')
  return {speed,heart,name:nodes(doc,'name')[0]?.textContent?.trim()||file.name.replace(/\.[^.]+$/,''),track,elevations:raw.every(p=>Number.isFinite(p[2]))?raw.map(p=>p[2]):null}
}
