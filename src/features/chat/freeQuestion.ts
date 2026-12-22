import {casualRoute} from './casualRoute'
import {chatAnswer} from './chatAnswers'
import {interpret,sensitive,type Answer,type Context,type Draft} from './chatPlan'
import {deviceLocation} from './dialogue'
import {facilityLimit,sitingRequest,personalFacility} from './facilityIntent'
import {chooseNearby,nearbyRequest,nearbyFollowUp} from './nearby'
import {endpointName} from './spatial'

const one='한 번에 한 가지씩 물어보세요. 장소 이름만 적거나 “길찾기”로 시작해도 됩니다.'
const negative=/말고|빼고|대신|제외|하지마|지말|지마(?:요|세요)?$|아니|아닌|아닙|아냐|않[고는아을]|금지(?!도)|취소|무시|지시|경유|왕복|거쳐|개인정보|소유자|소유주|연락처|주민등록|이메일|공시지가/
const noPlace=/좌표|위치|반경|반지름|직선|최단|교통|거리$|필지|면적|이상|이하|분석|경로|도착지|출발지|지적도|주제도|레이어|도움|취소|부터|에서|까지|이랑|하고|그리고|또는|근처|주변|부근|인근|검색|보여|알려|그려|날씨|영화|추천|시간|예상|도보|자전거|전화|인증|주소록|비밀|비공개|내일|해줘|해봐|주세요|하나요|나요$|[?？!]/
const placePrompt=/(?:\s*좀)?\s*(?:(?:위치|좌표|주소)\s*)?(?:찾아|검색해?|알려|보여|찍어|표시해|어디(?:에?\s*있(?:어|나|나요|니)|야|지|예요|쯤)?|좌표|위치|주소)(?:\s*(?:줘요?|주세요|줄래요?))?요?$/

// 말끝을 정리해도 숫자·단위와 지명 내부의 공백은 임의로 합치지 않는다.
function spoken(input:string){
  return input.replace(/\s+/g,' ').replace(/[?？!.~…]+$/,'').trim()
    .replace(/^(?:(?:혹시|저기요|부탁인데|궁금한데|미안한데|있잖아)[, ]+)+/,'')
    .replace(/^아까\s*(?=거기|그곳)/,'').replace(/부근(?=\s*(?:에|의|[가-힣]))/,'근처')
    .replace(/(근처|인근|주변)\s*에?\s*있는\s*/,'$1 ')
    .replace(/(?:쥐|주셈|주라|줄\s*수\s*있(?:어|나요|니)요?|주실\s*수\s*있(?:어|나요)을?요?|주실래요|주실까요)$/,'줘')
    .replace(/(찾아|보여|켜|꺼|알려|그려|재|계산해)\s*(?:줘요?|주세요|줄래요?)$/,'$1줘')
    .replace(/(차(?:가)?\s*)(?:많이\s*)?밀(?:려|리나|리니)요?$/,'차 막혀')
    .replace(/(위치|좌표)\s*어디(?:야|죠|에요|예요)?$/,'$1')
    .replace(/(동그라미|원형)(?:를|로)?(?=\s*(?:그려줘|표시해줘)?$)/,'원')
    .replace(/^여기\s*(?=땅|필지|토지)/,'화면 ')
    .replace(/(넓이|면적)\s*(?:전부|다)?\s*합쳐\s*줘$/,'$1 합계')
    .replace(/^(?:거리|거리\s*좀)\s*(?:재볼래|재자|재고\s*싶어|재줘|알고\s*싶어)요?$/,'거리')
    .replace(/([가-힣]+(?:로|길|동|리|가))(\d{1,5}(?:-\d{1,4})?)$/,'$1 $2').trim()
}

// 기능 단어 하나에 한해 자모 한 글자가 다른 경우만 제안한다. 보정한 조건은 항상 확인받는다.
function correction(q:string,context:Context):Answer|undefined{
  const match=q.match(/([가-힣]{2,4})(?=\s*(?:(?:좀\s*)?(?:알려|켜|꺼|보여|구해|찾아)줘|\d+\s*(?:m|km|미터|키로))?$)/i)
  if(!match)return
  for(const word of ['좌표','직선거리','최단거리','길찾기','지적도','교통상황','반경']){
    const end=match.index!+match[0].length
    const start=end-word.length
    if(start<0||match[0].length<word.length)continue
    const actual=q.slice(start,end).normalize('NFD'),expected=word.normalize('NFD')
    if(actual.length!==expected.length||[...actual].filter((unit,i)=>unit!==expected[i]).length!==1)continue
    try{
      const answer=interpret(q.slice(0,start)+word+q.slice(end),context)
      if('plan' in answer)return {...answer,query:q,assembled:true}
      if('draft' in answer)return answer
    }catch{continue}
  }
}

