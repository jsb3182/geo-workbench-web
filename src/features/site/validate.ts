import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js'
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js'
import IsValidOp from 'jsts/org/locationtech/jts/operation/valid/IsValidOp.js'
import type {XY} from '../../core/geo'
import type {Settings} from './siteSource'
import type {Grid} from './sight'
import {parts} from './lots'

function check(ok:unknown):asserts ok{
  if(!ok)throw Error('조건의 범위·개수·도형을 확인하세요.')
}
function points(line:XY[],limit:number){
  check(Array.isArray(line)&&line.length<=limit&&line.every(p=>Array.isArray(p)&&p.length===2&&
    p.every(n=>Number.isFinite(n)&&Math.abs(n)<=1000000)))
}
export function validLot(g:Grid,polygons:XY[][][]){
  check(Array.isArray(polygons)&&polygons.length>0&&polygons.length<=100)
  let count=0
  for(const poly of polygons){
    check(Array.isArray(poly)&&poly.length>0&&poly.length<=100)
    for(const ring of poly){
      points(ring,3000)
      count+=ring.length
      check(count<=3000&&ring.length>=4&&ring[0].every((n,i)=>n===ring.at(-1)![i]))
    }
  }
  const shape=new GeoJSONReader(new GeometryFactory()).read({type:'MultiPolygon',coordinates:polygons})
  check(IsValidOp.isValid(shape))
  const a=parts(g,polygons)
  if(a.total-a.outside<.001)throw Error('선택한 필지가 분석 범위와 겹치지 않습니다.')
}
export function validate(g:Grid,s:Settings){
  check(Object.keys(s).every(k=>['from','to','eye','target','radius','date','minute','interval','rain','duration','loss','plan','roads','lots'].includes(k)))
  check([s.from,s.to,s.minute].every(Number.isInteger)&&s.minute>=0&&s.minute<1440&&
    [s.from,s.to].every(i=>i>=0&&i<g.z.length)&&[s.eye,s.target].every(n=>Number.isFinite(n)&&n>=0&&n<=300)&&
    Number.isFinite(s.radius)&&s.radius>0&&s.radius<=2000&&[10,30].includes(s.interval)&&
    typeof s.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s.date))
  check(Number.isFinite(s.rain)&&s.rain>=0&&s.rain<=200&&Number.isFinite(s.loss)&&s.loss>=0&&s.loss<=100&&
    [30,60,120].includes(s.duration)&&Array.isArray(s.plan)&&s.plan.length===2)
  for(const p of s.plan){
    check(Object.keys(p).length===3&&Number.isFinite(p.height)&&p.height>=1&&p.height<=300&&Number.isFinite(p.paved)&&p.paved>=0&&p.paved<=100)
    points(p.line,32)
    check(!p.line.length||g.d===4&&p.line.length>=3)
  }
  check(Array.isArray(s.lots)&&s.lots.length<=12&&Array.isArray(s.roads)&&s.roads.length<=12)
  let vertices=0
  for(const [i,l] of s.lots.entries()){
    check(Object.keys(l).length===2&&l.id==='필지 '+(i+1))
    validLot(g,l.polygons)
    vertices+=l.polygons.flat().reduce((n,r)=>n+r.length,0)
    check(vertices<=6000)
  }
  let count=0
  for(const road of s.roads){
    points(road.line,1000)
    count+=road.line.length
    check(Object.keys(road).length===2&&g.d===4&&typeof road.ground==='boolean'&&road.line.length>=2&&count<=1000&&
      road.line.some(([x,y])=>x!==road.line[0][0]||y!==road.line[0][1]))
  }
}
