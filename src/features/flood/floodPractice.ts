import {basin,half,side,spacing,type District} from './floodModel'
import type {Building} from '../street/streetData'

// 합성 분지와 가로망이다. 실제 장소나 기관의 건물 자료를 쓰지 않는다.
export function practiceDistrict():District{
  const heights=Float64Array.from({length:(side+1)**2},(_,i)=>{
    const x=(i%(side+1))*spacing-half,z=Math.floor(i/(side+1))*spacing-half
    return 24+.00029*(x*x+.6*z*z)+.65*Math.sin(x/25)*Math.cos(z/28)
  })
  const buildings:Building[]=[]
  for(let i=-3;i<=3;i++)for(let j=-3;j<=3;j++){
    if(!i||(!j&&Math.abs(i)<3))continue
    const x=i*42,z=j*42,floors=2+(i*i+j*j)%6
    buildings.push({name:'합성 건물',floors,height:floors*3.2,
      rings:[[[x-12,z-10],[x+12,z-10],[x+12,z+10],[x-12,z+10]]]})
  }
  return {heights,buildings,field:basin(heights,buildings),level:0,source:'practice'}
}
