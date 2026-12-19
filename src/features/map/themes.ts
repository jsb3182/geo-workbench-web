import type {Map as MapView} from 'maplibre-gl'
import {validKey} from '../../api/vworld'
import {xy} from '../../core/geo'

// 자료 추출용 코드와 화면용 WMS 이름은 서비스에 따라 다르다.
const areas=[
  {data:'LP_PA_CBND_BUBUN',name:'연속지적도',wms:'lp_pa_cbnd_bonbun,lp_pa_cbnd_bubun',min:16},
  {data:'LT_C_SPBD',name:'건물',wms:'lt_c_spbd',min:16},
  {data:'LT_C_UQ111',name:'도시지역',wms:'lt_c_uq111',min:10},
  {data:'LT_C_UQ112',name:'관리지역',wms:'lt_c_uq112',min:10},
  {data:'LT_C_UQ113',name:'농림지역',wms:'lt_c_uq113',min:10},
  {data:'LT_C_UQ114',name:'자연환경보전지역',wms:'lt_c_uq114',min:10},
  {data:'LT_C_UPISUQ161',name:'지구단위계획',wms:'lt_c_upisuq161',min:10},
  {data:'LT_C_UD801',name:'개발제한구역',wms:'lt_c_ud801',min:10},
] as const
const boundaries=[
  {data:'LT_C_ADSIDO_INFO',name:'시도',wms:'lt_c_adsido',min:6},
  {data:'LT_C_ADSIGG_INFO',name:'시군구',wms:'lt_c_adsigg',min:8},
  {data:'LT_C_ADEMD_INFO',name:'읍면동',wms:'lt_c_ademd',min:10}
] as const
// 메뉴 순서와 적층 순서를 구분한다. 용도지역 위에 건물·지적도, 마지막에 가는 행정경계를 그린다.
export const themes=[...areas,...boundaries] as const
export const themeStack=[...boundaries,...areas].reverse()
export type Theme=typeof themes[number]
export const layers:Record<string,string>=Object.fromEntries(themes.map(t=>[t.data,t.name]))

// 회전한 평면에서도 북서·북동·남서 세 모서리가 배경지도와 일치하게 맞춘다.
export function themeFrame(view:MapView){
  const b=view.getBounds()
  const nw=view.project(b.getNorthWest()),ne=view.project(b.getNorthEast()),sw=view.project(b.getSouthWest())
  const scale=Math.min(1,1920/Math.max(nw.dist(ne),nw.dist(sw)))
  const width=Math.round(nw.dist(ne)*scale),height=Math.round(nw.dist(sw)*scale)
  if(!width||!height||view.getPitch()!==0)return
  const bbox=[...xy(b.getSouthWest().toArray(),4326,3857),...xy(b.getNorthEast().toArray(),4326,3857)]
  if(!bbox.every(Number.isFinite)||bbox[0]>=bbox[2]||bbox[1]>=bbox[3])return
  const matrix=[(ne.x-nw.x)/width,(ne.y-nw.y)/width,(sw.x-nw.x)/height,(sw.y-nw.y)/height,nw.x,nw.y]
  return {width,height,scale,bbox:bbox.join(','),transform:'matrix('+matrix.join(',')+')'}
}

export function themeImage(key:string,theme:Theme,frame:NonNullable<ReturnType<typeof themeFrame>>){
  if(!validKey(key))return
  const {width,height,bbox}=frame
  const layers=theme.wms
  return 'https://api.vworld.kr/req/wms?'+new URLSearchParams({
    service:'WMS',version:'1.3.0',domain:location.hostname,key,request:'GetMap',layers,styles:layers,
    crs:'EPSG:3857',bbox,width:String(width),height:String(height),format:'image/png',transparent:'true'
  })
}
