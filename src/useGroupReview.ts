import {markRaw,onBeforeUnmount,ref,type Ref} from 'vue'
import {webBudget,webLimit} from './snap'
import type {SavedGroups} from './savedGroups'
import type {GroupCheck} from './groupCheck'
import type {GroupResult,GroupTask} from './groupCheck.worker'

export type GroupSession={base:GroupCheck,result?:GroupResult}

export function useGroupReview(session:Ref<GroupSession|undefined>,download:(bytes:Uint8Array,changes:boolean)=>void){
  const message=ref(''),busy=ref(false)
  let worker:Worker|undefined,timer:number|undefined
  function stop(){
    worker?.terminate()
    worker=undefined
    window.clearTimeout(timer)
    busy.value=false
  }
  onBeforeUnmount(stop)

  function run(task:GroupTask){
    stop()
    message.value=''
    const fail=()=>{
      stop()
      message.value='report' in task?'검토표를 저장하지 못했습니다. 다시 시도하세요.':'엑셀을 확인하세요. 수식이나 매크로가 없는 선택 그룹 엑셀이 필요합니다.'
    }
    try{
      busy.value=true
      const current=worker=new Worker(new URL('./groupCheck.worker.ts',import.meta.url),{type:'module'})
      current.onmessage=({data}:MessageEvent<GroupResult|Uint8Array|null>)=>{
        if(worker!==current)return
        if(!data){fail();return}
        stop()
        if('report' in task){
          if(data instanceof Uint8Array)download(data,'changes' in task.report)
          else fail()
        }else if(!(data instanceof Uint8Array)){
          const base='issues' in data?data:task.base
          if(base)session.value=markRaw({base,result:data})
        }
      }
      current.onerror=()=>{if(worker===current)fail()}
      timer=window.setTimeout(()=>{if(worker===current)fail()},webBudget.timeout)
      current.postMessage(task)
    }catch{fail()}
  }
  function compare(file:File,saved:SavedGroups,revision:boolean){
    // 수정본 오류와 저장 실패가 최초 기준을 덮어쓰지 않도록 한다.
    const base=revision?session.value?.base:undefined
    session.value=base?markRaw({base}):undefined
    if(!/\.xlsx$/i.test(file.name)||file.size>webLimit){
      stop()
      message.value='20MB 이내의 그룹 비교 엑셀을 확인하세요.'
      return
    }
    run({file,saved,base})
  }
  function restore(){
    stop()
    message.value=''
    const base=session.value?.base
    if(base)session.value=markRaw({base,result:base})
  }
  return {compare,restore,busy,message,save:(report:GroupResult)=>run({report})}
}
