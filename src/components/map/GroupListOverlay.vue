<script setup lang="ts">
import {computed,nextTick,ref,watch} from 'vue'
import {allMarkers,mapChoiceCounts,matchingMarkers,markerKinds,members,type Group,type MapData,type MapFilters} from '../../map/types.ts'
import AppIcon from '../AppIcon.vue'
import GlassButton from '../GlassButton.vue'
import GlassSearch from '../GlassSearch.vue'
import GlassPanel from '../GlassPanel.vue'
import FilterMenu from '../FilterMenu.vue'
import FilterChoices from '../FilterChoices.vue'

const props=defineProps<{data:MapData;value:MapFilters;publicRead?:boolean;busy?:boolean;error?:string}>()
const emit=defineEmits<{create:[string];rename:[Group,string];remove:[Group];back:[];apply:[MapFilters]}>()
const manage=ref(false)
const draft=ref({...props.value})
const pending=ref<string[]>([])
const field=ref<keyof MapFilters>()
const names={group:'分组',kind:'标点类型',visit:'到访状态'}
const defaults={group:'全部分组',kind:'全部类型',visit:'全部'}
const fields = ['group','kind','visit'] as const
const choices=computed(()=>({
  group:props.data.groups,
  kind:Object.entries(markerKinds).filter(([key])=>key!=='fish').map(([id,item])=>({id,name:item.label})),
  visit:[{id:'unvisited',name:'没去过'},{id:'visited',name:'去过'}]
}))
const options=computed(()=>fields.map(id=>({
  id,label:names[id],value:choices.value[id].find(item=>item.id===draft.value[id])?.name ?? defaults[id]
})))
const counts=computed(()=>field.value && mapChoiceCounts(props.data,draft.value,field.value))
const total=computed(()=>matchingMarkers(props.data,draft.value).length)
watch(()=>props.data.groups,groups=>{
  if(draft.value.group!=='all'&&!groups.some(g=>g.id===draft.value.group))draft.value.group='all'
})
function open(id:keyof MapFilters){
  const value=draft.value[id]
  pending.value=value==='all'?[]:[value]
  field.value=id
}
function done(){
  if(field.value)draft.value={...draft.value,[field.value]:pending.value[0]??'all'}
  field.value=undefined
}

const query=ref('')
const dialogMode=ref<'create'|'rename'|null>(null),dialogTarget=ref<Group|null>(null),dialogName=ref(''),dialogInput=ref<HTMLInputElement>()
const openSwipeId=ref(''),swipeId=ref(''),swipeOffset=ref(0)
const ACTION_WIDTH=124
let drag:{id:string;pointerId:number;x:number;y:number;base:number;locked:'h'|'v'|null;moved:boolean}|null=null
const groups=computed(()=>props.data.groups.filter(g=>g.name.toLocaleLowerCase().includes(query.value.trim().toLocaleLowerCase())))

