import type {PlaceResult} from '../../api/vworld'
import type {RoadPath} from '../roads/publicGraph'
import {workbook} from '../table/tableReport'
import {compareLimit} from './placeCompare'

type Place=Pick<PlaceResult,'address'|'road'|'parcel'|'lon'|'lat'>
type Row={
  index:number,place:Place,direct:number,reason?:string,
  path?:Pick<RoadPath,'meters'|'startGap'|'endGap'>
}
export type DistanceExport={
  start:Place,startIndex:number,rows:Row[],sort:'road'|'direct',ascending:boolean,
  coordinates:boolean,unavailable?:'중단'|'계산 불가'
}

const columns=['순서','지도 번호','목적지','목적지 주소','직선거리(m)','도로 최단거리(m)','도로 결과','출발 연결 간격(m)','도착 연결 간격(m)']
export const coordinateLabel='포함 · WGS 84 (EPSG:4326) · 경도, 위도 순'
export const distanceColumns=(coordinates:boolean)=>coordinates?[...columns,'출발지 경도','출발지 위도','목적지 경도','목적지 위도']:[...columns]

function position(p:Place){
  if(!Number.isFinite(p.lon)||!Number.isFinite(p.lat)||p.lon<124||p.lon>132.5||p.lat<32||p.lat>40)
    throw Error('장소 좌표를 확인하세요.')
  return [p.lon,p.lat]
}
const address=(p:Place)=>p.road||p.parcel||''
const validDistance=(m:number)=>Number.isFinite(m)&&m>=0

export function distanceWorkbook({start,startIndex,rows,sort,ascending,coordinates,unavailable}:DistanceExport){
  const indexes=[startIndex,...rows.map(row=>row.index)]
  if(!rows.length||rows.length>=compareLimit||new Set(indexes).size!==indexes.length||
      indexes.some(i=>!Number.isInteger(i)||i<0||i>=indexes.length)||typeof coordinates!=='boolean')
    throw Error('거리 비교표의 장소와 저장 조건을 확인하세요.')
  const header=distanceColumns(coordinates)
  const widths=[9,13,30,42,18,22,46,23,23]
  if(coordinates)widths.push(21,21,21,21)
  // 화면에서 정렬을 마친 순서를 그대로 사용한다. 경로 도형과 장소 원본 객체는 직렬화하지 않는다.
  const origin=coordinates?position(start):[]
  const data=rows.map(({place,index,direct,path,reason},i)=>{
    if(!validDistance(direct)||path&&(!validDistance(path.meters)||!path.meters||
        !validDistance(path.startGap)||!validDistance(path.endGap)))throw Error('저장할 거리를 확인하세요.')
    const status=path?'연결':unavailable||reason
    if(!status)throw Error('도로 계산을 마친 뒤 저장하세요.')
    return [i+1,index+1,place.address,address(place),Number(direct.toFixed(1)),path?.meters??'',status,
      path?.startGap??'',path?.endGap??'',...origin,...(coordinates?position(place):[])]
  })
  return workbook([{
    title:'거리 비교',widths,filter:true,rows:[header,...data]
  },{
    title:'비교 기준',widths:[23,87],rows:[
      ['항목','값 또는 계산 방법'],
      ['출발지 번호',startIndex+1],['출발지',start.address],['출발지 주소',address(start)],
      ['목적지 수',rows.length],['도로 연결 수',rows.filter(row=>row.path).length],
      ['정렬 기준',sort==='road'?'도로 최단거리':'직선거리'],['정렬 순서',ascending?'오름차순':'내림차순'],
      ['좌표 저장',coordinates?coordinateLabel:'제외'],
      ['순서','화면에서 반올림 전 거리로 정렬한 순서입니다. 지도 번호는 담은 순서입니다.'],
      ['직선거리','두 지점 사이 구면 거리를 미터 단위로 소수 첫째 자리까지 저장합니다.'],
      ['도로 최단거리','도로 노드 간 거리입니다. 두 연결 간격, 회전 제한, 실시간 교통은 제외합니다.'],
      ['도로 결과','도로 거리가 비어 있으면 도로 결과 열의 사유를 확인하세요.'],
      ['자료 출처','장소 · 국토교통부 브이월드 / 도로망 · © OpenStreetMap contributors (ODbL)']
    ]
  }])
}
