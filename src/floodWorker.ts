import {simulate,type Basin,type Conditions} from './floodModel'

self.onmessage=({data}:{data:{field:Basin,conditions:Conditions}})=>{
  try{
    const result=simulate(data.field,data.conditions)
    self.postMessage(result,{transfer:result.frames.map(f=>f.depth.buffer)})
  }catch{self.postMessage({error:'입력한 강우 조건과 건물 밖 지면을 확인하세요.'})}
}
