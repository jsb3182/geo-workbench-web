import type {Feature} from 'geojson'
import type {SqlJsStatic} from 'sql.js'
import {xy,type XY} from '../../core/geo'
import {geoPackage} from '../snap/gpkgExport'
import type {Study} from './calculate'
import type {Location,Settings} from './siteSource'
import {waterChange,roadRisk,firstContact,reasonText,changeNames} from './water'

const cm=(h:number|null)=>h===null?null:h*100
export function rainTables(r:Study,frame:number){
  const a=r.a.water,b=r.b.water
  const timeline:(string|number)[][]=[['경과 분','A 침수 ㎡','B 침수 ㎡','A 겹침 m','B 겹침 m','A 보류 m','B 보류 m',
    'A 최대 cm','B 최대 cm',...changeNames.map(n=>n+' ㎡')]]
  const roads:(string|number)[][]=[['안','경로','겹침 m','기준 미만 m','보류 m','최초 겹침','보류 사유별 길이']]
  if(a&&b){
    for(const [i,f] of a.frames.entries()){
      const g=b.frames[i],x=r.a.road?.[i],y=r.b.road?.[i]
      const wet=(v:typeof x)=>v&&v.wet+v.dry?v.wet:'판단 불가'
      timeline.push([i*2,f.area,g.area,wet(x),wet(y),x?.unknown??'판단 불가',y?.unknown??'판단 불가',
        f.max*100,g.max*100,...waterChange(f.depth,g.depth,a.blocked,b.blocked).areas])
    }
    for(const [name,series] of [['A',r.a.road],['B',r.b.road]] as const)if(series){
      for(const [i,v] of series[frame].perRoad.entries()){
        const known=v.wet+v.dry>0
        roads.push([name,i+1,known?v.wet:'보류',known?v.dry:'보류',v.unknown,
          firstContact(series.map(t=>t.perRoad[i])),reasonText(v)])
      }
    }
  }
  return {timeline,roads}
}

// 원자료 격자는 저장하지 않는다. 선택 시각의 비교 결과만 5186 좌표로 기록한다.
export function rainLayers(sql:SqlJsStatic,site:Location,s:Settings,r:Study,t:number){
  const files:Record<string,Uint8Array>={}
  const a=r.a.water,b=r.b.water
  if(!a||!b)return files
  const [ox,oy]=xy(site.at,4326,5186),{n,d}=site.grid
  const project=([x,y]:XY):XY=>[ox+x,oy-y]
  const stamp=site.built+'T00:00:00.000Z'
  const left=a.frames[t].depth,right=b.frames[t].depth
  const diff=waterChange(left,right,a.blocked,b.blocked)
  const common={minute:t*2,threshold_cm:1,source:site.source,built:site.built,rain_mmh:s.rain,loss_mmh:s.loss}
  const features:Feature[]=Array.from(diff.values,(code,i)=>{
    const x=ox+(i%n-n/2)*d,y=oy-(Math.floor(i/n)-n/2)*d
    const a_cm=a.blocked[i]?null:cm(left[i]),b_cm=b.blocked[i]?null:cm(right[i])
    const state=['지표','건물','표고 결측']
    return {type:'Feature',geometry:{type:'Polygon',coordinates:[[[x,y],[x,y-d],[x+d,y-d],[x+d,y],[x,y]]]},
      properties:{...common,cell_no:i+1,change_id:code,change_name:changeNames[code],a_cm,b_cm,
        delta_cm:a_cm===null||b_cm===null?null:b_cm-a_cm,a_state:state[a.blocked[i]],b_state:state[b.blocked[i]]}}
  })
  files['rain.gpkg']=geoPackage(sql,features,5186,stamp,5186)
  if(s.roads.length){
    const p=roadRisk(r.a.g,s.roads,left).sections,q=roadRisk(r.b.g,s.roads,right).sections
    if(p.length!==q.length||p.length>12000)throw Error('경로를 나눠 저장하세요.')
    const lines=p.map((u,i):Feature=>{
      const v=q[i]
      if(u.road!==v.road||u.dist!==v.dist)throw Error('비교 경로가 일치하지 않습니다.')
      return {type:'Feature',geometry:{type:'LineString',coordinates:[project(u.a),project(u.b)]},
        properties:{...common,route_no:u.road+1,dist_m:u.dist,a_state:u.state,b_state:v.state,
          a_reason:u.reason,b_reason:v.reason,a_cm:cm(u.depth),b_cm:cm(v.depth)}}
    })
    files['routes.gpkg']=geoPackage(sql,lines,5186,stamp,5186)
  }
  return files
}
