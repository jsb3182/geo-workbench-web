<script setup lang="ts">
import {nextTick,onBeforeUnmount,ref,watch} from 'vue'
import ParcelReview from './ParcelReview.vue'
import {parseParcelsQuestion,type Intent} from './parcelAnalysis'
import {ArrowUp,MapPin} from 'lucide-vue-next'
import type {Feature} from 'geojson'
import {feature,xy,type XY} from './geo'
import {circle,straight,surface,understand} from './spatial'
import {addressLookup,placeLookup} from './vworld'
import {batchTime} from './snapshot'
import {nearestZone,traffic,zones,type Zone,type Speeds} from './traffic'

const props=defineProps<{token:string,focus:()=>XY|undefined,features:Feature[],box:number[],active:boolean,sources:{name:string,features:Feature[]}[]}>()
const emit=defineEmits<{draw:[data:Feature[]],reveal:[]}>()
const landmarks:Record<string,XY>={'서울역':[126.9707,37.5547],'용산역':[126.9648,37.5298],'서울시청':[126.9784,37.5664],'강남역':[127.0276,37.4981],'부산역':[129.0414,35.115]}
const question=ref(''),progress=ref(''),zone=ref<Zone>('seoul')
const messages=ref<{query:string,text:string,speeds?:Speeds,route?:boolean,map?:boolean}[]>([])
const latest=ref<HTMLElement>()
const fmt=(n:number)=>n.toLocaleString('ko-KR',{maximumFractionDigits:2})
const distance=(m:number)=>m>=1000?fmt(m/1000)+' km':fmt(m)+' m'
const editor=ref<HTMLTextAreaElement>()
function cancel(){
  pending.value=undefined
  nextTick(()=>editor.value?.focus())
}
const pending=ref<{query:string,plan:Intent}>()
watch(()=>props.active,on=>{if(!on)pending.value=undefined})
function finish(text:string,point?:XY){
  if(!pending.value)return
  if(point)previous=point
  messages.value=[...messages.value.slice(-5),{query:pending.value.query,text}]
  pending.value=undefined
  nextTick(()=>editor.value?.focus())
}
let previous:XY|undefined
let worker:Worker|undefined
onBeforeUnmount(()=>worker?.terminate())
function route(a:XY,b:XY){
  const engine=worker??=new Worker(new URL('./publicRoad.worker.ts',import.meta.url),{type:'module'})
  return new Promise<{meters:number,line:XY[],startGap:number,endGap:number}>((resolve,reject)=>{
    engine.onerror=()=>{engine.terminate();worker=undefined;reject(Error('도로망을 열지 못했습니다. 다시 시도하세요.'))}
    engine.onmessage=({data})=>{
      if(data.progress)progress.value=data.progress
      else if(data.error)reject(Error(data.error))
      else resolve(data.result)
    }
    engine.postMessage({a,b})
  })
}
async function find(name=''):Promise<{point:XY,title:string}>{
  if(/^(거기|그곳|그 지점|방금 위치|도착지)$/.test(name)){
    if(!previous)throw Error('먼저 장소를 찾거나 경로를 분석하세요.')
    return {point:previous,title:'직전 위치'}
  }
  if(!name||/^(여기|현재|중심|이곳|여기서|지도 중심|현재 위치|현 위치|지금)$/.test(name)){
    const point=props.focus()
    if(!point)throw Error('지도가 준비된 뒤 다시 시도하세요.')
    return {point,title:'지도 중심'}
  }
  if(Object.hasOwn(landmarks,name))return {point:landmarks[name],title:name}
  if(!props.token)throw Error('실제 장소 검색은 브이월드 지도가 필요합니다. 예제로 서울역과 용산역을 사용해 보세요.')
  if(name.length>60||/[<>{}@]|\d+\.\d+|\d{7,}/.test(name))throw Error('국내 장소명이나 주소를 한 곳씩 입력하세요.')
  const result=/(로|길|동|리|가)\s+\d/.test(name)
    ?await addressLookup(props.token,/(로|길)\s+\d/.test(name)?'ROAD':'PARCEL',name)
    :(await placeLookup(props.token,name))[0]
  return {point:[result.lon,result.lat],title:result.address}
}
async function send(input=question.value,chosen?:Zone){
  const query=input.trim()
  if(!query||progress.value||pending.value)return
  progress.value='질문을 분석하고 있습니다.'
  question.value=''
  let text='',speeds:Speeds|undefined,isRoute=false,rows:Feature[]|undefined
  try{
    const parcel=chosen?undefined:parseParcelsQuestion(query)
    if(parcel){
      pending.value={query,plan:parcel}
      return
    }
    const plan=chosen?{tool:'traffic' as const,a:undefined,b:undefined,radius:undefined}:understand(query)
    if(plan.tool==='area'){
      const {count,total}=surface(props.features)
      text='지도 결과의 면 '+fmt(count)+'개 합계는 약 '+fmt(total)+' m² ('+fmt(total/10000)+' ha)입니다. 겹친 부분은 각각 계산했습니다.'
    }else if(plan.tool==='traffic'){
      const region=chosen??nearestZone((await find(plan.a)).point)
      zone.value=region
      progress.value='저장된 교통 자료를 읽습니다.'
      speeds=await traffic(region)
      const label=zones[region][0].replace(/ 도심$/,'')+' 도심'
      text=label+' '+fmt(speeds.count)+'개 링크 중 최근 수집한 '+speeds.items.length+'건입니다. 같은 분에는 저속 구간부터 표시합니다.'
      if(!speeds.count)text=label+'에서 조회된 교통 자료가 없습니다.'
    }else{
      const a=await find(plan.a)
      if(plan.tool==='route'||plan.tool==='line'){
        const b=await find(plan.b)
        let line=[a.point,b.point]
        const pair=a.title+' → '+b.title
        if(plan.tool==='route'){
          progress.value='자동차 도로의 최단거리를 계산합니다.'
          const result=await route(a.point,b.point)
          line=result.line
          text=pair+'\n도로 최단거리 '+distance(result.meters)+'입니다. 출발지와 도로 사이 '+result.startGap+' m, 도착지와 도로 사이 '+result.endGap+' m는 제외했습니다.'
          isRoute=true
        }else text=pair+'\n직선거리 약 '+distance(straight(a.point,b.point))+'입니다.'
        rows=[feature({type:'LineString',coordinates:line},{osm:isRoute,analysisLine:true}),...[a.point,b.point].map((p,i)=>feature({type:'Point',coordinates:p},{terminal:i?'end':'start'}))]
        previous=b.point
      }else{
        rows=[feature({type:'Point',coordinates:a.point})]
        if(plan.tool==='buffer'){
          const r=plan.radius!
          rows.push(feature({type:'Polygon',coordinates:[circle(a.point,r)]}))
          text=a.title+' 기준 반경 '+distance(r)+'를 표시했습니다. 표시한 다각형 면적은 약 '+fmt(surface(rows).total)+' m²입니다.'
        }else{
          const [x,y]=xy(a.point,4326,5186)
          text=a.title+'\n경도 '+a.point[0].toFixed(6)+' / 위도 '+a.point[1].toFixed(6)+'\n중부원점 EPSG:5186\nX '+fmt(x)+' m / Y '+fmt(y)+' m'
        }
        previous=a.point
      }
      emit('draw',rows)
    }
  }catch(ex){text=ex instanceof Error?ex.message:'질문을 처리할 수 없습니다.'}
  finally{progress.value=''}
  messages.value=[...messages.value.slice(-5),{query,text,route:isRoute,speeds,map:!!rows}]
  await nextTick()
  latest.value?.scrollIntoView({block:'nearest'})
}
</script>
<template>
  <section class="analyst" aria-label="공간분석 챗봇">
    <p>장소와 원하는 분석을 한 문장으로 입력하세요. <a href="./guides/chat/" target="_blank" rel="noopener">질문 예시</a></p>
    <div v-if="!messages.length&&!pending" class="examples">
      <button v-for="s in ['서울역에서 용산역까지 최단거리','여기 반경 500m','지도 중심 좌표','주변 교통상황','전체 1,000㎡ 이상 필지 수']" :key="s" :disabled="!!progress" @click="send(s)">{{s}}</button>
    </div>
    <div class="conversation" aria-live="polite">
      <article v-for="(m,i) in messages" :key="i">
        <strong>{{m.query}}</strong><p>{{m.text}}</p>
        <small v-if="m.route">회전 제한과 교통 상황을 제외한 도로망 분석용입니다. <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a></small>
        <template v-if="m.speeds">
          <div v-for="r in m.speeds.items" :key="r.link" class="speed">
            <b>{{r.road}}</b><b>{{r.speed}} km/h</b>
            <small>{{r.time}} 수집 / 링크 {{r.link}}</small>
          </div>
          <small>국가교통정보센터<br>{{batchTime(m.speeds.at)}} 수집 (한국 시간) · {{m.speeds.previous?'이전 수집본':'저장된 자료'}}</small>
        </template>
        <button v-if="m.map&&i===messages.length-1" class="reveal" @click="emit('reveal')"><MapPin/>지도 보기</button>
      </article>
      <p v-if="progress">{{progress}}</p>
    </div>
    <ParcelReview v-if="pending" v-bind="pending" :box="box" :find="find" :sources="sources"
      @cancel="cancel" @done="finish"/>
    <form ref="latest" v-show="!pending" @submit.prevent="send()">
      <label for="analysis-query">공간분석 질문</label>
      <div class="compose">
        <textarea ref="editor" id="analysis-query" v-model="question" :disabled="!!progress" maxlength="160" placeholder="서울시청에서 강남역까지 최단거리" rows="2" @keydown.enter.exact="e=>{if(!e.isComposing){e.preventDefault();send()}}"/>
        <button aria-label="질문 보내기" :disabled="!question.trim()||!!progress"><ArrowUp/></button>
      </div>
    </form>
    <small>질문은 이 탭에서 해석합니다. 장소 검색은 브이월드, 교통은 지역 코드만 사용합니다. 첫 도로 분석 때 한국 도로망을 받습니다.</small>
    <template v-if="!pending">
    <label class="select" for="traffic-zone">도심 교통소통</label>
    <div class="picker">
      <select id="traffic-zone" v-model="zone" aria-label="교통 조회 지역"><option v-for="(v,k) in zones" :key="k" :value="k">{{v[0]}}</option></select>
      <button :disabled="!!progress" @click="send(zones[zone][0]+' 교통소통',zone)">교통 조회</button>
    </div>
    <small><a href="https://www.its.go.kr/" target="_blank" rel="noopener">국가교통정보센터</a> / <a href="./guides/about/" target="_blank" rel="noopener">제작자와 출처</a></small>
    </template>
  </section>
</template>
<style scoped>
.analyst{font-size:14px;margin-bottom:20px}
p{margin:8px 0 12px;line-height:1.6;white-space:pre-line;overflow-wrap:anywhere}
a{color:var(--action)}
.examples{display:flex;flex-wrap:wrap;gap:8px}
.examples button{white-space:normal;text-align:left;font-size:13px;padding:8px}
article{padding:16px 0;border-top:1px solid var(--edge);overflow-wrap:anywhere}
article strong{color:var(--action)}
small{display:block;font-size:13px;color:var(--secondary);line-height:1.5}
form,.select{display:block;font-weight:600;margin:16px 0 8px}
.compose{position:relative;margin-top:8px}
textarea{padding:12px 52px 12px 12px;margin:0;font-weight:400;line-height:1.6}
.compose button{position:absolute;bottom:8px;right:8px;padding:8px}
.compose button:enabled{background:var(--action);color:var(--paper)}
.picker,.speed{display:flex;align-items:center;gap:8px}
.picker{margin:8px 0}
.picker select{margin:0}
.speed{padding:8px 0;flex-wrap:wrap;justify-content:space-between;border-top:1px solid var(--edge)}
.speed small{width:100%}
.reveal{margin-top:12px}
</style>
