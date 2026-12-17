<script setup lang="ts">
import {onBeforeUnmount,onMounted,ref} from 'vue'
import maplibre from 'maplibre-gl'
import {placePreview} from '../../core/geo'
import type {DistanceReport,SavedPlace} from './distanceReader'

const props=defineProps<{report:DistanceReport,token:string}>()
const emit=defineEmits<{select:[number]}>()
const host=ref<HTMLElement>(),warning=ref(false)
const places=[props.report.start,...props.report.rows]
const bounds=new maplibre.LngLatBounds()
const pins:maplibre.Marker[]=[]
let map:maplibre.Map|undefined
const picked=ref<SavedPlace>()
function focus(number=0){
  const place=places.find(p=>p.number===number)
  picked.value=place
  emit('select',number)
  pins.forEach((pin,i)=>pin.getElement().setAttribute('aria-pressed',String(places[i]===place)))
  if(place?.point){
    map?.jumpTo({center:place.point,zoom:16})
    host.value?.parentElement?.scrollIntoView({block:'nearest'})
  }
  else map?.fitBounds(bounds,{padding:32,maxZoom:16,duration:0})
}
defineExpose({focus})
onMounted(()=>{
  try{
    for(const place of places)bounds.extend(place.point!)
    map=new maplibre.Map({container:host.value!,...placePreview(props.token),bounds,
      fitBoundsOptions:{padding:32,maxZoom:16},attributionControl:false,renderWorldCopies:false,dragRotate:false,touchPitch:false})
    const view=map
    view.on('moveend',()=>{
      const area=view.getBounds()
      for(const pin of pins)pin.getElement().tabIndex=area.contains(pin.getLngLat())?0:-1
    })
    view.on('resize',()=>{if(!picked.value)focus()})
    map.on('error',()=>{warning.value=true})
    map.getCanvas().setAttribute('aria-label','저장한 관심 장소 지도')
    for(const p of places){
      const origin=p===props.report.start
      const element=document.createElement('button')
      element.type='button'
      element.className=origin?'start':'target'
      element.textContent=(origin?'출':'')+p.number
      element.setAttribute('aria-label',(origin?'출발지 ':'목적지 ')+p.number+'번 '+p.name)
      element.setAttribute('aria-pressed','false')
      element.onclick=()=>focus(p.number)
      pins.push(new maplibre.Marker({element}).setLngLat(p.point!).addTo(map))
    }
    host.value?.parentElement?.scrollIntoView({block:'nearest'})
  }catch{warning.value=true}
})
onBeforeUnmount(()=>{
  for(const pin of pins)pin.remove()
  map?.remove()
})
</script>
<template>
  <div class="preview">
    <div ref="host" class="viewport"></div>
    <div class="detail">
      <div aria-live="polite">
        <strong v-if="picked">{{picked.number}}번 · {{picked.name}}</strong>
        <span v-if="picked?.point">경도 {{picked.point[0].toFixed(6)}} · 위도 {{picked.point[1].toFixed(6)}}</span>
        <span v-else>국토교통부 브이월드 · 번호를 선택하세요.</span>
      </div>
      <button type="button" @click="focus()">전체 보기</button>
    </div>
    <p v-if="warning" role="status">배경지도를 불러오지 못했습니다.</p>
  </div>
</template>
<style scoped src="../../design/components/map/DistancePreview.css"></style>
