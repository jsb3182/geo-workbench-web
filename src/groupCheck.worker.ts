import {checkGroupBook} from './groupCheck'
import type {SavedGroups} from './savedGroups'
import {webLimit} from './snap'

self.onmessage=async({data:{file,saved}}:MessageEvent<{file:File,saved:SavedGroups}>)=>{
  try{
    if(file.size>webLimit)throw Error()
    self.postMessage(await checkGroupBook(saved,new Uint8Array(await file.arrayBuffer())))
  }catch{
    self.postMessage(null)
  }
}
