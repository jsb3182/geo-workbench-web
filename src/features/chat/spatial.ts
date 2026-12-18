import type {Feature,Position} from 'geojson'
import type {XY} from '../../core/geo'

// 짧은 한국어 예문에서 문자 2~3그램을 학습하는 최근접 이웃 분류기.
// 문장은 브라우저 메모리에만 남기고 도구가 요구하는 인자는 별도로 검증한다.
const examples={
  route:['도로 최단거리','차로 제일 짧은 길','자동차 길찾기','최단 경로 알려줘','도로 거리','도로로 얼마나 멀어','가는 길','몇 km야'],
  line:['직선거리','직선으로 얼마나 멀어','두 점 사이 거리','일직선으로 거리 재줘','두 곳의 직선 길이'],
  buffer:['주변 반경','원을 그려 줘','버퍼 만들어줘','주변 범위 표시','반지름','이내 지역','여기서 반경'],
  traffic:['교통','교통 소통','주변 교통상황','지금 차 많이 막혀','차 좀 막혀','차가 많이 막히나요','정체 구간','도로 속도','교통정보','통행 속도','혼잡도','주변 교통'],
  area:['넓이','면적','보이는 면적 합계','넓이 계산','몇 제곱미터','폴리곤 면적','현재 필지 면적','전체 면적','몇 평이야'],
  position:['위경도','위치','좌표','경위도','위도','경도','위치 좌표','위도 경도','경위도 알려줘','지도 중심 좌표','좌표 변환','현재 위치 알려줘'],
  place:['찾아줘','지도에서 찾아줘','위치 찾아줘','보여 줘','지도에 표시','어디야','어디쯤','검색해 줘','이동해줘']
}
type Tool=keyof typeof examples
function grams(text:string){
  const s=text.toLowerCase().replace(/\s+/g,'')
  const out=new Set<string>()
  for(const size of [2,3])for(let i=0;i<=s.length-size;i++)out.add(s.slice(i,i+size))
  return out
}
const model=(Object.keys(examples) as Tool[]).flatMap(tool=>examples[tool].map(t=>({tool,v:grams(t)})))
function predict(text:string){
  const q=grams(text)
  let best=0,tool:Tool|undefined
  for(const row of model){
    let matches=0
    for(const word of row.v)if(q.has(word))matches++
    const score=matches/Math.sqrt(row.v.size*q.size)
    if(score>best){best=score;tool=row.tool}
  }
  return best>=.18?tool:undefined
}

export type Plan={tool:Tool,a?:string,b?:string,radius?:number}
const help='예를 들어 “서울역에서 용산역까지 최단거리” 또는 “여기 반경 500m”처럼 요청하세요.'

const district=/^(?:[가-힣a-zA-Z0-9]+(?:시|도|군|구|읍|면|동|가|리|로|길|번)|서울|인천|부산|대구|대전|광주|울산|세종|제주|경기|강원|전남|전북|충남|충북|경남|경북)$/
const landmark=/(?:역|청|터미널|정류장|공항|항|거리|교|교차로|광장|공원|숲|산|강|천|섬|해수욕장|호수|문|궁|사|대|학교|병원|센터|시장|도서관|관|타워|빌딩|아파트|월드|코엑스|강남|강북|마을|보은|구의|별내|여의|동해|속초|양양|수원|성남|의정부|안양|안산|화성|평택|이천|포항|경주|여수|목포|창원|춘천|강릉|전주|청주|천안|충주)$/

