import {parseParcelsQuestion,type Intent} from './parcelAnalysis'
import {understand,type Plan} from './spatial'

// 외부 입력에 든 도구 이름과 인자를 실행하지 않는다. 브라우저가 질문에서 해석한 값과 모양까지 대조한다.
function matches(expected:unknown,actual:unknown):boolean{
  if(!expected||typeof expected!=='object')return expected===actual
  return !!actual&&typeof actual==='object'&&Array.isArray(expected)===Array.isArray(actual)&&
    Object.keys(expected).length===Object.keys(actual).length&&Object.entries(expected).every(([key,value])=>
      Object.hasOwn(actual,key)&&matches(value,Reflect.get(actual,key)))
}
export function checkMcp(question:string,raw:string):Plan|Intent{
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
