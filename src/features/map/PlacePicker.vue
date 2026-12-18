<script setup lang="ts">
import {computed,defineAsyncComponent,onBeforeUnmount,onMounted,ref,watch} from 'vue'
import {ArrowLeftRight,Bookmark,Check,ChevronLeft,ChevronRight,Download,MapPin,Scan,Trash2,ArrowLeft} from 'lucide-vue-next'
import maplibre from 'maplibre-gl'
import {provinces} from './placeRegion'
import type {createRoadClient} from '../roads/roadClient'
import type {XY} from '../../core/geo'
import PlaceDistances from './PlaceDistances.vue'
import {distanceOverlay} from './distanceOverlay'
import {compareLimit,usePlaceCompare} from './placeCompare'
import {straight} from '../chat/spatial'
import {usePlacePages} from './placePages'
import type {PlaceSelection} from './placeChoice'
import type {PlacePage,PlaceResult} from '../../api/vworld'
import {placePreview} from '../../core/geo'
import type {DistanceReport} from './distanceReader'
const DistanceReview=defineAsyncComponent(()=>import('./DistanceReview.vue'))

const props=defineProps<{roads:ReturnType<typeof createRoadClient>,first:PlacePage,query:string,purpose:string,token:string,allowTrip:boolean,initial?:DistanceReport}>()
const emit=defineEmits<{choose:[selection:PlaceSelection],cancel:[]}>()
const {keyword,province,district,current,dirty,busy,error,open,stop,reset}=usePlacePages(props.first,props.query,props.token)
const {rows:saved,start,end,pair,indexOf,add,remove,assign,swap,clear,restore,baseline}=usePlaceCompare()
if(props.initial)restore(props.initial)
const comparing=ref(!!props.initial),reviewing=ref(false)
function replacePlaces(report:DistanceReport){
  restore(report)
  reviewing.value=false
}
const distances=ref(false)
const table=ref<InstanceType<typeof PlaceDistances>>()
const coordinates=ref(false),saveError=ref('')
function exportTable(changes=false){
  saveError.value=''
  try{table.value?.saveExcel(coordinates.value,changes)}
  catch{saveError.value='엑셀 파일을 만들지 못했습니다. 다시 시도하세요.'}
}
let overlay:ReturnType<typeof distanceOverlay>|undefined
const rows=computed(()=>comparing.value?saved.value:current.value.rows)
const distance=computed(()=>{
  if(!pair.value)return ''
  const [a,b]=pair.value
  const meters=straight([a.lon,a.lat],[b.lon,b.lat])
  return '직선 '+(meters<1000?Math.round(meters)+' m':(meters/1000).toFixed(2)+' km')
})
function same(point:PlaceResult|undefined,row:PlaceResult){
  return point?.lon===row.lon&&point.lat===row.lat
}
function toggle(row:PlaceResult){
  if(indexOf(row)<0)add(row)
  else remove(row)
  if(!saved.value.length&&props.token)comparing.value=false
}
function analyze(){
  if(comparing.value&&pair.value)emit('choose',{points:pair.value,rows:saved.value})
}
const pageInfo=ref<HTMLElement>()
const dialog=ref<HTMLDialogElement>()
const list=ref<HTMLOListElement>()
const host=ref<HTMLElement>()
const selected=ref(-1)
let visibleIndexes:Set<number>|undefined
function visible(index:number){
  return !visibleIndexes||visibleIndexes.has(index)||start.value===rows.value[index]
}
function filterPins(indexes:number[]){
  visibleIndexes=new Set(indexes)
  saveError.value=''
  if(indexes.includes(selected.value)){
    updateRoles()
    return
  }
  if(indexes.length){
    table.value?.select(indexes[0],false)
    return
  }
  selected.value=-1
  overlay?.clear()
  updateRoles()
  showAll()
}
const choice=computed(()=>rows.value[selected.value])
const warning=ref('')
const available=ref(false)
let map:maplibre.Map|undefined
const pins:maplibre.Marker[]=[]
const fit={padding:32,maxZoom:16,duration:0}

