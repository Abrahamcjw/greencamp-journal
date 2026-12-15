<script setup lang="ts">
import {onMounted,onBeforeUnmount,ref,watch,nextTick} from 'vue'

const props=defineProps<{title:string;message:string;busy?:boolean;error?:string}>()
const emit=defineEmits<{cancel:[];confirm:[]}>()
const card=ref<HTMLElement>()
let previous:HTMLElement|null=null
function focusFirst(){
  const node=card.value?.querySelector<HTMLButtonElement>('button:not(:disabled)')
  ;(node??card.value)?.focus({preventScroll:true})
}
onMounted(()=>{previous=document.activeElement instanceof HTMLElement?document.activeElement:null;focusFirst()})
onBeforeUnmount(()=>{const node=previous;void nextTick(()=>{if(node?.isConnected)node.focus({preventScroll:true})})})
watch(()=>props.busy,()=>{if(!card.value?.contains(document.activeElement)||document.activeElement instanceof HTMLButtonElement&&document.activeElement.disabled)focusFirst()},{flush:'post'})
function cancel(){if(!props.busy)emit('cancel')}
function keydown(e:KeyboardEvent){
  e.stopPropagation()
  if(e.key==='Escape'){e.preventDefault();cancel();return}
  if(e.key!=='Tab')return
  const buttons=Array.from(card.value?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')??[])
  const first=buttons[0],last=buttons[buttons.length-1]
  if(!first){e.preventDefault();card.value?.focus();return}
  if(e.shiftKey&&(document.activeElement===first||!buttons.includes(document.activeElement as HTMLButtonElement))){e.preventDefault();last.focus()}
  else if(!e.shiftKey&&(document.activeElement===last||!buttons.includes(document.activeElement as HTMLButtonElement))){e.preventDefault();first.focus()}
}
</script>
<template>
  <div class="confirm-overlay" @keydown="keydown" @click.self="cancel">
    <section ref="card" class="confirm-card" role="alertdialog" aria-modal="true" :aria-label="title" :aria-busy="!!busy" tabindex="-1">
      <h2>{{title}}</h2>
      <p>{{message}}</p>
      <p v-if="error" class="ui-error" role="alert">{{error}}</p>
      <div class="confirm-actions">
        <button type="button" class="ui-button ui-secondary" :disabled="busy" @click="cancel">取消</button>
        <button type="button" class="ui-button confirm-danger" :disabled="busy" @click="emit('confirm')">{{busy?'处理中…':'确认'}}</button>
      </div>
    </section>
  </div>
</template>
