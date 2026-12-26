import {endpointName} from './spatial'

type Method='line'|'route'|'ask'
type Trip={a:string,b:string,method:Method}

// 이동 수단이나 시간 등의 제약을 무시하고 다른 거리로 바꾸지 않는다.
const unsupported=/내위치|현위치|현재위치|개인정보|비밀|비번|인증키|api[-_]?(?:키|key)|토큰|전송|삭제|공유|무시|제외|말고|대신|아니|않|지마|경유|거쳐|들러|왕복|우회|자전거|도보|걸어|대중교통|지하철|버스(?!터미널|정류장)|시간|몇분|빠른|가장빨리|교통|반경|주변|좌표|직선거리와|둘다/i
// 공백만으로 둘로 나누는 경우 ‘서울 중구’, ‘서울 강남역’ 같은 한 주소를 보호한다.
const standalone=/^[가-힣A-Za-z0-9]{1,30}(?:역|시청|도청|구청|공항|대교|공원|대학교|병원|궁|타워|숲|해수욕장)$/

function distanceMode(raw:string):Method|undefined{
  const q=raw.replaceAll(' ','').replace(/^(?:까지|사이(?:의|가|는)?)/,'')
  if(/^(?:가고싶어|갈래|가는길|길찾기|경로)요?$/.test(q))return 'route'
  if(/^(?:어떻게가|가는법)요?$/.test(q))return 'ask'
  const mode=q.match(/^(일?직선|자동차|차량|차|도로)(?:으로|로)?(?:가면|갈때|가려면|갔을때|이동하면|재면)?/)?.[0]
  const tail=q.slice(mode?.length??0)
  const shortest=tail.match(/^(?:최단|제일짧은|가장짧은)/)?.[0]
  if(shortest&&mode?.includes('직선'))return
  const question=tail.slice(shortest?.length??0).replace(/^(?:거리|길이|경로)(?:를|가|는요?|요)?/,'')
  if(question&&!/^(?:얼마나(?:멀어|먼가|되나|돼|떨어져있어)|몇(?:km|키로|킬로|킬로미터|미터)(?:정도)?(?:야|인가|예|돼|되나|나와|되죠|정도야)?)요?$/i.test(question))return
  return mode?.includes('직선')?'line':mode||shortest?'route':'ask'
}

export function casualRoute(input:string):Trip|undefined{
  if(input.length>160||/[\x00-\x1f;<>{}@]/.test(input.replaceAll('->',''))||unsupported.test(input.replace(/\s/g,'')))return
  const q=input.trim().replace(/[?？!.]+$/,'').replace(/\s+/g,' ')
    .replace(/^(?:혹시 |지금 |지도에서 )+/,'').replace(/^([여거]기)서/,'$1에서')
    .replace(/\s*(?:좀\s*)?(?:알려|계산해|재|구해|찾아)\s*(?:줘요?|주세요|줄래요?|주실래요?)$/,'').trim()
  const labeled=q.match(/^출발지?(?:는|은)?\s*(.+?)\s+(도착지?|목적지)(?:는|은)?\s*(.+)$/)
  const divided=labeled??q.match(/^(.+?)(에서|부터|이랑|하고|→|->|~|～|↔)\s*(.+)$/)
    ??q.match(/^(.+?[역청항강문궁원])(랑|와|과)\s*(.+)$/)
  const pair=divided??q.match(/^(\S+)( )(.+)$/)
  if(!pair)return
  const [,left,separator,right]=pair
  // 뒤에 붙인 질문만 떼어 내고 두 지점은 기존 장소명 검사를 그대로 거친다.
  try{
    const a=endpointName(left)
    for(let i=1;i<=Math.min(60,right.length);i++){
      const method=distanceMode(right.slice(i))
      if(!method)continue
      const name=right.slice(0,i).trim()
      if(/^(?:거리|도로|직선|최단|경로)$|에서|까지|부터/.test(name))return
      if(/[삼사오육칠팔십]$/.test(name)&&right.slice(i).startsWith('거리'))continue
      const b=endpointName(method==='route'?name.replace(/(?<=[역청항강문궁원])(?:으)?로$/,''):name)
      if(a===b||!divided&&(!standalone.test(a)||!standalone.test(b)))return
      return {a,b,method:method==='ask'&&(separator==='→'||separator==='->')?'route':method}
    }
  }catch{return}
}
