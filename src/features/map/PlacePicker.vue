<script setup lang="ts">
import {computed,onBeforeUnmount,onMounted,ref,watch} from 'vue'
import {Check,ChevronLeft,ChevronRight,MapPin,Scan} from 'lucide-vue-next'
import maplibre from 'maplibre-gl'
import {provinces} from './placeRegion'
import {usePlacePages} from './placePages'
import type {PlaceSelection} from './placeChoice'
import type {PlacePage} from '../../api/vworld'
import {style} from '../../core/geo'

const props=defineProps<{first:PlacePage,query:string,purpose:string,token:string}>()
const emit=defineEmits<{choose:[selection:PlaceSelection],cancel:[]}>()
const {province,district,current,dirty,busy,error,open,stop,reset}=usePlacePages(props.first,props.query,props.token)
const rows=computed(()=>current.value.rows)
const pageInfo=ref<HTMLElement>()
const dialog=ref<HTMLDialogElement>()
const list=ref<HTMLOListElement>()
const host=ref<HTMLElement>()
const selected=ref(-1)
const choice=computed(()=>rows.value[selected.value])
const warning=ref('')
const available=ref(false)
let map:maplibre.Map|undefined
const pins:maplibre.Marker[]=[]
const fit={padding:32,maxZoom:16,duration:0}

function bounds(){
  const area=new maplibre.LngLatBounds()
  for(const {lon,lat} of rows.value)area.extend([lon,lat])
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
watch(current,()=>{
  selected.value=-1
  list.value?.scrollTo({top:0})
  if(map){
    markers(map)
    showAll()
  }
  pageInfo.value?.focus({preventScroll:true})
})
function confirm(){
  if(!busy.value&&!dirty.value&&choice.value)emit('choose',{row:choice.value,rows:rows.value})
}

// 같은 좌표의 다른 시설도 목록 번호로 구분한다. 확인 전에는 상위 지도를 바꾸지 않는다.
function preview(index:number){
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
      container:host.value!,style:style('기본',props.token),bounds:bounds(),fitBoundsOptions:fit,
      attributionControl:false,renderWorldCopies:false,dragRotate:false,touchPitch:false
    })
    map=view
    view.on('resize',()=>{if(selected.value<0)showAll()})
    view.on('moveend',()=>{
      const area=view.getBounds()
      for(const pin of pins)pin.getElement().tabIndex=area.contains(pin.getLngLat())?0:-1
    })
    view.on('error',()=>{warning.value='배경지도를 불러오지 못했습니다. 목록에서 주소와 좌표를 확인하세요.'})
    view.getCanvas().setAttribute('aria-label','장소 후보 미리보기')
    markers(view)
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
    <dialog ref="dialog" aria-label="장소 선택" @cancel.prevent="emit('cancel')">
      <div class="title">
        <h2 autofocus tabindex="-1"><MapPin aria-hidden="true"/>{{purpose}} 선택</h2>
        <div class="summary"><span :title="query">“{{query}}” 검색 결과</span><b>이 페이지 {{rows.length}}곳</b></div>
      </div>
      <div class="filter">
        <form aria-label="장소 검색 지역" @submit.prevent="open(1)">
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
        <p v-if="!rows.length" class="empty" role="status">이 페이지에 선택한 지역의 장소가 없습니다. 다른 페이지를 보거나 지역을 변경하세요.</p>
        <ol v-else ref="list" aria-label="장소 후보">
          <li v-for="(row,i) in rows" :key="i">
            <button type="button" class="place" :aria-pressed="selected===i" @click="preview(i)">
              <span class="number">{{i+1}}</span>
              <span class="details">
                <strong>{{row.address}}</strong>
                <span v-if="row.road">도로명 {{row.road}}</span>
                <span v-if="row.parcel && row.parcel!==row.road">지번 {{row.parcel}}</span>
                <span class="coords">위도 <span>{{row.lat.toFixed(6)}}</span> 경도 <span>{{row.lon.toFixed(6)}}</span></span>
              </span>
              <Check v-if="selected===i" aria-hidden="true"/>
            </button>
          </li>
        </ol>
        <div class="preview">
          <div v-if="!warning||available" class="map-head">
            <span>국토교통부 브이월드</span>
            <button type="button" :disabled="!available||!rows.length" @click="showAll"><Scan aria-hidden="true"/>전체 보기</button>
          </div>
          <div v-show="!warning||available" ref="host" class="viewport"></div>
          <p v-if="warning" role="status">{{warning}}</p>
        </div>
      </div>
      <div class="pagination" role="navigation" aria-label="검색 결과 페이지">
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
      <div class="actions">
        <span aria-live="polite">
          <button v-if="busy" type="button" @click="stop">조회 중단</button>
          <template v-else-if="dirty">지역 검색을 눌러 조건을 적용하세요.</template>
          <template v-else-if="choice">{{selected+1}}번 {{choice.address}}</template>
          <template v-else-if="rows.length">목록이나 지도에서 한 곳을 선택하세요.</template>
        </span>
        <button type="button" @click="emit('cancel')">취소</button>
        <button type="button" class="primary" :disabled="busy||dirty||!choice" @click="confirm">이 장소 사용</button>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped src="../../design/components/map/PlacePicker.css"></style>
