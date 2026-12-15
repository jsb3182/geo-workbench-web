import {build} from 'vite'
import vue from '@vitejs/plugin-vue'
import {createHash} from 'node:crypto'
import {mkdir,writeFile} from 'node:fs/promises'

// 운영 설정과 지도 키를 읽지 않고 실제 지도 컴포넌트에서 합성 모드만 연다.
const entry='virtual:scene'
const result=await build({
  configFile:false,envFile:false,publicDir:false,logLevel:'error',
  plugins:[vue(),{
    name:'scene-preview',
    resolveId(id){if(id===entry)return '\0'+entry},
    load(id){
      if(id!=='\0'+entry)return
      return `
        import {createApp,h,ref} from 'vue'
        import 'maplibre-gl/dist/maplibre-gl.css'
        import '/src/style.css'
        import MapView from '/src/features/map/MapView.vue'
        const three=ref(true)
        const help=()=>document.querySelector('dialog').showModal()
        createApp({render(){
          return [h(MapView,{mode:'예제',token:'',features:[],three:three.value,startStreet:true}),
            h('div',{class:'map-toolbar'},[h('div',{class:'switch dimension'},
              [false,true].map(on=>h('button',{class:{active:on===three.value},'aria-pressed':on===three.value,
                onClick:()=>three.value=on},on?'3D':'2D')))])]
        }}).mount('#scene')
        document.getElementById('guide').onclick=help
        document.addEventListener('click',e=>{
          const a=e.target.closest('.timeline a')
          if(a){e.preventDefault();help()}
        })
      `
    }
  }],
  build:{write:false,license:true,rollupOptions:{input:entry,output:{format:'iife',inlineDynamicImports:true}},cssCodeSplit:false}
})
const files=(Array.isArray(result)?result[0]:result).output
const code=files.find(f=>f.type==='chunk').code.replaceAll(/<\/script/gi,'<\\/script')
const css=files.find(f=>f.fileName.endsWith('.css')).source
const notices=files.find(f=>f.fileName.endsWith('.md'))?.source
if(!notices||!String(notices).includes('maplibre-gl'))throw Error('라이선스 목록이 필요합니다.')
const sha=createHash('sha256').update(code).digest('base64')
const html=`<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${sha}'; worker-src blob:; img-src data: blob:; style-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'">
<title>지오 워크벤치 | 3D 거리와 시간 실험실</title>
<style>${css}
body{font-family:'Malgun Gothic',sans-serif}#app{grid-template-rows:56px 1fr}
header{padding:0 16px;gap:12px}header strong{font-size:17px}
header span{font-size:13px;color:var(--secondary)}header button{margin-left:auto}
dialog{background:var(--paper);border:0;border-radius:8px;width:min(480px,90vw);padding:24px;color:var(--ink)}
dialog::backdrop{background:var(--scrim)}dialog p{line-height:1.7}dialog pre{max-height:28vh;overflow:auto}
@media(max-width:540px){header span{display:none}header strong{font-size:14px}}
</style></head>
<body><div id="app"><header><strong>지오 워크벤치 3D</strong><span>수림동 가상 지형</span><button id="guide">사용법</button></header>
<article id="scene"></article></div>
<dialog><h2>거리와 시간 살펴보기</h2>
<p>거리 상세에서 건물을 누르거나 보행 시점을 선택하세요. 지도 복귀로 시간과 수위를 바꿀 수 있습니다. 모든 건물과 보행자는 가상 예제입니다.</p>
<p>드래그하거나 확대하고 건물과 기울기를 조절하세요. 일조에서는 하루 동안의 조명을 단순화했습니다. 재생하거나 막대를 직접 움직이세요.</p>
<p>침수에서는 최고 수위를 고르고 재생하세요. 여울천의 수위는 두 시간 동안 상승했다가 두 시간 동안 낮아집니다. 20m 격자 중 물길과 연결된 낮은 칸만 물이 찹니다. 실제 재난 예측이나 대피 판단에는 사용할 수 없습니다.</p>
<p>침수심 파일은 EPSG:4326 단일 외곽 Polygon으로 구성된 GeoJSON입니다. 최상위 start는 2026-07-01T09:00+09:00 형식, stepMinutes는 간격(분), 각 면의 properties.depthsM은 [0, 0.3, 0.8] 같은 수심 배열입니다. 합성 지도의 중심은 127°E, 38°N입니다. 외부 지도를 받지 않습니다.</p>
<details><summary>오픈소스 라이선스</summary><pre>${String(notices).replaceAll('&','&amp;').replaceAll('<','&lt;')}</pre></details>
<form method="dialog"><button class="primary">닫기</button></form></dialog>
<script>${code}</script></body></html>`
await mkdir('build',{recursive:true})
await writeFile('build/geo-workbench-3D.html',html)
console.log('독립형 시연 파일 생성 완료',Buffer.byteLength(html))
