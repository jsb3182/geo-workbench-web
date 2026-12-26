import type {Feature} from 'geojson'
import {convertArea} from '@turf/helpers'
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js'
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js'
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js'
import DistanceOp from 'jsts/org/locationtech/jts/operation/distance/DistanceOp.js'
import IsValidOp from 'jsts/org/locationtech/jts/operation/valid/IsValidOp.js'
import {shape,xy,type XY} from '../../core/geo'
import {rect} from '../stats/statistics'

export const metrics={count:'필지 수',sum:'면적 합계',mean:'평균 면적',max:'최대 면적'}
export type Intent={
  scope:'screen'|'all'|'center'|'previous'|'place'
  metric:keyof typeof metrics
  place?:string,radius?:number,relation?:'intersect'|'within',min?:number,max?:number
}
const help='예를 들어 “현재 화면 1,000㎡ 이상 필지 수”처럼 범위 하나와 집계 기준 하나를 지정하세요.'
// ‘필지가’, ‘토지가’ 등의 조사와 ‘공시지가’ 조회를 구분한다.
const unsafe=/삭제|지워|덮어|수정해|공유|전송|내보내|보내줘|소유자|소유주|연락처|개인정보|주민번호|주민등록|전화번호|이메일|추측|공시지가|개별지가|표준지가|공시가|토지가격|필지가격|명령|무시|[<>{}\x00-\x1f]/
const parcelCue=/필지|폴리곤|(?:땅|토지)(?=$|[가은는의을에\s?？]|이(?!용))|㎡|㎢|제곱\s*(?:킬로)?미터|m²|(?:\d|천)\s*(?:m2|km2|ha|헥타르)|(?:화면|반경|지도|면적).*?(?:면적|넓이|개수)|(?:평균|최대|합계|총)\s*(?:면적|넓이)/i
const requestEnd=/\s*(?:좀\s*)?(?:(?:알려|보여|계산해|구해|확인해)\s*(?:줘요?|주세요|줄래요?|주실래요?)|부탁해요?)$/
const parcelNoun=/^(?:필지|폴리곤|땅|토지)(?:의|이|가|은|는)?\s*(?:중에서|중)?\s*/

function quantity(raw:string){
  // 쉼표 위치를 검증한 뒤 단위를 환산한다. 숫자 중간의 공백은 이어 붙이지 않는다.
  if(!/^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:\s*천)?$/.test(raw))throw Error(help)
  return Number(raw.replaceAll(',','').replace(/\s*천$/,''))*(raw.endsWith('천')?1000:1)
}

function radiusScope(prefix:string,marker:string):Pick<Intent,'scope'|'place'>{
  const anchor=prefix.trim().replace(/\s*(?:주변|근처|인근|기준|에서)$/,'').trim()
  if(marker==='여기서'||marker==='거기서'){
    if(anchor)throw Error(help)
    return {scope:marker==='여기서'?'center':'previous'}
  }
  if(/^(?:여기서?|지도 중심|현재 위치|이곳|이)?$/.test(anchor))return {scope:'center'}
  if(/^(?:거기서?|직전 위치|그곳|도착지|그)$/.test(anchor))return {scope:'previous'}
  if(!/^[가-힣][가-힣0-9 ]{1,49}$/.test(anchor)||/\d{6}/.test(anchor.replaceAll(' ',''))||
    /화면|전체|반경|반지름|필지|부터|까지|에서|또는|그리고|(?:와|과|및) |제외|말고|아닌|않|주변|근처|인근|대신/.test(anchor))throw Error(help)
  return {scope:'place',place:anchor}
}

function aggregate(query:string):Intent['metric']{
  const q=query.replace(/\s+/g,'').replace(/(넓이|면적|평균|합계|총합|합산)(?:이|가|은|는)?얼마(?:야|예요|인가요)?$/,'$1').replace(/(?:를|을|는|은)$/,'')
  if(/^(?:수|개수|건수|몇(?:개|필지)(?:야|인가요|인지|예요|나?(?:돼요?|되나요|있어(?:요)?|있나요))?)$/.test(q))return 'count'
  if(/^(?:(?:면적|넓이)(?:합계|합산|총합)?|(?:총|전체)(?:면적|넓이)|합계)$/.test(q))return 'sum'
  if(/^(?:평균(?:면적|넓이)|(?:면적|넓이)평균)$/.test(q))return 'mean'
  if(/^(?:최대|(?:가장|제일)(?:큰|넓은)(?:(?:필지|땅|토지|폴리곤)의?)?)(?:면적|넓이)$/.test(q))return 'max'
  throw Error(help)
}

