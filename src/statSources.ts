import {computed,ref,shallowRef,watch} from 'vue'
import type {Feature} from 'geojson'
import {tiles,type Entry,type Kind} from './statistics'
import {dataLookup} from './vworld'

export async function service(code:string){
  const response=await fetch('/map-layers?layer='+code,{headers:{'X-Map-Client':'geo-workbench'},
    credentials:'omit',referrerPolicy:'origin',signal:AbortSignal.timeout(32000)})
  if(!response.ok)throw Error()
  return response
}
type Batch={at:number,items:Entry[]}
const names:Record<string,string>={event:'사고·공사·통제',safe:'주의운전',camera:'CCTV'}
export function useTraffic(box:()=>number[],enabled:Record<Kind,boolean>,paused:()=>boolean){
  const batches=shallowRef<Record<string,Batch>>({}),errors=ref<string[]>([]),retry=ref(0)
  const zones=computed(()=>tiles(box()))
  const wide=computed(()=>(enabled.camera||enabled.safe)&&zones.value.length>4)
  const query=computed(()=>{
    if(paused()||!zones.value.length)return ''
    const list=[]
    if(enabled.accident||enabled.work||enabled.block||enabled.other)list.push('event')
    if(enabled.safe&&!wide.value)list.push(...zones.value.map(i=>'safe&tile='+i))
    if(enabled.camera&&!wide.value)list.push(...zones.value.map(i=>'camera&tile='+i))
    return list.join(',')
  })
  const pending=new Map<string,Promise<Batch>>()
  function request(code:string){
    let call=pending.get(code)
    if(!call){
      call=service(code).then(r=>r.json()).then((data:Batch)=>{
        if(!Array.isArray(data.items)||!Number.isFinite(data.at))throw Error()
        return data
      }).finally(()=>pending.delete(code))
      pending.set(code,call)
    }
    return call
  }
  const loading=ref(false)
  watch([query,retry],([key],_,cleanup)=>{
    const active=key?key.split(','):[]
    errors.value=[]
    const need=active.filter(k=>!batches.value[k]||Date.now()-batches.value[k].at>1800000)
    if(need.length)batches.value=Object.fromEntries(Object.entries(batches.value).filter(([k])=>!need.includes(k)))
    loading.value=!!need.length
    if(!need.length)return
    let stale=false
    const timer=setTimeout(async()=>{
      await Promise.all(need.map(async k=>{
        try{
          const batch=await request(k)
          batches.value={...batches.value,[k]:batch}
        }catch{if(!stale)errors.value.push(names[k.split('&')[0]])}
      }))
      if(!stale)loading.value=false
    },250)
    cleanup(()=>{stale=true;clearTimeout(timer)})
  },{immediate:true})
  const current=computed(()=>query.value.split(',').map(k=>batches.value[k]).filter(Boolean))
  const time=computed(()=>current.value.length?Math.min(...current.value.map(d=>d.at)):0)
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
  return {points,loading,errors,wide,time,retry}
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
      }catch{if(!stale)buildingNote.value='건물 조회 실패 · 브이월드 연결을 확인하세요.'}
      finally{if(!stale)waiting.value=false}
    },550)
    cleanup(()=>{stale=true;clearTimeout(timer)})
  },{immediate:true})
  return {buildings,buildingNote,waiting}
}
