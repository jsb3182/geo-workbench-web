import {nearbyPlaces,nearbyTerms} from '../../api/vworld'
import {feature} from '../../core/geo'
import {circle,endpointName,straight,understand} from './spatial'
import {compactQuestion,spokenRequest} from './questionText'
import type {Action,Answer,Context,Place} from './chatPlan'
import type {RoadQuestion} from './facilityRoads'
import {nearWords} from './facilityIntent'

export type Facility=typeof nearbyTerms[number]
type Candidate=Place&{meters:number,detail?:string}
export type Nearby={roadSearch?:LocalSearch,center:Place,items:Candidate[],uniqueNearest?:boolean,term?:Facility,radius?:number,siting?:boolean}
const aliases:Record<string,Facility>={까페:'카페',커피숍:'카페',커피샵:'카페',커피집:'카페',커피전문점:'카페',식당:'음식점',공중화장실:'화장실',정류장:'버스정류장'}
const categories=new Map<string,Facility>([...nearbyTerms.map(t=>[t,t] as const),...Object.entries(aliases)])
const names=[...categories.keys()].sort((a,b)=>b.length-a.length).join('|')
const near=new RegExp('('+names+')(?:들)?(?:의)?(?:위치|어딘지)?(?:이|가|은|는|을|를|도)?(?:하나만|한곳만)?(?:좀)?(?:어딨어|어디(?:에)?(?:있(?:어|나|나요|니)|야)?|있(?:어|나요|니)|없(?:어|나요|니|을까)|찾아|알려|찾아봐|보여|검색|표시|찍어|추천)?(?:해)?(?:줘|주세요|줄래|줄수있어|줄수있나요)?요?$')
const marker=/근처|주변|인근|가까운|반경|이내|(?:\d|[일이삼사오육칠팔구십백천만반])(?:km|미터|키로|킬로|m)(?:(?:이내|안|내)(?:에)?(?:있는)?)?$/i
const missing='기준점과 종류 한 가지를 알려 주세요. 예를 들어 “서울역 주변 약국” 또는 “여기 반경 1km 카페”입니다.'


export function nearbyFollowUp(input:string,context:Context):Answer|undefined{
  const q=input.replace(/\s/g,'')
  const lead=q.match(/^(?:그럼|그러면|이번에는|이번엔|이번에)?(?:아까)?(?:같은곳에서|그자리에서|그위치에서|거기서)?/)![0]
  const rest=q.slice(lead.length)
  const resize=rest.match(/^(?:반경)?(\d+(?:\.\d+)?)(km|m|킬로미터|미터|키로|킬로)(?:로|으로|까지)(?:넓혀|확대해|바꿔|다시찾아|늘려|줄여)(?:줘)?$/i)
  const simple=categories.get(rest.replace(/(?:은|는|도|으로|로)(?:어때|바꿔줘)?$/,''))
  // 새 지명이 들어오면 이전 검색의 중심을 적용하지 않는다.
  const match=lead?nearWords(rest).match(near):null
  const scope=match?.input?.slice(0,match.index).match(/^(?:주변|근처|인근)?(?:(?:반경)?(\d+(?:\.\d+)?)(km|m|킬로미터|미터|키로|킬로)(?:(?:이내|안|내)에?)?)?$/i)
  const term=scope&&match?categories.get(match[1]):simple
  const radius=resize??(scope?.[1]?scope:undefined)
  if(!resize&&!(term&&(lead||/(?:은|는|도)$/.test(q))))return
  if(/\d\s+\d/.test(input))throw Error(missing)
  const last=context.nearby
  if(resize&&!last?.term)return
  if(!last?.term||!last.radius)return {reply:{text:'먼저 위치를 정해 주변 장소를 찾아 주세요.',suggestions:['지도 중심 주변 카페','지도 중심 주변 병원','지도 중심 주변 대피소']}}
  if(radius&&last.siting)return {reply:{text:'입지 비교는 500m로 고정되어 있습니다. 같은 곳에서 카페를 찾은 뒤 검색 반경을 바꿀 수 있습니다.',suggestions:['그럼 카페는?']}}
  const meters=radius?Number(radius[1])*(/^(?:m|미터)$/i.test(radius[2])?1:1000):last.radius
  if(!Number.isInteger(meters)||meters<50||meters>5000)return {reply:{text:'주변 장소는 반경 50m부터 5km까지 찾을 수 있습니다.'}}
  const selected=last.center
  return {query:input,assembled:true,plan:{tool:'place',a:selected.title,selected,
    near:term??last.term,radius:meters,oneOnly:!!match&&/(?:하나만|한곳만)/.test(match[0])}}
}

