import {spacing,wetDepth,type DepthFrame} from './floodModel'

// 구간의 끝은 첫 미침수 표본 또는 마지막 기록이다. 마지막에만 잠기면 길이가 0인 점으로 남긴다.
export function depthTrace(frames:DepthFrame[],cell:number){
  if(frames.length<2||frames.length>91||!Number.isInteger(cell)||cell<0)throw Error('시점과 선택 격자를 확인하세요.')
  const values=frames.map(f=>f.depth[cell])
  const wet:[number,number][]=[]
  let peak=0
  for(const [i,v] of values.entries()){
    if(!Number.isFinite(v)||v<0)throw Error('선택 격자의 수심 기록을 확인하세요.')
    if(v>values[peak])peak=i
    if(v<wetDepth)continue
    if(!i||values[i-1]<wetDepth)wet.push([i,i])
    wet[wet.length-1][1]=Math.min(i+1,values.length-1)
  }
  const first=wet.length?wet[0][0]:null
  const duration=wet.reduce((minutes,[start,end])=>minutes+(end-start)*2,0)
  return {values,wet,peak,first,duration}
}

// 소수 한 자리 표시에서 미침수 지점이 1cm처럼 표시되는 것을 막는다.
export function depthLabel(metres:number){
  const cm=(metres*100).toFixed(1)
  return metres<wetDepth&&cm==='1.0'?'1 cm 미만':cm+' cm'
}

export const timingLabels={first:'첫 침수 시각',duration:'누적 침수 시간'} as const
export type TimingMode=keyof typeof timingLabels
export const intervals=['10분 미만','10~29분','30~59분','60~119분','120분 이상']

// 수심은 2분 간격으로 기록한다. 마지막 표본 뒤의 상태는 알 수 없으므로 시간을 더하지 않는다.
export function floodTiming(frames:DepthFrame[]){
  if(!frames.length||frames.length>91)throw Error('침수 기록 범위를 확인하세요.')
  const n=frames[0].depth.length
  const first=new Int16Array(n).fill(-1),duration=new Uint16Array(n)
  const events=new Uint8Array(n),endWet=new Uint8Array(n)
  for(let i=0;i<frames.length;i++){
    const depths=frames[i].depth
    if(depths.length!==n)throw Error('침수 기록의 격자 크기가 다릅니다.')
    for(let k=0;k<n;k++){
      const wet=depths[k]>=wetDepth
      if(wet){
        if(first[k]===-1)first[k]=i*2
        if(!endWet[k])events[k]++
        if(i<frames.length-1)duration[k]+=2
      }
      endWet[k]=wet?1:0
    }
  }
  return {minutes:(frames.length-1)*2,first,duration,events,endWet}
}
export type Timing=ReturnType<typeof floodTiming>

export function timingBands(t:Timing,mode:TimingMode){
  const cells=new Int8Array(t.first.length).fill(-1)
  const areas=intervals.map(()=>0),endAreas=intervals.map(()=>0)
  for(let i=0;i<cells.length;i++){
    if(t.first[i]===-1)continue
    const v=t[mode][i]
    const bin=v<10?0:v<30?1:v<60?2:v<120?3:4
    cells[i]=bin
    areas[bin]+=spacing**2
    if(t.endWet[i])endAreas[bin]+=spacing**2
  }
  return {cells,areas,endAreas}
}
