import {createApp} from 'vue'
import 'pretendard-gov/dist/web/variable/pretendardvariable-gov-dynamic-subset.css'
import '@fontsource-variable/jetbrains-mono'
import 'maplibre-gl/dist/maplibre-gl.css'
import './style.css'
import App from './App.vue'
import {publicMapKey} from './api/vworld'
async function start(){
  const app=createApp(App,{sharedKey:['#terrain','#rain'].includes(location.hash)?'':await publicMapKey()})
  if(import.meta.env.VITE_SENTRY_DSN){
    import('@sentry/vue').then(s=>s.init({app,dsn:import.meta.env.VITE_SENTRY_DSN,sendDefaultPii:false,
      beforeSend:()=>({type:undefined,message:'지도 화면 오류',level:'error'})}))
  }
  app.mount('#app')
}
void start()
