import type { TrackPoint } from '../../shared/trails.ts'
import { distanceKm } from '../../shared/coordinates.ts'
import { presets } from './presets.ts'
export type { TrackPoint }
export type Area={id:string;name:string;bounds:[number,number,number,number];pending:boolean}
export type Point={id:string;name:string;kind:string;lon:number;lat:number}
export type Route={id:string;name:string;location:string;distance:number;ascent:number|null;track:TrackPoint[];elevations:number[]|null;difficulty:number|null;source:string;area:string;notes:string;points:Point[];comments:string[]}
export type Role={id:string;name:string}
export type Stock={role:string;quantity:number;price:number}
export type Product={id:string;name:string;category:string;description:string;variants:{name:string;stock:Stock[]}[]}
export type Carry={id:string;product:string;variant:string;source:string;carrier:string;quantity:number;packed:boolean;users:string[]}
export type Expense={id:string;name:string;payer:string;cents:number;scope:'all'|'passengers'}
export type Outing={id:string;name:string;destination:string;date:string;status:'筹备'|'途中'|'回顾';routes:string[];members:string[];actual:string[];drivers:string[];selfTravel:string[];votes:{date:string;members:string[]}[];meeting:string;cars:{driver:string;members:string[];pickup:string}[];completed:Record<string,string[]>;completionDates:Record<string,string>;checklist:Carry[];purchase:{id:string;name:string;owner:string;budget:number;done:boolean}[];expenses:Expense[];settler:string;paid:Record<string,number>;notes:string[]}
export type Memory={id:string;text:string;date:string;outing:string;roles:string[];likes:string[]}
export type State={areas:Area[];routes:Route[];roles:Role[];products:Product[];outings:Outing[];memories:Memory[]}
export const uid=()=>crypto.randomUUID()
export const today=()=>new Date().toLocaleDateString('sv-SE')
export function boundsOf(track:TrackPoint[],padding=0):Area['bounds']{
  return [Math.min(...track.map(p=>p[0]))-padding,Math.min(...track.map(p=>p[1]))-padding,Math.max(...track.map(p=>p[0]))+padding,Math.max(...track.map(p=>p[1]))+padding]
}
export function contains(area:Area,p:TrackPoint){const [w,s,e,n]=area.bounds;return p[0]>=w&&p[0]<=e&&p[1]>=s&&p[1]<=n}
export function assignArea(state:State,track:TrackPoint[]):Area{
  const existing=state.areas.find(a=>contains(a,track[0]))
  if(existing)return existing
  // Local fixture stands in for an external AOI/mountain lookup. No real geographic classification is claimed.
  const near=state.areas.map(a=>({a,d:distanceKm({lon:track[0][0],lat:track[0][1]},{lon:(a.bounds[0]+a.bounds[2])/2,lat:(a.bounds[1]+a.bounds[3])/2})})).sort((a,b)=>a.d-b.d)[0]
  const area:Area={id:uid(),name:near&&near.d<35?near.a.name+'附近（待确认）':'附近山体待识别',bounds:boundsOf(track,.001),pending:true}
  state.areas.push(area);return area
}
export function newOuting(name:string,destination:string):Outing{return {id:uid(),name,destination,date:'',status:'筹备',routes:[],members:[],actual:[],drivers:[],selfTravel:[],votes:[],meeting:'',cars:[],completed:{},completionDates:{},checklist:[],purchase:[],expenses:[],settler:'',paid:{},notes:[]}}
export function seed():State{
  const roles=[{id:'a',name:'成员甲'},{id:'b',name:'成员乙'},{id:'c',name:'成员丙'}]
  const routes=structuredClone(presets)
  routes.forEach(r=>{r.points=[{id:r.id+'-p',name:'沿途观察点（演示）',kind:'mountain',lon:r.track[Math.floor(r.track.length/2)][0],lat:r.track[Math.floor(r.track.length/2)][1]}]})
  const areas:Area[]=[{id:'linan',name:'临安山区（演示范围）',bounds:boundsOf(routes.filter(r=>r.area==='linan').flatMap(r=>r.track),.015),pending:false},{id:'dalei',name:'大雷山（演示范围）',bounds:boundsOf(routes.filter(r=>r.area==='dalei').flatMap(r=>r.track),.015),pending:false}]
  const o=newOuting('周末临安徒步','临安山区');o.id='outing-1';o.routes=['baizhangling','dashuwangguo'];o.members=['a','b','c'];o.drivers=['a'];o.settler='c';o.meeting='07:30 集合';o.checklist=[{id:'carry-1',product:'tent',variant:'2 人',source:'a',carrier:'a',quantity:1,packed:false,users:[]}];o.expenses=[{id:'e1',name:'餐饮',payer:'b',cents:18000,scope:'all'},{id:'e2',name:'油费',payer:'a',cents:12000,scope:'passengers'}]
  const past=newOuting('百丈岭旧游（模拟）','临安');past.id='outing-0';past.status='回顾';past.date='2026-11-08';past.routes=['baizhangling'];past.members=['a','b'];past.actual=['a','b'];past.completed.baizhangling=['a','b'];past.completionDates.baizhangling=past.date
  return {areas,routes,roles,products:[{id:'tent',name:'山地帐篷',category:'营地基建',description:'演示产品：规格和来源独立维护。',variants:[{name:'2 人',stock:[{role:'a',quantity:1,price:899},{role:'b',quantity:1,price:899},{role:'sample',quantity:3,price:799}]},{name:'3 人',stock:[{role:'c',quantity:1,price:1199}]}]},{id:'pole',name:'徒步登山杖',category:'徒步装备',description:'演示产品',variants:[{name:'标准款',stock:[{role:'a',quantity:2,price:199},{role:'sample',quantity:4,price:169}]}]},{id:'stove',name:'露营炉具',category:'露营厨房',description:'演示产品',variants:[{name:'标准款',stock:[{role:'b',quantity:1,price:299}]}]}],outings:[o,past],memories:[{id:'mem-1',text:'百丈岭旧游，山间云海。演示回忆。',date:'2026-11-08',outing:past.id,roles:['a','b'],likes:[]}]}
}
export function routeHistory(s:State,id:string){return s.outings.filter(o=>o.routes.includes(id)&&Boolean(o.completed[id]?.length))}
export function completedRoles(s:State,id:string){return [...new Set(routeHistory(s,id).flatMap(o=>o.completed[id]??[]))]}
export function settlement(o:Outing){
  const people=[...new Set(o.actual.length?o.actual:o.members)].filter(id=>!o.selfTravel.includes(id))
  const paid:Record<string,number>={},due:Record<string,number>={}
  let total=0,unallocated=0
  for(const e of o.expenses){
    total+=e.cents;paid[e.payer]=(paid[e.payer]??0)+e.cents
    const eligible=people.filter(id=>e.scope==='all'||!o.drivers.includes(id))
    if(!eligible.length){unallocated+=e.cents;continue}
    // Demo: distribute whole cents deterministically by role id.
    eligible.sort().forEach((id,i)=>due[id]=(due[id]??0)+Math.floor(e.cents/eligible.length)+(i<e.cents%eligible.length?1:0))
  }
  const transfers:{id:string;from:string;to:string;cents:number}[]=[]
  if(o.settler){Object.entries(paid).forEach(([id,cents])=>{if(id!==o.settler&&cents>0)transfers.push({id:'refund:'+o.settler+':'+id,from:o.settler,to:id,cents})});Object.entries(due).forEach(([id,cents])=>{if(id!==o.settler&&cents>0)transfers.push({id:'pay:'+id+':'+o.settler,from:id,to:o.settler,cents})})}
  return {people,paid,due,total,unallocated,transfers}
}
export function money(cents:number){return (cents/100).toFixed(2)}
export function metrics(track:TrackPoint[],elevations:number[]|null){
  const km=[0];for(let i=1;i<track.length;i++)km.push(km[i-1]+distanceKm({lon:track[i-1][0],lat:track[i-1][1]},{lon:track[i][0],lat:track[i][1]}))
  const distance=km[km.length-1]
  if(!elevations||elevations.length!==track.length||distance<.2)return {distance:Math.round(distance*100)/100,ascent:null,difficulty:null}
  const ascent=Math.round(elevations.reduce((n,v,i)=>i?n+Math.max(0,v-elevations[i-1]):n,0))
  function elevationAt(x:number){let i=1;while(i<km.length-1&&km[i]<x)i++;const w=km[i]-km[i-1];return w?elevations![i-1]+(elevations![i]-elevations![i-1])*(x-km[i-1])/w:elevations![i]}
  const slopes:number[]=[];for(let m=0;m+200<=distance*1000;m+=20)slopes.push(Math.abs(elevationAt((m+200)/1000)-elevationAt(m/1000))/2)
  slopes.sort((a,b)=>a-b);const slope=slopes[Math.ceil(.95*slopes.length)-1]??0
  const eq=distance+ascent/100,base=eq<8?1:eq<15?2:eq<25?3:eq<35?4:5
  return {distance:Math.round(distance*100)/100,ascent,difficulty:Math.min(5,base+(slope>=50?2:slope>=30?1:0))}
}
