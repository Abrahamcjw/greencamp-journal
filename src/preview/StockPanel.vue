<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {api} from '../api/client.ts'
import {priceMinor,type Holding} from '../equipment/model.ts'
import {formatYuan,anonymous} from '../equipment/library.ts'
import {owners,people,journeys,person} from './state.ts'
import GlassButton from '../components/GlassButton.vue'
import IosBottomSheet from '../components/IosBottomSheet.vue'
import SlidingTabs from '../components/SlidingTabs.vue'

const props=defineProps<{id:string;initialOwner?:string;readOnly:boolean}>()
const emit=defineEmits<{changed:[]}>()
const stock=ref<Holding[]>([]),spec=ref(''),owner=ref('')
const tab=defineModel<string>({required:true})
const options=[{id:'overview',label:'简介'},{id:'stock',label:'持有记录'},{id:'usage',label:'使用'}]
const specs=computed(()=>[...new Set(stock.value.map(h=>h.spec))])
const holders=computed(()=>[...new Map(stock.value.map(h=>[h.owner,h.name]))])
const selected=computed(()=>stock.value.find(h=>h.spec===spec.value&&h.owner===owner.value))
const total=computed(()=>stock.value.reduce((n,h)=>n+h.qty,0))
const usage=computed(()=>journeys.value.flatMap(o=>o.checklist.filter(c=>c.product===props.id&&c.source===owner.value&&
  (c.variant||specs.value[0])===spec.value&&c.users.length).map(c=>({c,o}))))
const error=ref(''),busy=ref(false),editing=ref(false),newSpec=ref(false),label=ref('')
const draft=ref<{id:string;name:string;checked:boolean;qty:number;price:string}[]>([])
function choose(h:Holding){spec.value=h.spec;owner.value=h.owner}
function selectOwner(id:string){
  owner.value=id
  if(!selected.value)spec.value=stock.value.find(h=>h.owner===id)!.spec
}
function selectSpec(value:string){
  spec.value=value
  if(!selected.value)owner.value=stock.value.find(h=>h.spec===value)!.owner
}
async function load(){
  try{
    await owners()
    stock.value=await api.request<Holding[]>('/preview/stock?id='+encodeURIComponent(props.id))
    if(!selected.value&&stock.value.length)choose(stock.value.find(h=>h.owner===props.initialOwner)??stock.value[0])
  }catch(e){error.value=(e as Error).message}
}
watch(()=>props.id,load,{immediate:true})