// 두루뭉술한 질문에도 기준점을 그대로 살려 다음에 고를 수 있는 요청을 만든다.
function nearbyHelp(input:string):Answer|undefined{
  const m=input.match(/^(.*?)(?:근처|주변|인근)\s*에?\s*(뭐|무엇|어떤\s*곳|맛집)(?:가|이|을)?\s*(?:있어|있나요|있지|추천해\s*줘|알려줘)?요?$/)
  if(!m)return
  const a=m[1].trim()?endpointName(m[1]):'여기'
  const food=m[2]==='맛집'
  const options=food?['음식점']:['카페','약국','편의점','주차장']
  return {reply:{text:food?'별점이나 후기는 제공하지 않습니다. 가까운 음식점을 거리순으로 찾아볼까요?':
    '어떤 장소가 궁금하세요? 종류를 고르면 기준점과 반경을 확인할 수 있어요.',suggestions:options.map(term=>a+' 주변 '+term)}}
}

// 시설이 앞뒤 어느 쪽에 오든 자동차 거리 순위가 명시된 경우만 처리한다.
// 두 지점 길찾기와 "찾고 1번까지 길찾기"는 원래의 단계별 확인을 그대로 사용한다.
const drive='(?:자동차로?|차량으로|차로|도로(?:최단)?거리(?:로)?|도로로)'
const facilityWord=new RegExp(names)
const nearest='(?:(?:어디가|어느곳이)?(?:가장|제일|젤)?(?:가까운(?:곳|데)?|가까워|가깝나요?|가깝죠|가까울까|가까운지))'
const order=drive+'(?:는|가|기준으로)?(?:'+nearest+'|순(?:으로|서대로)?(?:비교|정렬)?|비교|정렬)'
const before=new RegExp('('+drive+nearest+')('+names+')$')
const after=new RegExp('('+names+')(?:들)?(?:은|는|을|를|중에서|중에|중)?(?:어디가)?('+order+')$')
const again=new RegExp('^(?:이중|그중|이중에|그중에|이중에서|그중에서|방금찾은곳중|여기서)?(?:어디가)?'+order+'$')

