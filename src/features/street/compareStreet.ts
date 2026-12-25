import type {XY} from '../../core/geo'
import {streetBuildings} from './streetSources'
import type {Building} from './streetData'
import {heightStats,type OfficialState} from './heightEvidence'
import {publicBuildings} from './nationalTiles'
import {completeBuildings} from './autoBuildings'

// 이 요청의 중심 좌표는 브이월드에만 보낸다. 공개 건물은 같은 사이트의 큰 격자를 기기 안에서 자른다.
export async function compareStreet(token:string,point:XY,integrated:boolean,points:XY[],signal:AbortSignal){
  const [primary,cache]=await Promise.allSettled([
    streetBuildings(token,point,integrated),publicBuildings(points,signal)
  ])
  signal.throwIfAborted()
  const official=primary.status==='fulfilled'?primary.value:undefined
  const rows=official?.buildings??[]
  const extras=cache.status==='fulfilled'?cache.value:undefined
  // 잘린 도형이나 한도 초과 응답을 완전한 결과로 해석하지 않는다.
  if(primary.status==='rejected'&&(!extras?.length||!(primary.reason instanceof Error)||
    !/^브이월드/.test(primary.reason.message)))throw primary.reason
  const merged=extras?completeBuildings(rows,extras):rows
  if(primary.status==='rejected'&&!merged.length)throw primary.reason
  const state:OfficialState=!extras||(extras.length&&merged===rows)?'unavailable':official?'auto':'publicOnly'
  const buildings:Building[]=merged.map(b=>b.heightSource?b:{
    ...b,heightSource:b.registered?'record':b.floors?'floors':'assumed',height:b.height??6
  })
  const report=heightStats(buildings,state,official?.uncounted)
  const title=!official?'브이월드 미수신':official.layer==='LT_C_BLDGINFO'?
    (official.viaWfs?'통합건물 WFS':'통합건물정보')+' · 등록 높이 '+rows.filter(b=>b.registered).length+'개':
    (official.fallback?'통합정보 미수신 · ':'')+'도로명주소 건물'
  return {buildings,report,title,originalCount:rows.length}
}
