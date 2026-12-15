<script setup lang="ts">
import { ref } from 'vue'
import AppIcon from './AppIcon.vue'
const props=withDefaults(defineProps<{ modelValue:string; placeholder?:string; disabled?:boolean }>(),{placeholder:'搜索',disabled:false})
const emit=defineEmits<{ 'update:modelValue':[string]; search:[string]; focus:[] }>()
const inputEl=ref<HTMLInputElement>()
function focusField(event:MouseEvent){
  if(event.target instanceof Element && !event.target.closest('input,button'))
    (event.currentTarget as HTMLFormElement).querySelector('input')?.focus({preventScroll:true})
}
function input(event:Event){emit('update:modelValue',(event.target as HTMLInputElement).value)}
defineExpose({ focus: () => inputEl.value?.focus() })
</script>

<template>
  <form class="ui-search" action="" role="search" @click="focusField" @submit.prevent="emit('search',props.modelValue)">
    <AppIcon name="search" />
    <input ref="inputEl" type="search" enterkeyhint="search" :value="modelValue" :placeholder="placeholder" :aria-label="placeholder" :disabled="disabled" @input="input" @focus="emit('focus')">
    <button v-if="modelValue" type="button" class="ui-search-clear" aria-label="清空搜索" :disabled="disabled" @click="emit('update:modelValue','')"><AppIcon name="close" /></button>
  </form>
</template>
