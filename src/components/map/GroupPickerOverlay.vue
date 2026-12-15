<script setup lang="ts">
import {computed,nextTick,ref} from 'vue'
import {members,type MapData,type MarkerDraft} from '../../map/types.ts'
import AppIcon from '../AppIcon.vue'
import GlassButton from '../GlassButton.vue'
import GlassSearch from '../GlassSearch.vue'

const props=defineProps<{data:MapData;draft:MarkerDraft}>()
const emit=defineEmits<{back:[];select:[string,string]}>()
const query=ref(''),creating=ref(false),newName=ref(props.draft.newGroupName),nameInput=ref<HTMLInputElement>()
const groups=computed(()=>props.data.groups.filter(g=>g.name.toLocaleLowerCase().includes(query.value.trim().toLocaleLowerCase())))
const trimmedNew=computed(()=>newName.value.trim())
const duplicateNew=computed(()=>!!trimmedNew.value&&props.data.groups.some(g=>g.name.trim().toLocaleLowerCase()===trimmedNew.value.toLocaleLowerCase()))
function openCreate(){
  newName.value=props.draft.newGroupName;creating.value=true
  void nextTick(()=>nameInput.value?.focus())
}
function pickNew(){
  if(!trimmedNew.value||duplicateNew.value)return
  creating.value=false;emit('select','',trimmedNew.value)
}
</script>
<template>
  <section class="overlay" aria-label="所属分组">
    <header class="searchtop">
      <GlassButton label="返回编辑" icon="back" @click="emit('back')" />
      <GlassSearch v-model="query" placeholder="搜索分组" />
      <GlassButton label="新建分组" icon="plus" @click="openCreate" />
    </header>
    <div class="overlay-list">
      <div class="hig-list">
        <button type="button" class="hig-row is-kv is-clickable gm-ios-row" :aria-pressed="!draft.groupId&&!draft.newGroupName" @click="emit('select','','')">
          <span class="gm-setting-lead">
            <span class="gm-ios-icon" style="background:#8E8E93"><AppIcon name="pin" /></span>
            <span><strong>不加入分组</strong><small class="ui-muted" style="display:block">作为独立标点保存</small></span>
          </span>
          <AppIcon v-if="!draft.groupId&&!draft.newGroupName" name="check" class="hig-accent-icon" />
        </button>
        <button v-if="draft.newGroupName&&!draft.groupId" type="button" class="hig-row is-kv is-clickable gm-ios-row" :aria-pressed="true" @click="openCreate">
          <span class="gm-setting-lead">
            <span class="gm-ios-icon" style="background:#34C759"><AppIcon name="plus" /></span>
            <span><strong>{{draft.newGroupName}}</strong><small class="ui-muted" style="display:block">待创建的新分组（点击可修改）</small></span>
          </span>
          <AppIcon name="check" class="hig-accent-icon" />
        </button>
        <button v-for="g in groups" :key="g.id" type="button" class="hig-row is-kv is-clickable gm-ios-row" :aria-pressed="draft.groupId===g.id" @click="emit('select',g.id,'')">
          <span class="gm-setting-lead">
            <span class="gm-ios-icon" style="background:#007AFF"><AppIcon name="album" /></span>
            <span><strong>{{g.name}}</strong><small class="ui-muted" style="display:block">{{members(data,g.id).length}} 个位置</small></span>
          </span>
          <AppIcon v-if="draft.groupId===g.id" name="check" class="hig-accent-icon" />
        </button>
      </div>
      <p v-if="!groups.length&&query.trim()" class="ui-muted eq-empty">暂无匹配分组</p>
    </div>
    <div v-if="creating" class="confirm-overlay" role="dialog" aria-modal="true" aria-label="新建分组" @click.self="creating=false">
      <div class="confirm-card">
        <h2>新建分组</h2>
        <p>保存标点时将自动归入该分组</p>
        <input ref="nameInput" v-model="newName" class="ui-input" maxlength="80" autocomplete="off" enterkeyhint="done" aria-label="新分组名称" placeholder="分组名称" @keydown.enter.prevent="pickNew" @keydown.esc="creating=false">
        <p v-if="duplicateNew" class="ui-error" role="alert">已有同名分组，请直接从列表选择</p>
        <div class="confirm-actions">
          <GlassButton label="取消" variant="secondary" @click="creating=false" />
          <GlassButton label="选用" variant="primary" :disabled="!trimmedNew||duplicateNew" @click="pickNew" />
        </div>
      </div>
    </div>
  </section>
</template>
