<script setup lang="ts">
import {onMounted,onBeforeUnmount,ref,watch} from 'vue'
import maplibre from 'maplibre-gl'
import {LocateFixed,Plus,Minus,Compass} from 'lucide-vue-next'
import type {Feature,Geometry} from 'geojson'
import {center,style,collection,labels,xy,type XY} from './geo'

const props=defineProps<{features:Feature[],mode:string,token:string,location?:XY}>()
const emit=defineEmits<{click:[p:XY],status:[p:XY,z:number],error:[text:string]}>()
const root=ref<HTMLElement>()
const ready=ref(false)
let map:maplibre.Map
let pin:maplibre.Marker|undefined
let tags:maplibre.Marker[]=[]
let observer:ResizeObserver
function draw(){
  if(!map?.isStyleLoaded()&&!map?.getSource('result'))return
  const data=collection(props.features)
  if(map.getSource('result'))(map.getSource('result') as maplibre.GeoJSONSource).setData(data)
  else{
    map.addSource('result',{type:'geojson',data})
    const color:any=['match',['get','status'],'before','#d63d4a','after','#008a1e','reference','#6b7b90','#135ad7']
    map.addLayer({id:'fill',type:'fill',source:'result',filter:['==','$type','Polygon'],paint:{'fill-color':color,'fill-opacity':0.26}})
    map.addLayer({id:'lines',type:'line',source:'result',paint:{'line-color':color,'line-width':2.5}})
    map.addLayer({id:'points',type:'circle',source:'result',filter:['==','$type','Point'],paint:{'circle-color':'#1257c7','circle-radius':6,'circle-stroke-width':2,'circle-stroke-color':'white'}})
  }
  tags.forEach(t=>t.remove())
  tags=[]
  if(props.mode==='예제')for(const [title,p,c] of labels){
    const element=document.createElement('span')
    element.className='label '+c
    element.textContent=title
    tags.push(new maplibre.Marker({element}).setLngLat(p).addTo(map))
    element.removeAttribute('tabindex')
    element.setAttribute('role','presentation')
  }
  ready.value=true
}
function fit(rows:Feature[],zoom=19){
  if(!map || !rows.length)return
  const bounds=new maplibre.LngLatBounds()
  function add(coords:any){ if(typeof coords[0]==='number')bounds.extend(coords as XY);else coords.forEach(add) }
  function extend(g:Geometry){ if(g.type==='GeometryCollection')g.geometries.forEach(extend);else add(g.coordinates) }
  rows.forEach(f=>extend(f.geometry))
  if(!bounds.isEmpty())map.fitBounds(bounds,{padding:54,maxZoom:zoom,duration:0})
}
function bbox(){const b=map.getBounds();return [b.getWest(),b.getSouth(),b.getEast(),b.getNorth()]}
function home(){map.jumpTo({center,zoom:16.65,bearing:0})}
defineExpose({fit,bbox,home})
onMounted(()=>{
  map=new maplibre.Map({container:root.value!,style:style(props.mode,props.token),attributionControl:false,center,zoom:16.65,maxZoom:22})
  map.addControl(new maplibre.ScaleControl({unit:'metric'}),'bottom-left')
  map.on('style.load',draw)
  map.on('load',draw)
  map.on('error',()=>{if(props.mode!=='예제')emit('error','지도 타일을 읽지 못했습니다. 브이월드 인증키와 허용 도메인을 확인하세요.')})
  map.on('click',e=>emit('click',e.lngLat.toArray() as XY))
  map.on('mousemove',e=>emit('status',xy(e.lngLat.toArray(),4326,5186),map.getZoom()))
  map.on('zoomend',()=>{
    emit('status',xy(map.getCenter().toArray(),4326,5186),map.getZoom())
    for(const tag of tags)tag.getElement().hidden=map.getZoom()<15.7
  })
  observer=new ResizeObserver(()=>map.resize())
  observer.observe(root.value!)
})
watch(()=>props.features,draw)
watch(()=>[props.mode,props.token],()=>{ready.value=false;map.setStyle(style(props.mode,props.token),{diff:false})})
watch(()=>props.location,p=>{
  pin?.remove()
  if(p)pin=new maplibre.Marker({color:'#135ad7'}).setLngLat(p).addTo(map)
})
onBeforeUnmount(()=>{observer.disconnect();map.remove()})
</script>
<template>
  <div class="map" ref="root" :data-ready="ready" aria-label="공간정보 지도"></div>
  <div class="controls">
    <button aria-label="북쪽 정렬" @click="map.resetNorth()"><Compass/></button>
    <button aria-label="확대" @click="map.zoomIn()"><Plus/></button>
    <button aria-label="축소" @click="map.zoomOut()"><Minus/></button>
    <button aria-label="예제 위치로" @click="home"><LocateFixed/></button>
  </div>
</template>