export function roadRanking(input:string,last?:Nearby):{plan:Action}|{device:RoadQuestion}|{help:string}|undefined{
  const q=compactQuestion(spokenRequest(input)).replace(/^(?:그럼|그러면|이번에는|이번엔)/,'')
  if(!/(?:자동차|차량으로|(?<!교)차로|도로거리|도로최단거리|도로로)/.test(q)||!/가까|가깝|순|비교|정렬/.test(q))return
  if(/찾고|찾아서|찾은다음|검색하고|찾은후|찾은뒤|검색한/.test(q)&&/까지(?:의)?(?:도로최단거리|도로거리|길찾기|가는길)/.test(q))return
  const help='기준점과 시설 한 종류를 정해 주세요. 예를 들어 “서울역 반경 1km 주유소 도로거리 비교”라고 물어보세요.'
  if(input.length>160||/[\x00-\x1f<>{}@;]|\d\s+\d/.test(input))return {help}
  const text=q.replace(/(?:좀)?(?:알려줘|보여줘|찾아줘|해줘|해주세요|부탁해|요)$/,'')
    .replace(/(?:은|는|이|가|을|를)?(?:어디야|어디인가|어디인지|어딘지|어딘가|어디에있어|어디|어디지)?$/,'')
  if(again.test(text)){
    if(!last?.term||!last.radius)return {help:'직전 주변 장소 검색이 없습니다. '+help}
    if(!last.roadSearch)return {help:'직전 주변 장소 검색에 비교할 전체 후보가 없습니다. 반경을 조정해 다시 검색하세요.'}
    return {plan:{tool:'place',near:last.term,radius:last.radius,a:last.center.title,selected:last.center,roadOrder:'previous'}}
  }
  const first=text.match(before),match=first??text.match(after)
  if(!match&&!facilityWord.test(text))return
  if(/시간|빠른|빨리|몇분|얼마나걸|분안|분이내|정체|실시간|도보|자전거|걸어|대중교통/.test(q))
    return {help:'자동차 도로 거리만 비교할 수 있습니다. 소요시간과 실시간 교통, 보행 조건은 확인할 수 없습니다.'}
  if(!match||/아닌|말고|제외|빼고|하지마|하지말|경유|그리고|어제|내일|지난|영업|안전|찾고|찾아서|개인|입원|환자/.test(q))return {help}
  const facility=categories.get(first?first[2]:match[1])!
  const prefix=text.slice(0,match.index).replace(/근방|주위|부근/g,'근처')
  if(!prefix)return {help:'어디에서 출발하나요? '+help}
  // 기기 위치는 별도의 두 단계 동의 창에서만 처리한다. 지명과 섞인 요청은 조회하지 않는다.
  const device=prefix.match(/^(?:지금|현재)?(?:내위치|제위치|현위치|현재위치|내주변|제주변|내근처|제근처|내가있는곳|제가있는곳)(?:에서|기준으로|기준|근처|주변)?(?:(?:반경)?(\d+(?:\.\d{1,3})?)(km|m|킬로미터|미터|키로|킬로)(?:이내|안에|내)?)?$/i)
  if(device){
    const meters=device[1]?Number(device[1])*(/^(?:m|미터)$/i.test(device[2])?1:1000):1000
    if(!Number.isInteger(meters)||meters<100||meters>3000)return {help:'내 위치 도로 비교 반경은 100m부터 3km까지입니다.'}
    return {device:{query:input,term:facility,radius:meters}}
  }
  if(/내위치|제위치|현위치|현재위치|내가있는|제가있는|우리집|내집|내주변|내근처|제근처|제주변/.test(prefix))return {help}
  const scope=prefix.replace(/^(?:지금|현재)?(?:지도중심|여기서?|이곳)(?:에서)?/,'여기').replace(/에서$/,'주변')
  if(!marker.test(scope)&&!/^(?:거기서?|그곳|여기서?|이곳)$/.test(scope))return {help}
  try{
    const request=nearbyRequest(scope+facility)
    if(!request||!('plan' in request)||!('tool' in request.plan)||request.plan.tool!=='place'||request.plan.near!==facility)return {help}
    return {plan:{...request.plan,roadOrder:'new'}}
  }catch{return {help:help+' 반경은 50m부터 5km까지입니다.'}}
}

// 직선거리 순위와 도로 거리를 섞지 않는다. 두 번째 계산은 실제 후보 확인 뒤 별도로 승인한다.
export function nearbySequence(input:string):Answer|undefined{
  const steps=input.match(/^(.+?)\s*(?:찾고|찾아서|찾은\s*(?:다음|뒤|후)|검색하고|검색한\s*(?:뒤|후|다음))\s*[,，]?\s*(.*)$/)
  if(!steps)return
  const end=steps[2].replace(/\s/g,'')
  const pair=end.match(/^(?:그중(?:에서)?|거기서)?(?:(?:직선(?:거리)?으로)?(?:가장|제일)가까운(?:곳|데|한곳)|1번|첫번째)(?:까지|으로|로)(?:의)?(직선거리|도로최단거리|도로거리|길찾기|가는길)(?:도|를)?(?:좀)?(?:알려줘|보여줘|해줘|계산해줘|찾아줘)?$/)
  if(!pair)return
  if(/도보|자전거|걸어|경유|시간|어제|오늘|내일|영업|아닌|제외|말고|개인|회사|우리집|내위치/.test(input.replace(/\s/g,'')))return
  const search=nearbyRequest(steps[1])
  if(!search||!('plan' in search)||!('tool' in search.plan)||search.plan.tool!=='place'||!search.plan.near)return
  return {query:input,assembled:true,plan:{...search.plan,nextDistance:pair[1]==='직선거리'?'line':'route'}}
}

