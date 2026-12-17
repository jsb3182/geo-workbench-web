<script setup lang="ts">
import {computed,nextTick,onBeforeUnmount,ref,shallowRef,watch} from 'vue'
import {checkMcp,deviceLocation,followUp} from './dialogue'
import type {PlaceChoice,PlaceTrip} from '../map/placeChoice'
import ParcelReview from './ParcelReview.vue'
import {parseParcelsQuestion,type Intent} from './parcelAnalysis'
import {ArrowUp,MapPin} from 'lucide-vue-next'
import type {Feature} from 'geojson'
import {feature,xy,type XY} from '../../core/geo'
import {circle,straight,surface,understand,type Plan} from './spatial'
import {addressLookup,placePage,type PlaceResult} from '../../api/vworld'
import {batchTime} from '../../api/snapshot'
import {nearestZone,traffic,zones,type Zone,type Speeds} from '../../api/traffic'

const props=defineProps<{pickPlace:PlaceChoice,token:string,focus:()=>XY|undefined,features:Feature[],box:number[],active:boolean,sources:{name:string,features:Feature[]}[]}>()
const emit=defineEmits<{draw:[data:Feature[]],reveal:[],locate:[]}>()
const landmarks:Record<string,XY>={'서울역':[126.9707,37.5547],'용산역':[126.9648,37.5298],'서울시청':[126.9784,37.5664],'강남역':[127.0276,37.4981],'부산역':[129.0414,35.115]}
const question=ref(''),progress=ref(''),zone=ref<Zone>('seoul')
const messages=ref<{query:string,text:string,speeds?:Speeds,route?:boolean,map?:boolean,retry?:boolean}[]>([])
const latest=ref<HTMLElement>()
const fmt=(n:number)=>n.toLocaleString('ko-KR',{maximumFractionDigits:2})
const distance=(m:number)=>m>=1000?fmt(m/1000)+' km':fmt(m)+' m'
const editor=ref<HTMLTextAreaElement>()
type Location={point:XY,title:string}
type Action=Plan&{pair?:[Location,Location],comparison?:boolean}
type Layer=WeakRef<Feature[]>|'sample'
const pending=shallowRef<{query:string,plan:Intent,checked:boolean,layer?:Layer,anchor?:Location}>()
const work=shallowRef<AbortController>()
const review=shallowRef<{query:string,plan:Action,checked:boolean,choose:boolean}>()
const confirmFirst=ref(false),compare=ref(false),result=ref(''),warning=ref('')
const heading=ref<HTMLElement>()
const locateQuery=ref('')
const deciding=computed(()=>!!(locateQuery.value||pending.value||review.value))
const prompts={거리:'서울역에서 용산역까지 최단거리',반경:'여기 반경 500m',필지:'현재 화면 필지 수',교통:'서울역 주변 교통상황',좌표:'지도 중심 좌표'}
const names={route:'도로 최단거리',line:'직선거리',area:'표시된 면의 합계',buffer:'반경 그리기',position:'좌표 확인',place:'장소 찾기',traffic:'도심 교통소통'}
let pair:[Location,Location]|undefined
let aggregate:{plan:Intent,layer:Layer,anchor?:Location}|undefined
let previous:XY|undefined
function resetCheck(){
  compare.value=false
  result.value=''
  warning.value=''
}
function cancel(edit=false){
  if(edit)question.value=pending.value?.query??review.value?.query??locateQuery.value
  locateQuery.value=''
  pending.value=undefined
  review.value=undefined
  resetCheck()
  nextTick(()=>{if(props.active)editor.value?.focus()})
}
function confirmLocation(){
  if(!props.active||!locateQuery.value)return
  locateQuery.value=''
  emit('locate')
}
watch([()=>props.active,()=>props.token],([active,token],[,oldToken])=>{
  if(!active||token!==oldToken){
    work.value?.abort()
    cancel()
  }
},{flush:'sync'})
watch(compare,on=>{if(!on)resetCheck()})
function finish(text:string,location?:Location,layer?:Layer){
  if(!pending.value)return
  const {query,plan,checked}=pending.value
  if(layer){
    aggregate={plan,layer,anchor:plan.place?location:undefined}
    pair=undefined
    if(location)previous=location.point
  }
  messages.value=[...messages.value.slice(-5),{query,text:text+(checked&&layer?' · OpenMausBot 조건 일치':'')}]
  cancel()
}
let worker:Worker|undefined
onBeforeUnmount(()=>{work.value?.abort();worker?.terminate()})
function route(a:XY,b:XY,signal:AbortSignal){
  const engine=worker??=new Worker(new URL('../roads/publicRoad.worker.ts',import.meta.url),{type:'module'})
  return new Promise<{meters:number,line:XY[],startGap:number,endGap:number}>((resolve,reject)=>{
    signal.onabort=()=>{engine.terminate();worker=undefined;reject(signal.reason)}
    engine.onerror=()=>{engine.terminate();worker=undefined;reject(Error('도로망을 열지 못했습니다. 다시 시도하세요.'))}
    engine.onmessage=({data})=>{
      if(data.progress)progress.value=data.progress
      else if(data.error)reject(Error(data.error))
      else resolve(data.result)
    }
    engine.postMessage({a,b})
  })
}
function namedPlace(row:PlaceResult,detailNeeded=true):Location{
  const detail=row.road||row.parcel||(detailNeeded?'위도 '+row.lat.toFixed(6)+', 경도 '+row.lon.toFixed(6):'')
  return {point:[row.lon,row.lat],title:detail?row.address+' ('+detail+')':row.address}
}
const canCompare=computed(()=>!work.value&&!deciding.value&&!compare.value)
function reviewTrip({points:[start,end]}:PlaceTrip){
  const a=namedPlace(start),b=namedPlace(end)
  const plan:Action={tool:'route',a:a.title,b:b.title,pair:[a,b],comparison:true}
  review.value={query:'관심 장소 비교',plan,checked:false,choose:true}
  nextTick(()=>heading.value?.focus())
}
defineExpose({canCompare,reviewTrip})

