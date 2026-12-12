import { createApp } from 'vue'
import App from './App.vue'
import install from './install'
import './permission'
// 函数式反馈不会触发模板组件的按需样式加载，统一加载其样式以覆盖所有入口。
import '@arco-design/web-vue/es/message/style/css'
import '@arco-design/web-vue/es/notification/style/css'
import './styles/index.scss'
import 'virtual:svg-icons-register'

const app = createApp(App)
app.use(install)
app.mount('#app')
