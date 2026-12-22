import type {Action} from './intent'

// 문장 전체가 직전 제안의 시각을 바꾸는 요청일 때만 해석한다.
const relative=/^(?:그럼|그러면|이번엔|거기서|다시|아까보다|그시간보다)?(?:(반|\d{1,2}|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|열한|열두)시간)?(?:(반)|([일이삼사오육칠팔구십]{1,3}|\d{1,3})분)?(?:만|더)?(앞으로당겨|앞당겨|앞당기|당겨|늦추|늦춰|뒤|후|전)(?:로|에|엔|에는|은|는|면|서|줘|주세요|줄래|해줘|어때|으론|볼까|줘요|으로)?[?!.]*$/
const hours:Record<string,number>={반:0.5,한:1,두:2,세:3,네:4,다섯:5,여섯:6,일곱:7,여덟:8,아홉:9,열:10,열한:11,열두:12}
function minutes(text:string){
  if(!text)return 0
  if(/^\d+$/.test(text))return Number(text)
  const m=/^(?:([이삼사오]?)십)?([일이삼사오육칠팔구]?)$/.exec(text)
  if(!m)return NaN
  const digit=(s:string)=>'영일이삼사오육칠팔구'.indexOf(s)
  return (text.includes('십')?(m[1]?digit(m[1]):1)*10:0)+digit(m[2])
}

export function followClock(q:string,previous?:Action):Action|undefined{
  if(q.length>60)return
  const m=relative.exec(q)
  if(!m||(!m[1]&&!m[3]))return
  const [,h,half,mins,direction]=m
  if(!previous||!['그림자','일조'].includes(previous.tab)||previous.minute===undefined)
    throw Error('기준 시각이 필요합니다. 그림자 또는 일조와 한국 시각을 함께 알려 주세요.')
  const part=half?30:minutes(mins)
  const delta=(h?(hours[h]??Number(h))*60:0)+part
  if(!Number.isInteger(delta)||delta<=0||(h&&part>=60)||(h==='반'&&part))
    throw Error('시간 간격을 확인하세요. 예를 들어 1시간 15분 뒤라고 입력하세요.')
  const back=/^(?:전|앞|당)/.test(direction)
  const minute=previous.minute+(back?-delta:delta)
  if(!Number.isInteger(minute)||minute<0||minute>=1440)
    throw Error('날짜가 바뀝니다. 분석 날짜와 한국 시각을 직접 선택해 주세요.')
  return {tab:previous.tab,minute}
}