// 범위를 먼저 확인한다. 시설 유형은 정해진 검색어 한 개만 사용한다.
export function nearbyRequest(input:string):Answer|undefined{
  // 이전 장소를 가리키는 후속 질문은 먼저 처리했다. 새 지명 앞의 연결어는 검색어에서 뺀다.
  input=input.replace(/^(?:그럼|그러면|이번엔|이번에는)[, ]+(?=.+(?:근처|주변|인근|반경|기준))/,'')
  const help=nearbyHelp(input)
  if(help)return help
  const q=nearWords(input)
    .replace(/(?:이|가|은|는)?(?:총|모두|다합쳐)?몇(?:군데|곳|개|개소)(?:나|이나)?(?:인지|야|이야|있니|있어|있나|있나요|인가요|돼|되는지)?(?:세어|알려|찾아)?(?:줘|주세요)?요?$/,'')
    .replace(/(?:의)?(?:목록|리스트)(?:을|를)?(?:좀)?(?:보여줘|알려줘|찾아줘|뽑아줘)?$/,'')
    .replace(/있나$/,'있어')
    .replace(/커피(?:를)?마실(?:곳|데)(?:가)?(?:있어|있나|있나요|찾아줘)?요?$/,'카페')
    .replace(/(?:어디에?)?주차(?:를)?할(?:수있어|수있나|수있나요|곳|데)요?$/,'주차장')
  const match=q.match(near)
  if(!match)return
  let prefix=q.slice(0,match.index)
  if(prefix.endsWith('에서')&&/가까|가깝/.test(input))prefix=prefix.slice(0,-2)+'주변'
  if(prefix&&!marker.test(prefix)&&!/^(?:여기|거기|그곳|이곳|지도중심)$/.test(prefix))return
  if(/\d\s+\d|[-+]\s*\d+\s*(?:m|km|미터|키로|킬로)/i.test(input))throw Error(missing)
  const term=categories.get(match[1])!
  const parts=prefix.match(/^(.*?)(?:(?:에서|의|기준으로|기준))?(?:주변|근처|인근)?(?:에|의)?(?:반경)?(?:([\d,.]+|[일이삼사오육칠팔구십백천만반]+)(km|m|미터|킬로미터|키로|킬로))?(?:(?:이내|안|내)(?:에)?(?:있는)?)?(?:제일|가장)?(?:가까운)?$/i)
  if(!parts)throw Error(missing)
  const [,raw,amount,unit]=parts
  if((!amount&&/반경|이내/.test(prefix))||marker.test(raw)||/어제|그제|지난|내일|다음주|오늘|지금문|최근|시간대|전국|에서|까지|부터|도보|영업|문연|열린|추천|24시|검색|찾아|근방|(?:\d|[백천])(?:m|km|미터|키로)/i.test(raw))throw Error(missing)
  // 지명의 공백은 유지하고 검색 요청·거리 표현은 떼어 낸다.
  const center=input.match(/^(.*?)(?=\s*(?:기준으로|기준|에서|근처|주변|인근|반경|가까운))/)?.[1]?.trim()
  const name=center?.replace(/\s/g,'')===raw?center:raw
  const a=name&&!/^(?:이|지금|현재|이곳|이쪽|여기서?|지도중심)$/.test(name)?endpointName(name):''
  if(amount&&!/^((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|[일이삼사오육칠팔구십백천만반]{1,9})$/.test(amount))throw Error(missing)
  const radius=amount?understand('여기 반경 '+amount+unit).radius!:500
  if(radius<50||radius>5000)throw Error('주변 장소는 반경 50m부터 5km까지 찾을 수 있습니다.')
  const oneOnly=/(?:하나만|한곳만)/.test(match[0])
  return {query:input,plan:{tool:'place',a,radius,near:term,oneOnly},assembled:true}
}

export function chooseNearby(input:string,last?:Nearby):Answer|undefined{
  const m=input.replace(/\s/g,'').match(/^(?:그럼|그중)?(?:(\d{1,2})번|(?:제일|가장)가까운(?:곳|데))(?:으로|로|까지|까지의)?(직선거리|직선|도로최단거리|도로거리|최단거리|길찾기|가는길|차로|거리|좌표|위치)?(?:알려줘|보여줘)?$/)
  if(!m)return
  const item=last?.items[Number(m[1]??1)-1]
  if(!last||!item)throw Error('방금 찾은 주변 장소 목록에서 번호를 골라 주세요.')
  const {center}=last
  if(m[2]==='좌표'||m[2]==='위치')return {query:input,plan:{tool:'position',a:item.title,selected:item}}
  const choose=!m[2]||m[2]==='거리'
  return {query:input,choose,plan:{tool:m[2]?.startsWith('직선')?'line':'route',a:center.title,b:item.title,pair:[center,item]}}
}

export type LocalSearch={center:Place,found:Candidate[],partial:boolean}
// 내 위치로 찾을 때는 각 경계를 0.01도 격자 밖으로 확장하고 실제 반경 판정은 기기에서만 한다.
export function outwardBounds([w,s,e,n]:[number,number,number,number]):[number,number,number,number]{
  return [Math.floor(w*100)/100,Math.floor(s*100)/100,Math.ceil(e*100)/100,Math.ceil(n*100)/100]
}

export async function scanNearby(token:string,term:Facility,center:Place,radius:number,signal:AbortSignal,coarse=false){
  // 원의 동서남북 꼭짓점을 조금 넓혀 조회하고 실제 구면거리로 최종 판정한다.
  const edge=circle(center.point,radius+1)
  const bounds:[number,number,number,number]=[edge[90][0],edge[60][1],edge[30][0],edge[0][1]]
  const page=await nearbyPlaces(token,term,coarse?outwardBounds(bounds):bounds,signal)
  signal.throwIfAborted()
  const found:Candidate[]=[]
  for(const row of page.rows){
    // 명칭 검색에 섞이는 명백한 부대시설은 의료기관이나 대피소로 제시하지 않는다.
    const title=row.address.replace(/\s/g,'')
    if((term==='병원'||term==='대피소')&&/주차장|버스정류장|정류소|장례식장|매점|입구|약국$/.test(title))continue
    if(term==='병원'&&/동물병원|동물의료|반려동물|수의과|동물메디컬/.test(title))continue
    const place:Place={point:[row.lon,row.lat],title:row.address}
    const meters=straight(center.point,place.point)
    if(meters<=radius)found.push({...place,meters,detail:row.road||row.parcel})
  }
  found.sort((a,b)=>a.meters-b.meters||a.title.localeCompare(b.title,'ko'))
  return {center,found,partial:page.total>1000}
}

export async function findNearby(token:string,term:Facility,center:Place,radius:number,signal:AbortSignal,oneOnly=false){
  const search=await scanNearby(token,term,center,radius,signal)
  const {found,partial}=search
  const items=found.slice(0,oneOnly?1:5)
  const rows=[feature({type:'Polygon',coordinates:[circle(center.point,radius)]}),
    feature({type:'Point',coordinates:center.point},{terminal:'start'}),
    ...items.map((p,i)=>feature({type:'Point',coordinates:p.point},{terminal:'end',순위:i+1,장소:p.title}))]
  const count=found.length
  const first=found[0]
  const tie=first&&found.filter(item=>Math.abs(item.meters-first.meters)<0.5).length
  const top=first?((tie??0)>1?'최단 직선거리 약 '+Math.round(first.meters)+' m 부근에 '+tie+'곳이 있습니다.':
    '검색 결과 중 가장 가까운 곳은 '+first.title+'입니다. 직선거리 약 '+Math.round(first.meters).toLocaleString('ko-KR')+' m입니다.'):''
  const text=center.title+' 반경 '+radius.toLocaleString('ko-KR')+' m · '+term+' 검색 결과 '+count+'곳\n'+
    (count?(partial?'처음 1,000건만 비교해 가장 가까운 장소를 확정할 수 없습니다.':top)+
      '\n가까운 순서로 '+items.length+'곳을 표시했습니다. 번호를 누르면 직선 또는 도로 거리를 확인할 수 있습니다.':
      (partial?'처음 1,000건 안에서 찾지 못했습니다.':'반경을 넓히거나 다른 종류로 찾아보세요.'))+
    '\n브이월드 명칭 검색 · 직선거리 기준'
  const roadSearch=!partial&&count>0&&count<=90?search:undefined
  const suggestions:string[]=[]
  if(roadSearch)suggestions.push('도로 거리순으로 비교해 줘')
  if(radius<5000)suggestions.push(Math.min(5,Math.max(1,Math.ceil(radius/500)))+'km로 넓혀줘')
  return {text,rows,suggestions,source:term,context:{previous:center.point,nearby:{items,center,term,radius,roadSearch,uniqueNearest:!partial&&tie===1}}}
}
