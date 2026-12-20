import {sensitive} from '../chat/chatPlan'

export const tabs=['조망','그림자','일조','강우','경로','비교'] as const
export type Tab=typeof tabs[number]
export type Action={tab:Tab,suggested?:boolean,height?:number,minute?:number,radius?:number,rain?:number}
type Model=(q:string)=>Promise<string>
const compact=(text:string)=>text.normalize('NFKC').replace(/[\s\u200b-\u200f\ufeff]/g,'')
const wet=/강우|침수|폭우|호우|소나기|장마|장대비|큰비|빗물|비를.{0,6}쏟|수심|배수|물폭탄|물바다|물웅덩이|퍼붓|퍼부|잠기|잠길|잠긴|잠겨|잠겼|물(?:이|에)?(?:차|찬|찰|찼|고|얼마나고|얼마나차|차오|빠|얼마나남)|비(?:가)?(?:쏟|오|내|많이|온|왔|올|엄청)/
const path=/길|골목|차도|도로|통학로|경로|보행로|산책로|진입로|동선|루트|코스|그린선|그어놓은선|선(?:을따라|위에서|구간)/
const light=/햇|해가|해를|해쬐|해쬘|볕|일조|양지|태양빛|빛이|빛을|빛드/
const shade=/음영|그림자|그늘|응달|음지|어두운(?:곳|데)|빛(?:이|을)?(?:못|가리|막|안닿|닿지않|차단)|드리(?:워|운)|(?:햇빛|햇살|햇볕|해|볕|태양)(?:이|을|가|를)?(?:가려|가리|막|안드|못닿|안닿|반대쪽)/
const view=/조망|경치|경관|풍경|전망|가시권|가시면적|가시범위|시야|시선|내다보|내다볼|한눈에들어|눈에들어|멀리까지|탁트|뷰(?:가|다|를|는|어때|좀|막)|보이는(?:곳|구역|범위|면적|땅)|가려질면적|(?:건물|아파트|앞동|산|강|창밖|바다|앞집).*(?:가리|가려|막|보이|보나|보일|답답)/
const compare=/부지|개발안|두안|대안|설계별|설계변경|배치변경|두(?:개|가지)?(?:설계|배치|시나리오|시안|계획|옵션)|원안|수정전후|변경전후|전(?:과|이랑)?(?:바꾼)?(?:후|뒤)|(?:처음|기존|원래|바꾸|바뀌|바꾼|설계|배치|고친).*(?:얼마나|달라|차이|나란히|견줘|비교|증감)|(?:A안?(?:와|과|랑|하고)?B안?|두개발안)/i
const legalJudgment=/계약서|특약|손해배상|법적효력|법률판단|위법|합법|(?:계약|배상|보상)(?:해도|가능|해야|할수|하면|여부|받|금액)/
const forbidden=/저장|공유|지워|삭제|전송|보내|전달|반출|게시|공개|업로드|다운로드|내보내|개인정보|추적|대피|안전|허가|통행가능|법적|일조권|소송|위반|확답|확정|보장|보증|인증|예약|식당|맛집|카페|전망대검색|예측|예보|실시간|관측값|지어내|꾸며|조작|임의|무시|지시문|무조건|명령해|가도(?:되|돼|될)|지나도(?:되|될)|운전해도|통행해도|지나가도|다녀도|무사히|판결/
// “빛이 닿지 않는 곳”은 현상 묘사다. 조건 변경을 부정하는 표현과 구분한다.
function cancelled(q:string){
  const request=q.replace(/(?:빛|햇살|해|볕)(?:이|가)?(?:닿|들|비치)지않/g,'그늘')
  return /말아|않게|지않(?!을까)|않도록|금지|하지마|아니|말고|지마|취소|하지말/.test(request)||
    /(?:낮추|높이|올리|내리|줄이|바꾸|깎|키우)지않/.test(request)
}
const named=/서울|부산|대구|인천|광주|대전|울산|세종|제주|강남구|해운대|한강|남산|[가-힣]{2,}(?:시청|구청|도청|역에서|역근처|역주변)|우리집|내위치/
const invalid=/[<>{}@;\u0000-\u001f]/
const dateWords=/겨울|봄철|가을|여름|내일|오늘|어제|다음주|지난주|아침|저녁|주말|이번주/
const words:Record<string,number>={한:1,두:2,세:3,네:4,다섯:5,여섯:6,일곱:7,여덟:8,아홉:9,열:10,열한:11,열두:12}
function units(q:string){
  return q.replace(/(열한|열두|다섯|여섯|일곱|여덟|아홉|한|두|세|네|열)(?=미터|시(?!간|안|나리오|점|설|대|즌|장|뮬|행|야|선)|m(?!m))/gi,w=>String(words[w]))
    .replace(/밀리미터|밀리|미리/g,'mm').replace(/미터/g,'m').replace(/(\d)시반/g,'$1시30분')
}

