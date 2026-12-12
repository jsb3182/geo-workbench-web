import {defineConfig} from 'vite'
import vue from '@vitejs/plugin-vue'
export default defineConfig({
 base:'./',plugins:[vue()],
 server:{watch:{ignored:['**/build/**','**/.hallmark/**']},host:'127.0.0.1',port:5179,strictPort:true,proxy:{
   '/api':{target:'http://127.0.0.1:18761',changeOrigin:true,configure(proxy){
     proxy.on('proxyReq',(out,req)=>{
       if(req.headers.origin==='http://127.0.0.1:5179') out.setHeader('Origin','http://127.0.0.1:18761')
     })
   }}
 }}
})