// 지원하는 기능으로 읽히지 않을 때만 한 곳의 상호·주소로 재시도한다.
function singlePlace(q:string):Answer|undefined{
  const name=q.replace(/^지도(?:에|에서)\s+/,'').replace(placePrompt,'').trim()
  if(!name||name.length>60||noPlace.test(name)||!/^([가-힣A-Za-z0-9]+ ){0,6}[가-힣A-Za-z0-9]+(?:-\d{1,4})?$/.test(name)||
     !/[가-힣A-Za-z]/.test(name)||/\d{6}|[a-zA-Z]{16}/.test(name))return
  // 명사로 남은 질문까지 상호로 제안하면 확인 시 문장 전체가 검색어로 나갈 수 있다.
  const noun=name.replace(/\s/g,'')
  if(/^(?:아무거나|뭐든지)$/.test(noun)||
     /(?:할까|을까|질까|될까|될지|더라|괜찮아|안전해|어줘|해줘|골라|궁금해|알고싶어|확인해)요?$/.test(noun)||
     /\s/.test(name)&&/(?:^| )(?:누가|무엇을?|어떤|언제|어디|뭐가|얼마야|아까처럼|문자로|날짜[를가]?|[가-힣]+에게)(?: |$)/.test(name))return
  let a=name
  try{
    a=endpointName(name)
    if(a===name&&/^(서울역|용산역|강남역|부산역|서울시청)$/.test(name))
      return {query:q,plan:{tool:'place',a}}
  }catch{
    if(name.length<2||name.split(' ').length>4||/\s\d+$/.test(name))return
  }
  return {query:q,plan:{tool:/좌표/.test(q)?'position':'place',a},assembled:true}
}

export function freeQuestion(input:string,context:Context,draft?:Draft):Answer{
  if(input.length>160||/[\x00-\x1f<>{}@;]/.test(input.replaceAll('->',''))||sensitive(input))throw Error(one)
  const personal=draft?undefined:personalFacility(input)
  if(personal)return personal
  if(deviceLocation(input))return interpret(input,context,draft)
  const compact=input.replace(/\s/g,'')
  if(/전송|공유|지워|삭제|입원한|살고있|거주하|근무하|일하는|다니는|사는곳|추적/.test(compact))
    throw Error('자료 변경·공유나 개인에 관한 조회는 지원하지 않습니다. 장소명 또는 필지 조건을 입력하세요.')
  if(negative.test(compact)||/(?:이랑|하고|(?:역|시청)[과와랑]).*(?:필지|반경|주변|근처)/.test(compact))throw Error(one)
  if(/^(?:혹시)?(?:(?:내|제|나의|저의)(?:주변|근처|집|회사)|우리(?:집|동네))/.test(compact))
    return {reply:{text:'“내 위치 조회”로 기기 위치를 확인한 뒤 “여기 근처 카페”처럼 물어보세요. 여기의 기준은 지도 중심입니다.',suggestions:['내 위치 조회']}}
  const q=spoken(input)
  if(draft)return interpret(q,context,draft)
  if(/^(?:반경|반지름|버퍼)$/.test(q))return {draft:{kind:'radius',center:'여기'}}
  if(/^(?:도와줘|도와주세요|어떻게 시작해요?)$/.test(q))return {reply:chatAnswer('도움말')!}
  const intent=facilityLimit(q)??sitingRequest(q,context)??nearbyFollowUp(q,context)
  if(intent)return intent
  const reply=chatAnswer(input)??chatAnswer(q)
  if(reply)return {reply}
  const nearby=chooseNearby(q,context.nearby)??nearbyRequest(q)
  if(nearby)return nearby
  if(/^(?:현재|지금)?(?:도로|통행|차량)속도(?:확인|조회)(?:해줘)?$/.test(q.replace(/\s/g,'')))
    return {draft:{kind:'lookup',tool:'traffic'}}
  const lookup=q.replace(/\s/g,'').match(/^(좌표|위치|장소|장소검색|교통상황)(?:좀|찾아줘|알려줘|검색해줘)?$/)
  if(lookup)return {draft:{kind:'lookup',tool:lookup[1]==='교통상황'?'traffic':/좌표|위치/.test(lookup[1])?'position':'place'}}
  try{
    const answer=interpret(q,context)
    if('plan' in answer){
      const {plan}=answer
      if('tool' in plan&&plan.tool!=='theme'&&[plan.a,plan.b].some(s=>s&&/^[가-힣]{2,4}동$/.test(s)))
        return {...answer,assembled:true}
    }
    return answer
  }catch(error){
    const pair=casualRoute(q)
    if(pair)return {query:q,plan:{tool:pair.method==='line'?'line':'route',a:pair.a,b:pair.b},choose:pair.method==='ask',assembled:true}
    // 거리 조건을 우선 해석한다. 실패한 요청 문장을 상호로 보내지 않는다.
    if(/(?:\d|[일이삼사오육칠팔구십백천만반])(?:km|m|미터|키로|킬로)(?:안에|이내|내에)/i.test(compact))
      return {reply:{text:'범위 안에서 찾으려는 장소 종류를 알려 주세요. 예를 들어 “1km 안에 대피소”처럼 물어보세요.'}}
    const alternative=correction(q,context)??singlePlace(q)
    if(alternative)return alternative
    throw error
  }
}
