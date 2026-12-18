import {parseParcelsQuestion,type Intent} from './parcelAnalysis'
import {understand,type Plan} from './spatial'

const deviceHint='“내 위치 조회”를 먼저 입력해 내 위치를 확인하세요. 그다음 지도 중심을 기준으로 “여기 반경 500m”처럼 질문하세요.'
const where=/^어디(?:야|지|죠|에요|예요|인가요|에?있(?:어|어요|나요|죠|는지알려(?:줘요?|주세요)))?$/

// 단독 요청만 확인 화면으로 보낸다. 복합 요청은 기존 지도 중심이나 장소 검색으로 해석하지 않는다.
export function deviceLocation(input:string):boolean{
  const text=input.replace(/\s/g,'')
  // ‘거제 위치’, ‘논현 위치’처럼 지명의 끝 글자를 떼어 내지 않는다.
  const short=/(?:^|[^가-힣]|지금|현재|혹시|에서|부터|하고|랑|와|과|지도에)(?:[제현]위치|제좌표|제위경도|제경위도)/
  const personal=/(?:(?<!별)내|나의|저의|현재|지금|기기|휴대폰|스마트폰)위치|(?:(?<!별)내|나의|저의)(?:좌표|위경도|경위도)|(?:내가|제가|나는|저는|^나|지금나)(?:지금|현재)?(?:어디|있는곳|있는위치)/
  if(!personal.test(text)&&!short.test(text)&&!short.test(input))return false
  if(input.length>160||/[\x00-\x1f]/.test(input))throw Error(deviceHint)
  const q=text.replace(/[?？!.]+$/,'').replace(/^혹시/,'').replace(/^(?:지금|현재)(?=내|나|저|제|현)/,'')
  const speaker=q.match(/^(?:내가|제가|나는|저는|나)(?:지금|현재)?(어디.*)$/)
  if(speaker&&where.test(speaker[1]))return true
  const noun=q.match(/^(?:(?:(?:내|제|나의|저의)(?:현재|현)?|지금|현재|현)위치(?:의?좌표)?|(?:내|제|나의|저의)좌표)(.*)$/)
  if(noun){
    const tail=noun[1]
    if(/^(?:조회|확인)?$/.test(tail)||where.test(tail.replace(/^[가는]/,'')))return true
    if(/^(?:를|는)?(?:지도에)?(?:좀)?(?:보여|알려|찾아|조회해|확인해|표시해)(?:줘요?|주세요|줄래요?|주실래요?)$/.test(tail))return true
  }
  throw Error(deviceHint)
}

// 외부 입력에 든 도구 이름과 인자를 실행하지 않는다. 브라우저가 질문에서 해석한 값과 모양까지 대조한다.
function matches(expected:unknown,actual:unknown):boolean{
  if(!expected||typeof expected!=='object')return expected===actual
  return !!actual&&typeof actual==='object'&&Array.isArray(expected)===Array.isArray(actual)&&
    Object.keys(expected).length===Object.keys(actual).length&&Object.entries(expected).every(([key,value])=>
      Object.hasOwn(actual,key)&&matches(value,Reflect.get(actual,key)))
}
export function checkMcp(question:string,raw:string):Plan|Intent{
  if(deviceLocation(question))throw Error('OpenMausBot에서는 기기 위치를 확인할 수 없습니다. 결과 대조를 끄고 “내 위치 조회”를 입력하세요.')
  const q=question.trim()
  const invalid=Error('원래 질문과 OpenMausBot의 조건 JSON을 확인하세요. 설정 파일이나 대화 전체는 넣지 마세요.')
  // 로컬 도구의 입력 문자 범위에서는 한글을 포함해 문자 위치와 UTF-16 인덱스가 같다.
  if(!q||q.length>160||raw.length>2048||!/^[가-힣a-zA-Z0-9 ㎡²?!.]+$/.test(q)||
    /\d\.\d|[a-zA-Z]{16}/.test(q)||/\d/.test(q.replace(/\d{1,7} *(제곱미터|㎡|m²|km|킬로미터|m|미터)(?![a-z²㎡])/gi,'')))throw invalid
  let data:unknown
  try{data=JSON.parse(raw)}catch{throw invalid}
  const span=(name:string,start=0)=>{
    const i=q.indexOf(name,start)
    if(i<0||!/^[가-힣a-zA-Z ]{2,50}$/.test(name))throw invalid
    return [i,i+name.length]
  }
  const plan=parseParcelsQuestion(q)??understand(q)
  let args:object
  const route='tool' in plan
  if(route){
    if(plan.tool!=='route'||!plan.a||!plan.b)throw invalid
    const origin=span(plan.a)
    args={origin_span:origin,destination_span:span(plan.b,origin[1])}
  }else{
    const {place,...rest}=plan
    args=place?{...rest,place_span:span(place)}:rest
  }
  const expected={intent:route?'shortest_path':'parcels',adapter:route?'v0.4.1':'v0.5.0',
    arguments:args,requires_confirmation:true,calculated:false}
  // 허용된 값에는 콜론이 없다. JSON.parse가 덮어쓰는 중복 키도 차단한다.
  if(!matches(expected,data)||raw.split(':').length!==1+Object.keys(expected).length+Object.keys(args).length)throw invalid
  return plan
}

type FollowUp={pair:'route'|'line',reverse?:true}|{metric:Intent['metric']}|{radius:number}
export function followUp(query:string):FollowUp|undefined{
  if(query.length>160||/[\r\n]/.test(query))return
  const q=query.replace(/\s/g,'').replace(/^(?:그러면|그럼|이번에는|이번엔|그렇다면)/,'').replace(/[?？!.]+$/,'')
  const way=q.match(/^(반대로|거꾸로)?(직선거리|직선|일직선|차|자동차|차량|도로|도로거리|도로최단거리|최단거리|최단경로)(?:으로|로)?(?:가면|보면|재면|계산하면|알려줘|바꿔줘|해줘)?(?:는|은)?요?$/)
  if(way)return {pair:way[2].includes('직선')?'line':'route',...(way[1]?{reverse:true}:{})}
  const stat=q.replace(/(?:은|는)?(?:요|알려줘|알려주세요)?$/,'')
  if(/^(?:평균|평균면적|평균넓이|면적평균)$/.test(stat))return {metric:'mean'}
  if(/^(?:최대|최대면적|가장큰면적|제일넓은면적)$/.test(stat))return {metric:'max'}
  if(/^(?:총넓이|총면적|합계|합치면|다합치면)$/.test(stat))return {metric:'sum'}
  if(/^(?:개수|몇개|몇개야|필지수)$/.test(stat))return {metric:'count'}
  const size=q.match(/^((?:\d+(?:\.\d+)?|[일이삼사오육칠팔구십백천만반]+)(?:m|km|미터|킬로미터|킬로|키로))(?:로|으로)?(?:바꿔줘|해줘|늘려줘|줄여줘|는|은|요|해주세요)?$/i)
  if(size){
    const {radius}=understand('거기 반경 '+size[1])
    if(radius)return {radius}
  }
}
