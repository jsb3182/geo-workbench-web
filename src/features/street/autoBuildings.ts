import {matchBuildings} from './officialBuildings'
import type {Building} from './streetData'

// 공식 자료의 높이 빈칸을 채울 때만 사용한다. 6m 가정은 새로 추가한 외곽의 표시용이다.
function publicMeasurement({height,heightSource,registered,floors}:Building){
  if(height===null||!Number.isFinite(height))return
  if(floors!==null&&(!Number.isInteger(floors)||floors<1||floors>200))return
  switch(heightSource){
    case 'record':
      if(!registered||height<.5||height>1000)return
      break
    case 'floors':
      if(registered||!floors||Math.abs(height-floors*3.2)>1e-8)return
      break
    case 'satellite':
      if(registered||floors||height<2||height>300||!Number.isInteger(height*10))return
      break
    case 'assumed':
      if(registered||floors||height!==6)return
      break
    default:return
  }
  return {height,heightSource,registered:heightSource==='record',floors}
}

export function completeBuildings(vworld:Building[],supplement:Building[]):Building[]{
  return matchBuildings(vworld,supplement,(current,row)=>{
    if(current.registered||current.heightSource==='record')return current
    const info=publicMeasurement(row)
    if(!info||info.heightSource==='assumed')return current
    // 기존 층수는 유지한다. 층수 환산 높이를 더 나은 명시 높이로 교체하는 경우만 예외다.
    if(current.floors||current.heightSource==='floors'){
      if(!info.registered)return current
    }else if(current.height!==null)return current
    return {...current,...info,floors:current.floors??info.floors,publicHeight:true}
  },(row,rings)=>{
    const info=publicMeasurement(row)
    if(!info)return
    return {rings,...info,name:row.name,footprint:row.footprint,supplemental:true}
  })
}
