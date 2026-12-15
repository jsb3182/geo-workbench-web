import {checkGroupBook,issueWorkbook,type GroupCheck} from './groupCheck'
import {compareIssues,changeWorkbook,reviewWorkbook,type GroupChanges,type ReviewedChange} from './groupChanges'
import type {SavedGroups} from './savedGroups'
import {webLimit,type Layer} from './snap'
import init from 'sql.js'
import wasm from 'sql.js/dist/sql-wasm.wasm?url'
import {reviewParcels} from './reviewParcels'

export type GroupResult=GroupCheck|GroupChanges
type SelectionTask={selected:ReviewedChange[]}&(
  {output:'groupSelection'|'groupMissing'}|{output:'groupParcels',layer:Layer}
)
export type SelectionReport=SelectionTask['output']
export type GroupTask={file:File,saved:SavedGroups,base?:GroupCheck}|{report:GroupResult}|SelectionTask

async function exportReview(task:Exclude<GroupTask,{file:File}>){
  if('report' in task)return 'changes' in task.report?changeWorkbook(task.report):issueWorkbook(task.report.issues)
  if(task.output!=='groupParcels')return reviewWorkbook(task.selected)
  const SQL=await init({locateFile:()=>wasm})
  return reviewParcels(SQL,task.layer,task.selected)
}

self.onmessage=async({data}:MessageEvent<GroupTask>)=>{
  try{
    if(!('file' in data)){
      const bytes=await exportReview(data)
      self.postMessage(bytes,{transfer:bytes.buffer instanceof ArrayBuffer?[bytes.buffer]:[]})
      return
    }
    if(data.file.size>webLimit)throw Error()
    const checked=await checkGroupBook(data.saved,new Uint8Array(await data.file.arrayBuffer()))
    self.postMessage(data.base?compareIssues(data.base.issues,checked.issues):checked)
  }catch{
    self.postMessage(null)
  }
}
