<script setup lang="ts">
import { markerDisplayColor } from '../../../shared/markers.ts'
import {computed,ref} from 'vue'
import {markerKinds,markerColors,type Group,type MarkerDraft,type MarkerKind} from '../../map/types.ts'
import {validCoordinate} from '../../../shared/coordinates.ts'
import GlassButton from '../GlassButton.vue'
import AppIcon from '../AppIcon.vue'

const props=withDefaults(defineProps<{draft:MarkerDraft;groups:Group[];busy:boolean;error:string;allowContinue?:boolean;allowedKinds?:readonly MarkerKind[]}>(),{allowContinue:true})
const emit=defineEmits<{update:[MarkerDraft];save:[boolean];cancel:[];group:[];relocate:[]}>()
const kinds=computed(()=>props.allowedKinds ?? Object.keys(markerKinds).filter(k=>k!=='fish') as MarkerKind[])
const ready=computed(()=>!props.busy&&(!!props.draft.id||!!props.draft.coordinate&&validCoordinate(props.draft.coordinate)))
const groupName=computed(()=>props.groups.find(g=>g.id===props.draft.groupId)?.name||props.draft.newGroupName||'不加入分组')
const full=ref(false)
let grab:{id:number;y:number;full:boolean}|null=null,skipGrabClick=false
function change(patch:Partial<MarkerDraft>){emit('update',{...props.draft,...patch})}
function kind(k:MarkerKind){change({kind:k,color:markerKinds[k].color})}
function grabDown(e:PointerEvent){
  if(!e.isPrimary||e.button!==0)return
  if(e.target instanceof Element&&e.target.closest('button,input'))return
  skipGrabClick=false;grab={id:e.pointerId,y:e.clientY,full:full.value}
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}
function grabEnd(e:PointerEvent,cancelled=false){
  if(grab?.id!==e.pointerId)return
  const dy=e.clientY-grab.y
  const next=!cancelled&&Math.abs(dy)>24?dy<0:grab.full
  grab=null;skipGrabClick=cancelled||Math.abs(dy)>24
  full.value=next
}
function grabClick(e:MouseEvent){if(e.detail===0||!skipGrabClick)full.value=!full.value;skipGrabClick=false}
</script>
<template>
  <section class="marker-editor" :class="{'is-full':full}" :aria-label="draft.id?'编辑标注':'新建标注'">
    <div class="edithead" @pointerdown="grabDown" @pointerup="grabEnd($event)" @pointercancel="grabEnd($event,true)" @lostpointercapture.self="grabEnd($event,true)">
      <input class="namefield glass ui-glass" aria-label="位置名称" placeholder="位置名称（可不填）" :value="draft.name" maxlength="80" :disabled="busy" @input="change({name:($event.target as HTMLInputElement).value})">
      <GlassButton v-if="draft.coordinate" label="重选位置" icon="loc" :disabled="busy" @click="emit('relocate')" />
      <GlassButton label="关闭" icon="close" :disabled="busy" @click="emit('cancel')" />
    </div>
    <div class="editbody glass ui-glass">
      <button type="button" class="editor-grabber" :aria-label="full?'收起全部图标':'展开全部图标'" :aria-expanded="full" @pointerdown="grabDown" @pointerup="grabEnd($event)" @pointercancel="grabEnd($event,true)" @lostpointercapture.self="grabEnd($event,true)" @click="grabClick"><span></span></button>
      <div class="iconGrid" :class="{'is-expanded':full}" aria-label="标注类型">
        <button v-for="k in kinds" :key="k" type="button" :title="markerKinds[k].label" :aria-label="markerKinds[k].label" :aria-pressed="draft.kind===k" :style="{'--marker-color':markerKinds[k].color}" :disabled="busy" @click="kind(k)"><AppIcon :name="k" /></button>
      </div>
      <button type="button" class="group-select-row" :disabled="busy" @click="emit('group')"><span>所属分组</span><span>{{groupName}}</span><AppIcon name="back" /></button>
      <div class="colorrow" aria-label="标注颜色"><div class="colorgrid"><button v-for="c in markerColors" :key="c" type="button" :aria-label="'选择颜色 '+c" :aria-pressed="markerDisplayColor(draft.color)===c" :disabled="busy" @click="change({color:c})"><span :style="{background:c}"><AppIcon v-if="markerDisplayColor(draft.color)===c" name="check" /></span></button></div></div>
      <p v-if="error" class="ui-error" role="alert">{{error}}</p>
      <div class="editactions"><GlassButton :label="busy?'保存中…':draft.id?'保存修改':'创建'" :class="{'is-saving':busy}" variant="primary" :disabled="!ready" @click="emit('save',false)" /><GlassButton v-if="allowContinue!==false&&!draft.id&&(draft.groupId||draft.newGroupName.trim())" :label="busy?'保存中…':'保存并继续添加关联位置'" :class="{'is-saving':busy}" icon="plus" variant="secondary" :disabled="!ready" @click="emit('save',true)" /></div>
    </div>
  </section>
</template>