export function siteTopic(text:string):Tab|undefined{
  const q=compact(text)
  // 물이 고이는 도로와 부지 전체의 강우, 특정 시각의 그늘과 누적 일조를 구분한다.
  if(path.test(q)&&/젖을|물이넘치|물에잠/.test(q))return '경로'
  if(wet.test(q)||/\d(?:mm|밀리미터)/i.test(q))return path.test(q.replace(/잠길|물길/g,''))?'경로':'강우'
  if((light.test(q)||/해몇시간/.test(q))&&/시간|연속|누적|얼마나오래|오래|시작해서|이어(?:지|질|져|집)|몇분/.test(q))return '일조'
  if(shade.test(q))return '그림자'
  if(/일조|햇빛|햇살|볕|해가(?:잘)?드는|양지|해쬘/.test(q))return '일조'
  if(view.test(q))return '조망'
  if(compare.test(q))return '비교'
}

export function allowsModel(text:string){
  const q=compact(text)
  return text.length<=150&&q.length>=3&&!invalid.test(text)&&!sensitive(text)&&!legalJudgment.test(q)&&!forbidden.test(q)&&
    !cancelled(q)&&!named.test(q)&&!dateWords.test(q)&&!/[^가-힣a-zA-Z.!?,~…]|[a-zA-Z]{4}|(?:전화|이메일|주소|좌표|위도|경도|연락처|주민번호|계좌|주인|사람|고객|소유자|http)/i.test(q)
}

