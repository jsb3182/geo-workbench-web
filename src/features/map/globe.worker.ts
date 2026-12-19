import type {XY} from '../../core/geo'
import {globeFootprints} from '../street/globeFootprints'
import {globeShapes} from './globeShape'

// 키와 원본 브이월드 자료는 받지 않는다. 색인 검사, 압축 해제와 공간 교차를 지도 스레드 밖에서 처리한다.
const source=globeFootprints()
let active:AbortController|undefined
self.onmessage=async({data}:{data:{id:number,center?:XY}})=>{
  active?.abort()
  const {id,center}=data
  if(!center)return
  const controller=active=new AbortController()
  try{
    const rows=await source.load(center,controller.signal)
    if(controller.signal.aborted)return
    const shapes=globeShapes(center,rows)
    self.postMessage({id,shapes})
  }catch{
    if(!controller.signal.aborted)self.postMessage({id})
  }
}
