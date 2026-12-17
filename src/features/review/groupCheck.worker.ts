import {checkGroupBook,issueWorkbook,type GroupCheck} from './groupCheck'
import {compareIssues,changeWorkbook,reviewWorkbook,type GroupChanges,type ReviewedChange} from './groupChanges'
import {trackRevision,HistoryLimitError,type RevisionHistory,type Revision} from './revisionHistory'
import {historyWorkbook,missingHistoryWorkbook,selectedHistoryWorkbook} from './historyWorkbook'
import type {ChangeSlice,ParcelTrack} from './parcelHistory'
import type {SavedGroups} from './savedGroups'
import {webLimit,type Layer} from '../snap/snap'
import init from 'sql.js'
import wasm from 'sql.js/dist/sql-wasm.wasm?url'
import {historyParcels,reviewParcels} from './reviewParcels'
import {checkHistory,chooseFiles,type CheckRequest,type CheckReport} from './historyFileCheck'
import {reviewDifferences,type DifferenceRequest} from './historyDifferences'
import {readHistoryPackage} from './historyPackageReader'
import {readHistoryBook} from './historyBookReader'

export type GroupResult=GroupCheck|GroupChanges
type SelectionTask={selected:ReviewedChange[]}&(
  {output:'groupSelection'|'groupMissing'}|{output:'groupParcels',layer:Layer}
)
export type SelectionReport=SelectionTask['output']
export type GroupTask={file:File,saved:SavedGroups,base?:GroupCheck,history?:RevisionHistory}
  |{change:ChangeSlice,output:'historyParcels',layer:Layer}|{change:ChangeSlice,output:'historyMissing'}
  |{report:GroupResult}|{steps:Revision[]}|{tracks:ParcelTrack[],rounds:number,output:'selectedHistory'}|SelectionTask
export type GroupReply={result:GroupResult,history?:RevisionHistory,limit?:string}|Uint8Array|null

async function exportReview(task:Exclude<GroupTask,{file:File}>){
  if('steps' in task)return historyWorkbook(task.steps)
  if('tracks' in task)return selectedHistoryWorkbook(task.tracks,task.rounds)
  if('report' in task)return 'changes' in task.report?changeWorkbook(task.report):issueWorkbook(task.report.issues)
  if(task.output==='historyMissing')return missingHistoryWorkbook(task.change)
  if(task.output!=='groupParcels'&&task.output!=='historyParcels')return reviewWorkbook(task.selected)
  const SQL=await init({locateFile:()=>wasm})
  return task.output==='historyParcels'?historyParcels(SQL,task.layer,task.change):reviewParcels(SQL,task.layer,task.selected)
}

async function checkFiles({files,change}:CheckRequest):Promise<CheckReport|string>{
  const {gpkg,xlsx}=chooseFiles(files)
  let source='GeoPackage'
  try{
    const parcels=gpkg?readHistoryPackage(await init({locateFile:()=>wasm}),new Uint8Array(await gpkg.arrayBuffer())):undefined
    source='엑셀'
    const book=xlsx?await readHistoryBook(new Uint8Array(await xlsx.arrayBuffer())):undefined
    source='이력'
    return checkHistory(change,{parcels,book})
  }catch{
    return source+' 검수에 실패했습니다. 해당 회차에서 저장한 파일의 형식과 내용을 확인하세요.'
  }
}

let fileReview:ReturnType<typeof reviewDifferences>|undefined
self.onmessage=async({data}:MessageEvent<GroupTask|CheckRequest|DifferenceRequest>)=>{
  try{
    if('files' in data){
      fileReview=undefined
      const result=await checkFiles(data)
      if(typeof result==='string'){self.postMessage(result);return}
      fileReview=reviewDifferences(result,data.change.round,data.change.state)
      self.postMessage(fileReview.page('',0))
      return
    }
    if('reason' in data){
      self.postMessage(fileReview?.page(data.reason,data.page)??null)
      return
    }
    if('downloadDifferences' in data){
      if(!fileReview)throw Error()
      const bytes=fileReview.excel()
      self.postMessage(bytes,{transfer:[bytes.buffer]})
      return
    }
    if(!('file' in data)){
      const bytes=await exportReview(data)
      self.postMessage(bytes,{transfer:bytes.buffer instanceof ArrayBuffer?[bytes.buffer]:[]})
      return
    }
    if(data.file.size>webLimit)throw Error()
    const checked=await checkGroupBook(data.saved,new Uint8Array(await data.file.arrayBuffer()))
    if(!data.base){self.postMessage({result:checked});return}
    const before=data.base.issues
    const result=compareIssues(before,checked.issues)
    let history:RevisionHistory
    try{
      history=trackRevision(before,data.history,checked.issues)
    }catch(error){
      // 이력이 가득 차도 기존 전후 비교와 선택 검토는 계속 제공한다.
      if(!(error instanceof HistoryLimitError))throw error
      self.postMessage({result,history:data.history,limit:error.message})
      return
    }
    self.postMessage({result,history})
  }catch{
    self.postMessage(null)
  }
}
