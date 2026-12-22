<script setup lang="ts">
import {computed,ref,watch,onActivated} from 'vue'
import GlassButton from '../components/GlassButton.vue'
import SourceHeader from '../components/SourceHeader.vue'
import SlidingTabs from '../components/SlidingTabs.vue'
import TrailMap from '../components/TrailMap.vue'
import CreationEditor from '../components/CreationEditor.vue'
import CreationField from '../components/CreationField.vue'
import CreationDate from '../components/CreationDate.vue'
import FilterChoices from '../components/FilterChoices.vue'
import PhotoImage from '../components/PhotoImage.vue'
import {api} from '../api/client.ts'
import type {Trail} from '../../shared/trails.ts'
import type {MemoryPost} from '../../shared/memory-posts.ts'
import {newOuting,uid,settlement,money,today} from './model.ts'
import {journeys,person,people,owners,routes,warning,type Plan} from './state.ts'
const images=Object.fromEntries(Object.entries(import.meta.glob<string>('../assets/trails/*.webp',{eager:true,import:'default'})).map(([key,url])=>[key.split('/').pop()!.split('.')[0],url]))
import TrackInput from './TrackInput.vue'
import {readTrack} from './import.ts'
import {metrics} from './model.ts'
const lists=ref<{id:string;name:string;product:string|null}[]>([])
const listChoices=computed(()=>lists.value.filter((l,i,a)=>a.findIndex(v=>v.id===l.id)===i))
const recordBusy=ref(false)
const hero=computed(()=>linked.value.find(t=>recording(t))??linked.value[0])
function cover(plan:Plan){
  const id=plan.routes.find(id=>plan.completed[id]?.length&&plan.recordings?.[id])
  return trails.value.find(t=>t.id===(id?plan.recordings?.[id]:plan.routes[0]))
}
function recording(t:Trail){
  const plan=o.value
  if(!plan?.completed[t.id]?.length)return
  return trails.value.find(r=>r.id===plan.recordings?.[t.id])
}
async function attach(file:File,t:Trail){
  const plan=o.value
  if(!file||!plan||recordBusy.value)return
  recordBusy.value=true;error.value=''
  try{
    const data=await readTrack(file),id=uid()
    await api.request('/preview/routes',{method:'POST',body:{...data,...metrics(data.track,data.elevations),name:plan.name+' · '+t.name+' 实走',area:t.location,id}})
    trails.value=await routes()
    plan.recordings={...plan.recordings,[t.id]:id}
  }catch(err){error.value=(err as Error).message}finally{recordBusy.value=false}
}
const page=ref('')
const itemId=ref('')
function closeTrip(){
  if(page.value){page.value='';return}
  if(props.backLabel)emit('back')
  else o.value=undefined
}
const props=defineProps<{create:number;route:string;backLabel?:string}>()
const emit=defineEmits<{back:[];menu:[];started:[];trail:[id:string];item:[id:string];post:[id:string];chrome:[v:boolean]}>()
import type {Holding} from '../equipment/model.ts'
const gear=ref<{id:string;title:string;model:string;stock:Holding[]}[]>([]),trails=ref<Trail[]>([]),posts=ref<MemoryPost[]>([])
const o=ref<Plan>(),draft=ref<Plan>(),focus=ref(''),tab=ref('清单'),error=ref('')
const statuses=['筹备','途中','回顾'].map(id=>({id,label:id}))
const tabs=['清单','记录','回忆'].map(id=>({id,label:id}))
const members=computed(()=>people.value.filter(r=>!['红色营地','佚名'].includes(r.name)))
const linked=computed(()=>trails.value.filter(t=>o.value?.routes.includes(t.id)))
const carriers=computed(()=>o.value?.members??[])
const selected=ref(''),carrier=ref(''),expense=ref(''),amount=ref<number>(),payer=ref(''),oil=ref(false)
watch(()=>o.value?.members.slice(),(ids,previous)=>{
  const plan=o.value
  if(!plan||!ids||!previous)return
  for(const vote of plan.votes)vote.members=vote.members.filter(id=>ids.includes(id))
  for(const rid of Object.keys(plan.completed))plan.completed[rid]=plan.completed[rid].filter(id=>ids.includes(id))
  if(!ids.includes(plan.settler))plan.settler=''
  if(!ids.includes(focus.value))focus.value=''
  plan.drivers=plan.drivers.filter(id=>ids.includes(id))
  plan.cars=plan.cars.filter(c=>ids.includes(c.driver)).map(c=>({...c,members:c.members.filter(id=>ids.includes(id))}))
})
const stockIndex=ref(0),qty=ref(1)
const choices=computed(()=>gear.value.find(g=>g.id===selected.value)?.stock??[])
watch(selected,()=>{stockIndex.value=0;qty.value=1})
const summary=computed(()=>o.value&&settlement(o.value))
const transfers=computed(()=>summary.value?.transfers??[])
const paid=computed(()=>transfers.value.filter(t=>o.value?.paid[t.id]===t.cents).reduce((n,t)=>n+t.cents,0))
function open(plan:Plan){
  page.value=''
  note.value=vote.value=purchase.value=buyer.value=driver.value=pickup.value=''
  budget.value=undefined;passengers.value=[]
  o.value=plan;focus.value='';tab.value='清单';carrier.value=payer.value=plan.members[0]??''
  selected.value='';expense.value='';amount.value=undefined;oil.value=false
}
const pickerTitles={members:'报名成员',lists:'已有清单',routes:'关联路线'}
type Picker=keyof typeof pickerTitles
const picker=ref<Picker>()
const pending=ref<string[]>([])
const pickerChoices=computed(()=>({members:members.value,lists:listChoices.value,routes:trails.value}))
const fields=computed(()=>(Object.keys(pickerTitles) as Picker[]).map(key=>({
  label:pickerTitles[key],
  value:selection(key,draft.value) || (key==='lists'?'可选':'必选'),
  select:()=>choose(key)
})))
function selection(key:Picker,plan?:Plan){
  return pickerChoices.value[key].filter(item=>plan?.[key]?.includes(item.id)).map(item=>item.name).join('、')
}
function choose(key:Picker){
  pending.value=[...((draft.value??o.value)?.[key]??[])]
  picker.value=key
}
function applyChoice(){
  const plan=draft.value??o.value
  if(!plan||!picker.value)return
  if(!draft.value&&picker.value==='routes'&&!pending.value.length)return
  plan[picker.value]=pending.value
  picker.value=undefined
}
function cancelCreate(){
  draft.value=undefined
  if(props.backLabel)emit('back')
}
function start(){
  picker.value=undefined
  const t=trails.value.find(t=>t.id===props.route)
  draft.value={...newOuting(t?t.name+'出行':'',t?.location??''),posts:[],lists:[],routes:t?[t.id]:[]}
  emit('started')
}
function save(){
  if(!draft.value?.name.trim()||!draft.value.destination.trim()||!draft.value.routes.length||!draft.value.members.length)return
  const plan=draft.value
  for(const row of lists.value.filter(r=>plan.lists?.includes(r.id))){
    const g=gear.value.find(g=>g.id===row.product)
    if(!g)continue
    plan.checklist.push({id:uid(),product:g.id,variant:'待选规格',source:'unassigned',carrier:'',quantity:1,packed:false,users:[]})
  }
  journeys.value.unshift(draft.value);open(draft.value);draft.value=undefined
}
const loaded=ref(false)
watch(()=>props.create,v=>{if(v&&loaded.value)start()})
watch([o,draft],()=>emit('chrome',!!(o.value||draft.value)))
onActivated(async()=>{
  emit('chrome',!!(o.value||draft.value))
  try{
    await owners()
    trails.value=await routes()
    gear.value=await api.request('/preview/gear')
    lists.value=await api.request('/preview/lists')
    posts.value=(await api.request<{items:MemoryPost[]}>('/records/posts')).items
    loaded.value=true
    if(props.create)start()
  }catch(e){error.value=(e as Error).message}
})
function addItem(plan:Plan){
  const g=gear.value.find(x=>x.id===selected.value)
  const h=choices.value[stockIndex.value]
  if(!g||!h||!Number.isSafeInteger(qty.value)||qty.value<1||!plan.members.includes(carrier.value))return
  plan.checklist.push({id:uid(),product:g.id,variant:h.spec,source:h.owner,carrier:carrier.value,quantity:qty.value,packed:false,users:[]})
  selected.value=''
  page.value=''
}
function addExpense(plan:Plan){
  if(!expense.value.trim()||!amount.value||amount.value<=0||!plan.members.includes(payer.value))return
  plan.expenses.push({id:uid(),payer:payer.value,name:expense.value,cents:Math.round(amount.value*100),scope:oil.value?'passengers':'all'})
  expense.value='';amount.value=undefined
}
function toggle(plan:Plan,rid:string,id:string){
  const a=plan.completed[rid]??=[]
  if(a.includes(id))a.splice(a.indexOf(id),1)
  else{a.push(id);plan.completionDates[rid] ||= plan.date||today()}
}
const driver=ref(''),passengers=ref<string[]>([]),pickup=ref('')
function addCar(plan:Plan){
  if(!plan.members.includes(driver.value))return
  const ids=passengers.value.filter(id=>id!==driver.value&&plan.members.includes(id))
  plan.cars=plan.cars.filter(c=>c.driver!==driver.value).map(c=>({...c,members:c.members.filter(id=>id!==driver.value&&!ids.includes(id))}))
  plan.cars.push({driver:driver.value,members:ids,pickup:pickup.value})
  if(!plan.drivers.includes(driver.value))plan.drivers.push(driver.value)
  passengers.value=[];driver.value='';pickup.value=''
}
const note=ref(''),vote=ref(''),purchase=ref(''),buyer=ref(''),budget=ref<number>()
</script>
<template>
<section v-show="!draft&&!picker" class="trips" @keydown.esc.stop="o&&closeTrip()">
  <header>
    <GlassButton v-if="o||backLabel" icon="back" label="返回" @click="closeTrip"/>
    <h1 v-if="o">{{page||o.name}}</h1>
    <SourceHeader v-else title="出行" :total="journeys.length" subtitle="全部出行"/>
    <GlassButton v-if="!o" label="新建出行" icon="plus" @click="start"/>
    <GlassButton label="菜单" icon="ellipsis" @click="emit('menu')"/>
  </header>
  <p v-if="error||warning" class="ui-error">{{error||warning}}</p>
  <div v-if="!o" class="ui-scroll">
    <button v-for="plan in journeys" :key="plan.id" class="trip ui-glass" @click="open(plan)">
      <TrailMap v-if="cover(plan)?.track" :track="cover(plan)!.track!" :thumbnail="images[cover(plan)!.id]"/>
      <div><small>{{plan.date||'日期待定'}} · {{plan.status}}</small><h2>{{plan.name}}</h2><span>{{plan.destination}} · {{plan.members.length}} 人 · {{plan.routes.length}} 条路线</span></div>
    </button>
  </div>
  <div v-else class="ui-scroll detail" :key="page">
    <template v-if="!page">
    <button v-if="hero" class="hero" @click="emit('trail',(recording(hero)??hero).id)">
      <TrailMap v-if="(recording(hero)??hero).track" :track="(recording(hero)??hero).track!" :thumbnail="images[(recording(hero)??hero).id]"/>
      <span>{{(recording(hero)??hero).name}} · {{(recording(hero)??hero).distance_km}} 公里　›</span>
    </button>
    <div class="sub">{{[o.destination,o.date,o.status].filter(Boolean).join(' · ')}}</div>
    <SlidingTabs v-model="tab" :options="tabs" label="出行内容" glass-motion/>
    </template>
    <template v-if="page==='路线与轨迹'">
    <section v-for="t in linked" :key="t.id">
    <div class="hig-list">
      <CreationField :label="t.name" :value="t.distance_km?t.distance_km+' 公里':''" @click="emit('trail',t.id)"/>
      <CreationField v-if="recording(t)" label="查看实走" :value="recording(t)?.distance_km+' 公里'" @click="emit('trail',recording(t)!.id)"/>
      <div class="hig-row flex">完成人<label v-for="id in o.members" :key="id"><input type="checkbox" :checked="o.completed[t.id]?.includes(id)" @change="toggle(o,t.id,id)">{{person(id)}}</label></div>
    </div>
    <TrackInput v-if="o.completed[t.id]?.length" :label="recording(t)?'更换实走':'导入实走'" :busy="recordBusy" @file="attach($event,t)"/>
    </section>
    </template>
    <template v-else-if="!page&&tab==='清单'">
      <div class="toolbar">
        <label>携带人<select v-model="focus"><option value="">全员</option><option v-for="id in o.members" :key="id" :value="id">{{person(id)}}</option></select></label>
        <GlassButton label="添加装备" icon="plus" variant="secondary" @click="page='添加装备'"/>
      </div>
      <div class="hig-list">
        <CreationField v-for="c in o.checklist.filter(x=>!focus||x.carrier===focus)" :key="c.id"
          :label="(gear.find(x=>x.id===c.product)?.title||'已移除装备')+' × '+c.quantity"
          :value="(c.carrier?person(c.carrier):'待分配')+(c.packed?' · 已装包':'')" @click="itemId=c.id;page='装备分工'"/>
      </div>
      <p v-if="!o.checklist.some(c=>!focus||c.carrier===focus)" class="empty">暂无装备</p>
      <p class="sub" v-for="l in listChoices.filter(l=>o?.lists?.includes(l.id))" :key="l.id">来自{{l.name}}</p>
    </template>
    <template v-else-if="page==='装备分工'">
      <section v-for="c in o.checklist.filter(x=>x.id===itemId)" :key="c.id" class="hig-list">
        <div class="hig-row"><button @click="emit('item',c.product)">{{gear.find(x=>x.id===c.product)?.title||'已移除装备'}} {{c.variant}}</button><label><input type="checkbox" v-model="c.packed">已装包</label></div>
        <div class="hig-row">{{c.source==='unassigned'?'来源待定':person(c.source)+'提供'}} {{c.quantity}} 件 · {{c.carrier?person(c.carrier)+'携带':'待分配'}}<button @click="o.checklist=o.checklist.filter(x=>x.id!==c.id);page=''">移除</button></div>
        <label class="hig-row">携带人<select v-model="c.carrier"><option value="">待分配</option><option v-for="id in o.members" :key="id" :value="id">{{person(id)}}</option></select></label>
        <label class="hig-row">规格与来源<select @change="Object.assign(c,JSON.parse(($event.target as HTMLSelectElement).value))"><option disabled selected>选择库存</option><option v-for="h in gear.find(g=>g.id===c.product)?.stock" :key="h.owner+h.spec" :value="JSON.stringify({source:h.owner,variant:h.spec})">{{h.spec}} · {{h.name}}</option></select></label>
        <div class="hig-row flex">使用人<label v-for="id in o.members" :key="id"><input type="checkbox" v-model="c.users" :value="id">{{person(id)}}</label></div>
      </section>
    </template>
    <template v-else-if="page==='添加装备'">
      <section><div class="hig-list">
        <label class="hig-row">装备<select v-model="selected"><option value="">请选择</option><option v-for="g in gear" :key="g.id" :value="g.id">{{g.model}} {{g.title}}</option></select></label>
        <label v-if="choices.length" class="hig-row">规格与来源<select v-model="stockIndex"><option v-for="(h,i) in choices" :key="i" :value="i">{{h.spec}} · {{h.name}} · {{h.qty}} 件</option></select></label>
        <label v-if="choices.length" class="hig-row">携带数量<input v-model.number="qty" type="number" min="1"></label>
        <label class="hig-row">携带人<select v-model="carrier"><option v-for="id in carriers" :key="id" :value="id">{{person(id)}}</option></select></label>
        <button class="hig-row" :disabled="!selected||!Number.isSafeInteger(qty)||qty<1||!carriers.includes(carrier)" @click="addItem(o)">加入清单</button>
      </div></section>
      <p v-if="!o.members.length">在「记录」中选择报名成员后可分配装备。</p>
    </template>
    <template v-else-if="!page&&tab==='记录'">
      <div class="hig-list">
        <CreationField label="出行安排" :value="o.members.length+' 人'" @click="page='出行安排'"/>
        <CreationField label="日期投票" :value="o.votes.length?o.votes.length+' 个日期':''" @click="page='日期投票'"/>
        <CreationField label="拼车分组" :value="o.cars.length?o.cars.length+' 辆车':''" @click="page='拼车分组'"/>
        <CreationField label="采购清单" :value="o.purchase.length?o.purchase.length+' 项':''" @click="page='采购清单'"/>
      </div>
      <div class="hig-list">
        <CreationField label="路线与轨迹" :value="linked.length+' 条'" @click="page='路线与轨迹'"/>
        <CreationField label="途中记录" :value="o.notes.length?o.notes.length+' 条':''" @click="page='途中记录'"/>
        <CreationField label="费用结算" :value="summary?.total?'¥'+money(summary.total):''" @click="page='费用结算'"/>
      </div>
    </template>
    <template v-else-if="page==='出行安排'">
      <div class="hig-list">
        <label class="hig-row">名称<input v-model="o.name"></label><label class="hig-row">目的地<input v-model="o.destination"></label>
        <CreationDate v-model="o.date" input-id="outing-record-date" label="日期"/>
        <div class="hig-row">进度<SlidingTabs  :model-value="o.status" @update:model-value="o.status=$event as Plan['status']" :options="statuses" label="出行进度" glass-motion/></div>
        <label class="hig-row">集合<input v-model="o.meeting"></label>
        <CreationField label="报名成员" :value="selection('members',o)||'未选择'" @click="choose('members')"/>
        <CreationField label="关联路线" :value="selection('routes',o)" @click="choose('routes')"/>
      </div>
      </template>
    <template v-else-if="page">
      <section v-if="page==='日期投票'"><div class="hig-list">
        <CreationDate input-id="vote-date" v-model="vote" label="候选日期"/><div class="hig-row"><button :disabled="!vote||o.votes.some(v=>v.date===vote)" @click="o.votes.push({date:vote,members:[]});vote=''">添加</button></div>
        <div class="hig-row flex" v-for="v in o.votes" :key="v.date"><button @click="o.date=v.date">{{v.date}} · {{v.members.length}} 票</button><label v-for="id in o.members" :key="id"><input type="checkbox" :value="id" v-model="v.members">{{person(id)}}</label></div>
      </div></section>
      <section v-if="page==='拼车分组'"><div class="hig-list">
        <div class="hig-row flex">可驾驶成员<label v-for="id in o.members" :key="id"><input type="checkbox" v-model="o.drivers" :value="id">{{person(id)}}</label></div>
        <div v-for="c in o.cars" :key="c.driver" class="hig-row flex">
          {{person(c.driver)}} 驾驶 · {{c.members.map(person).join('、')}} {{c.pickup}}
          <button @click="o.cars=o.cars.filter(x=>x.driver!==c.driver);o.drivers=o.drivers.filter(id=>id!==c.driver)">移除</button>
        </div>
        <label class="hig-row">本车驾驶人<select v-model="driver"><option value="">请选择</option><option v-for="id in o.members" :key="id" :value="id">{{person(id)}}</option></select></label>
        <div v-if="driver" class="hig-row flex">乘客<label v-for="id in o.members.filter(x=>x!==driver&&!o?.drivers.includes(x))" :key="id"><input type="checkbox" v-model="passengers" :value="id">{{person(id)}}</label></div>
        <div class="hig-row"><input placeholder="上车地点" v-model="pickup"><button :disabled="!driver" @click="addCar(o)">保存分组</button></div>
      </div></section>
      <section v-if="page==='采购清单'"><div class="hig-list">
        <label v-for="p in o.purchase" :key="p.id" class="hig-row"><input type="checkbox" v-model="p.done">{{p.name}} · {{person(p.owner)}} · ¥{{p.budget}}</label>
        <div class="hig-row"><input placeholder="采购项目" v-model="purchase"><select v-model="buyer"><option value="">负责人</option><option v-for="id in o.members" :key="id" :value="id">{{person(id)}}</option></select></div>
        <div class="hig-row"><input type="number" placeholder="预算（元）" v-model.number="budget"><button :disabled="!purchase||!buyer" @click="o.purchase.push({id:uid(),owner:buyer,name:purchase,budget:budget||0,done:false});purchase='';budget=undefined">添加采购</button></div>
      </div></section>
      <section v-if="page==='途中记录'"><div class="hig-list">
        <div class="hig-row"><input v-model="note" placeholder="途中记录"><button :disabled="!note.trim()" @click="o.notes.unshift(note);note=''">添加记录</button></div>
        <p v-for="(n,i) in o.notes" :key="i" class="hig-row">{{n}}</p>
      </div></section>
      <section v-if="page==='费用结算'&&summary"><h3 v-if="o.expenses.length">合计 ¥{{money(summary.total)}}</h3><div class="hig-list">
        <div class="hig-row" v-for="e in o.expenses" :key="e.id">{{person(e.payer)}} · {{e.name}}<input type="number" min="0" :value="e.cents/100" @change="e.cents=Math.max(0,Math.round(Number(($event.target as HTMLInputElement).value)*100))"><button @click="o.expenses=o.expenses.filter(x=>x.id!==e.id)">移除</button></div>
        <label class="hig-row">费用名称<input v-model="expense" placeholder="填写名称"></label>
        <label class="hig-row">金额<input type="number" v-model.number="amount" placeholder="元"></label>
        <label class="hig-row">垫付人<select v-model="payer"><option value="">垫付人</option><option v-for="id in o.members" :key="id" :value="id">{{person(id)}}</option></select></label>
        <label class="hig-row"><input type="checkbox" v-model="oil">油费仅乘客分摊</label>
        <button class="hig-row" :disabled="!amount||amount<=0||!expense.trim()||!o.members.includes(payer)" @click="addExpense(o)">登记费用</button>
        <label class="hig-row">结算人<select v-model="o.settler"><option value="">请选择</option><option v-for="id in o.members" :key="id" :value="id">{{person(id)}}</option></select></label>

        <div v-if="summary.unallocated" class="hig-row">待分摊 ¥{{money(summary.unallocated)}}</div>
        <template v-for="kind in ['refund','pay']" :key="kind">
          <b v-if="transfers.some(t=>t.id.startsWith(kind))" class="hig-row">{{kind==='refund'?'返还垫付':'收取分摊'}}</b>
          <label class="hig-row flex" v-for="t in transfers.filter(t=>t.id.startsWith(kind))" :key="t.id">{{person(t.from)}} → {{person(t.to)}} ¥{{money(t.cents)}}
            <small v-if="o.paid[t.id]&&o.paid[t.id]!==t.cents">原确认 ¥{{money(o.paid[t.id])}}，请核对</small>
            <input type="checkbox" :checked="o.paid[t.id]===t.cents" @change="o.paid[t.id]=($event.target as HTMLInputElement).checked?t.cents:0">
          </label>
        </template>
        <div v-if="o.settler" class="hig-row">已确认 ¥{{money(paid)}} · 待转账 ¥{{money(transfers.reduce((s,t)=>s+t.cents,0)-paid)}}</div>
      </div></section>
    </template>
    <template v-else-if="tab==='回忆'">

      <div class="hig-list">
        <div class="hig-row" v-for="m in posts.filter(m=>o?.posts.includes(m.id))" :key="m.id">
          <button class="post" @click="emit('post',m.id)"><span><PhotoImage :photo="{key:m.id,media_id:m.cover_media_id}"/></span>{{m.body||m.date}}</button>
          <button @click="o.posts=o.posts.filter(id=>id!==m.id)">解绑</button>
        </div>
        <label class="hig-row">关联回忆<select value="" @change="o.posts.push(($event.target as HTMLSelectElement).value)"><option value="" disabled>请选择</option><option v-for="m in posts.filter(m=>!o?.posts.includes(m.id))" :key="m.id" :value="m.id">{{m.date}} {{m.body}}</option></select></label>
      </div>
    </template>
  </div>
