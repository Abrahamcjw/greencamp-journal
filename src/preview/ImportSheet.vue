<script setup lang="ts">
import {ref,computed} from 'vue'
import IosBottomSheet from '../components/IosBottomSheet.vue'
import GlassButton from '../components/GlassButton.vue'
import TrailMap from '../components/TrailMap.vue'
import {readTrack,type Imported} from './import.ts'
import {metrics,assignArea,uid} from './model.ts'
import {areasOf,routes} from './state.ts'
import {api} from '../api/client.ts'
const emit=defineEmits<{close:[];saved:[id:string]}>()
const track=ref<Imported>(),name=ref(''),area=ref(''),error=ref(''),busy=ref(false)
const info=computed(()=>track.value&&metrics(track.value.track,track.value.elevations))
async function read(e:Event){
  const file=(e.target as HTMLInputElement).files?.[0]
  if(!file)return
  busy.value=true;error.value='';track.value=undefined
  try{
    const data=await readTrack(file)
    metrics(data.track,data.elevations)
    const a=assignArea({areas:areasOf(await routes())},data.track)
    area.value=a.pending?data.name+'附近（待确认）':a.name
    track.value=data;name.value=data.name
  }catch(e){error.value=(e as Error).message}finally{busy.value=false}
}
async function save(){
  if(!track.value||!name.value.trim()||busy.value)return
  busy.value=true
  try{
    const id=uid()
    await api.request('/preview/routes',{method:'POST',body:{...track.value,...info.value,id,name:name.value.trim(),area:area.value}})
    emit('saved',id)
  }catch(e){error.value=(e as Error).message}finally{busy.value=false}
}
</script>
<template>
  <IosBottomSheet label="新建路线" initial-detent="full" @close="emit('close')">
    <template #header><div class="ui-row"><GlassButton label="取消" icon="close" @click="emit('close')"/><h2>新建路线</h2><GlassButton variant="primary" label="保存" :disabled="busy||!track||!name.trim()" @click="save"/></div></template>
    <div class="hig-list">
      <label class="hig-row">导入轨迹<input type="file" accept=".gpx,.kml,.kmz" :disabled="busy" @change="read"></label>
      <label class="hig-row">名称<input v-model="name" placeholder="路线名称"></label>
      <div v-if="info" class="hig-row">{{info.distance}} 公里 · {{info.difficulty?info.difficulty+' 级':'未分级'}}</div>
      <div v-if="area&&track" class="hig-row">{{area}}</div>
    </div>
    <p class="ui-muted">支持 GPX、KML 和 KMZ。按起点匹配示例区域。</p>
    <p v-if="error" class="ui-error">{{error}}</p>
    <TrailMap v-if="track" :track="track.track" detail/>
  </IosBottomSheet>
</template>
<style scoped>
.ui-row{justify-content:space-between;width:100%}h2{font-size:19px}input{max-width:65%;min-width:0}.hig-row{justify-content:space-between}
</style>
