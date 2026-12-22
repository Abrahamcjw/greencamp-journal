import { createApp } from 'vue'
import App from './App.vue'
import './styles/liquid-glass.css'

import { experiment, glass } from './ui/glassExperiment'

if (experiment && glass) {
  document.documentElement.dataset.glass = glass
  void import('./styles/glass-experiment.css')
}
createApp(App).mount('#app')
