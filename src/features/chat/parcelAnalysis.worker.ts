import {measure} from './parcelAnalysis'

self.onmessage=({data})=>{
  try{self.postMessage(measure(data.plan,data.rows,data.bounds,data.center))}
  catch(e){self.postMessage({error:e instanceof Error?e.message:'도형을 확인하세요.'})}
}
