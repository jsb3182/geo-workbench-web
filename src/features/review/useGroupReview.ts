import {markRaw,onBeforeUnmount,ref,type Ref} from 'vue'
import {webBudget,webLimit,type Layer} from '../snap/snap'
import type {SavedGroups} from './savedGroups'
import type {GroupCheck} from './groupCheck'
import {createReview,type IssueReview} from './groupReview'
import type {RevisionHistory} from './revisionHistory'
import type {ChangeSlice,ParcelTrack} from './parcelHistory'
import type {HistorySelection} from './historySelection'
import type {GroupResult,GroupReply,GroupTask,SelectionReport} from './groupCheck.worker'

export type ParcelSelection={tracks:ParcelTrack[],selection:HistorySelection}
export type GroupSession={
  base:GroupCheck,result?:GroupResult,review?:IssueReview,history?:RevisionHistory,parcels?:ParcelSelection,notice?:string
}
export type ChangeReport=Pick<ChangeSlice,'round'|'state'>&{output:'historyParcels'|'historyMissing'}
export type GroupReport=ChangeReport|'groupIssues'|'groupChanges'|'groupHistory'|'selectedHistory'|SelectionReport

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
      if('file' in task)message.value='엑셀을 확인하세요. 수식이나 매크로가 없는 선택 그룹 엑셀이 필요합니다.'
      else if('change' in task)message.value='변화 목록을 저장하지 못했습니다. 회차와 필지 연결, 파일 크기를 확인하세요.'
      else if('tracks' in task)message.value='선택 이력을 저장하지 못했습니다. 선택 항목과 회차를 확인하세요.'
      else if('layer' in task)message.value='검토 필지를 저장하지 못했습니다. 원본 행과 도형, 파일 크기를 확인하세요.'
      else message.value='검토표를 저장하지 못했습니다. 다시 시도하세요.'
    }
    try{
      busy.value=true
      const current=worker=new Worker(new URL('./groupCheck.worker.ts',import.meta.url),{type:'module'})
      current.onmessage=({data}:MessageEvent<GroupReply>)=>{
        if(worker!==current)return
        if(!data){fail();return}
        stop()
        if(!('file' in task)){
          if(!(data instanceof Uint8Array)){fail();return}
          const report:GroupReport='change' in task?{output:task.output,round:task.change.round,state:task.change.state}:
            'output' in task?task.output:'steps' in task?'groupHistory':
            'changes' in task.report?'groupChanges':'groupIssues'
          download(data,report)
          return
        }
        if(data instanceof Uint8Array){fail();return}
        const {result,history,limit}=data
        const base='issues' in result?result:task.base
        if(!base){fail();return}
        let notice=''
        if(limit)notice=limit+' 이번 비교는 이력에 추가하지 않았습니다.'+
          (history?' 이력을 엑셀로 저장한 뒤 지우면 새로 시작할 수 있습니다.':'')
        else if(history&&history.steps.length===task.history?.steps.length)
          notice='직전과 오류 내역이 같아 회차를 추가하지 않았습니다.'
        session.value=markRaw({base,result,history,notice,review:'changes' in result?createReview(result):undefined})
      }
      current.onerror=()=>{if(worker===current)fail()}
      timer=window.setTimeout(()=>{if(worker===current)fail()},webBudget.timeout)
      current.postMessage(task)
    }catch{fail()}
  }
  function compare(file:File,saved:SavedGroups,revision:boolean){
    // 수정본 오류와 저장 실패가 최초 기준을 덮어쓰지 않도록 한다.
    const prior=session.value
    if(prior)session.value=markRaw({base:prior.base,history:prior.history,parcels:prior.parcels})
    if(!/\.xlsx$/i.test(file.name)||file.size>webLimit){
      stop()
      message.value='20MB 이내의 그룹 비교 엑셀을 확인하세요.'
      return
    }
    run({file,saved,base:revision?prior?.base:undefined,history:revision?prior?.history:undefined})
  }
  function restore(clearHistory=false){
    stop()
    message.value=''
    if(!session.value)return
    const {base,history,parcels}=session.value
    session.value=markRaw(clearHistory?{base,result:base}:{base,result:base,history,parcels})
  }
  function saveHistory(tracks?:ParcelTrack[]){
    const history=session.value?.history
    if(!history||busy.value)return
    if(!tracks)run({steps:history.steps})
    else if(tracks.length)run({tracks,rounds:history.steps.length,output:'selectedHistory'})
  }
  function saveChanges(change:ChangeSlice,layer?:Layer){
    const history=session.value?.history
    if(busy.value||!change.tracks.length||!history||change.round>history.steps.length)return
    if(layer)run({change,layer,output:'historyParcels'})
    else run({change,output:'historyMissing'})
  }
  function saveSelected(output:SelectionReport,layer:Layer){
    const review=session.value?.review
    if(!review?.selected.size||busy.value)return
    const selected=review.rows(output==='groupMissing')
    if(!selected.length)return
    if(output==='groupParcels'){
      if(selected.some(i=>i.face!==undefined))run({selected,output,layer})
    }else run({selected,output})
  }
  return {compare,restore,busy,message,saveHistory,saveChanges,saveSelected,save:(report:GroupResult)=>run({report})}
}
