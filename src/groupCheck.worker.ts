import {checkGroupBook,issueWorkbook,type GroupCheck} from './groupCheck'
import {compareIssues,changeWorkbook,type GroupChanges} from './groupChanges'
import type {SavedGroups} from './savedGroups'
import {webLimit} from './snap'

export type GroupResult=GroupCheck|GroupChanges
export type GroupTask={file:File,saved:SavedGroups,base?:GroupCheck}|{report:GroupResult}

self.onmessage=async({data}:MessageEvent<GroupTask>)=>{
  try{
    if('report' in data){
      const bytes='changes' in data.report?changeWorkbook(data.report):issueWorkbook(data.report.issues)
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
