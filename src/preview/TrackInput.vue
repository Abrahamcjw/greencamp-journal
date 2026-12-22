<script setup lang="ts">
import {ref} from 'vue'
defineProps<{busy:boolean;label:string}>()
const emit=defineEmits<{file:[value:File]}>()
const entry=location.origin+'/#import'
const error=ref('')
function choose(e:Event){
  const el=e.target as HTMLInputElement,file=el.files?.[0]
  el.value=''
  if(file){error.value='';emit('file',file)}
}
async function paste(){
  error.value=''
  try{
    const text=(await navigator.clipboard.readText()).trim()
    if(text.length>12*1024*1024||!text)throw Error()
    const xml=text.startsWith('<')?text:new TextDecoder().decode(Uint8Array.from(atob(text),s=>s.charCodeAt(0)))
    if(!/<(gpx|kml)[\s>]/i.test(xml))throw Error()
    emit('file',new File([xml],/<gpx[\s>]/i.test(xml)?'两步路.gpx':'两步路.kml'))
  }catch{error.value='无法读取 GPX 或 KML，请允许粘贴或选择文件。'}
}
</script>
<template>
  <div class="reader">
    <label class="hig-row">{{label}}<input type="file" :disabled="busy" @change="choose"></label>
    <button type="button" :disabled="busy" @click="paste">粘贴轨迹</button>
    <section class="instructions"><h3>iPhone 快捷指令设置</h3>
      在快捷指令中新建指令，开启「在共享表单中显示」，接收文件。依次添加「Base64 编码」「拷贝到剪贴板」「打开 URL」，网址填 {{entry}}（须使用手机能访问的 HTTPS 站点，电脑本机地址仅供演示）。两步路分享 GPX 文件时选这条指令，回到此处点「粘贴轨迹」。若分享菜单没有该指令，先存到「文件」再选取。
    </section>
    <p v-if="error">{{error}}</p>
  </div>
</template>
<style scoped>
.reader{padding:10px 12px}.hig-row{justify-content:space-between}input{max-width:60%}button{color:var(--accent);font-weight:600;padding:10px 0}.instructions{font-size:13px;line-height:1.7;color:var(--muted)}
</style>
