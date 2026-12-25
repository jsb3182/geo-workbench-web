import {expect,test} from '@playwright/test'
import {roadQuestion,rankFacilities} from '../src/features/chat/facilityRoads'
import {outwardBounds} from '../src/features/chat/nearby'
import type {XY} from '../src/core/geo'
import type {RoadOutcome} from '../src/features/roads/publicGraph'

test('내 위치가 명시된 가까운 시설만 도로 비교로 해석한다',()=>{
  for(const q of ['내 위치에서 가장 가까운 병원은 어디야?','지금 내 근처 병원까지 도로 최단거리','내 위치 기준 가까운 병원 경로 보여줘','내가 있는 곳에서 병원 어디가 가까워요?'])
    expect(roadQuestion(q),q).toMatchObject({term:'병원',radius:1000})
  expect(roadQuestion('내 위치 기준 2km 이내 대피소 찾아줘')).toMatchObject({term:'대피소',radius:2000})
  for(const q of ['내 위치 알려줘','근처 병원','서울역 가까운 대피소','현재 화면 대피소','내 주변 동물병원','내 위치에서 응급실이 있는 병원','내 위치에서 병원 말고 대피소','내 위치에서 지진 대피소','내 위치 근처 병원 위치 공유해줘','내 근처 영업 중인 병원','내 위치 근처 안과 병원','내 위치에서 병원까지 도보 경로','내 위치 근처 대피소 안전해?','내 위치에서 병원 1 2km','내 위치에서 병원이나 대피소','내 위치에서 병원 검색 취소','내 위치 기준 4km 병원'])
    expect(roadQuestion(q),q).toBeUndefined()
})

test('검색 상자는 바깥으로 넓히고 원래 위치는 그대로 노출하지 않는다',()=>{
 const b=outwardBounds([126.988132,37.553422,127.00255,37.5791])
 expect(b).toEqual([126.98,37.55,127.01,37.58])
})

const start:XY=[127,37]
function sites(n:number){
 return Array.from({length:n},(_,i)=>({point:[127+i*.0001,37] as XY,title:'병원'+i,meters:i*10}))
}
function path(meters:number,endGap=4):RoadOutcome{
 return {meters,line:[start,[127,37.001]],startGap:3,endGap}
}
test('직선거리 열 번째 후보도 비교하고 경로 불명과 동일 최단거리를 분리한다',async()=>{
 const found=sites(12),calls:number[]=[]
 const result=await rankFacilities(found,false,async targets=>{
   calls.push(targets.length)
   return calls.length===1?targets.map(()=>path(950)):[path(300),{error:'연결 실패'},path(450,400)]
 },new AbortController().signal)
 expect(calls).toEqual([9,3])
 expect(result.routes[0].title).toBe('병원9')
 expect(result.unresolved).toHaveLength(2)
 expect(result.summary).toContain('보류')
 const tie=await rankFacilities(sites(2),false,async()=>[path(170),path(170)],new AbortController().signal)
 expect(tie.summary).toContain('동률')
 expect(tie.summary).not.toContain('단독')
})
test('9곳씩 나눠 응답한 출발점이 다르면 두 묶음을 합쳐 순위를 제시하지 않는다',async()=>{
  let batch=0
  await expect(rankFacilities(sites(10),false,async targets=>{
    const x=127+batch++*.001
    return targets.map(()=>({meters:90,startGap:5,endGap:2,line:[[x,37],[127,37.01]]}))
  },new AbortController().signal)).rejects.toThrow(/출발/)
})

test('잘린 검색·과다 후보는 임의 선별하지 않고 늦은 결과는 버린다',async()=>{
 let count=0
 const run=async()=>{count++;return [path(300)]}
 for(const [n,partial] of [[12,true],[91,false]] as const)
   await expect(rankFacilities(sites(n),partial,run,new AbortController().signal)).rejects.toThrow(/반경/)
 expect(count).toBe(0)
 const req=new AbortController()
 await expect(rankFacilities(sites(1),false,async()=>{req.abort();return run()},req.signal)).rejects.toMatchObject({name:'AbortError'})
})
