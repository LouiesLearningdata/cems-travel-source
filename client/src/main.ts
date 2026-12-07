import { createApp } from 'vue'
import { createPinia } from 'pinia'
import ElementPlus from 'element-plus'
import 'element-plus/dist/index.css'
import './styles/main.css'
import './components/assistant/askSense.css'
import App from './App.vue'
import router from './router'
import { registerMessages } from './i18n'
import { legacyMessages } from './i18n/legacy-messages'

registerMessages(legacyMessages)

const app = createApp(App)
app.use(createPinia())
app.use(router)
app.use(ElementPlus)
app.mount('#app')
