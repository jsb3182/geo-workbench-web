import {computed,ref,shallowRef,watch} from 'vue'
import type {Feature} from 'geojson'
import {tiles,type Entry,type Kind} from './statistics'
import {dataLookup,IncompleteData,VWorldPause} from '../../api/vworld'
import {useVisibleRefresh,mapVersions} from './useVisibleRefresh'
import {readSnapshot,type Stamp} from '../../api/snapshot'

type Batch=Stamp&{items:Entry[]}
const names:Record<string,string>={event:'사고·공사·통제',safe:'주의운전',camera:'CCTV'}
export function useTraffic(box:()=>number[],enabled:Record<Kind,boolean>,paused:()=>boolean){
  const batches=shallowRef(new Map<string,Batch>()),errors=ref<string[]>([]),retry=ref(0)
  const zones=computed(()=>tiles(box()))
  const outside=computed(()=>box().length===4&&!zones.value.length&&
    (enabled.accident||enabled.work||enabled.block||enabled.other||enabled.camera||enabled.safe))
  const wide=computed(()=>(enabled.camera||enabled.safe)&&zones.value.length>4)
  const query=computed(()=>{
    if(paused()||!zones.value.length)return ''
    const list:string[]=[]
    if(enabled.accident||enabled.work||enabled.block||enabled.other)list.push('event')
    for(const k of ['safe','camera'] as const)
      if(enabled[k]&&!wide.value)list.push(...zones.value.map(i=>k+'&tile='+i))
    return list.join(',')
  })
  const request=(code:string)=>readSnapshot<Batch>('/map-layers?layer='+code)
  const loading=ref(false)
  const active=computed(()=>query.value?query.value.split(','):[])
  const failed=ref<string[]>([])
  const refresh=ref<string[]>([])
  const checkFailed=useVisibleRefresh(async()=>{
    const current=query.value
    if(!current||loading.value)return
    const versions=await mapVersions()
    if(current!==query.value||loading.value)return
    const changed=active.value.filter(k=>{
      const [at,old]=versions[k.split('&')[0]],last=batches.value.get(k)
      if(last&&at<last.at)throw Error()
      return !last||at>last.at||old!==!!last.previous||failed.value.includes(k)
    })
    if(changed.length)refresh.value=changed
  })
  watch([query,retry,refresh],([,attempt,changed],old,cleanup)=>{
    // 보이지 않는 권역은 해제하고 돌아올 때 수집본을 재검증한다.
    batches.value=new Map([...batches.value].filter(([k])=>active.value.includes(k)))
    const force=attempt!==old?.[1]&&attempt>0
    const auto=changed!==old?.[2]&&changed.length>0
    const need=active.value.filter(k=>force||auto&&changed.includes(k)||!batches.value.has(k)||failed.value.includes(k))
    errors.value=[]
    loading.value=!!need.length
    if(!need.length)return
    let stale=false
    const timer=setTimeout(async()=>{
      const results=await Promise.allSettled(need.map(request))
      if(stale)return
      const next=new Map(batches.value)
      failed.value=[]
      results.forEach((r,i)=>{
        const code=need[i]
        if(r.status==='rejected'||r.value.at<(next.get(code)?.at??0))failed.value.push(code)
        else next.set(code,r.value)
      })
      batches.value=next
      errors.value=[...new Set(failed.value.map(k=>names[k.split('&')[0]]))]
      loading.value=false
    },200)
    cleanup(()=>{stale=true;clearTimeout(timer)})
  },{immediate:true})
  const current=computed(()=>active.value.map(k=>batches.value.get(k)).filter((b):b is Batch=>!!b))
  const time=computed(()=>current.value.length?Math.min(...current.value.map(d=>d.at)):0)
  const previous=computed(()=>current.value.some(b=>b.previous)||failed.value.some(k=>active.value.includes(k)&&batches.value.has(k)))
  const missingSource=(name:string)=>active.value.some(k=>names[k.split('&')[0]]===name&&!batches.value.has(k))
  const points=computed(()=>{
    const seen=new Set<string>(),items:Entry[]=[]
    for(const batch of current.value)for(const item of batch.items){
      if(!enabled[item.kind]&&!(item.blocked&&enabled.block))continue
      if(item.kind==='camera'||item.kind==='safe'){
        const key=[item.kind,item.name,item.x,item.y,item.detail].join('/')
        if(seen.has(key))continue
        seen.add(key)
      }
      items.push(item.blocked&&enabled.block?{...item,kind:'block',original:item.kind}:item)
    }
    return items
  })
  return {points,loading,errors,wide,outside,time,retry,previous,missingSource,checkFailed,active}
}
export function useBuildings(box:()=>number[],token:()=>string,active:()=>boolean){
  const buildings=shallowRef<Feature[]>([]),buildingNote=ref(''),waiting=ref(false)
  watch([box,token,active],([bounds,key,on],_,cleanup)=>{
    buildings.value=[]
    buildingNote.value=''
    waiting.value=false
    if(!on||!bounds.length)return
    const [w,s,e,n]=bounds
    if(!key){buildingNote.value='건물은 브이월드 지도에서 켤 수 있습니다.';return}
    if(e-w>0.025||n-s>0.025){buildingNote.value='건물을 보려면 지도를 더 확대하세요.';return}
    waiting.value=true
    let stale=false
    const timer=setTimeout(async()=>{
      try{
        const geomFilter='BOX('+bounds.map(v=>v.toFixed(7)).join(',')+')'
        const rows=await dataLookup(key,'LT_C_SPBD',{geomFilter})
        if(stale)return
        buildings.value=rows
        if(rows.length>=1000)buildingNote.value='건물은 최대 1,000건만 집계합니다. 더 확대하세요.'
      }catch(error){if(!stale)buildingNote.value=error instanceof IncompleteData||error instanceof VWorldPause?error.message:'건물 조회 실패 · 브이월드 연결을 확인하세요.'}
      finally{if(!stale)waiting.value=false}
    },550)
    cleanup(()=>{stale=true;clearTimeout(timer)})
  },{immediate:true})
  return {buildings,buildingNote,waiting}
}
