import {reviewPackage} from './snapArchive'
import {exportFile} from './snapReport'
import {readLayers} from './snapFiles'
import {inspect} from './snapEngine'
import {webBudget,type Task} from './snap'

let result:ReturnType<typeof inspect>|undefined
self.onmessage=async({data:t}:MessageEvent<Task>)=>{
  try{
    if(t.action==='read'){
      const layers=await readLayers(t.files,t.remaining,t.available,t.used)
      self.postMessage({layers})
    }else if(t.action==='export'){
      const bytes=t.format==='gpkg'?await reviewPackage(t.layers):
        exportFile(t.format,t.layers,t.log)
      self.postMessage({bytes,format:t.format})
    }else if(t.action==='inspect'){
      result=inspect(t.layers,t.scope,t.sync,(done,total)=>self.postMessage({done,total}),t.local?Infinity:webBudget.pairs,t.tolerance,t.anchor)
      self.postMessage({report:result.report})
    }else if(!result)throw Error('다시 검사하세요.')
    else if(t.action==='apply')self.postMessage({edits:result.edits(t.index)})
    else self.postMessage({preview:result.preview(t.index),index:t.index})
  }catch(e){
    self.postMessage({error:e instanceof Error&&/[가-힣]/.test(e.message)?e.message:'경계 계산에 실패했습니다. 파일과 좌표계를 확인하세요.'})
  }
}
