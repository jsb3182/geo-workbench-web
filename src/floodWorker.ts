import {calculate,type Basin,type Experiment} from './floodModel'

self.onmessage=({data}:{data:{field:Basin}&Experiment})=>{
  try{
    const result=calculate(data.field,data.a,data.b)
    const transfer=[...result.frames,...(result.comparison??[])].map(f=>f.depth.buffer)
    self.postMessage(result,{transfer})
  }catch{self.postMessage({error:'입력한 강우 조건과 건물 밖 지면을 확인하세요.'})}
}
