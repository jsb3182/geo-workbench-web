import {readFileSync} from 'node:fs'
import {defineConfig} from 'vite'
import vue from '@vitejs/plugin-vue'
import {publicAssets} from './scripts/publicAssets'
export default defineConfig({
 base:'./',
 // 등고선 저장 워커가 처음 실행될 때 새 의존성으로 인식해 화면이 다시 열리지 않도록 한다.
 optimizeDeps:{include:['jsts/org/locationtech/jts/operation/linemerge/LineMerger.js']},
 build:{rollupOptions:{input:['index.html','guides/geocoding/index.html','guides/coordinates/index.html',
   'guides/gis-data/index.html','guides/spatial-analysis/index.html','guides/chat/index.html',
   'guides/excel-geocoding/index.html','guides/distance-review/index.html','guides/creator/index.html','guides/about/index.html']}},
 plugins:[vue(),{name:'public-assets',configureServer:publicAssets,configurePreviewServer:publicAssets},{
   name:'dependency-licenses',
   generateBundle(){
     for(const [name,path] of Object.entries({
       three:'three/LICENSE','Pretendard-GOV':'pretendard-gov/dist/LICENSE.txt',
       'JetBrains-Mono':'@fontsource-variable/jetbrains-mono/LICENSE',
       shpjs:'shpjs/LICENSE.md',fflate:'fflate/LICENSE',fastpriorityqueue:'fastpriorityqueue/LICENSE',
       parsedbf:'parsedbf/LICENSE','but-unzip':'but-unzip/LICENSE'
     })) this.emitFile({type:'asset',fileName:'licenses/'+name+'.txt',source:readFileSync('node_modules/'+path)})
   }
 }],
 server:{watch:{ignored:['**/build/**','**/.hallmark/**']},host:'127.0.0.1',port:5179,strictPort:true,proxy:{
   '/api':{target:'http://127.0.0.1:18761',changeOrigin:true,configure(proxy){
     proxy.on('proxyReq',(out,req)=>{
       if(req.headers.origin==='http://127.0.0.1:5179'||req.headers.origin==='http://127.0.0.1:5194') out.setHeader('Origin','http://127.0.0.1:18761')
     })
   }}
 }}
})
