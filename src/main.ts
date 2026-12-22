import { createApp } from 'vue'
import App from './App.vue'
import './ui/bdg/accents/ios-spring.css'
import './styles/liquid-glass.css'

if(import.meta.env.MODE==='demo'&&import.meta.env.PROD&&'serviceWorker' in navigator){
  navigator.serviceWorker.register('/sw.js').catch(e=>console.warn('离线包安装失败',e))
}
createApp(App).mount('#app')