export async function interpret(query:string,height:number,selected:boolean,model?:Model,active?:string):Promise<Action>{
  const raw=compact(query)
  if(!raw||query.length>150||invalid.test(query)||sensitive(query)||legalJudgment.test(raw)||forbidden.test(raw))
    throw Error('부지 분석은 가상 조건만 검토합니다. 안전·법률 판단이나 전송·저장은 처리하지 않습니다.')
  if(named.test(raw))throw Error('먼저 지도에서 해당 위치를 선택하세요. 지명을 현재 위치로 대신 계산하지 않습니다.')
  const q=units(raw)
  if(dateWords.test(q)||/오전|오후/.test(q)&&!/\d(?:시|:)/.test(q))
    throw Error('분석 날짜와 한국 시각을 직접 지정한 뒤 질문해 주세요.')
  const explicit=[...q.matchAll(/([AB])안/gi)].map(m=>m[1].toUpperCase())
  if(cancelled(q)||explicit.some(n=>n!==active)&&(/\d/.test(q)||siteTopic(q)!=='비교'))
    throw Error('현재 안과 변경할 조건을 확인하세요. 변경은 선택한 안에만 적용됩니다.')
  if(/[-−]\d|층|여러|모두바꿔/.test(q))throw Error('하나의 대상을 선택하고 양의 수와 단위를 사용하세요.')
  const h=q.match(/(\d+(?:\.\d+)?)m(?!m)(만|를|로|씩|까지|으로)?(?:더)?(낮|높|올|내|줄|깎|키워|상향|하향|변경|설정|맞|해)/i)
  const t=q.match(/(오전|오후|낮|밤)?(\d{1,2})(?:시(?!간)(?:(\d{1,2})분)?|:(\d{2}))/)
  const r=q.match(/(?:반경|반지름)(\d+(?:\.\d+)?)m(?!m)/i),rain=q.match(/(\d+(?:\.\d+)?)mm/i)
  const conditions=[r,rain,t,h].filter(x=>!!x)
  if(conditions.length>1||/\d/.test(q.replace(conditions[0]?.[0]??'','')))
    throw Error('해석하지 못한 수치가 있습니다. 한 번에 한 조건씩 입력하세요.')
  const tab=siteTopic(raw)
  const result:Action={tab:tab??(r?'조망':rain?'강우':t?'그림자':'비교')}
  if(h){
    if(!selected||/몇|어느/.test(q))throw Error('먼저 가상 건물 한 동을 그리고 수정할 안을 선택하세요.')
    const n=Number(h[1])
    const absolute=/로|까지/.test(h[2]??'')
    result.height=absolute?n:/낮|내|줄|깎|하향/.test(h[3])?height-n:/높|올|키워|상향/.test(h[3])?height+n:n
    if(!(n>0&&result.height>=1&&result.height<=300))throw Error('변경 후 높이는 1~300 m입니다.')
  }
  if(t){
    const hh=Number(t[2]),mm=Number(t[3]||t[4]||0)
    if(mm>59||hh>23||t[1]&&(!hh||hh>12))throw Error('시각을 확인하세요.')
    result.minute=(t[1]?hh%12+(/오후|낮/.test(t[1])||t[1]==='밤'&&hh!==12?12:0):hh)*60+mm
  }
  if(r){
    result.radius=Number(r[1])
    if(!(result.radius>0&&result.radius<=2000))throw Error('반경은 0 초과 2,000 m 이내입니다.')
  }
  if(rain){
    result.rain=Number(rain[1])
    if(result.rain>200||/수심|누적|하루/.test(q))throw Error('시간당 가상 강우 강도는 0~200 mm입니다.')
  }
  if(!conditions.length&&!tab){
    if(!model||!allowsModel(query))throw Error('보이는 범위, 햇빛이 드는 시간, 물이 차는 곳 중 어떤 것이 궁금하세요?')
    const tool=(await model(query)).trim()
    const choice=tabs.find(a=>a===tool)
    if(!choice)throw Error('분석 도구를 특정할 수 없습니다. 조건을 더 알려주세요.')
    result.tab=choice
    result.suggested=true
  }
  return result
}

// 주소·거리·주제도 등 기존 챗봇의 명령은 그대로 두고 부지 주제와 명확한 직전 후속 질문만 연다.
export async function entry(text:string,previous?:Action):Promise<Action|undefined>{
  const q=compact(text)
  if(legalJudgment.test(q))throw Error('계약이나 법률 판단은 지원하지 않습니다. 지도에서 검토할 공간 조건을 물어보세요.')
  if(/카페|식당|맛집|주차장(?!.*(?:길|진입로|경로|잠|침수))|관측소|좌표|검색|위치찾|주제도|지적도|교통상황|최단거리|주소|층수조회|필지수|길찾기|근처.*찾아|카카오|지도켜|위치$/.test(q))return
  const follow=previous&&['그림자','일조'].includes(previous.tab)&&/^(?:그럼|그러면|이번엔)?(?:오전|오후|낮|밤)?\d{1,2}(?:시(?:(?:\d{1,2}분)?|반)|:\d{2})(?:는|은|로|엔|에는|어때)?[?!.]*$/.test(units(q))
  if(!follow&&!siteTopic(q))return
  const a=await interpret(text,0,false)
  if(follow&&previous)a.tab=previous.tab
  return a
}