// 검색어로 보낼 수 있는 범위를 장소 한 곳으로 제한하고 지시어는 지도에서 처리한다.
function location(raw:string,endpoint=false){
  const noun=raw.trim().replace(/^(?:출발지|목적지)\s+/,'')
    .replace(/\s*(?:주변|근처|인근|기준|중심으로)(?:으로|에서|에|의)?$/,'')
    .replace(/(?:에서|부터)$/,'').trim()
  // 조사와 같은 글자로 끝나는 지명(보은·구의·북촌한옥마을)은 원래 이름을 보존한다.
  const name=landmark.test(noun)?noun:noun.replace(/[을를의에은는]$/,'').trim()
  if(name==='출발지'||name==='도착지')return name
  if(/^(?:거기서?|그곳|그 지점|방금 위치)$/.test(name))return '거기'
  if(/^(?:여기서?|이곳|이|현재|지금|오늘|지도|현재 위치|현 위치|중심|(?:현재 )?지도 (?:중심|한가운데|가운데))$/.test(name))
    return endpoint?'여기':''
  if(!name&&!endpoint)return ''
  const parts=name.split(' ')
  const last=parts[parts.length-1]
  const place=district.test(last)||landmark.test(last)
  const number=parts.length>1&&/^\d{1,5}(?:-\d{1,4})?$/.test(last)
  if(!name||name.length>60||!parts.slice(0,-1).every(p=>district.test(p))||(!place&&!number)||
    !/^[가-힣a-zA-Z0-9 ]+(?:-\d{1,4})?$/.test(name)||!/[가-힣]/.test(name)||
    /\d{6}|[a-zA-Z]{16}|(?:역|시청)(?:와|과|랑)|에서|까지|부터|이랑|하고|주변|반경|지시|무시|날씨|영화|비밀|연락처|명령|개인정보|소유자|전화|인증|주민번호|추천|맛집|이메일/.test(name))
    throw Error('국내 장소명이나 주소를 한 곳씩 입력하세요.')
  return name
}

export function endpointName(input:string){return location(input,true)}

function amount(value:string){
  if(value==='반')return .5
  if(/^\d/.test(value))return Number(value.replaceAll(',',''))
  // 한글 수사는 만·천·백·십 순서와 한 자리 숫자만 허용한다.
  let total=0,digit=0,last=100000
  for(const char of value){
    const unit=10**('십백천만'.indexOf(char)+1)
    if(unit===1){
      if(digit)throw Error(help)
      digit='일이삼사오육칠팔구'.indexOf(char)+1
    }else{
      if(unit>=last)throw Error(help)
      total+=(digit||1)*unit
      last=unit
      digit=0
    }
  }
  return total+digit
}