function edit(add:boolean){
  label.value=add?'':spec.value
  newSpec.value=add
  error.value=''
  draft.value=[...people.value,anonymous].map(r=>{
    const h=stock.value.find(s=>s.spec===label.value&&s.owner===r.id)
    return {...r,checked:!!h,qty:h?.qty??1,price:h?.price==null?'':String(h.price/100)}
  })
  editing.value=true
}
async function save(){
  if(busy.value)return
  const name=label.value.trim()
  try{
    if(!name)throw Error('请填写型号或规格')
    if(newSpec.value&&specs.value.includes(name))throw Error('该规格已存在，请编辑持有记录')
    const rows=draft.value.filter(d=>d.checked).map(d=>({owner:d.id,qty:d.qty,price:priceMinor(d.price)}))
    if(!rows.length||rows.some(r=>!Number.isSafeInteger(r.qty)||r.qty<1))throw Error('请选择持有人，并填写正整数数量')
    busy.value=true
    stock.value=await api.request<Holding[]>('/preview/stock',{method:'POST',body:{id:props.id,spec:name,rows}})
    spec.value=name
    if(!selected.value)owner.value=rows[0].owner
    editing.value=false;error.value='';emit('changed')
  }catch(e){error.value=(e as Error).message}finally{busy.value=false}
}
</script>
<template>
  <section class="stock">
    <p v-if="error&&!editing" class="ui-error">{{error}}</p>
    <div class="options"><b>角色</b><button v-for="[id,name] in holders" :key="id" class="ui-glass" :aria-pressed="id===owner" @click="selectOwner(id)">{{name}}</button></div>
    <div class="options"><b>规格</b><button v-for="v in specs" :key="v" class="ui-glass" :aria-pressed="spec===v" @click="selectSpec(v)">{{v}}</button></div>
    <div v-if="selected" class="metrics ui-glass">
      <span><small>拥有量</small><strong>{{selected.qty}} 件</strong></span>
      <span><small>单价</small><strong>{{formatYuan(selected.price)||'未填写'}}</strong></span>
      <span><small>产品合计</small><strong>{{total}} 件</strong></span>
    </div>
    <SlidingTabs v-model="tab" :options="options" label="装备内容" glass-motion/>
    <template v-if="tab==='stock'">
      <div class="hig-list">
        <button v-for="h in stock" :key="JSON.stringify([h.owner,h.spec])" class="hig-row entry" :aria-pressed="h===selected" @click="choose(h)">
          <span>{{h.name}}</span><span>{{h.spec}}</span><span>{{h.qty}} 件</span><span>{{formatYuan(h.price)||'—'}}</span>
        </button>
      </div>
      <div v-if="!readOnly" class="actions">
        <GlassButton variant="secondary" label="新增规格" @click="edit(true)"/>
        <GlassButton variant="primary" label="编辑持有记录" @click="edit(false)"/>
      </div>
    </template>
    <template v-else-if="tab==='usage'">
      <b>使用记录</b>
      <p v-if="!usage.length" class="ui-muted">该角色的这款规格暂无使用记录</p>
      <div v-for="{c,o} in usage" :key="c.id" class="hig-list">
        <div class="hig-row">{{o.name}} · {{o.date||'日期待定'}}</div>
        <div class="hig-row">{{c.users.map(person).join('、')}} · {{c.quantity}} 件</div>
      </div>
      <b>关联路线</b>
    </template>
    <IosBottomSheet v-if="editing" label="持有信息" initial-detent="full" @close="editing=false">
      <template #header><div class="actions"><GlassButton label="取消" icon="close" @click="editing=false"/><b>{{newSpec?'新增规格':'编辑持有记录'}}</b><GlassButton label="保存" variant="primary" :disabled="busy" @click="save"/></div></template>
      <label class="gear-input"><span>型号 / 规格</span><input class="gear-box" v-model="label" placeholder="例如 35L" maxlength="80" :readonly="!newSpec"></label>
      <p v-if="error" class="ui-error">{{error}}</p>
      <div v-for="r in draft" :key="r.id" class="owner">
        <label><input type="checkbox" v-model="r.checked"> {{r.name}}</label>
        <div v-if="r.checked" class="gear-pair">
          <label class="gear-input"><span>拥有量</span><input class="gear-box" v-model.number="r.qty" type="number" min="1" inputmode="numeric"></label>
          <label class="gear-input"><span>单价（元）</span><input class="gear-box" v-model="r.price" inputmode="decimal" placeholder="选填"></label>
        </div>
      </div>
    </IosBottomSheet>
  </section>
</template>
<style scoped>
.stock{display:grid;gap:15px;min-width:0}
.options,.actions,.metrics{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:14px}
.options b{color:var(--muted);font-weight:500;margin-right:3px}
.options button{border-radius:24px;padding:9px 14px;overflow-wrap:anywhere}
.options button[aria-pressed=true]{background:var(--accent);color:white}
.metrics{border-radius:20px;padding:14px 8px;text-align:center}
.metrics span{flex:1;display:grid;gap:4px;min-width:0;overflow-wrap:anywhere}
.metrics strong{font-size:19px}.metrics small{color:var(--muted)}
.actions{justify-content:space-between;width:100%}
.entry{display:grid;grid-template-columns:1.25fr 1fr .8fr 1fr;width:100%;font-size:14px;gap:5px;overflow-wrap:anywhere;text-align:left}
.entry span:last-child{text-align:right}.entry[aria-pressed=true]{color:var(--accent);background:var(--lg-accent-soft);font-weight:650}
.owner{padding:15px 0;border-bottom:1px solid var(--thin)}.owner input[type=checkbox]{width:20px;height:20px;vertical-align:middle;accent-color:var(--accent)}.gear-pair{margin-top:12px}
</style>
