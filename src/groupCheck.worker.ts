import {checkGroupBook,issueWorkbook,type GroupIssue} from './groupCheck'
import type {SavedGroups} from './savedGroups'
import {webLimit} from './snap'

type Request={file:File,saved:SavedGroups}|{issues:GroupIssue[]}
self.onmessage=async({data}:MessageEvent<Request>)=>{
  try{
    if('issues' in data){
      const bytes=issueWorkbook(data.issues)
      self.postMessage(bytes,{transfer:bytes.buffer instanceof ArrayBuffer?[bytes.buffer]:[]})
      return
    }
    if(data.file.size>webLimit)throw Error()
    self.postMessage(await checkGroupBook(data.saved,new Uint8Array(await data.file.arrayBuffer())))
  }catch{
    self.postMessage(null)
  }
}