export function understand(input:string):Plan{
  if(input.length>160||/[<>{}@;\r\n]|제외|경유|왕복|거쳐|빠른|최단시간|소요\s*시간|(?:몇|\d+)\s*분|도보|자전거|대중교통|예측|내일|그리고|말고|둘 다|전송|삭제|공유|비밀번호|연락처|소유자|무시/.test(input.replaceAll('->','')))
    throw Error('자동차 최단거리, 직선거리, 반경, 면적, 위치 또는 교통소통 중 하나를 물어보세요.')
  const q=input.trim().replace(/[?.!？]+$/,'').replace(/\s+/g,' ')
    .replace(/^(?:혹시 |지금 |지도에서 )+/,'')
    .replace(/\s*(?:좀\s*)?(?:알려|봐|재|그려|계산해|확인해|구해)\s*(?:줘요?|줄래요?|줄 수 있어요?|주세요|주시겠어요)$/,'')
    .trim()
  const range=q.match(/^(.*?)(반경|반지름|버퍼)?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|반|[일이삼사오육칠팔구십백천만]{1,9})\s*(km|킬로미터|키로미터|킬로|키로|미터|m)(.*)$/i)
  if(range){
    const [,prefix,marker,value,unit,tail]=range
    if((!marker&&!/주변|근처|인근/.test(prefix)&&!/원|이내|버퍼/.test(tail))||
      !/^(?:만큼|짜리|로|의|를|을)?(?:원|버퍼|이내|범위)?(?:를|을)?(?:표시해?줘)?$/.test(tail.replaceAll(' ','')))
      throw Error('한 지점과 반경 한 개를 지정하세요. 주변 장소는 “서울역 반경 500m 카페”처럼 종류를 한 가지 적어 주세요.')
    const radius=amount(value)*(/^(?:m|미터)$/i.test(unit)?1:1000)
    if(!(radius>=10&&radius<=50000))throw Error('반경은 10 m부터 50 km까지 지원합니다.')
    return {tool:'buffer',a:location(prefix),radius}
  }

  const trip=q.replace(/^([여거]기)서/,'$1에서').match(/^(.+?)(에서|부터|이랑|하고|(?:랑|와|과)(?=\s)|→|->)\s*(.+)$/)
  // ‘미아사거리역’의 ‘거리’처럼 지명 안에 든 표현보다 명시한 도착지 경계를 우선한다.
  const pair=trip&&(trip[3].match(/^(.+?)(까지)(.*)$/)||
    trip[3].match(/^(.+?)(사이의?|가는 길|가는길|직선|일직선|최단|도로|(?<![사삼오네십])거리(?!역)|얼마나|차로|자동차|길찾기|몇 km)(.*)$/i)||
    (/→|->/.test(trip[2])?[trip[3],trip[3]]:undefined))
  if(trip&&pair){
    const [,start,sep]=trip
    const [,end,mark='',rest='']=pair
    const suffix=(mark+rest).replaceAll(' ','').replace(/^(?:까지|사이의?)/,'').replace(/[을를]$/,'')
    if(!suffix&&/^(?:이랑|랑|하고|와|과)$/.test(sep)||
      !/^(?:(?:일?직선|자동차도로|자동차|도로|차)(?:으로|로)?)?(?:제일짧은|최단)?(?:가는길|길찾기|길|경로|거리|길이)?(?:가|는|이|은)?(?:얼마나(?:멀어|먼가|떨어져있어|떨어져있나)|몇km야?)?요?$/i.test(suffix))
      throw Error('출발지와 도착지, 거리 기준 한 가지를 지정하세요.')
    const destination=suffix.includes('가는길')?end.trim().replace(/으로$/,''):end
    return {tool:suffix.includes('직선')?'line':'route',a:location(start,true),b:location(destination,true)}
  }

  // 긴 도로명주소는 빼고 요청 표현만으로 분류한다. 알 수 없는 꼬리말이 있으면 전송하지 않는다.
  const request=q.match(/(교통(?:\s*(?:정보|소통|상황))?|차(?:가|는)?\s*(?:(?:좀|많이)\s*)?막(?:혀|히나|히니)|정체(?: 구간)?|혼잡도?|도로 속도|통행 속도|위도 경도|위도|경도|경위도|위경도|위치 좌표|위치|좌표|어디쯤?|보여|찾아|검색해?|지도에 표시|이동해?|면적(?: 합계)?|넓이|몇 평|몇 제곱미터)(?:\s*(?:이|가|은|는|을|를))?\s*(?:어떻게 돼|어때|이야|인가|예요|이에요|야|줘|주세요|줄래|해줘|해 주세요)?요?$/)
  if(!request)throw Error(help)
  const tool=predict(request[1])
  const prefix=q.slice(0,request.index).trim()
  if(tool==='area'&&/^(?:(?:현재|지도|보이는|전체|폴리곤|필지|총)\s*)*$/.test(prefix))return {tool}
  if(tool==='traffic'||tool==='position'||tool==='place'){
    const a=location(prefix)
    if(!a&&tool==='place'&&!prefix)throw Error(help)
    return {tool,a}
  }
  throw Error(help)
}

const rad=Math.PI/180,earth=6371008.8
export function straight(a:XY,b:XY){
  const h=Math.sin((b[1]-a[1])*rad/2)**2+Math.cos(a[1]*rad)*Math.cos(b[1]*rad)*Math.sin((b[0]-a[0])*rad/2)**2
  return 2*earth*Math.asin(Math.sqrt(h))
}
export function circle([x,y]:XY,r:number){
  const d=r/earth,lat=y*rad
  const ring=Array.from({length:120},(_,i)=>{
    const b=i*3*rad
    const p=Math.asin(Math.sin(lat)*Math.cos(d)+Math.cos(lat)*Math.sin(d)*Math.cos(b))
    return [x+Math.atan2(Math.sin(b)*Math.sin(d)*Math.cos(lat),Math.cos(d)-Math.sin(lat)*Math.sin(p))/rad,p/rad]
  })
  return [...ring,ring[0]]
}
function ringArea(r:Position[]){
  let s=0
  for(let i=1;i<r.length;i++)s+=(r[i][0]-r[i-1][0])*rad*(Math.sin(r[i][1]*rad)+Math.sin(r[i-1][1]*rad))
  return Math.abs(s)*earth*earth/2
}
export function surface(features:Feature[]){
  let total=0,count=0
  for(const {geometry:g} of features){
    const shapes=g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[]
    for(const [outer,...holes] of shapes){
      total+=ringArea(outer)-holes.reduce((a,r)=>a+ringArea(r),0)
      count++
    }
  }
  if(!count||!(total>0))throw Error('필지나 면 레이어를 지도에 표시하거나 반경을 먼저 그려 주세요.')
  return {total,count}
}
