import {test,expect} from '@playwright/test'
import {calculate,wetDepth} from '../src/features/flood/floodModel'
import {depthTrace,depthLabel,floodTiming} from '../src/features/flood/floodTiming'
import {practiceDistrict} from '../src/features/flood/floodPractice'

function samples(...values:number[]){
  return values.map(v=>({depth:Float32Array.of(v),area:0,max:v}))
}

test('선택 지점의 1cm 경계, 중간 감수, 재침수와 마지막 순간을 분리한다',()=>{
  const frames=samples(0,.00999,.01,.02,.00999,0,.02)
  const line=depthTrace(frames,0)
  expect(line.wet).toEqual([[2,4],[6,6]])
  expect(line.peak).toBe(3)
  expect(line.values[2]).toBe(wetDepth)
  expect(depthLabel(line.values[1])).toBe('1 cm 미만')
  expect(depthLabel(line.values[2])).toBe('1.0 cm')
  expect(depthLabel(0)).toBe('0.0 cm')
  expect(depthTrace(samples(0,0,0),0).wet).toEqual([])
  expect(depthTrace(samples(.01,.01,.01),0).wet).toEqual([[0,2]])
})

test('시각 이동에 쓸 표본 번호와 누적 분을 구분하고 같은 최고 수심은 첫 시점을 쓴다',()=>{
  for(const [values,first,peak,duration] of [
    [[0,0,0],null,0,0],
    [[0,.00999,0],null,1,0],
    [[0,.00999,.01],2,2,0],
    [[.01,.01,.01],0,0,4],
    [[0,.01,0,.02,.02,0,.03,.03],1,6,8],
    [[.01,0,.02,0,.01],0,2,4],
  ] as const){
    const line=depthTrace(samples(...values),0)
    expect({first:line.first,peak:line.peak,duration:line.duration}).toEqual({first,peak,duration})
  }
  const last=depthTrace(samples(...Array(90).fill(0),.01),0)
  expect(last.first).toBe(90)
  expect(last.duration).toBe(0)
})

test('잘못된 격자와 비정상 수심을 그래프 좌표에 사용하지 않는다',()=>{
  for(const i of [-1,1,0.5,NaN])expect(()=>depthTrace(samples(0,1),i)).toThrow()
  for(const values of [[],[0],Array(92).fill(0),[0,NaN],[Infinity,0],[0,-.1]]){
    expect(()=>depthTrace(samples(...values),0)).toThrow()
  }
})

test('두 조건의 모든 열린 칸에서 그래프 구간 합과 횟수가 시간 지도에 일치한다',()=>{
  const {field}=practiceDistrict()
  const data=calculate(field,{rain:200,duration:30,loss:0},{rain:80,duration:120,loss:20})
  for(const frames of [data.frames,data.comparison!]){
    const timing=floodTiming(frames)
    let checked=0
    for(let k=0;k<field.blocked.length;k++){
      if(field.blocked[k])continue
      const {wet,values,peak,first,duration}=depthTrace(frames,k)
      if(values.length!==91||values[peak]!==Math.max(...values)||peak!==values.indexOf(values[peak])||
        (first===null?-1:first*2)!==timing.first[k]||duration!==timing.duration[k]||
        (wet.length?wet[0][0]*2:-1)!==timing.first[k]||wet.length!==timing.events[k]||
        wet.reduce((n,[start,end])=>n+(end-start)*2,0)!==timing.duration[k]||
        Number(values[90]>=wetDepth)!==timing.endWet[k])throw Error('시간 지도 불일치 '+k)
      checked++
    }
    expect(checked).toBe(5260)
  }
})
