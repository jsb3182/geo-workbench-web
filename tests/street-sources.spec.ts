import {test,expect} from '@playwright/test'
import {VWorldPause} from '../src/api/vworld'
import {feature,shape,xy,type XY} from '../src/core/geo'
import {toBuildings} from '../src/features/street/streetData'
import {streetBuildings,zoneNames,roadviewUrl,streetPoint} from '../src/features/street/streetSources'

const center:XY=[127,38]
test('건물 조회에서 서비스가 중단되면 다른 레이어에 연쇄 요청하지 않는다',async()=>{
  let calls=0
  const pause=new VWorldPause('서비스 이용 한도')
  await expect(streetBuildings('',center,true,async()=>{calls++;throw pause})).rejects.toBe(pause)
  expect(calls).toBe(1)
})
function sample(props:Record<string,unknown>){
  return feature(shape({type:'Polygon',coordinates:[[[200000,600000],[200016,600000],[200016,600010],[200000,600010],[200000,600000]]]}),props)
}
test('통합건물정보의 등록 높이와 층수 추정을 구분하고 공개 필드만 쓴다',()=>{
  const props={bld_nm:'가상 학교',dong_nm:'본관',grnd_flr:'4',ugrnd_flr:'1',height:'15.65',usability:'10000',pnu:'비공개',bd_mgt_sn:'식별자'}
  const [b]=toBuildings([sample(props)],center,'LT_C_BLDGINFO')
  expect(b).toMatchObject({name:'가상 학교 본관',height:15.65,floors:4,registered:true,below:1,useCode:'10000'})
  expect(JSON.stringify(b)).not.toMatch(/비공개|식별자/)
  for(const height of [0,-2,9999,'NaN','20m',null,{},true]){
    const [item]=toBuildings([sample({...props,height})],center,'LT_C_BLDGINFO')
    expect(item.height).toBeCloseTo(12.8)
    expect(item.registered).toBe(false)
  }
  expect(toBuildings([sample({height:18.95})],center,'LT_C_BLDGINFO')[0]).toMatchObject({height:18.95,floors:null})
  expect(toBuildings([sample({buld_nm:'주택',gro_flo_co:3,height:50})],center)[0].height).toBeCloseTo(9.6)
})
test('건축면적과 연면적, 유효한 사용승인일만 건물 카드에 전달한다',()=>{
  const props={archarea:'145.63',totalarea:511.91,useapr_day:'20240229',regist_day:'2026-12-01',bldrgst_pk:'제외',pnu:'제외'}
  const [b]=toBuildings([sample(props)],center,'LT_C_BLDGINFO')
  expect(b).toMatchObject({area:145.63,totalArea:511.91,approved:'2024-02-29'})
  expect(JSON.stringify(b)).not.toContain('제외')
  for(const value of ['20250229','00000000','<script>',null]){
    const [other]=toBuildings([sample({archarea:-10,totalarea:'Infinity',useapr_day:value})],center,'LT_C_BLDGINFO')
    expect(other.area).toBeUndefined()
    expect(other.totalArea).toBeUndefined()
    expect(other.approved).toBeUndefined()
  }
})

test('통합건물 온라인 조회에서만 999개 면까지 허용하고 전체 좌표 한도를 유지한다',async()=>{
  const rows=Array(999).fill(sample({grnd_flr:3}))
  const district=await streetBuildings('',center,true,async()=>rows)
  expect(district.buildings).toHaveLength(999)
  expect(()=>toBuildings(rows,center,'LT_C_BLDGINFO')).toThrow(/한도/)
  await expect(streetBuildings('',center,false,async()=>rows)).rejects.toThrow(/한도/)
  const complex=sample({})
  if(complex.geometry.type!=='Polygon')throw Error('시험 도형 확인')
  complex.geometry.coordinates[0]=Array(8).fill(complex.geometry.coordinates[0]).flat()
  await expect(streetBuildings('',center,true,async()=>Array(999).fill(complex))).rejects.toThrow(/한도/)
})

test('통합 조회 실패·자료 없음은 한 번만 대체하고 범위 한도는 우회하지 않는다',async()=>{
  for(const fail of ['빈 응답','거부','정상']){
    const layers:string[]=[]
    const result=await streetBuildings('',center,true,async(_,layer)=>{
      layers.push(layer)
      if(layer==='LT_C_SPBD')return [sample({gro_flo_co:3})]
      if(fail==='거부')throw Error('표시 금지')
      return fail==='빈 응답'?[]:[sample({grnd_flr:5,height:17})]
    })
    expect(layers).toEqual(fail==='정상'?['LT_C_BLDGINFO']:['LT_C_BLDGINFO','LT_C_SPBD'])
    expect(result.fallback).toBe(fail!=='정상')
  }
  let calls=0
  await expect(streetBuildings('',center,true,async()=>{calls++;return Array(1000).fill(sample({}))})).rejects.toThrow(/한도/)
  expect(calls).toBe(1)
})
test('로드뷰에는 선택한 한 지점의 위도·경도만 넘기고 통학구역은 학구명과 교육청·기준일만 표시한다',()=>{
  const point=streetPoint(center,[72,-40])
  expect(xy(point,4326,5186)[0]).toBeCloseTo(200072,2)
  expect(xy(point,4326,5186)[1]).toBeCloseTo(600040,2)
  expect(roadviewUrl(point)).toBe('https://map.kakao.com/link/roadview/'+point[1].toFixed(6)+','+point[0].toFixed(6))
  expect(()=>roadviewUrl([0,0])).toThrow()
  expect(()=>streetPoint(center,[180,3])).toThrow()
  const row=sample({hakgudo_nm:'테스트 학구',edu_nm:'예시 교육청',base_dt:'20250101',pnu:'비공개'})
  expect(zoneNames([row,row])).toEqual(['테스트 학구 · 예시 교육청 · 20250101'])
  expect(zoneNames([sample({})])).toEqual([])
})
