<script setup lang="ts">
import {computed,ref,watch,onActivated} from 'vue'
import GlassButton from '../components/GlassButton.vue'
import SourceHeader from '../components/SourceHeader.vue'
import SlidingTabs from '../components/SlidingTabs.vue'
import TrailMap from '../components/TrailMap.vue'
import IosBottomSheet from '../components/IosBottomSheet.vue'
import PhotoImage from '../components/PhotoImage.vue'
import {api} from '../api/client.ts'
import type {Trail} from '../../shared/trails.ts'
import type {MemoryPost} from '../../shared/memory-posts.ts'
import {newOuting,uid,settlement,money,today} from './model.ts'
import {journeys,person,people,owners,routes,warning,type Plan} from './state.ts'
const images=Object.fromEntries(Object.entries(import.meta.glob<string>('../assets/trails/*.webp',{eager:true,import:'default'})).map(([key,url])=>[key.split('/').pop()!.split('.')[0],url]))
function closeTrip(){
  if(props.backLabel)emit('back')
  else o.value=undefined
}
const props=defineProps<{create:number;route:string;backLabel?:string}>()
const emit=defineEmits<{back:[];menu:[];started:[];trail:[id:string];item:[id:string];post:[id:string];chrome:[v:boolean]}>()
import type {Holding} from '../equipment/model.ts'
const gear=ref<{id:string;title:string;model:string;stock:Holding[]}[]>([]),trails=ref<Trail[]>([]),posts=ref<MemoryPost[]>([])
const o=ref<Plan>(),draft=ref<Plan>(),focus=ref(''),tab=ref('清单'),error=ref('')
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
  note.value=vote.value=purchase.value=buyer.value=driver.value=pickup.value=''
  budget.value=undefined;passengers.value=[]
  o.value=plan;focus.value='';tab.value='清单';carrier.value=payer.value=plan.members[0]??''
  selected.value='';expense.value='';amount.value=undefined;oil.value=false
}
function start(){
  const t=trails.value.find(t=>t.id===props.route)
  draft.value={...newOuting(t?t.name+'出行':'',t?.location??''),posts:[],routes:t?[t.id]:[]}
  emit('started')
}
function save(){
  if(!draft.value?.name.trim()||!draft.value.destination.trim())return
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
<section class="trips">
  <header>
    <GlassButton v-if="o||backLabel" icon="back" label="返回" @click="closeTrip"/>
    <h1 v-if="o">{{o.name}}</h1>
    <SourceHeader v-else title="出行" :total="journeys.length" subtitle="全部出行"/>
    <GlassButton v-if="!o" label="新建出行" icon="plus" @click="start"/>
    <GlassButton label="菜单" icon="ellipsis" @click="emit('menu')"/>
  </header>
  <p v-if="error||warning" class="ui-error">{{error||warning}}</p>
  <div v-if="!o" class="ui-scroll">
    <button v-for="plan in journeys" :key="plan.id" class="trip ui-glass" @click="open(plan)">
      <TrailMap v-if="trails.find(t=>plan.routes.includes(t.id))?.track" :track="trails.find(t=>plan.routes.includes(t.id))!.track!" :thumbnail="images[plan.routes[0]]"/>
      <div><small>{{plan.date||'日期待定'}} · {{plan.status}}</small><h2>{{plan.name}}</h2><span>{{plan.destination}} · {{plan.members.length}} 人 · {{plan.routes.length}} 条路线</span></div>
    </button>
  </div>
  <div v-else class="ui-scroll">
    <div class="sub">{{o.date||'日期待定'}} · {{o.destination}} · {{o.status}}</div>
    <button class="route ui-glass" v-for="t in linked" :key="t.id" @click="emit('trail',t.id)">
      <TrailMap v-if="t.track" :track="t.track" :thumbnail="images[t.id]"/><b>{{t.name}}</b><small>{{t.distance_km}} 公里</small>
    </button>
    <div class="members"><button v-for="id in ['',...o.members]" :key="id" class="ui-glass" :aria-pressed="focus===id" @click="focus=id">{{id?person(id):'全员'}}</button></div>
    <SlidingTabs v-model="tab" :options="tabs" label="出行内容" glass-motion/>
    <template v-if="tab==='清单'">
      <h3>{{focus?person(focus)+'的装包清单':'装备分工'}}</h3>
      <div v-for="c in o.checklist.filter(x=>!focus||x.carrier===focus)" :key="c.id" class="hig-list">
        <div class="hig-row"><button @click="emit('item',c.product)">{{gear.find(x=>x.id===c.product)?.title||'已移除装备'}} {{c.variant}}</button><label><input type="checkbox" v-model="c.packed">已装包</label></div>
        <div class="hig-row">{{c.source==='unassigned'?'佚名':person(c.source)}}提供 {{c.quantity}} 件 · {{person(c.carrier)}}携带<button @click="o.checklist=o.checklist.filter(x=>x.id!==c.id)">移除</button></div>
        <div class="hig-row flex">使用人<label v-for="id in o.members" :key="id"><input type="checkbox" v-model="c.users" :value="id">{{person(id)}}</label></div>
      </div>
      <div class="hig-list">
        <label class="hig-row">装备<select v-model="selected"><option value="">请选择</option><option v-for="g in gear" :key="g.id" :value="g.id">{{g.model}} {{g.title}}</option></select></label>
        <label v-if="choices.length" class="hig-row">规格与来源<select v-model="stockIndex"><option v-for="(h,i) in choices" :key="i" :value="i">{{h.spec}} · {{h.name}} · {{h.qty}} 件</option></select></label>
        <label v-if="choices.length" class="hig-row">携带数量<input v-model.number="qty" type="number" min="1"></label>
        <label class="hig-row">携带人<select v-model="carrier"><option v-for="id in carriers" :key="id" :value="id">{{person(id)}}</option></select></label>
        <button class="hig-row" :disabled="!selected||!Number.isSafeInteger(qty)||qty<1||!carriers.includes(carrier)" @click="addItem(o)">加入清单</button>
      </div>
      <p v-if="!o.members.length">在「记录」中选择报名成员后可分配装备。</p>
    </template>
    <template v-else-if="tab==='记录'">
      <h3>出行安排</h3>
      <div class="hig-list">
        <label class="hig-row">名称<input v-model="o.name"></label><label class="hig-row">目的地<input v-model="o.destination"></label>
        <label class="hig-row">日期<input type="date" v-model="o.date"></label>
        <label class="hig-row">进度<select v-model="o.status"><option>筹备</option><option>途中</option><option>回顾</option></select></label>
        <label class="hig-row">集合<input v-model="o.meeting"></label>
        <div class="hig-row flex">报名<label v-for="r in members" :key="r.id"><input type="checkbox" v-model="o.members" :value="r.id">{{r.name}}</label></div>
        <div class="hig-row flex">司机<label v-for="id in o.members" :key="id"><input type="checkbox" v-model="o.drivers" :value="id">{{person(id)}}</label></div>
        <label class="hig-row" v-for="t in trails" :key="t.id">{{t.name}}<input type="checkbox" v-model="o.routes" :value="t.id"></label>
      </div>
      <details><summary>日期投票</summary><div class="hig-list">
        <div class="hig-row"><input type="date" v-model="vote"><button :disabled="!vote||o.votes.some(v=>v.date===vote)" @click="o.votes.push({date:vote,members:[]});vote=''">添加</button></div>
        <div class="hig-row flex" v-for="v in o.votes" :key="v.date"><button @click="o.date=v.date">{{v.date}} · {{v.members.length}} 票</button><label v-for="id in o.members" :key="id"><input type="checkbox" :value="id" v-model="v.members">{{person(id)}}</label></div>
      </div></details>
      <details><summary>拼车分组</summary><div class="hig-list">
        <div v-for="c in o.cars" :key="c.driver" class="hig-row flex">
          {{person(c.driver)}} 驾驶 · {{c.members.map(person).join('、')}} {{c.pickup}}
          <button @click="o.cars=o.cars.filter(x=>x.driver!==c.driver);o.drivers=o.drivers.filter(id=>id!==c.driver)">移除</button>
        </div>
        <label class="hig-row">驾驶人<select v-model="driver"><option value="">请选择</option><option v-for="id in o.members" :key="id" :value="id">{{person(id)}}</option></select></label>
        <div class="hig-row flex">乘客<label v-for="id in o.members.filter(x=>x!==driver&&!o?.drivers.includes(x))" :key="id"><input type="checkbox" v-model="passengers" :value="id">{{person(id)}}</label></div>
        <div class="hig-row"><input placeholder="上车地点" v-model="pickup"><button :disabled="!driver" @click="addCar(o)">保存分组</button></div>
      </div></details>
      <details><summary>采购清单</summary><div class="hig-list">
        <label v-for="p in o.purchase" :key="p.id" class="hig-row"><input type="checkbox" v-model="p.done">{{p.name}} · {{person(p.owner)}} · ¥{{p.budget}}</label>
        <div class="hig-row"><input placeholder="采购项目" v-model="purchase"><select v-model="buyer"><option value="">负责人</option><option v-for="id in o.members" :key="id" :value="id">{{person(id)}}</option></select></div>
        <div class="hig-row"><input type="number" placeholder="预算（元）" v-model.number="budget"><button :disabled="!purchase||!buyer" @click="o.purchase.push({id:uid(),owner:buyer,name:purchase,budget:budget||0,done:false});purchase='';budget=undefined">添加采购</button></div>
      </div></details>
      <details><summary>路线完成与途中记录</summary><div class="hig-list">
        <div v-for="t in linked" :key="t.id" class="hig-row flex"><b>{{t.name}}</b><label v-for="id in o.members" :key="id"><input type="checkbox" :checked="o.completed[t.id]?.includes(id)" @change="toggle(o,t.id,id)">{{person(id)}}</label></div>
        <div class="hig-row"><input v-model="note" placeholder="途中记录"><button :disabled="!note.trim()" @click="o.notes.unshift(note);note=''">添加记录</button></div>
        <p v-for="(n,i) in o.notes" :key="i" class="hig-row">{{n}}</p>
      </div></details>
      <details v-if="summary"><summary>费用结算 · ¥{{money(summary.total)}}</summary><div class="hig-list">
        <div class="hig-row" v-for="e in o.expenses" :key="e.id">{{person(e.payer)}} · {{e.name}}<input type="number" min="0" :value="e.cents/100" @change="e.cents=Math.max(0,Math.round(Number(($event.target as HTMLInputElement).value)*100))"><button @click="o.expenses=o.expenses.filter(x=>x.id!==e.id)">移除</button></div>
        <div class="hig-row"><input v-model="expense" placeholder="费用名称"><input type="number" v-model.number="amount" placeholder="金额（元）"></div>
        <div class="hig-row"><select v-model="payer"><option value="">垫付人</option><option v-for="id in o.members" :key="id" :value="id">{{person(id)}}</option></select><label><input type="checkbox" v-model="oil">油费仅乘客分摊</label></div>
        <button class="hig-row" :disabled="!amount||amount<=0||!expense.trim()||!o.members.includes(payer)" @click="addExpense(o)">登记费用</button>
        <label class="hig-row">结算人<select v-model="o.settler"><option value="">请选择</option><option v-for="id in o.members" :key="id" :value="id">{{person(id)}}</option></select></label>
        <div v-if="!o.settler" class="hig-row">请选择结算人</div>
        <div v-if="summary.unallocated" class="hig-row">待分摊 ¥{{money(summary.unallocated)}}</div>
        <template v-for="kind in ['refund','pay']" :key="kind">
          <b class="hig-row">{{kind==='refund'?'返还垫付':'收取分摊'}}</b>
          <label class="hig-row flex" v-for="t in transfers.filter(t=>t.id.startsWith(kind))" :key="t.id">{{person(t.from)}} → {{person(t.to)}} ¥{{money(t.cents)}}
            <small v-if="o.paid[t.id]&&o.paid[t.id]!==t.cents">原确认 ¥{{money(o.paid[t.id])}}，请核对</small>
            <input type="checkbox" :checked="o.paid[t.id]===t.cents" @change="o.paid[t.id]=($event.target as HTMLInputElement).checked?t.cents:0">
          </label>
        </template>
        <div v-if="o.settler" class="hig-row">已确认 ¥{{money(paid)}} · 待转账 ¥{{money(transfers.reduce((s,t)=>s+t.cents,0)-paid)}}</div>
      </div></details>
    </template>
    <template v-else-if="tab==='回忆'">
      <h3>本次出行回忆</h3>
      <div class="hig-list">
        <div class="hig-row" v-for="m in posts.filter(m=>o?.posts.includes(m.id))" :key="m.id">
          <button class="post" @click="emit('post',m.id)"><span><PhotoImage :photo="{key:m.id,media_id:m.cover_media_id}"/></span>{{m.body||m.date}}</button>
          <button @click="o.posts=o.posts.filter(id=>id!==m.id)">解绑</button>
        </div>
        <label class="hig-row">关联回忆<select value="" @change="o.posts.push(($event.target as HTMLSelectElement).value)"><option value="" disabled>请选择</option><option v-for="m in posts.filter(m=>!o?.posts.includes(m.id))" :key="m.id" :value="m.id">{{m.date}} {{m.body}}</option></select></label>
      </div>
    </template>
  </div>
  <IosBottomSheet v-if="draft" label="发起出行" initial-detent="full" @close="draft=undefined;if(backLabel)emit('back')">
    <template #header><header><GlassButton icon="close" label="取消" @click="draft=undefined;if(backLabel)emit('back')"/><h2>发起出行</h2><GlassButton variant="primary" label="保存" :disabled="!draft.name.trim()||!draft.destination.trim()" @click="save"/></header></template>
    <div class="hig-list">
      <label class="hig-row">名称<input placeholder="出行名称" v-model="draft.name"></label>
      <label class="hig-row">目的地<input placeholder="目的地" v-model="draft.destination"></label>
      <label class="hig-row">日期<input type="date" v-model="draft.date"></label>
    </div>
    <h3>报名成员</h3><div class="hig-list"><label class="hig-row" v-for="r in members" :key="r.id">{{r.name}}<input type="checkbox" v-model="draft.members" :value="r.id"></label></div>
    <h3>关联路线</h3><div class="hig-list"><label class="hig-row" v-for="t in trails" :key="t.id">{{t.name}}<input type="checkbox" v-model="draft.routes" :value="t.id"></label></div>
  </IosBottomSheet>
</section>
</template>
<style scoped>
.trips{height:100%;width:min(100%,740px);margin:auto;display:flex;flex-direction:column;padding:calc(env(safe-area-inset-top) + 14px) 16px 0;gap:14px}
header,.route,.members,.post{display:flex;align-items:center;gap:10px;width:100%}
header>:first-child:not(button),h1,h2{margin-right:auto}h1,h2{font-size:21px;margin-block:0;overflow-wrap:anywhere}h3,summary{font-size:16px;margin:18px 4px 10px;font-weight:650}
.ui-scroll{flex:1;min-height:0;overflow-y:auto;padding-bottom:calc(112px + env(safe-area-inset-bottom))}
.trip{border-radius:24px;width:100%;overflow:hidden;text-align:left;margin:0 0 16px}.trip>div:last-child{padding:16px;display:grid;gap:7px}
small,.sub,.trip span{color:var(--muted);font-size:14px}.route{margin-top:10px;padding:8px;border-radius:18px;text-align:left}.route>:first-child{width:28%;border-radius:12px;overflow:hidden}.route small{margin-left:auto}
.members{overflow:auto;padding:14px 2px}.members button{flex:none;padding:9px 16px;border-radius:24px}.members button[aria-pressed=true]{background:var(--accent);color:white}
.sliding-tabs{width:100%}.hig-list{margin-bottom:14px}.hig-row{justify-content:space-between;gap:9px;overflow-wrap:anywhere}.flex{flex-wrap:wrap}.hig-row button,button.hig-row{color:var(--accent);font-weight:600}.hig-row input:not([type=checkbox]),select{min-width:0;max-width:65%;background:transparent;border:0;color:inherit;font:inherit;text-align:right}.hig-row input[type=checkbox]{width:19px;height:19px;accent-color:var(--accent);vertical-align:middle}
.post{flex:1;min-width:0;text-align:left;font-size:14px}.post span{width:56px;height:56px;border-radius:12px;overflow:hidden;flex:none}
</style>
