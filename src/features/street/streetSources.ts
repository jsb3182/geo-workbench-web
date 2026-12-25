import type {Feature} from 'geojson'
import {xy,type XY} from '../../core/geo'
import {streetBox,toBuildings} from './streetData'
import {IncompleteData,VWorldPause,buildingWfs,dataLookup} from '../../api/vworld'

function fallback<T>(value:T){
  return (error:unknown)=>{
    if(error instanceof VWorldPause||error instanceof IncompleteData)throw error
    return value
  }
}

// 한 화면에는 한 자료의 경계만 쓴다. 두 레이어를 겹쳐 그리거나 다른 건물의 높이를 붙이지 않는다.
export async function streetBuildings(token:string,center:XY,integrated:boolean,lookup=dataLookup){
  const filter={geomFilter:streetBox(center)}
  let layer:'LT_C_SPBD'|'LT_C_BLDGINFO'=integrated?'LT_C_BLDGINFO':'LT_C_SPBD'
  const wfs=integrated&&token?await buildingWfs(token,filter.geomFilter).catch(fallback(null)):null
  const limit='건물 수가 조회 한도에 도달했습니다. 위치를 조금 옮겨 주세요.'
  if(wfs?.limited)throw Error(limit)
  let rows=wfs?.features??[]
  const viaWfs=rows.length>0
  let uncounted=false
  const preview=()=>lookup(token,layer,filter,1000,undefined,()=>{uncounted=true})
  if(integrated&&!viaWfs)rows=await preview().catch(fallback([]))
  if(!rows.length){
    layer='LT_C_SPBD'
    rows=await preview()
  }
  if(rows.length>=1000)throw Error(limit)
  return {buildings:rows.length?toBuildings(rows,center,layer,'online'):[],layer,viaWfs,uncounted,fallback:integrated&&layer==='LT_C_SPBD'}
}

export function streetPoint(center:XY,[x,z]:XY){
  if(!(Math.abs(x)<=160&&Math.abs(z)<=160))throw Error('거리 범위를 확인하세요.')
  const [e,n]=xy(center,4326,5186)
  return xy([e+x,n-z],5186,4326)
}

export function roadviewUrl([lon,lat]:XY){
  if(!(lon>=124&&lon<=132.5&&lat>=32&&lat<=40))throw Error('국내 지점만 선택하세요.')
  return 'https://map.kakao.com/link/roadview/'+lat.toFixed(6)+','+lon.toFixed(6)
}

export function zoneNames(features:Feature[]){
  const names=new Set<string>()
  for(const {properties:p} of features){
    if(typeof p?.hakgudo_nm!=='string'||!p.hakgudo_nm.trim())continue
    const text=[p.hakgudo_nm,p.edu_nm,p.base_dt].map(s=>typeof s==='string'?s.trim().slice(0,90):'')
    names.add(text.filter(Boolean).join(' · '))
  }
  return [...names]
}
