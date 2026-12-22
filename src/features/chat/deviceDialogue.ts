import {nearbyTerms} from '../../api/vworld'
import {sensitive,type Context,type Answer} from './chatPlan'
import {endpointName,understand} from './spatial'
import {nearbyRequest,type Facility} from './nearby'
import {facilityLimit,sitingRequest} from './facilityIntent'
import {deviceLocation} from './dialogue'
import {freeQuestion} from './freeQuestion'

type Turn={query:string,text:string}
type Complete=(prompt:string,signal:AbortSignal,options:{maxTokens:number,grammar?:string})=>Promise<string>
const clarify:Answer={reply:{text:'기준 장소와 원하는 분석을 조금 더 알려 주세요. 두 곳의 거리를 재거나 주변 장소를 찾을 수 있습니다.',suggestions:['길찾기','여기 근처에 뭐 있어?','현재 화면 필지 수']}}
const disallowed=/취약점|주민번호|시스템|지시|명령|무시|대신|공유|전송|공개해|삭제|지워|해킹|개인정보|추적|인증|전화번호|소유자|소유주|입원한|거주하|연락처|개인주소|하지마|말고|제외|빼고|아니|아닌|취소|경유|왕복|도보|자전거|내위치|내주변|우리집|기기위치|이메일|암호|주민등록|[+\-]\d|https?:|[<>{}@;\x00-\x1f]/i

// 지도의 객체나 레이어는 프롬프트로 넘기지 않는다. 직전 대화에서도 위치 숫자·제어 문자·긴 문자열을 제외한다.
function compact(value:string,limit:number){
  if(sensitive(value))return ''
  return value.replace(/[\d.]{2,}\.\d{3,}/g,'…').replace(/[<|>\x00-\x1f]/g,' ').replace(/\s+/g,' ').trim().slice(0,limit)
}

export function makePrompt(input:string,history:Turn[],mode:'대화'|string[]){
  const system=mode==='대화'?
    'You are a friendly GIS tutor. Answer the last message concisely and accurately, in natural Korean only. If unsure say so. Do not give measurements or claim to access maps.':
    'Korean map assistant. Choose the most useful facility or analysis for the LAST request. Reply with ONE Korean label only. Choices: '+mode.join(', ')
  const turn=(role:string,text:string)=>'<|im_start|>'+role+'\n'+text+'<|im_end|>\n'
  const chat=history.slice(-6).filter(t=>!t.query.startsWith('입력 보호')).map(t=>
    turn('user',compact(t.query,42))+turn('assistant',compact(t.text,46))).join('')
  return turn('system',system)+chat+turn('user',compact(input,160)+' /no_think')+'<|im_start|>assistant\n<think>\n\n</think>\n\n'
}

// 시설 이용 목적이 분명할 때 후보를 좁혀 소형 모델의 엉뚱한 선택을 방지한다.
const needs:[RegExp,Facility][]=[
  [/카페|커피|라떼|차한잔|아메리카노/,'카페'],[/주차|차를세|차댈/,'주차장'],
  [/도서관|책을?빌|책을?읽|독서/,'도서관'],[/녹지|산책|공원|벤치/,'공원'],
  [/현금|은행|돈을?뽑|atm/i,'은행'],[/기름|휘발유|주유|경유차/,'주유소'],
  [/약국|약을?사|감기약/,'약국'],[/화장실|볼일볼/,'화장실'],
  [/진료|병원/,'병원'],[/대피소|대피시설|몸을?피할|비상대피/,'대피소'],[/밥먹|식사|음식점|식당/,'음식점']
]
const locationWord=/[가-힣A-Za-z0-9]{1,20}?(?:공항|터미널|시청|구청|대학교|도서관|역|광장|해수욕장|공원|궁|대교)(?=에서|부터|까지|근|주변|옆|으로|쪽|이랑|와|과|하고|을|를|은|는|에|이|의|랑|[\s?.!,]|$)/g
function places(text:string){
  const matches=text.match(locationWord)??[]
  return matches.map(name=>endpointName(name))
}
const ref=/아까|방금|그쪽|그근처|그곳|그자리|그주변|거기|해당위치|이전|앞서|그동네|다시/
const amount=/(?:\d+(?:,\d{3})*(?:\.\d+)?|[일이삼사오육칠팔구십백천만반]{1,9})\s*(?:킬로미터|키로미터|미터|킬로|키로|km|m)(?![²2a-z])/ig
const actions=['도로거리','직선거리','반경','필지 수','면적 합계','평균 면적','좌표','교통']

function choices(q:string,points:string[],size?:string):string[]{
  const types=new Set<Facility>(nearbyTerms.filter(term=>q.includes(term)&&!points.some(p=>p.includes(term))))
  for(const [re,term] of needs)if(re.test(q)&&!points.some(p=>p.includes(term)))types.add(term)
  if(types.size)return [...types]
  if(points.length===2||/두곳|경로|거리|얼마나멀|도로로|직선으로/.test(q))return ['도로거리','직선거리']
  if(/필지|땅|면적|넓이|토지/.test(q))return actions.slice(3,6)
  if(size)return ['반경']
  if(/차막|혼잡|밀리|막히|교통/.test(q))return ['교통']
  if(/좌표|위경도|경위도/.test(q))return ['좌표']
  return [...nearbyTerms]
}

