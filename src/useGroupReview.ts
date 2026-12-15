import {markRaw,onBeforeUnmount,ref,type Ref} from 'vue'
import {webBudget,webLimit} from './snap'
import type {SavedGroups} from './savedGroups'
import type {GroupCheck} from './groupCheck'
import {createReview,type IssueReview} from './groupReview'
import type {GroupResult,GroupTask} from './groupCheck.worker'

export type GroupSession={base:GroupCheck,result?:GroupResult,review?:IssueReview}
export type GroupReport='groupIssues'|'groupChanges'|'groupSelection'

export function useGroupReview(session:Ref<GroupSession|undefined>,download:(bytes:Uint8Array,report:GroupReport)=>void){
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
      message.value='file' in task?'엑셀을 확인하세요. 수식이나 매크로가 없는 선택 그룹 엑셀이 필요합니다.':'검토표를 저장하지 못했습니다. 다시 시도하세요.'
    }
    try{
      busy.value=true
      const current=worker=new Worker(new URL('./groupCheck.worker.ts',import.meta.url),{type:'module'})
      current.onmessage=({data}:MessageEvent<GroupResult|Uint8Array|null>)=>{
        if(worker!==current)return
        if(!data){fail();return}
        stop()
        if(!('file' in task)){
          if(data instanceof Uint8Array)download(data,'selected' in task?'groupSelection':'changes' in task.report?'groupChanges':'groupIssues')
          else fail()
        }else if(!(data instanceof Uint8Array)){
          const base='issues' in data?data:task.base
          if(base)session.value=markRaw({base,result:data,review:'changes' in data?createReview(data):undefined})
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
  function saveSelected(){
    const review=session.value?.review
    if(review?.selected.size&&!busy.value)run({selected:review.rows()})
  }
  return {compare,restore,busy,message,saveSelected,save:(report:GroupResult)=>run({report})}
}
