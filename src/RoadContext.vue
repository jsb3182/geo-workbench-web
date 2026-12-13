<script setup lang="ts">
import {ref} from 'vue'
import {MapPin} from 'lucide-vue-next'
import type {XY} from './geo'

const props=defineProps<{focus:()=>XY|undefined}>()
const emit=defineEmits<{locate:[point:XY]}>()
const labels={flow:'교통소통',ice:'상습결빙',fog:'안개취약'}
type Topic=keyof typeof labels
type Row={road:string,link:string,speed:number,time:string,region:string,km:number,end:string,point:XY,marker:string,section:string}
const topic=ref<Topic>(),busy=ref(false),error=ref(''),center=ref<XY>()
const result=ref<{count:number,items:Row[]}>()

async function show(key:Topic){
  if(busy.value)return
  error.value=''
  topic.value=key
  result.value=undefined
  center.value=undefined
  if(key!=='fog'){
    const p=props.focus()
    if(!p||p[0]<124||p[0]>132||p[1]<33||p[1]>39){
      error.value='지도를 국내 도로 주변으로 이동하세요.'
      return
    }
    center.value=[Number(p[0].toFixed(2)),Number(p[1].toFixed(2))]
  }
  busy.value=true
  try{
    const r=await fetch('http://127.0.0.1:18762/road-context',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({topic:key,center:center.value}),credentials:'omit',
      redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(14000)
    })
    if(r.status===429){error.value='10초 후에 다시 조회하세요.';return}
    if(r.status===502){
      error.value=key==='flow'?'ITS 응답을 받지 못했습니다. 인증키와 호출 한도를 확인하세요.':'이 PC의 CSV 파일과 열 이름을 확인하세요.'
      return
    }
    if(!r.ok)throw Error()
    result.value=await r.json()
  }catch{
    error.value='이 PC의 최신 로컬 챗봇을 실행하고 브라우저의 로컬 연결을 허용하세요.'
  }finally{busy.value=false}
}
</script>

<template>
  <details class="traffic">
    <summary>교통소통과 결빙·안개 구간 <small>(로컬)</small></summary>
    <p>이 PC의 챗봇에서 조회합니다. 교통소통을 누르면 지도 중심을 0.01°로 반올림한 주변 범위만 국가교통정보센터로 보냅니다. 같은 범위는 5분간 재사용합니다.</p>
    <div class="choices">
      <button v-for="(label,key) in labels" :key="key" :disabled="busy" :aria-pressed="topic===key" @click="show(key)">{{label}}</button>
    </div>
    <div aria-live="polite">
      <p v-if="busy">도로 정보 확인 중…</p>
      <p v-else-if="error" role="alert">{{error}}</p>
      <template v-else-if="result">
        <p v-if="center">조회 중심 {{center.join(', ')}} · {{result.count}}건</p>
        <template v-if="topic==='flow'">
          <p>국가교통정보센터에서 조회한 주변 링크입니다. 최근 수집한 순으로 최대 6건을 표시하며, 같은 분에는 낮은 속도부터 표시합니다.</p>
          <div class="entry" v-for="r in result.items" :key="r.link">
            <strong class="speed"><span>{{r.road}}</span><span>{{r.speed}} km/h</span></strong>
            <small>{{r.time}} 수집 · 링크 {{r.link}}</small>
          </div>
        </template>
        <template v-else-if="topic==='ice'">
          <p>행정안전부 상습 결빙구간 · 조회 중심에서 10 km 안의 가까운 기점 또는 종점입니다. 지점을 누르면 지도로 이동합니다.</p>
          <button class="entry" v-for="(r,i) in result.items" :key="i" @click="emit('locate',r.point)">
            <strong><MapPin aria-hidden="true"/>{{r.road}}</strong>
            <small>{{r.region}} · {{r.end}}까지 약 {{r.km}} km</small>
          </button>
        </template>
        <template v-else>
          <p>이 PC의 안개취약 자료 {{result.count}}건입니다. 좌표가 없어 지도 위치와 관계없이 노선별로 표시합니다.</p>
          <div class="entry" v-for="(r,i) in result.items" :key="i">
            <strong>{{r.road}} · 이정 {{r.marker}} km</strong>
            <small>{{r.section}}</small>
          </div>
        </template>
        <p v-if="!result.items.length">표시할 자료가 없습니다.</p>
        <p>자료는 수집 시점과 범위에 따라 다릅니다. 현재 노면이나 시야 상태를 판단하거나 최단거리 계산에 반영하지 않습니다.</p>
      </template>
    </div>
  </details>
</template>

<style scoped>
.traffic{margin:12px 0;padding:12px 0;font-size:14px;border-bottom:1px solid var(--edge)}
.traffic p,small{display:block;font-size:13px;line-height:1.55;color:var(--secondary);margin:8px 0}
.choices{display:flex;gap:8px;margin-top:12px}
.choices button{flex:1;padding:8px 4px;font-size:13px;min-height:40px}
button[aria-pressed=true]{border-color:var(--action);color:var(--action)}
.entry{display:block;padding:12px 0;border-top:1px solid var(--edge);overflow-wrap:anywhere}
.speed{display:flex;justify-content:space-between;gap:8px}
.speed span:last-child{white-space:nowrap;font-family:var(--number)}
.entry small{margin:2px 0 0;font-weight:400}
button.entry{width:100%;margin-top:8px;padding:8px;text-align:left;white-space:normal;color:var(--action)}
.entry svg{width:15px;height:15px;margin-right:4px;vertical-align:middle}
</style>
