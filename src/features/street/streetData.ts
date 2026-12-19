import type {Feature,Polygon} from 'geojson'
import {xy,type XY} from '../../core/geo'

export type Building={
  rings:XY[][],floors:number|null,height:number|null,name:string,road?:string,registered?:boolean,
  below?:number,useCode?:string,area?:number,totalArea?:number,approved?:string,
  footprint?:'osm'|'eastAsia'|'overture'|'integrated'|'address',official?:'integrated'|'address',
  supplemental?:boolean,publicHeight?:boolean,
  heightSource?:'record'|'floors'|'satellite'|'assumed'
}
export type Path={x:number,z:number,dx:number,dz:number}

export function streetBox(center:XY){
  const [lon,lat]=center
  if(!(lon>=124&&lon<=132.5&&lat>=32&&lat<=40))throw Error('국내 지도에서 시점을 고르세요.')
  const [e,n]=xy(center,4326,5186)
  const corners=[[-160,-160],[160,-160],[160,160],[-160,160]].map(([x,y])=>xy([e+x,n+y],5186,4326))
  const xs=corners.map(p=>p[0]),ys=corners.map(p=>p[1])
  return 'BOX('+[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)].map(v=>v.toFixed(7)).join(',')+')'
}

function floorArea(value:unknown){
  if(typeof value!=='number'&&(typeof value!=='string'||!/^\d{1,9}(?:\.\d{1,10})?$/.test(value.trim())))return
  const n=Number(value)
  return n>0&&n<=1e8?n:undefined
}

function approvalDate(raw:string){
  if(!/^[12]\d{7}$/.test(raw))return
  const date=raw.slice(0,4)+'-'+raw.slice(4,6)+'-'+raw.slice(6)
  const day=new Date(date+'T00:00:00Z')
  return Number.isFinite(day.getTime())&&day.toISOString().startsWith(date)?date:undefined
}

function buildingInfo(p:Feature['properties'],integrated:boolean){
  const text=(v:unknown)=>typeof v==='string'||typeof v==='number'?String(v).trim().slice(0,64):''
  const raw=text(integrated?p?.grnd_flr:p?.gro_flo_co)
  const floors=/^\d{1,3}$/.test(raw)&&+raw>0&&+raw<=200?+raw:null
  const names=integrated?[text(p?.bld_nm),text(p?.dong_nm)]:[text(p?.buld_nm)]
  const name=[...new Set(names.filter(Boolean))].join(' ').slice(0,80)
  const road=integrated?'':text(p?.rd_nm)
  const h=integrated?text(p?.height):''
  const registered=/^\d{1,4}(?:\.\d+)?$/.test(h)&&+h>=.5&&+h<=1000
  const height=registered?+h:floors?floors*3.2:null
  const basement=text(integrated?p?.ugrnd_flr:p?.und_flo_co)
  const below=/^\d{1,2}$/.test(basement)&&+basement>0?+basement:undefined
  const use=integrated?text(p?.usability):''
  const useCode=/^\d{5}$/.test(use)?use:undefined
  const base={name,road,floors,height,registered,below,useCode}
  if(!integrated)return base
  return {...base,area:floorArea(p?.archarea),totalArea:floorArea(p?.totalarea),approved:approvalDate(text(p?.useapr_day))}
}

export function toBuildings(features:Feature[],center:XY,layer:'LT_C_SPBD'|'LT_C_BLDGINFO'='LT_C_SPBD',source:'standard'|'online'='standard'){
  streetBox(center)
  // 밀집 지역의 온라인 통합건물만 별도 처리한다. 캐시·침수의 기존 한도와 전체 좌표 예산은 유지한다.
  const maxFaces=source==='online'&&layer==='LT_C_BLDGINFO'?999:650
  const [east,north]=xy(center,4326,5186),result:Building[]=[]
  let n=0
  const invalid=()=>Error('도형의 범위 또는 복잡도가 거리 보기 한도를 초과했습니다. 다른 지점을 선택하세요.')
  for(const f of features){
    const geom=f.geometry,p=f.properties
    const info=buildingInfo(p,layer==='LT_C_BLDGINFO')
    const polygons:Polygon['coordinates'][]=geom.type==='MultiPolygon'?geom.coordinates:geom.type==='Polygon'?[geom.coordinates]:[]
    for(const polygon of polygons){
      if(!polygon.length||polygon.length>40||result.length>=maxFaces)throw invalid()
      const rings=polygon.map(ring=>{
        if(ring.length<4||ring.length>1200||(n+=ring.length)>30000)throw invalid()
        const last=ring[ring.length-1]
        if(last[0]!==ring[0][0]||last[1]!==ring[0][1])throw invalid()
        return ring.slice(0,-1).map(point=>{
          if(!Number.isFinite(point[0])||!Number.isFinite(point[1]))throw invalid()
          const [x,y]=xy(point,4326,5186)
          if(!(Math.abs(x-east)<1100&&Math.abs(y-north)<1100))throw invalid()
          return [x-east,north-y] as XY
        })
      })
      result.push({rings,...info})
    }
  }
  if(!result.length)throw Error('주변에 표시할 건물이 없습니다. 시점을 옮겨 주세요.')
  return result
}

// 실측 보행로가 없을 때는 외곽 사각형에서 1.2m 이상 떨어진 빈 구간만 시연용으로 쓴다.
export function walkingPaths(rows:Building[]):Path[]{
  const boxes=rows.map(({rings:[outer]})=>{
    const xs=outer.map(p=>p[0]),zs=outer.map(p=>p[1])
    return [Math.min(...xs)-1.2,Math.max(...xs)+1.2,Math.min(...zs)-1.2,Math.max(...zs)+1.2]
  })
  const paths:Path[]=[]
  for(let z=-108;z<=108;z+=9){
    let start=-112
    for(const [l,r] of boxes.filter(b=>b[2]<=z&&b[3]>=z).sort((a,b)=>a[0]-b[0]).concat([[112,112]])){
      const end=Math.min(112,l)
      if(end-start>=14)paths.push({x:start,z,dx:end-start,dz:0})
      start=Math.max(start,r)
    }
  }
  return paths.sort((a,b)=>Math.hypot(a.x+a.dx/2,a.z)-Math.hypot(b.x+b.dx/2,b.z)).slice(0,26)
}

export function poseAt(p:Path,meters:number){
  const progress=meters/Math.hypot(p.dx,p.dz)%2
  const fraction=1-Math.abs(1-progress)
  return {x:p.x+p.dx*fraction,z:p.z+p.dz*fraction,angle:Math.atan2(p.dx,p.dz)+(progress>=1?Math.PI:0)}
}
