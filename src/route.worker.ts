import {roadNetwork} from './routing'
import {readRoadFiles} from './roadFiles'
let graph=roadNetwork()

self.onmessage=async({data})=>{
  try{
    if(data.files){
      graph=await readRoadFiles(data.files)
      self.postMessage({info:graph.info()})
    }else if(data.trip){
      self.postMessage({result:graph.route(data.trip.origin,data.trip.destination)})
    }else self.postMessage({info:graph.info()})
  }catch(ex){
    self.postMessage({error:ex instanceof Error?ex.message:'도로망을 확인하세요.'})
  }
}