// 필지와 교통 기준점은 한 곳만 확정한다.
async function find(name:string|undefined,signal:AbortSignal,purpose:string,focus=props.focus()):Promise<Location>{
  const location=await lookup(name,signal,purpose,focus,false)
  if('points' in location)throw Error('기준점 한 곳을 선택하세요.')
  return location
}
async function lookup(name:string|undefined,signal:AbortSignal,purpose:string,focus:XY|undefined,allowTrip:boolean):Promise<Location|PlaceTrip>{
  signal.throwIfAborted()
  if(/^(거기|그곳|그 지점|방금 위치|도착지)$/.test(name||'')){
    if(!previous)throw Error('먼저 장소를 찾거나 경로를 분석하세요.')
    return {point:previous,title:'직전 위치'}
  }
  if(!name||/^(여기|현재|중심|이곳|여기서|지도 중심|현재 위치|현 위치|지금)$/.test(name)){
    if(!focus)throw Error('지도가 준비된 뒤 다시 시도하세요.')
    return {point:focus,title:'지도 중심'}
  }
  if(Object.hasOwn(landmarks,name))return {point:landmarks[name],title:name}
  if(!props.token)throw Error('실제 장소 검색은 브이월드 지도가 필요합니다. 예제로 서울역과 용산역을 사용해 보세요.')
  if(name.length>60||/[<>{}@]|\d+\.\d+|\d{7,}/.test(name))throw Error('국내 장소명이나 주소를 한 곳씩 입력하세요.')
  if(/(로|길|동|리|가)\s+\d/.test(name)){
    const row=await addressLookup(props.token,/(로|길)\s+\d/.test(name)?'ROAD':'PARCEL',name,undefined,signal)
    return {point:[row.lon,row.lat],title:row.address}
  }
  const first=await placePage(props.token,name,1,signal)
  const selected=await props.pickPlace(first,name,purpose,signal,allowTrip?'optional':'single')
  return 'points' in selected?selected:namedPlace(selected.row,selected.rows.length>1)
}
function interpret(q:string,follow:ReturnType<typeof followUp>):Action|Intent{
  if(!follow)return parseParcelsQuestion(q)??understand(q)
  if('pair' in follow){
    if(!pair)throw Error('거리 비교를 시작하려면 두 장소를 입력하세요. 예를 들어 “서울역에서 용산역까지 직선거리”라고 물어보세요.')
    const [a,b]=follow.reverse?[pair[1],pair[0]]:pair
    return {tool:follow.pair,a:a.title,b:b.title,pair:[a,b]}
  }
  if('metric' in follow){
    if(!aggregate){
      const standalone=parseParcelsQuestion(q)
      if(standalone)return standalone
      throw Error('먼저 “현재 화면 필지 수”처럼 대상과 집계를 함께 알려 주세요.')
    }
    return {...aggregate.plan,metric:follow.metric}
  }
  if(aggregate?.plan.radius){
    if(!Number.isInteger(follow.radius))throw Error('필지 분석의 반경은 정수 미터로 알려 주세요.')
    return {...aggregate.plan,radius:follow.radius}
  }
  if(!previous)throw Error('어디를 중심으로 그릴까요? “여기 반경 500m”처럼 장소를 함께 적어 주세요.')
  return {tool:'buffer',a:'거기',radius:follow.radius}
}
async function send(input=question.value,chosen?:Zone){
  const query=input.trim()
  if(!query||progress.value||deciding.value)return
  const checked=compare.value&&!chosen
  let plan:Action|Intent,follow:ReturnType<typeof followUp>
  try{
    if(!checked&&!chosen&&deviceLocation(input)){
      question.value=''
      locateQuery.value=query
      await nextTick()
      heading.value?.focus()
      return
    }
    if(!checked&&!chosen)follow=followUp(query)
    plan=chosen?{tool:'traffic'}:checked?checkMcp(query,result.value):interpret(query,follow)
  }catch(e){
    const text=e instanceof Error?e.message:'질문을 처리할 수 없습니다.'
    if(checked){warning.value=text;return}
    messages.value=[...messages.value.slice(-5),{query,text,retry:true}]
    question.value=''
    await nextTick()
    latest.value?.scrollIntoView({block:'nearest'})
    return
  }
  question.value=''
  resetCheck()
  if('scope' in plan){
    const layer=follow?aggregate?.layer:undefined
    pending.value={query,plan,checked,layer,anchor:layer?aggregate?.anchor:undefined}
    return
  }
  // 방식이 빠진 두 장소 비교는 한 가지로 단정하지 않고 사용자가 고른다.
  const choose=!checked&&plan.tool==='route'&&!plan.pair&&!/도로|자동차|차로|차량|최단|길\s*찾|가는\s*길|→|->/.test(query)
  if(!chosen&&(checked||confirmFirst.value||choose)){
    review.value={query,plan,checked,choose}
    await nextTick()
    heading.value?.focus()
    return
  }
  await execute(query,plan,chosen)
}
async function approve(tool?:'line'|'route'){
  if(!review.value)return
  const {query,plan,checked}=review.value
  review.value=undefined
  await execute(query,tool?{...plan,tool}:plan,undefined,checked)
  editor.value?.focus()
}
async function execute(query:string,plan:Action,chosen?:Zone,checked=false){
  const request=new AbortController()
  work.value=request
  const {signal}=request
  progress.value='장소와 분석 조건을 확인하고 있습니다.'
  let text='',speeds:Speeds|undefined,isRoute=false,rows:Feature[]|undefined,nextPair:[Location,Location]|undefined,retry=false
  try{
    const focus=props.focus()
    if(plan.tool==='area'){
      const {count,total}=surface(props.features)
      text='지도 결과의 면 '+fmt(count)+'개 합계는 약 '+fmt(total)+' m² ('+fmt(total/10000)+' ha)입니다. 겹친 부분은 각각 계산했습니다.'
    }else if(plan.tool==='traffic'){
      const place=chosen?undefined:await find(plan.a,signal,'교통 기준점',focus)
      signal.throwIfAborted()
      const center=place?.point
      const region=chosen??nearestZone(center!)
      progress.value='저장된 교통 자료를 읽습니다.'
      speeds=await traffic(region)
      signal.throwIfAborted()
      zone.value=region
      previous=center??[zones[region][1],zones[region][2]]
      const label=zones[region][0].replace(/ 도심$/,'')+' 도심'
      text=label+' '+fmt(speeds.count)+'개 링크 중 최근 수집한 '+speeds.items.length+'건입니다. 같은 분에는 저속 구간부터 표시합니다.'
      if(!speeds.count)text=label+'에서 조회된 교통 자료가 없습니다.'
      if(place&&plan.a)text=place.title+' 기준\n'+text
    }else{
      const two=plan.tool==='route'||plan.tool==='line'
      const allowTrip=!checked&&(two||plan.tool==='place'||plan.tool==='position')
      const a=plan.pair?.[0]??await lookup(plan.a,signal,two?'출발지':names[plan.tool],focus,allowTrip)
      signal.throwIfAborted()
      if('points' in a)return reviewTrip(a)
      if(two){
        const b=plan.pair?.[1]??await lookup(plan.b,signal,'도착지',focus,allowTrip)
        signal.throwIfAborted()
        if('points' in b)return reviewTrip(b)
        let line=[a.point,b.point]
        const pair=a.title+' → '+b.title
        if(plan.tool==='route'){
          progress.value='자동차 도로의 최단거리를 계산합니다.'
          const result=await route(a.point,b.point,signal)
          signal.throwIfAborted()
          line=result.line
          text=pair+'\n도로 최단거리 '+distance(result.meters)+'입니다. 출발지와 도로 사이 '+result.startGap+' m, 도착지와 도로 사이 '+result.endGap+' m는 제외했습니다.'
          isRoute=true
        }else text=pair+'\n직선거리 약 '+distance(straight(a.point,b.point))+'입니다.'
        rows=[feature({type:'LineString',coordinates:line},{osm:isRoute,analysisLine:true}),...[a.point,b.point].map((p,i)=>feature({type:'Point',coordinates:p},{terminal:i?'end':'start'}))]
        previous=b.point
        nextPair=[a,b]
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
    pair=nextPair
    aggregate=undefined
    if(checked)text+='\nOpenMausBot 조건 일치'
  }catch(ex){
    if(signal.aborted||ex instanceof DOMException&&ex.name==='AbortError'){
      if(!plan.comparison)question.value=query
      return
    }
    retry=!plan.comparison
    text=ex instanceof Error?ex.message:'질문을 처리할 수 없습니다.'
    if(plan.pair&&plan.tool==='route'){
      // 도로 연결에 실패해도 직선거리 재질문은 방금 확정한 방향을 따른다.
      pair=plan.pair
      text=pair[0].title+' → '+pair[1].title+'\n'+text+' “직선으로는?”이라고 이어서 물어보세요.'
    }
  }finally{
    signal.onabort=null
    work.value=undefined
    progress.value=''
    if(props.active&&!deciding.value)nextTick(()=>editor.value?.focus())
  }
  messages.value=[...messages.value.slice(-5),{query,text,retry,route:isRoute,speeds,map:!!rows}]
  await nextTick()
  latest.value?.scrollIntoView({block:'nearest'})
}
</script>
<template>
  <section class="analyst" aria-label="공간분석 챗봇">
    <p>평소 말투로 물어보세요. 앞서 찾은 곳은 “거기”라고 부르면 됩니다. <a href="./guides/chat/" target="_blank" rel="noopener">질문 예시</a></p>
    <div v-if="!messages.length&&!deciding&&!compare" class="examples">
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
        <div v-if="m.retry&&i===messages.length-1&&!deciding&&!compare" class="examples">
          <button :disabled="!!progress" @click="question=m.query;editor?.focus()">질문 수정</button>
          <button v-for="(example,name) in prompts" :key="name" :disabled="!!progress" @click="question=example;editor?.focus()">{{name}} 예문</button>
        </div>
        <button v-if="m.map&&i===messages.length-1" class="reveal" @click="emit('reveal')"><MapPin/>지도 보기</button>
      </article>
      <p v-if="progress">{{progress}}</p>
      <button v-if="work" @click="work.abort()">{{progress.startsWith('장소')?'장소 검색 취소':'분석 취소'}}</button>
    </div>
    <ParcelReview v-if="pending" v-bind="pending" :box="box" :find="find" :sources="sources"
      @cancel="cancel()" @edit="cancel(true)" @done="finish"/>
    <section v-if="locateQuery" class="check" aria-label="내 위치 조회 확인" @keydown.esc.stop.prevent="cancel()">
      <strong tabindex="-1" ref="heading">이 기기의 위치를 확인할까요?</strong>
      <p>{{locateQuery}}</p>
      <p>확인하면 브라우저에 위치를 한 번 요청해 지도에 표시합니다. 좌표는 채팅에 남기지 않습니다.</p>
      <div class="examples">
        <button class="primary" @click="confirmLocation">내 위치 확인</button>
        <button @click="cancel(true)">질문 수정</button>
        <button @click="cancel()">취소</button>
      </div>
    </section>
    <section v-else-if="review" class="check" aria-label="공간분석 조건 확인">
      <strong tabindex="-1" ref="heading">{{review.choose?'어떤 거리를 볼까요?':names[review.plan.tool]}}</strong>
      <p>{{review.query}}</p>
      <p v-if="review.plan.tool==='area'">지도 결과의 모든 면 · 중첩은 각각 계산</p>
      <p v-else>{{review.plan.a||'지도 중심'}}<template v-if="review.plan.b"> → {{review.plan.b}}</template><template v-if="review.plan.radius"> · 반경 {{distance(review.plan.radius)}}</template></p>
      <small v-if="review.checked">OpenMausBot 조건 일치 · 원래 두 장소와 방향을 확인하세요.</small>
      <small v-if="review.plan.tool==='traffic'">가까운 도심의 저장 자료 · 지역 코드로 조회</small>
      <small v-if="!review.plan.pair&&review.plan.a">내장 지점 외의 장소명은 실행 시 브이월드에서 조회합니다.</small>
      <div class="examples">
        <template v-if="review.choose">
          <button class="primary" @click="approve('route')">도로 최단거리</button>
          <button @click="approve('line')">직선거리</button>
        </template>
        <button v-else class="primary" @click="approve()">분석 실행</button>
        <button v-if="!review.plan.comparison" @click="cancel(true)">질문 수정</button>
        <button @click="cancel()">취소</button>
      </div>
    </section>
    <form ref="latest" v-show="!deciding" @submit.prevent="send()">
      <label for="analysis-query">공간분석 질문</label>
      <template v-if="compare">
        <small>도구에 넣은 질문과 결과 객체만 입력하세요. 설정 파일과 인증키는 제외하세요. <a href="./guides/chat/#openmausbot" target="_blank" rel="noopener">사용법</a></small>
        <label for="mcp-result">OpenMausBot 결과 JSON</label>
        <textarea id="mcp-result" v-model="result" rows="3" maxlength="2048" autocomplete="off" spellcheck="false" @input="warning=''"/>
        <p v-if="warning" role="alert">{{warning}}</p>
      </template>
      <div class="compose">
        <textarea ref="editor" id="analysis-query" v-model="question" @input="warning=''" autocomplete="off" :disabled="!!progress" maxlength="160" placeholder="서울시청에서 강남역까지 최단거리" rows="2" @keydown.enter.exact="e=>{if(!e.isComposing){e.preventDefault();send()}}"/>
        <button aria-label="질문 보내기" :disabled="!question.trim()||!!progress||(compare&&!result.trim())"><ArrowUp/></button>
      </div>
      <div class="options">
        <label><input type="checkbox" :disabled="!!progress||compare" :checked="confirmFirst||compare" @change="confirmFirst=!confirmFirst">실행 전 조건 확인</label>
        <label><input type="checkbox" :disabled="!!progress" v-model="compare">OpenMausBot 결과 대조</label>
      </div>
    </form>
    <small>질문은 이 탭에서 해석합니다. 장소는 브이월드에서 검색하며 결과가 여러 곳이면 직접 고릅니다. 교통은 지역 코드만 사용합니다. 첫 도로 분석 때 한국 도로망을 받습니다.</small>
    <template v-if="!deciding&&!compare">
    <label class="select" for="traffic-zone">도심 교통소통</label>
    <div class="picker">
      <select id="traffic-zone" v-model="zone" aria-label="교통 조회 지역"><option v-for="(v,k) in zones" :key="k" :value="k">{{v[0]}}</option></select>
      <button :disabled="!!progress" @click="send(zones[zone][0]+' 교통소통',zone)">교통 조회</button>
    </div>
    <small><a href="https://www.its.go.kr/" target="_blank" rel="noopener">국가교통정보센터</a> / <a href="./guides/about/" target="_blank" rel="noopener">제작자와 출처</a></small>
    </template>
  </section>
</template>
<style scoped src="../../design/components/chat/SpatialChat.css"></style>