function focusDistance(index:number,line?:XY[]){
  const a=start.value,b=saved.value[index]
  if(!distances.value||!a||!b||!visible(index))return
  selected.value=index
  updateRoles()
  if(map){
    overlay??=distanceOverlay(map)
    overlay.show([a.lon,a.lat],[b.lon,b.lat],line)
    if(same(a,b))map.jumpTo({center:[a.lon,a.lat],zoom:17})
  }
}
function openTable(){
  selected.value=baseline.value&&end.value?indexOf(end.value):-1
  distances.value=true
}
function closeTable(choose=false){
  const row=choice.value
  if(choose&&row)assign('end',row)
  distances.value=false
  visibleIndexes=undefined
  coordinates.value=false
  saveError.value=''
  selected.value=-1
  overlay?.clear()
  updateRoles()
  showAll()
}
function bounds(){
  const area=new maplibre.LngLatBounds()
  rows.value.forEach(({lon,lat},i)=>{if(visible(i))area.extend([lon,lat])})
  return area
}
function showAll(){
  if(rows.value.length)map?.fitBounds(bounds(),fit)
}
function markers(view:maplibre.Map){
  for(const pin of pins.splice(0))pin.remove()
  rows.value.forEach(({lon,lat,address},i)=>{
    const element=document.createElement('button')
    element.type='button'
    element.className='place-pin'
    element.textContent=String(i+1)
    element.title=address
    element.setAttribute('aria-label','지도 후보 '+(i+1))
    element.setAttribute('aria-pressed','false')
    element.onclick=()=>preview(i)
    pins.push(new maplibre.Marker({element}).setLngLat([lon,lat]).addTo(view))
  })
}
function updateRoles(){
  pins.forEach((pin,i)=>{
    const element=pin.getElement()
    element.hidden=!visible(i)
    element.tabIndex=!element.hidden&&map?.getBounds().contains(pin.getLngLat())?0:-1
    const destination=distances.value?choice.value:end.value
    const role=!comparing.value?'':rows.value[i]===start.value?'start':rows.value[i]===destination?'end':''
    element.setAttribute('aria-pressed',String(i===selected.value))
    const label=role==='start'?'출발지':role==='end'?'도착지':''
    element.dataset.role=role
    element.textContent=label?label[0]+(i+1):String(i+1)
    element.setAttribute('aria-label','지도 후보 '+(i+1)+(label?' '+label:''))
  })
}
watch([start,end],()=>{
  updateRoles()
  if(comparing.value)showAll()
},{flush:'post'})
watch([rows,current],()=>{
  selected.value=-1
  list.value?.scrollTo({top:0})
  if(map){
    markers(map)
    updateRoles()
    showAll()
  }
  pageInfo.value?.focus({preventScroll:true})
},{flush:'post'})
function confirm(){
  if(!busy.value&&!dirty.value&&!comparing.value&&choice.value)
    emit('choose',{row:choice.value,rows:rows.value,term:current.value.keyword})
}

