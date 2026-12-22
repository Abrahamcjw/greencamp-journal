import {createApp} from 'vue'
import TerrainPreview from './TerrainPreview.vue'
import '../styles/liquid-glass.css'

if(location.protocol!=='file:'){
  location.replace('/#trails')
}else{
const routes=JSON.parse(document.getElementById('presets')!.textContent!)
createApp(TerrainPreview,{routes}).mount('#app')
}
