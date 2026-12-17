<script setup lang="ts">
import {nextTick,onBeforeUnmount,ref,shallowRef} from 'vue'
import {ChevronUp,LocateFixed,RefreshCw,X} from 'lucide-vue-next'
import type {XY} from '../../core/geo'

type Fix={point:XY,accuracy:number,time:string}
defineProps<{three:boolean}>()
const emit=defineEmits<{position:[fix?:Fix]}>()
const trigger=ref<HTMLButtonElement>()
const fix=shallowRef<Fix>()
const visible=ref(false),waiting=ref(false),error=ref('')
let request=0,timer=0

function stop(){
  // 브라우저가 이미 시작한 단건 조회는 회수할 수 없어 늦게 도착한 응답을 무시한다.
  request++
  window.clearTimeout(timer)
  waiting.value=false
}
function dismiss(clear=true){
  stop()
  visible.value=false
  if(clear){
    error.value=''
    fix.value=undefined
    emit('position')
  }
  nextTick(()=>trigger.value?.focus())
}
function locate(){
  if(waiting.value)return
  visible.value=true
  error.value=''
  if(fix.value){
    fix.value=undefined
    emit('position')
  }
  if(!window.isSecureContext){error.value='HTTPS로 접속한 뒤 내 위치를 조회하세요.';return}
  const id=++request
  waiting.value=true
  function fail(message:string){
    if(request!==id)return
    stop()
    error.value=message
  }
  const timeout='위치 조회 시간이 초과됐습니다. 신호가 좋은 곳에서 다시 시도하세요.'
  try{
    if(!navigator.geolocation){fail('이 브라우저는 위치 조회를 지원하지 않습니다. 다른 브라우저나 장소 검색을 이용하세요.');return}
    timer=window.setTimeout(()=>fail(timeout),20000)
    navigator.geolocation.getCurrentPosition(({coords,timestamp})=>{
      if(request!==id)return
      const {longitude:x,latitude:y,accuracy}=coords
      if(![x,y,accuracy].every(Number.isFinite)||Math.abs(x)>180||Math.abs(y)>85.051129||accuracy<0){
        fail('위치 값이 올바르지 않거나 지도 범위를 벗어났습니다.')
        return
      }
      stop()
      const time=new Date(timestamp).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'})
      fix.value={point:[x,y],accuracy,time}
      emit('position',fix.value)
    },reason=>fail(reason.code===1?'위치 권한이 차단됐습니다. 브라우저의 사이트 권한과 기기의 위치 설정을 확인하세요.':
      reason.code===3?timeout:'위치를 확인할 수 없습니다. 기기의 위치 서비스를 켜고 다시 시도하세요.'),
    {enableHighAccuracy:true,maximumAge:0,timeout:12000})
  }catch{fail('위치 권한을 사용할 수 없습니다. 브라우저와 기기의 설정을 확인하세요.')}
}
function focus(){
  if(!fix.value){locate();return}
  visible.value=true
  emit('position',fix.value)
}
defineExpose({locate})
onBeforeUnmount(stop)
</script>

<template>
  <button ref="trigger" class="device-trigger" :class="{found:fix}" :disabled="waiting" :aria-expanded="visible"
    :aria-label="fix?'내 위치로 이동':'내 위치 조회'" :title="fix?'내 위치로 이동':'내 위치 조회 · 기기 위치 한 번 사용'"
    @click="focus" @keydown.esc="dismiss(!fix)"><LocateFixed/></button>
  <section v-if="visible" class="device-info" :class="{raised:three}" aria-label="내 위치 정보" @keydown.esc="dismiss(!fix)">
    <div class="device-head">
      <strong>내 위치</strong>
      <small v-if="fix">{{fix.time}} 조회</small>
      <button type="button" :aria-label="waiting?'위치 조회 취소':fix?'내 위치 정보 접기':'위치 안내 닫기'" @click="dismiss(!fix)">
        <ChevronUp v-if="fix"/><X v-else/>
      </button>
    </div>
    <div role="status" aria-live="polite">
      <p v-if="waiting">기기 위치를 한 번 조회합니다. 브라우저에서 위치 사용을 허용해 주세요.</p>
      <p v-else-if="error">{{error}}</p>
      <template v-else-if="fix">
        <p>예상 오차 반경 <b>{{Math.ceil(fix.accuracy).toLocaleString('ko-KR')}} m</b></p>
        <dl><dt>위도</dt><dd>{{fix.point[1].toFixed(6)}}</dd><dt>경도</dt><dd>{{fix.point[0].toFixed(6)}}</dd></dl>
      </template>
    </div>
    <div v-if="!waiting" class="device-actions">
      <button @click="locate"><RefreshCw/>다시 조회</button>
      <button v-if="fix" @click="dismiss()">내 위치 지우기</button>
    </div>
  </section>
</template>

<style scoped src="../../design/components/map/DeviceLocation.css"></style>