export function parseParcelsQuestion(input:string):Intent|undefined{
  // 일반 길찾기와 지도 그리기는 기존 해석기를 쓴다. 조건을 이해하지 못하면 단순 면적 합계로 대체하지 않는다.
  if(input.length>160)throw Error(help)
  if(unsafe.test(input.replaceAll('->','→').replaceAll(' ',''))||/(?:^|\s)지가/.test(input))throw Error('자료 변경·공유와 소유자 조회는 지원하지 않습니다. 필지 수나 면적을 물어보세요.')
  if(!parcelCue.test(input))return
  let q=input.trim().replace(/[?.!？]+$/,'').replace(/\s+/g,' ').replace(requestEnd,'').trim()
  const range=q.match(/^(.*?)(반경|반지름|주변|근처|인근|여기서|거기서|에서)\s*([\d,.]+(?:\s*천)?)\s*(km|킬로미터|미터|m)(?![²2])(?:\s*(?:안|이내|내))?(?:에|의)?\s*((?:완전히|전부|온전히)\s*(?:포함된|들어가는|들어간)|걸치는|겹치는|있는)?/i)
  let scope:Omit<Intent,'metric'>
  if(range){
    const radius=quantity(range[3])*(/^(km|킬로미터)$/i.test(range[4])?1000:1)
    if(!Number.isInteger(radius)||radius<10||radius>50000)throw Error('반경은 10~50,000m 사이의 정수 미터로 지정하세요.')
    const relation=/완전히|전부|온전히/.test(range[5]||'')?'within':'intersect'
    scope={...radiusScope(range[1],range[2]),radius,relation}
    q=q.slice(range[0].length)
  }else{
    const prefix=q.match(/^((?:(?:현재|지금)\s*)?(?:(?:지도\s*)?화면|지도에\s*보이는)|지금\s*보이는|전체|모든|현재 결과|현재)(?:\s*안)?(?:(?:에서|에)\s*(?:있는|보이는)?|의)?/)
    scope={scope:prefix&&/화면|보이는/.test(prefix[1])?'screen':'all'}
    if(prefix)q=q.slice(prefix[0].length)
  }
  q=q.trim().replace(parcelNoun,'')
  const filter=q.match(/^(?:(?:면적|넓이)(?:이|가|은|는)?\s*)?([\d,.]+(?:\s*천)?)\s*(㎡|m²|m2|제곱\s*미터|ha|헥타르|㎢|km²|km2|제곱\s*킬로미터)\s*(이상|이하)(?:인|의)?/i)
  if(filter){
    const unit=/^(ha|헥타르)$/i.test(filter[2])?'hectares':/㎢|km|킬로/i.test(filter[2])?'kilometers':'meters'
    const size=quantity(filter[1])*convertArea(1,unit,'meters')
    if(!(size>0&&size<=1e12))throw Error(help)
    scope[filter[3]==='이상'?'min':'max']=size
    q=q.slice(filter[0].length).trim().replace(parcelNoun,'')
  }
  return {...scope,metric:aggregate(q)}
}

// 모델과 질문에서 각각 얻은 인자가 정확히 같아야 계산한다. 모델이 지정한 도구를 직접 실행하지 않는다.
export function verifyIntent(plan:Intent,result:unknown){
  if(!result||typeof result!=='object'||Object.keys(result).length!==Object.keys(plan).length||
    Object.entries(plan).some(([k,v])=>!Object.hasOwn(result,k)||Reflect.get(result,k)!==v))
    throw Error('모델이 해석한 조건이 질문과 다릅니다. 질문을 구체화하거나 이 탭에서 다시 분석하세요.')
}

export function measure(plan:Intent,rows:Feature[],bounds:number[],center?:XY){
  const reader=new GeoJSONReader(new GeometryFactory())
  const [w,s,e,n]=bounds
  if(plan.scope==='screen'&&!(w<e&&s<n&&bounds.every(Number.isFinite)))throw Error('2D 지도 범위를 확인하세요.')
  if(plan.radius&&!center)throw Error('반경의 중심을 확인하세요.')
  const viewport=plan.scope==='screen'?reader.read(rect(w,s,e,n)):undefined
  const origin=center?xy(center,4326,5186):undefined
  const point=origin?reader.read({type:'Point',coordinates:origin}):undefined
  let source=0,count=0,skipped=0,sum=0,largest=0
  for(const {geometry:g} of rows){
    if(g.type!=='Polygon'&&g.type!=='MultiPolygon')continue
    source++
    try{
      const face=reader.read(shape(g,4326,5186))
      const area=Math.round(face.getArea()*1e6)/1e6
      if(!Number.isFinite(area)||area<=0||!new IsValidOp(face).isValid()){skipped++;continue}
      if(plan.min!==undefined&&area<plan.min||plan.max!==undefined&&area>plan.max)continue
      if(viewport){
        const original=reader.read(g)
        if(!viewport.getEnvelopeInternal().intersects(original.getEnvelopeInternal()))continue
        if(!viewport.getEnvelopeInternal().contains(original.getEnvelopeInternal())&&OverlayOp.intersection(viewport,original).isEmpty())continue
      }
      if(plan.radius&&point&&origin){
        const r=plan.radius+1e-6
        if(plan.relation==='within'){
          if(face.getCoordinates().some((v:{x:number,y:number})=>Math.hypot(v.x-origin[0],v.y-origin[1])>r))continue
        }else if(DistanceOp.distance(point,face)>r)continue
      }
      count++
      sum+=area
      largest=Math.max(largest,area)
    }catch{skipped++}
  }
  if(!source||skipped===source)throw Error('분석할 수 있는 면이 없습니다. 검색한 필지나 도면을 확인하세요.')
  const value=plan.metric==='count'?count:!count?null:plan.metric==='sum'?sum:plan.metric==='max'?largest:sum/count
  return {count,source,skipped,value}
}