// 같은 좌표의 다른 시설도 목록 번호로 구분한다. 확인 전에는 상위 지도를 바꾸지 않는다.
function preview(index:number){
  if(distances.value){
    if(start.value===rows.value[index])showAll()
    else table.value?.select(index)
    return
  }
  selected.value=index
  const {lon,lat}=rows.value[index]
  pins.forEach((pin,i)=>pin.getElement().setAttribute('aria-pressed',String(i===index)))
  map?.jumpTo({center:[lon,lat],zoom:17})
  list.value?.children[index]?.scrollIntoView({block:'nearest'})
}
function release(){
  for(const pin of pins.splice(0))pin.remove()
  map?.remove()
  map=undefined
}
onMounted(()=>{
  dialog.value!.showModal()
  try{
    if(!props.token||!rows.value.length)throw Error()
    const view=new maplibre.Map({
      container:host.value!,...placePreview(props.token),bounds:bounds(),fitBoundsOptions:fit,
      attributionControl:false,renderWorldCopies:false,dragRotate:false,touchPitch:false
    })
    map=view
    view.on('resize',()=>{
      if(distances.value)overlay?.refit()
      else if(selected.value<0)showAll()
    })
    view.on('moveend',()=>{
      const area=view.getBounds()
      for(const [i,pin] of pins.entries())pin.getElement().tabIndex=visible(i)&&area.contains(pin.getLngLat())?0:-1
    })
    view.on('error',()=>{warning.value='배경지도를 불러오지 못했습니다. 목록에서 주소와 좌표를 확인하세요.'})
    view.getCanvas().setAttribute('aria-label','장소 후보 미리보기')
    markers(view)
    updateRoles()
    available.value=true
  }catch{
    release()
    warning.value='미리보기 지도를 열 수 없습니다. 목록에서 주소와 좌표를 확인하세요.'
  }
})
onBeforeUnmount(()=>{
  // 노드를 제거하기 전에 네이티브 대화상자를 닫아 원래 조작하던 요소에 초점을 돌린다.
  dialog.value?.close()
  release()
})
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" :class="{wide:distances}" aria-label="장소 선택" @cancel.prevent="emit('cancel')">
      <div class="title">
        <h2 autofocus tabindex="-1"><MapPin aria-hidden="true"/>{{distances?'거리 비교표':comparing?'관심 장소':purpose+' 선택'}}</h2>
        <div class="summary">
          <template v-if="!comparing"><span :title="current.keyword">“{{current.keyword}}”</span><b>이 페이지 {{rows.length}}곳</b></template>
          <b v-else-if="distances">출발 1곳 · 목적지 {{saved.length-1}}곳</b>
          <b v-else>{{saved.length}} / {{compareLimit}}곳</b>
        </div>
        <button v-if="distances" type="button" class="compare-toggle" @click="closeTable()"><ArrowLeft aria-hidden="true"/>비교 목록</button>
        <button v-else-if="comparing" v-show="token" type="button" class="compare-toggle" @click="comparing=false"><ArrowLeft aria-hidden="true"/>검색 목록</button>
        <button v-else-if="allowTrip" class="compare-toggle" type="button" :disabled="!saved.length||busy" @click="comparing=true">
          <Bookmark aria-hidden="true"/>관심 장소 비교 {{saved.length}}
        </button>
      </div>
      <div v-if="distances&&start" class="origin">
        <span class="terminal from">출발 {{indexOf(start)+1}}번</span>
        <strong>{{start.address}}</strong><span>{{start.road||start.parcel}}</span>
      </div>
      <div v-else-if="comparing" class="compare-tools">
        <span class="terminal from">출발 {{start?(indexOf(start)+1)+'번':'미정'}}</span>
        <button type="button" aria-label="출발지와 도착지 바꾸기" title="출발지와 도착지 바꾸기" :disabled="!pair" @click="swap"><ArrowLeftRight aria-hidden="true"/></button>
        <span class="terminal to">도착 {{end?(indexOf(end)+1)+'번':'미정'}}</span>
        <button type="button" aria-label="관심 장소 비우기" title="관심 장소 비우기" @click="clear();comparing=!token"><Trash2 aria-hidden="true"/><span>비우기</span></button>
      </div>
      <div v-else class="filter">
        <form aria-label="장소 검색 지역" :class="{expanded:allowTrip}" @submit.prevent="open(1)">
          <label v-if="allowTrip" class="keyword">장소명
            <input v-model="keyword" :disabled="busy" maxlength="60" autocomplete="off" spellcheck="false"/>
          </label>
          <label>시·도
            <select v-model="province" :disabled="busy" aria-label="시·도">
              <option value="">전국</option>
              <option v-for="name in provinces" :key="name">{{name}}</option>
            </select>
          </label>
          <label>시·군·구
            <input v-model="district" :disabled="busy" maxlength="40" autocomplete="off" placeholder="예) 수원시 영통구"/>
          </label>
          <button type="submit" :disabled="busy">지역 검색</button>
          <button type="button" @click="reset">초기화</button>
        </form>
        <p v-if="error" role="alert">{{error}} 기존 목록을 유지했습니다.</p>
      </div>
      <div class="options" :class="{fallback:warning&&!available}">
        <PlaceDistances v-if="distances&&start" ref="table" :baseline="baseline" :roads="roads" :places="saved" :start="start" :selected="selected" @preview="focusDistance" @visible="filterPins"/>
        <p v-else-if="!rows.length&&comparing" class="empty" role="status">엑셀 복원으로 관심 장소를 다시 불러오세요.</p>
        <p v-else-if="!rows.length&&!current.keyword" class="empty" role="status">추가할 장소명을 입력하고 지역 검색을 누르세요.</p>
        <p v-else-if="!rows.length" class="empty" role="status">이 페이지에 선택한 지역의 장소가 없습니다. 다른 페이지를 보거나 지역을 변경하세요.</p>
        <ol v-else ref="list" :aria-label="comparing?'관심 장소':'장소 후보'">
          <li v-for="(row,i) in rows" :key="i" :class="{pickable:allowTrip}">
            <button type="button" class="place" :aria-pressed="selected===i" @click="preview(i)">
              <span class="number">{{i+1}}</span>
              <span class="details">
                <strong>{{row.address}}</strong>
                <span v-if="row.road">{{row.source==='거리표 엑셀'?'저장 주소':'도로명'}} {{row.road}}</span>
                <span v-if="row.parcel && row.parcel!==row.road">지번 {{row.parcel}}</span>
                <span class="coords">위도 <span>{{row.lat.toFixed(6)}}</span> 경도 <span>{{row.lon.toFixed(6)}}</span></span>
              </span>
              <Check v-if="selected===i&&!allowTrip" aria-hidden="true"/>
            </button>
            <button v-if="allowTrip" type="button" class="save" :aria-pressed="indexOf(row)>=0"
              :aria-label="(i+1)+'번 관심 장소 '+(indexOf(row)>=0?'빼기':'담기')"
              :title="indexOf(row)>=0?'관심 장소 빼기':'관심 장소 담기'"
              :disabled="!comparing&&(busy||dirty||indexOf(row)<0&&saved.length>=compareLimit)" @click="toggle(row)">
              <Bookmark aria-hidden="true"/>
            </button>
            <div v-if="comparing" class="assign">
              <button type="button" class="from" :aria-pressed="start===row" :disabled="same(end,row)" @click="assign('start',row)">출발지</button>
              <button type="button" class="to" :aria-pressed="end===row" :disabled="same(start,row)" @click="assign('end',row)">도착지</button>
            </div>
          </li>
        </ol>
        <div class="preview">
          <div v-if="!warning||available" class="map-head">
            <span>국토교통부 브이월드</span>
            <button type="button" :disabled="!available||!rows.length" @click="showAll"><Scan aria-hidden="true"/>전체 보기</button>
          </div>
          <div v-show="!warning||available" ref="host" class="viewport"></div>
          <div v-if="distances&&available" class="key-lines">
            <span>직선</span><span>도로</span>
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>
          </div>
          <p v-if="warning" role="status">{{warning}}</p>
        </div>
      </div>
      <div v-if="distances" class="distance-note" aria-live="polite">
        <b v-if="choice">{{selected+1}}번 {{choice.address}}</b>
        <span v-if="baseline">엑셀은 현재 전체, 변화표는 표시한 곳만 저장합니다.</span>
        <span v-else>도로 거리는 회전 제한과 실시간 교통을 반영하지 않습니다.</span>
      </div>
      <div v-else-if="comparing" class="pagination comparison" role="status" tabindex="-1" ref="pageInfo">
        <span v-if="baseline">엑셀 {{saved.length}}곳 복원 · {{distance||'도로 거리 비교'}}</span>
        <span v-else>{{distance||(!start?'출발지를 지정하세요.':saved.length<2?'장소를 한 곳 더 담으세요.':'모든 목적지까지 비교합니다.')}}</span>
        <button type="button" :disabled="!start||saved.length<2" @click="openTable">{{baseline?'재계산 비교':'거리 비교표'}}</button>
      </div>
      <div v-else class="pagination" role="navigation" aria-label="검색 결과 페이지">
        <button type="button" aria-label="이전 페이지" :disabled="busy||dirty||current.page===1" @click="open(current.page-1)">
          <ChevronLeft aria-hidden="true"/>이전
        </button>
        <span ref="pageInfo" role="status" tabindex="-1">
          <template v-if="current.total">원본 {{current.total.toLocaleString('ko-KR')}}건 · </template>{{current.page}} / {{current.pages}}쪽
        </span>
        <button type="button" aria-label="다음 페이지" :disabled="busy||dirty||current.page===current.pages" @click="open(current.page+1)">
          다음<ChevronRight aria-hidden="true"/>
        </button>
      </div>
      <div class="actions" :class="{editing:comparing&&!distances}">
        <div v-if="distances" class="excel-controls" :class="{restored:baseline}">
          <label title="출발지와 목적지의 경도·위도를 엑셀에 추가합니다.">
            <input type="checkbox" v-model="coordinates" aria-describedby="excel-scope"/>좌표 포함
          </label>
          <button type="button" :disabled="!table||!!table.loading" @click="exportTable()" title="전체 목적지의 현재 거리표를 저장합니다."><Download aria-hidden="true"/>엑셀 저장</button>
          <button v-if="baseline" type="button" :disabled="!table?.canExportChanges" title="현재 표시한 목적지의 저장 거리와 현재 거리, 증감을 엑셀로 저장합니다." @click="exportTable(true)"><Download aria-hidden="true"/>변화표 저장</button>
          <small v-if="saveError" id="excel-scope" role="alert">{{saveError}}</small>
          <small v-else id="excel-scope" role="status">{{table?.loading?'계산 후 저장':'장소명·주소 포함'}}</small>
        </div>
        <span v-else aria-live="polite">
          <button v-if="busy" type="button" @click="stop">조회 중단</button>
          <template v-else-if="baseline&&comparing">목록·출발지를 바꾸면 저장값 비교가 해제됩니다.</template>
          <template v-else-if="comparing">창을 닫으면 관심 목록이 비워집니다.</template>
          <template v-else-if="dirty">지역 검색을 눌러 조건을 적용하세요.</template>
          <template v-else-if="allowTrip&&saved.length>=compareLimit">관심 장소는 최대 {{compareLimit}}곳입니다.</template>
          <template v-else-if="choice">{{selected+1}}번 {{choice.address}}</template>
          <template v-else-if="allowTrip&&rows.length">{{saved.length?'관심 장소 비교를 눌러 지도를 확인하세요.':'책갈피를 눌러 비교할 장소를 담으세요.'}}</template>
          <template v-else-if="rows.length">목록이나 지도에서 한 곳을 선택하세요.</template>
        </span>
        <button v-if="comparing&&!distances" type="button" @click="reviewing=true">엑셀 복원</button>
        <button type="button" @click="emit('cancel')">취소</button>
        <button v-if="distances" type="button" class="primary" :disabled="!choice||same(start,choice)" @click="closeTable(true)">도착지로 지정</button>
        <button v-else-if="comparing" type="button" class="primary" :disabled="!pair" @click="analyze">두 지점 분석</button>
        <button v-else-if="!initial" type="button" class="primary" :disabled="busy||dirty||!choice" @click="confirm">이 장소 사용</button>
      </div>
    </dialog>
  </Teleport>
  <DistanceReview v-if="reviewing" :roads="roads" :token="token" :existing="saved.length" @close="reviewing=false" @restore="replacePlaces"/>
</template>

<style scoped src="../../design/components/map/PlacePicker.css"></style>
