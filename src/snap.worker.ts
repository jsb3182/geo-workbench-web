import {readLayers} from './snapFiles'
import {inspect} from './snapEngine'
import {webBudget,type Task} from './snap'

let detail:ReturnType<typeof inspect>['preview']|undefined
self.onmessage=async({data:t}:MessageEvent<Task>)=>{
  try{
    if(t.action==='read'){
      const layers=await readLayers(t.files,t.remaining,t.available,t.used)
      self.postMessage({layers})
    }else if(t.action==='inspect'){
      const result=inspect(t.layers,t.scope,t.sync,(done,total)=>self.postMessage({done,total}),t.local?Infinity:webBudget.pairs)
      detail=result.preview
      self.postMessage({report:result.report})
    }else if(detail)self.postMessage({preview:detail(t.index),index:t.index})
    else throw Error('다시 검사하세요.')
  }catch(e){
    self.postMessage({error:e instanceof Error&&/[가-힣]/.test(e.message)?e.message:'경계 계산에 실패했습니다. 파일과 좌표계를 확인하세요.'})
  }
}
