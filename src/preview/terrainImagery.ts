import {CanvasTexture,Vector4} from 'three'

export type PhotoState='local'|'loading'|'online'|'unavailable'
type Bounds={w:number;n:number;cols:number;rows:number}
const mercatorY=(lat:number)=>(1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2

// Only request the current view. The offline package never stores World Imagery tiles.
export function terrainImagery(d:Bounds,report:(state:PhotoState)=>void,redraw:()=>void){
  const west=(d.w+180)/360, north=mercatorY(d.n)
  const dx=(d.cols-1)/3600/360
  const south=d.n-(d.rows-1)/3600
  const dy=mercatorY(south)-north
  const midpoint=mercatorY((south+d.n)/2)
  const curvature=4*((midpoint-north)/dy-.5)
  const bounds=new Vector4()
  const texture={value:null as CanvasTexture|null}
  const overview={value:null as CanvasTexture|null}
  const overviewBounds=new Vector4()
  let attempted=false
  let controller:AbortController|undefined,timer:number|undefined,last=''
  function cancel(){
    window.clearTimeout(timer)
    controller?.abort()
    controller=undefined
  }
  function clear(){
    cancel()
    last=''
    texture.value?.dispose()
    texture.value=null
    overview.value?.dispose()
    overview.value=null
    attempted=false
    report('local')
  }
  function schedule(u:number,v:number,span:number){
    if(!navigator.onLine)return
    const meters=40075016.69*Math.cos(d.n*Math.PI/180)
    const level=Math.max(15,Math.min(18,Math.round(Math.log2(meters*5/span))))
    const base=!attempted||level===15
    const zoom=base?15:level
    const count=2**zoom
    const cx=(west+u*dx)*count,cy=(north+v*dy)*count
    const radius=base?Math.max(dx,dy)*count+1:span*count/meters*.67
    const left=Math.max(Math.floor(west*count),Math.floor(cx-radius))
    const top=Math.max(Math.floor(north*count),Math.floor(cy-radius))
    const right=Math.min(Math.ceil((west+dx)*count),Math.ceil(cx+radius))
    const bottom=Math.min(Math.ceil((north+dy)*count),Math.ceil(cy+radius))
    const key=[zoom,left,top,right,bottom].join('/')
    if(key===last)return
    cancel()
    last=key
    if(base&&overview.value){
      texture.value?.dispose()
      texture.value=null
      report('online')
      return
    }
    timer=window.setTimeout(async()=>{
      const job=new AbortController()
      controller=job
      const canvas=document.createElement('canvas')
      const cols=right-left,rows=bottom-top
      canvas.width=cols*256;canvas.height=rows*256
      const ctx=canvas.getContext('2d')
      if(!ctx)return
      report('loading')
      const cells=Array.from({length:cols*rows},(_,i)=>({x:left+i%cols,y:top+Math.floor(i/cols)}))
      const distance=(p:{x:number;y:number})=>Math.hypot(p.x+.5-cx,p.y+.5-cy)
      cells.sort((a,b)=>distance(a)-distance(b))
      let loaded=0
      async function worker(){
        while(cells.length&&!job.signal.aborted){
          const {x,y}=cells.shift()!
          try{
            const response=await fetch('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/'+zoom+'/'+y+'/'+x+'?blankTile=false',{
              signal:AbortSignal.any?.([job.signal,AbortSignal.timeout(8500)])??job.signal,referrerPolicy:'no-referrer'
            })
            if(!response.ok||job.signal.aborted)continue
            const tile=await createImageBitmap(await response.blob())
            ctx!.drawImage(tile,(x-left)*256,(y-top)*256)
            tile.close();loaded++
          }catch{ /* Missing cells show the bundled Sentinel texture. */ }
        }
      }
      await Promise.all(Array.from({length:6},worker))
      if(job.signal.aborted)return
      attempted=true
      const target=base?overview:texture
      const rect=base?overviewBounds:bounds
      target.value?.dispose()
      target.value=loaded?new CanvasTexture(canvas):null
      if(target.value)target.value.anisotropy=8
      rect.set((west*count-left)/cols,(north*count-top)/rows,dx*count/cols,dy*count/rows)
      report(loaded||overview.value?'online':'unavailable')
      redraw()
    },320)
  }
  return {schedule,clear,texture,bounds,overview,overviewBounds,curvature}
}
