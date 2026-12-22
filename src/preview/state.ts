import {ref,watch} from 'vue'
import {api} from '../api/client.ts'
import type {Trail} from '../../shared/trails.ts'
import {boundsOf,metrics,newOuting,type Area,type Outing} from './model.ts'

export interface Plan extends Outing {posts:string[]; lists?:string[]; recordings?:Record<string,string>}
export type Person={id:string;name:string}
export const people=ref<Person[]>([])
const demo=import.meta.env.MODE==='demo'
function example():Plan{
  const o:Plan={...newOuting('周末临安徒步','临安山区'),posts:['post0']}
  o.members=['owner0','owner1','owner2']
  o.routes=['baizhangling','dashuwangguo']
  o.drivers=['owner0']
  o.meeting='07:30 在登山口集合'
  o.settler='owner2'
  o.checklist=[{id:'tent',product:'item0',variant:'双人款',source:'owner3',carrier:'owner0',quantity:1,packed:false,users:[]}]
  o.expenses=[{id:'e1',name:'餐饮',payer:'owner1',cents:18000,scope:'all'},{id:'e2',name:'油费',payer:'owner0',cents:12000,scope:'passengers'}]
  return o
}
let canSave=demo
function readJourneys():Plan[]{
  if(!demo)return []
  try{
    const saved=localStorage.getItem('camp-outings')
    if(!saved)return [example()]
    const plans=JSON.parse(saved)
    if(Array.isArray(plans))return plans
  }catch{ /* Leave unavailable or malformed outings untouched. */ }
  canSave=false
  return [example()]
}
export const journeys=ref<Plan[]>(readJourneys())
export const warning=ref('')
if(demo)watch(journeys,async v=>{
  if(!canSave||(await import('../../preview/local.js')).temporary)return
  try{localStorage.setItem('camp-outings',JSON.stringify(v));warning.value=''}
  catch{warning.value='浏览器存储空间不足，本次修改仅在当前页面有效。'}
},{deep:true})
export async function owners(){
  people.value=(await api.request<{items:Person[]}>('/equipment/owners')).items
}
export const person=(id:string)=>people.value.find(p=>p.id===id)?.name??'未指定'
export function participants(id:string){
  return [...new Set(journeys.value.flatMap(o=>o.routes.includes(id)?o.completed[id]??[]:[]))].map(person).join('、')
}
const cache=new WeakMap<Trail,string>()
export function grade(t:Trail){
  if(!cache.has(t)){
    const n=t.track?metrics(t.track,t.elevations,['baizhangling','dashuwangguo','daleishan'].includes(t.id)?t:undefined).difficulty:null
    cache.set(t,n?n+' 级':'')
  }
  return cache.get(t)
}
export function areasOf(routes:Trail[]){
  const groups=new Map<string,Trail[]>()
  for(const t of routes)if(t.track){
    const name=t.location||t.name
    groups.set(name,[...(groups.get(name)??[]),t])
  }
  return Array.from(groups,([name,items]):Area=>({id:name,name,bounds:boundsOf(items.flatMap(t=>t.track!),.009),pending:name.includes('待确认')}))
}
export async function routes(){
  return (await api.request<{items:Trail[]}>('/trails')).items
}