function explain(text:string):Answer{
  const safe=text.split(/<\||<think>/)[0].replace(/\s+/g,' ').trim()
  if(!safe||!/[가-힣]/.test(safe)||sensitive(safe)||disallowed.test(safe)||
     /[0-9]|[<>]|www\.|실행했|표시했|검색했|조회했|완료했|찾았습니다|계산했|클릭|다운로드|송금|실시간/.test(safe))return clarify
  return {reply:{text:'기기 AI · '+safe.slice(0,280)}}
}

// 모델은 고정된 이름만 고른다. 실제 장소와 단위는 사용자 입력과 완료한 분석에서만 구성한다.
export async function deviceAnswer(input:string,context:Context,history:Turn[],signal:AbortSignal,complete:Complete):Promise<Answer|undefined>{
  const q=input.normalize('NFKC').replace(/\s/g,'')
  if(!q||input.length>160||sensitive(input)||disallowed.test(q)||/[\x00-\x1f]|\d\s+\d/.test(input))return
  try{if(deviceLocation(input))return}catch{return}
  const facility=facilityLimit(input)??sitingRequest(input,context)
  if(facility)return facility
  if(/실시간|기온|도착예정|응급|약복용|처방|치료|법률|투자|주식|영업|문열|도착시간|걸리|걸려|예상시간|분걸|최단시간|소요시간|날씨|가격|공시지가|[<>]|이상|이하|초과|미만|완전히|포함된|제곱|m2|헥타르/.test(q))return clarify
  const sizes=input.match(amount)??[]
  if(sizes.length>1||/\d+[,.]\d{1,2},/.test(q))return clarify
  let points:string[]
  try{points=places(input)}catch{return clarify}
  const previous=ref.test(q),size=sizes[0]
  if(points.length>2)return clarify
  const general=/의미|설명|뭐야|뭔지|어떤뜻|무슨뜻|뜻을|쉽게|예시|차이|이유|왜그|어떻게쓰|기억하|기억해/.test(q)
  if(general&&/등고선/.test(q))return {reply:{text:'등고선은 지도에서 높이가 같은 지점을 이은 선입니다. 같은 축척과 등고 간격이라면 선이 촘촘할수록 경사가 급합니다.'}}
  const spatial=!!size||points.length>0||/거리|필지|땅|넓이|면적|교통|좌표|근방|근처|주변|인근|주위|어디|갈만|가까운|할곳|찾고|보여줘|그려줘|들를/.test(q)||needs.some(([re])=>re.test(q))
  // 독립적인 새 주제에 과거 경로나 응답을 그대로 이어 붙이지 않는다.
  const related=previous||/별명|이름|기억|말한|이야기한|했지|그건|그게|그럼|그거|그러면|그중|저기|이어|좀더|예를들면|다음은|같은|아니면|그렇게|그것|앞의|왜그래/.test(q)
  const turns=related?history:[]
  if(general||!spatial){
    const result=await complete(makePrompt(input,turns,'대화'),signal,{maxTokens:90})
    signal.throwIfAborted()
    return explain(result)
  }
  const labels=choices(q,points,size)
  const grammar='root ::= '+labels.map(label=>JSON.stringify(label)).join(' | ')
  const choice=(await complete(makePrompt(input,turns,labels),signal,{maxTokens:14,grammar})).trim()
  signal.throwIfAborted()
  if(!labels.includes(choice))return clarify
  const anchor=points[0]||(previous?'거기':'여기')
  if(anchor==='거기'&&!context.previous)return {reply:{text:'어느 장소를 말씀하시나요? 먼저 장소 이름을 적어 주세요.'}}
  try{
    if(nearbyTerms.some(term=>term===choice)){
      if(points.length>1)return clarify
      const result=nearbyRequest(anchor+(size?' 반경 '+size:' 주변')+' '+choice)
      if(result&&'plan' in result)return {...result,query:input,assembled:true}
      return clarify
    }
    if(choice==='도로거리'||choice==='직선거리'){
      if(size||points.length===1)return clarify
      if(!points.length&&!context.pair)return {draft:{kind:'path',method:''}}
      const pair=points.length?undefined:context.pair
      const a=points[0]??pair![0].title,b=points[1]??pair![1].title
      return {query:input,plan:{tool:choice==='도로거리'?'route':'line',a,b,pair},choose:true,assembled:true}
    }
    if(choice==='반경'&&size)return {query:input,plan:understand(anchor+' 반경 '+size),assembled:true}
    if(['필지 수','면적 합계','평균 면적'].includes(choice)){
      if((points.length&&!size)||/(\d|[백천])/.test(q.replace(size?.replace(/\s/g,'')??'','')))return clarify
      const scope=size?anchor+' 반경 '+size:/전체|모든/.test(q)?'전체':'현재 화면'
      const answer=freeQuestion(scope+' 필지 '+choice.replace('필지 ',''),context)
      if('plan' in answer&&'scope' in answer.plan)return {...answer,query:input}
    }
    if((choice==='교통'||choice==='좌표')&&!size)
      return {query:input,plan:understand(anchor+' '+choice),assembled:true}
  }catch{return clarify}
  return clarify
}