</section>
<CreationEditor v-if="draft" v-show="!picker" title="发起出行" fields-only :choices="fields"
  :busy="false" :error="error" @back="cancelCreate">
  <template #fields>
    <div class="hig-list outing-basics">
      <label class="hig-row">名称<input placeholder="出行名称" v-model="draft.name"></label>
      <label class="hig-row">目的地<input placeholder="目的地" v-model="draft.destination"></label>
      <CreationDate v-model="draft.date" input-id="outing-date" label="日期"/>
    </div>
  </template>
  <template #actions>
    <GlassButton variant="primary" label="保存" :disabled="!draft.name.trim()||!draft.destination.trim()||!draft.members.length||!draft.routes.length" @click="save"/>
  </template>
</CreationEditor>
<FilterChoices v-if="picker" :key="picker" v-model="pending" :title="pickerTitles[picker]"
  :choices="pickerChoices[picker]" hide-counts :error="!draft&&picker==='routes'&&!pending.length?'至少保留一条路线':''"
  @back="picker=undefined" @keydown.esc.stop="picker=undefined" @done="applyChoice"/>
</template>
<style scoped>
.hero{width:100%;position:relative;border-radius:24px;overflow:hidden;display:block}
.hero span{position:absolute;left:14px;bottom:12px;color:white;background:#142800ed;padding:9px 14px;border-radius:24px;font-weight:600}
header h1{flex:1;text-align:center;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.trips .detail{padding:0 0 60px}
.detail>.sub{text-align:center;margin:12px 0 18px}
.detail>.sliding-tabs{margin-bottom:20px}
.detail .hig-list{margin-bottom:20px}
.detail .hig-row{min-height:54px;font-size:16px;padding-inline:16px}
.detail .memory-field :deep(strong){min-width:0;flex:0 1 auto;overflow-wrap:anywhere}
.detail .hig-row>.sliding-tabs{width:74%}
.detail .toolbar,.toolbar label{display:flex;align-items:center;justify-content:space-between;gap:10px}
.detail .toolbar{margin:0 0 14px;font-size:15px}
.toolbar label{min-width:0}
.toolbar button{flex:none}
.detail select{appearance:none;color:var(--muted);padding:10px 20px 10px 0;text-overflow:ellipsis;background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='18' viewBox='0 0 12 18'%3E%3Cpath d='M2 7l4-4 4 4M2 11l4 4 4-4' fill='none' stroke='%23848b95' stroke-width='1.6'/%3E%3C/svg%3E") no-repeat right center}
.empty{text-align:center;color:var(--muted);padding:24px 0}
.hig-list .hig-row:has(>label>input[type=checkbox]) {
  display:grid; grid-template-columns:minmax(0,1fr); justify-items:start; gap:0;
}
.hig-list .hig-row > label:has(>input[type=checkbox]){width:100%}

.outing-basics input:not([type=date]){text-align:right;color:var(--fg);font:inherit}

.trips{height:100%;width:min(100%,740px);margin:auto;display:flex;flex-direction:column;padding:calc(env(safe-area-inset-top) + 14px) 16px 0;gap:14px}
header,.post{display:flex;align-items:center;gap:10px;width:100%}
header>:first-child:not(button){margin-right:auto}h1,h2{font-size:21px;margin-block:0;overflow-wrap:anywhere}h3{font-size:16px;margin:18px 4px 10px;font-weight:650}
.ui-scroll{flex:1;min-height:0;overflow-y:auto;padding-bottom:calc(112px + env(safe-area-inset-bottom))}
.trip{border-radius:24px;width:100%;overflow:hidden;text-align:left;margin:0 0 16px}.trip>div:last-child{padding:16px;display:grid;gap:7px}
small,.sub,.trip span{color:var(--muted);font-size:14px}
.sliding-tabs{width:100%}.hig-list{margin-bottom:14px}.hig-row{justify-content:space-between;gap:9px;overflow-wrap:anywhere}.flex{flex-wrap:wrap}.hig-row button,button.hig-row:not(.memory-field){color:var(--accent);font-weight:600}.hig-row:not(.memory-field) input:not([type=checkbox]),select{min-width:0;max-width:65%;background:transparent;border:0;color:inherit;font:inherit;text-align:right}
.post{flex:1;min-width:0;text-align:left;font-size:14px}.post span{width:56px;height:56px;border-radius:12px;overflow:hidden;flex:none}
</style>
