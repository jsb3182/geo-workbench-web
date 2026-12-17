<script setup lang="ts">
import {computed,nextTick,onBeforeUnmount,onMounted,ref,shallowRef} from 'vue'
import {ArrowDown,ArrowUp,ArrowUpDown} from 'lucide-vue-next'
import type {PlaceResult} from '../../api/vworld'
import type {XY} from '../../core/geo'
import type {RoadOutcome} from '../roads/publicGraph'
import type {createRoadClient} from '../roads/roadClient'
import {straight} from '../chat/spatial'
import {distanceWorkbook} from './distanceWorkbook'
import type {DistanceReport} from './distanceReader'
import {roadDifference,roadMeters} from './roadDifference'
import {downloadFile} from '../snap/downloadFile'

const props=defineProps<{roads:ReturnType<typeof createRoadClient>,places:PlaceResult[],start:PlaceResult,selected:number,baseline?:DistanceReport}>()
const emit=defineEmits<{preview:[index:number,line?:XY[]]}>()
const point=(p:PlaceResult):XY=>[p.lon,p.lat]
const origin=point(props.start)
// 관심 장소를 편집할 때는 표를 닫는다. 정렬해도 지도 번호와 도로 응답의 순번은 변하지 않는다.
const targets=props.places.map((place,index)=>({place,index})).filter(t=>t.place!==props.start)
  .map(t=>({...t,direct:straight(origin,point(t.place))}))
const results=shallowRef<RoadOutcome[]>([])
const loading=ref(''),error=ref(''),cancelled=ref(false)
const list=ref<HTMLElement>()
type Sort='direct'|'road'
const columns=[{key:'direct',label:'직선거리'},{key:'road',label:'도로 최단거리'}] as const
const sort=ref<Sort>('direct'),ascending=ref(true)
const rows=computed(()=>targets.map((t,i)=>{
  const result=results.value[i]
  const path=result&&'meters' in result?result:undefined
  const reason=result&&'error' in result?result.error.split('. ')[0]:undefined
  const difference=roadDifference(props.baseline?.rows,t.index+1,result,!!loading.value)
  return {...t,path,reason,road:path?.meters,difference}
}).sort((a,b)=>{
  const x=a[sort.value],y=b[sort.value]
  // 경로가 없는 항목은 정렬 방향과 관계없이 맨 아래에 둔다.
  if(x===y)return a.index-b.index
  if(x===undefined)return 1
  if(y===undefined)return -1
  return ascending.value?x-y:y-x
}))
const chosen=computed(()=>rows.value.find(row=>row.index===props.selected))
function order(key:Sort){
  ascending.value=key===sort.value?!ascending.value:true
  sort.value=key
  if(list.value)list.value.scrollTop=0
}
function meters(value:number){
  return value<1000?Number(value.toFixed(1))+' m':Number((value/1000).toFixed(2))+' km'
}
function select(index:number,scroll=true){
  const row=rows.value.find(r=>r.index===index)
  if(!row)return
  emit('preview',index,row.path?.line)
  if(scroll)nextTick(()=>list.value?.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'}))
}
function saveExcel(coordinates:boolean){
  if(loading.value)throw Error('도로 계산이 끝난 뒤 저장하세요.')
  const bytes=distanceWorkbook({
    start:props.start,startIndex:props.places.indexOf(props.start),rows:rows.value,
    sort:sort.value,ascending:ascending.value,coordinates,
    unavailable:cancelled.value?'중단':error.value?'계산 불가':undefined
  })
  downloadFile(bytes,coordinates?'관심-장소-거리-비교-좌표포함.xlsx':'관심-장소-거리-비교.xlsx')
}
defineExpose({select,saveExcel,loading})
let request:AbortController|undefined
function stop(){
  request?.abort()
  request=undefined
  loading.value=''
  cancelled.value=true
}
async function calculate(){
  if(request)return
  const controller=request=new AbortController()
  const {signal}=controller
  loading.value='도로 최단거리 계산 중'
  error.value=''
  cancelled.value=false
  try{
    const paths=await props.roads.paths(origin,targets.map(t=>point(t.place)),signal,message=>{
      if(!signal.aborted)loading.value=message
    })
    if(signal.aborted)return
    results.value=paths
    select(props.selected,false)
  }catch(e){
    if(!signal.aborted)error.value=e instanceof Error?e.message:'도로망을 확인할 수 없습니다.'
  }finally{
    if(request===controller){
      request=undefined
      loading.value=''
    }
  }
}
onMounted(()=>{
  if(props.selected>=0)select(props.selected)
  else select(rows.value[0].index,false)
  calculate()
})
onBeforeUnmount(stop)
</script>

<template>
  <div class="distances">
    <div v-if="loading||error||cancelled" class="feedback">
      <span v-if="error" role="alert">{{error}}</span>
      <span v-else role="status">{{loading||'도로 계산을 중단했습니다.'}}</span>
      <button v-if="loading" type="button" @click="stop">도로 계산 중단</button>
      <button v-else type="button" @click="calculate">도로 다시 계산</button>
    </div>
    <div class="distance-scroll" ref="list">
      <table aria-label="관심 장소 거리 비교표">
        <thead>
          <tr>
            <th scope="col">관심 장소</th>
            <th v-for="c in columns" :key="c.key" scope="col" :aria-sort="sort!==c.key?'none':ascending?'ascending':'descending'">
              <button type="button" :aria-label="c.label+'순 정렬'" :disabled="c.key==='road'&&!results.length" @click="order(c.key)">
                <span>{{c.label}}<small v-if="baseline&&c.key==='road'">현재 − 저장</small></span>
                <component :is="sort!==c.key?ArrowUpDown:ascending?ArrowUp:ArrowDown" aria-hidden="true"/>
              </button>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.index" :data-number="row.index+1" :class="{chosen:selected===row.index}" @click="select(row.index,false)">
            <th scope="row">
              <button type="button" :aria-pressed="selected===row.index" :aria-label="(row.index+1)+'번 지도에서 보기 '+row.place.address">
                <b>{{row.index+1}}</b>{{row.place.address}}
              </button>
              <small>{{row.place.road||row.place.parcel}}</small>
            </th>
            <td>{{meters(row.direct)}}</td>
            <td :class="{missing:!row.path}">
              <span v-if="row.path" class="current-road">{{row.difference?roadMeters(row.path.meters):meters(row.path.meters)}}</span>
              <span v-else class="current-road">{{row.reason||(loading?'계산 중':cancelled?'중단':'계산 불가')}}</span>
              <template v-if="row.difference">
                <small class="saved-road">{{row.difference.saved}}</small>
                <small class="road-change">{{row.difference.change}}</small>
              </template>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p role="status" v-if="chosen?.path">{{chosen.index+1}}번 · 도로 연결 간격 제외 (출발 {{chosen.path.startGap}} m, 도착 {{chosen.path.endGap}} m)</p>
  </div>
</template>

<style scoped src="../../design/components/map/PlaceDistances.css"></style>