function openCreate(){
  openSwipeId.value='';dialogMode.value='create';dialogTarget.value=null;dialogName.value=''
  void nextTick(()=>dialogInput.value?.focus())
}
function openRename(g:Group){
  openSwipeId.value='';dialogMode.value='rename';dialogTarget.value=g;dialogName.value=g.name
  void nextTick(()=>dialogInput.value?.focus())
}
function closeDialog(){dialogMode.value=null;dialogTarget.value=null;dialogName.value=''}
function submitDialog(){
  const name=dialogName.value.trim()
  if(!name||props.busy)return
  if(dialogMode.value==='create')emit('create',name)
  else if(dialogMode.value==='rename'&&dialogTarget.value&&name!==dialogTarget.value.name)emit('rename',dialogTarget.value,name)
  closeDialog()
}
function rowOffset(id:string){
  if(swipeId.value===id)return swipeOffset.value
  return openSwipeId.value===id?ACTION_WIDTH:0
}
function onPointerDown(id:string,e:PointerEvent){
  if(!e.isPrimary||e.button!==0)return
  const base=openSwipeId.value===id?ACTION_WIDTH:0
  if(openSwipeId.value&&openSwipeId.value!==id)openSwipeId.value=''
  drag={id,pointerId:e.pointerId,x:e.clientX,y:e.clientY,base,locked:null,moved:false}
}
function onPointerMove(e:PointerEvent){
  if(!drag||drag.pointerId!==e.pointerId)return
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y
  if(!drag.locked){
    if(Math.abs(dx)<6&&Math.abs(dy)<6)return
    if(Math.abs(dy)>Math.abs(dx)){drag=null;return}
    drag.locked='h';drag.moved=true;swipeId.value=drag.id
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  swipeOffset.value=Math.max(0,Math.min(ACTION_WIDTH,drag.base-dx))
}
function onPointerUp(e:PointerEvent){
  if(!drag||drag.pointerId!==e.pointerId)return
  const {id,moved}=drag
  const shouldOpen=swipeOffset.value>ACTION_WIDTH*0.36
  drag=null;swipeId.value='';swipeOffset.value=0
  if(moved)openSwipeId.value=shouldOpen?id:''
}
function onCardClick(g:Group){
  if(openSwipeId.value){openSwipeId.value='';return}
  openRename(g)
}
</script>
<template>
  <FilterChoices v-if="field" v-model="pending" single :searchable="field==='group'"
    :title="names[field]" :choices="choices[field]" :counts="counts" @back="field=undefined" @done="done" />
  <FilterMenu v-else-if="!manage" title="筛选标点" :options="options" :action="'查看 '+total+' 个标点'"
    :manage-label="publicRead ? undefined : '管理分组'" @manage="manage=true"
    @open="open" @reset="draft={...allMarkers}" @back="emit('back')" @apply="emit('apply',draft)">
    <p v-if="error" class="ui-error" role="alert">{{error}}</p>
  </FilterMenu>
  <GlassPanel v-else class="memory-options" title="管理分组" done="新建分组" :busy="busy"
    @back="manage=false;query='';openSwipeId=''" @done="openCreate">
    <div class="ios-sheet-stack" @click="openSwipeId=''">
      <GlassSearch v-model="query" placeholder="搜索分组" />
      <p v-if="error" class="ui-error" role="alert">{{error}}</p>
      <template v-if="groups.length">
        <div v-for="g in groups" :key="g.id" class="swipe-row" @click.stop>
          <div class="swipe-front" @pointerdown="onPointerDown(g.id,$event)" @pointermove="onPointerMove" @pointerup="onPointerUp" @pointercancel="onPointerUp">
            <button type="button" class="groupcard" :disabled="busy" @click="onCardClick(g)">
              <span class="groupglyph"><AppIcon name="album" /></span>
              <span><strong>{{g.name}}</strong><small>{{members(data,g.id).length}} 个位置 · {{g.date.slice(0,10)}}</small></span>
            </button>
          </div>
          <div class="swipe-actions" :class="{'is-dragging':swipeId===g.id,'is-open':rowOffset(g.id)>0}" :style="{width:rowOffset(g.id)+'px',opacity:rowOffset(g.id)/ACTION_WIDTH,marginLeft:rowOffset(g.id)>4?'8px':'0px'}" :aria-hidden="rowOffset(g.id)===0">
            <button type="button" class="swipe-btn is-edit" :disabled="busy||rowOffset(g.id)===0" @click="openRename(g)">改名</button>
            <button type="button" class="swipe-btn is-delete" :disabled="busy||rowOffset(g.id)===0" @click="openSwipeId='';emit('remove',g)">删除</button>
          </div>
        </div>
        <p class="ui-muted swipe-hint">向左滑动分组可改名或删除</p>
      </template>
      <p v-else-if="query.trim()" class="ui-muted eq-empty">暂无匹配分组</p>
    </div>
  </GlassPanel>

  <div v-if="dialogMode" class="confirm-overlay" role="dialog" aria-modal="true" :aria-label="dialogMode==='create'?'新建分组':'重命名分组'" @click.self="closeDialog">
    <div class="confirm-card">
      <h2>{{dialogMode==='create'?'新建分组':'重命名分组'}}</h2>
      <p>{{dialogMode==='create'?'为这组标点起一个名称':'修改当前分组的名称'}}</p>
      <input ref="dialogInput" v-model="dialogName" class="ui-input" maxlength="80" autocomplete="off" enterkeyhint="done" aria-label="分组名称" placeholder="分组名称" @keydown.enter.prevent="submitDialog" @keydown.esc="closeDialog">
      <div class="confirm-actions">
        <GlassButton label="取消" variant="secondary" @click="closeDialog" />
        <GlassButton :label="dialogMode==='create'?'创建':'保存'" variant="primary" :disabled="!dialogName.trim()" @click="submitDialog" />
      </div>
    </div>
  </div>
</template>
