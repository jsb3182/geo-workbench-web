<script setup lang="ts">
import {computed,onBeforeUnmount,onMounted,ref} from 'vue'
import {Check,MapPin,Scan} from 'lucide-vue-next'
import maplibre from 'maplibre-gl'
import type {PlaceResult} from '../../api/vworld'
import {style} from '../../core/geo'

const props=defineProps<{rows:PlaceResult[],query:string,purpose:string,token:string}>()
const emit=defineEmits<{choose:[row:PlaceResult],cancel:[]}>()
const dialog=ref<HTMLDialogElement>()
const list=ref<HTMLOListElement>()
const host=ref<HTMLElement>()
const selected=ref(-1)
const choice=computed(()=>props.rows[selected.value])
const warning=ref('')
const available=ref(false)
let map:maplibre.Map|undefined
const pins:maplibre.Marker[]=[]
const bounds=new maplibre.LngLatBounds()
const fit={padding:32,maxZoom:16,duration:0}

function showAll(){
  map?.fitBounds(bounds,fit)
}

// 같은 좌표의 다른 시설도 목록 번호로 구분한다. 확인 전에는 상위 지도를 바꾸지 않는다.
function preview(index:number){
  selected.value=index
  const {lon,lat}=props.rows[index]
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
    if(!props.token||!props.rows.length)throw Error()
    for(const {lon,lat} of props.rows)bounds.extend([lon,lat])
    const view=new maplibre.Map({
      container:host.value!,style:style('기본',props.token),bounds,fitBoundsOptions:fit,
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
    props.rows.forEach(({lon,lat,address},i)=>{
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
        <div class="summary"><span :title="query">“{{query}}” 검색 결과</span><b>{{rows.length}}곳</b></div>
      </div>
      <div class="options" :class="{fallback:warning&&!available}">
        <ol ref="list" aria-label="장소 후보">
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
            <button type="button" :disabled="!available" @click="showAll"><Scan aria-hidden="true"/>전체 보기</button>
          </div>
          <div v-show="!warning||available" ref="host" class="viewport"></div>
          <p v-if="warning" role="status">{{warning}}</p>
        </div>
      </div>
      <div class="actions">
        <span aria-live="polite">{{choice?(selected+1)+'번 '+choice.address:rows.length===10?'최대 10곳입니다. 없으면 지역명을 추가하세요.':'목록이나 지도에서 한 곳을 선택하세요.'}}</span>
        <button type="button" @click="emit('cancel')">취소</button>
        <button type="button" class="primary" :disabled="!choice" @click="choice&&emit('choose',choice)">이 장소 사용</button>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped src="../../design/components/map/PlacePicker.css"></style>
