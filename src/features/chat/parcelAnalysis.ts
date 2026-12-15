import type {Feature} from 'geojson'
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
const unsafe=/삭제|지워|덮어|수정해|공유|전송|내보내|보내줘|소유자|연락처|개인정보|추측|지가|공시가|명령|무시|[<>{}\r\n]/
export function parseParcelsQuestion(input:string):Intent|undefined{
  // 일반 길찾기와 지도 그리기는 기존 해석기를 쓴다. 조건을 이해하지 못하면 단순 면적 합계로 대체하지 않는다.
  if(unsafe.test(input.replaceAll('->','→')))throw Error('자료 변경·공유와 소유자 조회는 지원하지 않습니다. 필지 수나 면적을 물어보세요.')
  if(!/필지|㎡|제곱미터|m²|폴리곤|(?:화면|반경|지도|면적).*?(?:면적|넓이|이상|이하|평균|최대|개수)|(?:평균|최대|합계|총)\s*(?:면적|넓이)/i.test(input))return
  if(input.length>160)throw Error(help)
  let q=input.trim().replace(/[?.!？]+$/,'').replace(/\s+/g,' ')
    .replace(/\s*(?:좀\s*)?(?:알려\s*줘|보여\s*줘|계산해\s*줘|구해\s*줘|확인해\s*줘|알려주세요|계산해\s*주세요|부탁해요?)$/,'').trim()
  const range=q.match(/^(.*?)\s*(?:반경|반지름)\s*(\d+(?:\.\d+)?)\s*(km|킬로미터|미터|m)(?:\s*(?:안|이내|내))?(?:에|의)?\s*(완전히 포함된|전부 들어가는|걸치는|겹치는|있는)?/i)
  const scope:Partial<Intent>={}
  if(range){
    const radius=Number(range[2])*(/^(km|킬로미터)$/i.test(range[3])?1000:1)
    if(!Number.isInteger(radius)||radius<10||radius>50000)throw Error('반경은 10~50,000m 사이의 정수 미터로 지정하세요.')
    const anchor=range[1].replace(/\s*(주변|기준|에서)$/,'').trim()
    if(/^(여기|지도 중심|현재 위치|이곳)?$/.test(anchor))scope.scope='center'
    else if(/^(거기|직전 위치|그곳|도착지)$/.test(anchor))scope.scope='previous'
    else {
      if(!/^[가-힣][가-힣0-9 ]{1,49}$/.test(anchor)||/화면|전체|반경|필지|부터|까지|또는|그리고|제외|말고|아닌|않|주변|대신|\d{6}/.test(anchor))throw Error(help)
      scope.scope='place';scope.place=anchor
    }
    scope.radius=radius
    scope.relation=/완전히|전부/.test(range[4]||'')?'within':'intersect'
    q=q.slice(range[0].length)
  }else{
    const prefix=q.match(/^(현재 화면|지금 보이는|화면|전체|모든|현재 결과|현재)(?:\s*안)?(?:에서|의|에 있는|에 보이는|에)?/)
    scope.scope=prefix&&/화면|보이는/.test(prefix[1])?'screen':'all'
    if(prefix)q=q.slice(prefix[0].length)
  }
  q=q.trim().replace(/^(?:필지|폴리곤)(?:의|가|는)?\s*(?:중에서|중)?\s*/,'')
  const filter=q.match(/^(?:면적(?:이|은)?\s*)?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*(㎡|m²|m2|제곱미터|ha|헥타르)\s*(이상|이하)(?:인|의)?/i)
  if(filter){
    const size=Number(filter[1].replaceAll(',',''))*(/^(ha|헥타르)$/i.test(filter[2])?10000:1)
    if(!(size>0&&size<=1e12))throw Error(help)
    scope[filter[3]==='이상'?'min':'max']=size
    q=q.slice(filter[0].length)
  }
  q=q.replace(/\s+/g,'').replace(/^(?:필지|폴리곤)(?:의|가|는)?/,'').replace(/(?:를|을|는|은)$/,'')
  const metric=/^(수|개수|몇개야?|몇개인가요|몇개인지|건수)$/.test(q)?'count':
    /^(면적|넓이|면적합계|총면적|면적합산|넓이합계|합계|전체면적|면적총합)$/.test(q)?'sum':
    /^(평균면적|면적평균|평균넓이)$/.test(q)?'mean':
    /^(최대면적|가장큰면적|제일넓은면적)$/.test(q)?'max':undefined
  if(!metric||!scope.scope)throw Error(help)
  return {...scope,scope:scope.scope,metric}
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
