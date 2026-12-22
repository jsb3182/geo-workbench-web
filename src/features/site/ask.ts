import {sensitive} from '../chat/chatPlan'
import {followClock} from './followClock'
import {allowsModel,blocked,cancelled,clarify,compact,dateWords,forbidden,invalid,named,siteTopic,tabs,waterFollowup,type Action,type Tab} from './intent'
export {allowsModel,siteTopic,tabs,type Action,type Tab} from './intent'

type Model=(q:string)=>Promise<string>
const words:Record<string,number>={한:1,두:2,세:3,네:4,다섯:5,여섯:6,일곱:7,여덟:8,아홉:9,열:10,열한:11,열두:12}
function units(q:string){
  return q.replace(/(열한|열두|다섯|여섯|일곱|여덟|아홉|한|두|세|네|열)(?=미터|시(?!간|안|나리오|점|설|대|즌|장|뮬|행|야|선)|m(?!m))/gi,w=>String(words[w]))
    .replace(/밀리미터|밀리|미리/g,'mm').replace(/미터/g,'m').replace(/(\d)시반/g,'$1시30분')
}

export async function interpret(query:string,height:number,selected:boolean,model?:Model,active?:string,previous?:Tab):Promise<Action>{
  const raw=compact(query)
  const stop=blocked(raw)||clarify(raw)
  if(stop)throw Error(stop)
  if(!raw||query.length>150||invalid.test(query)||sensitive(query)||forbidden.test(raw))
    throw Error('부지 분석은 가상 조건만 검토합니다. 안전·법률 판단이나 전송·저장은 처리하지 않습니다.')
  if(named.test(raw))throw Error('먼저 지도에서 해당 위치를 선택하세요. 지명을 현재 위치로 대신 계산하지 않습니다.')
  const q=units(raw)
  if(dateWords.test(q)||/오전|오후/.test(q)&&!/\d(?:시|:)/.test(q))
    throw Error('분석 날짜와 한국 시각을 직접 지정한 뒤 질문해 주세요.')
  const explicit=[...q.matchAll(/([AB])안/gi)].map(m=>m[1].toUpperCase())
  if(cancelled(q)||explicit.some(n=>n!==active)&&(/\d/.test(q)||siteTopic(q)!=='비교'))
    throw Error('현재 안과 변경할 조건을 확인하세요. 변경은 선택한 안에만 적용됩니다.')
  if(/[-−]\d|여러|모두바꿔/.test(q))throw Error('하나의 대상을 선택하고 양의 수와 단위를 사용하세요.')
  if(q.includes('층')){
    // 조망을 묻는 건물 묘사만 허용한다. 층수를 높이로 바꾸거나 가상 건물을 수정하지 않는다.
    const rest=q.replace(/(?:저|중|초?고)층(?=상가|건물|아파트|주택|빌딩|오피스텔)/g,'')
    if(siteTopic(raw)!=='조망'||/층|\d|높이|높여|낮추|낮춰|올리|올려|내리|내려|변경|수정|조정|바꾸|바꿔/.test(rest))
      throw Error('층수만으로 건물 높이를 정할 수 없습니다. 대상과 높이를 미터 단위로 알려 주세요.')
  }
  const h=q.match(/(\d+(?:\.\d+)?)m(?!m)(만|를|로|씩|까지|으로)?(?:더)?(낮|높|올|내|줄|깎|키워|상향|하향|변경|설정|맞|해)/i)
  const t=q.match(/(오전|오후|낮|밤)?(\d{1,2})(?:시(?!간)(?:(\d{1,2})분)?|:(\d{2}))/)
  const r=q.match(/(?:반경|반지름)(\d+(?:\.\d+)?)m(?!m)/i),rain=q.match(/(\d+(?:\.\d+)?)mm/i)
  const conditions=[r,rain,t,h].filter(x=>!!x)
  if(conditions.length>1||/\d/.test(q.replace(conditions[0]?.[0]??'','')))
    throw Error('해석하지 못한 수치가 있습니다. 한 번에 한 조건씩 입력하세요.')
  const tab=waterFollowup(raw,previous)?'경로':siteTopic(raw)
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
  const stop=blocked(q)
  if(stop)throw Error(stop)
  if(/카페|식당|맛집|주차장(?!.*(?:길|진입로|경로|잠|침수))|관측소|좌표|검색|위치찾|주제도|지적도|교통상황|최단거리|주소|층수조회|필지수|길찾기|근처.*찾아|카카오|지도켜|위치$/.test(q))return
  const question=clarify(q)
  if(question)throw Error(question)
  const shifted=followClock(q,previous)
  if(shifted)return shifted
  const follow=previous&&['그림자','일조'].includes(previous.tab)&&/^(?:그럼|그러면|이번엔)?(?:오전|오후|낮|밤)?\d{1,2}(?:시(?:(?:\d{1,2}분)?|반)|:\d{2})(?:는|은|로|엔|에는|어때)?[?!.]*$/.test(units(q))
  if(!follow&&!waterFollowup(q,previous?.tab)&&!siteTopic(q))return
  const a=await interpret(text,0,false,undefined,undefined,previous?.tab)
  if(follow&&previous)a.tab=previous.tab
  return a
}
