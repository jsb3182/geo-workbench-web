import type {Answer,Context} from './chatPlan'
import {compactQuestion} from './questionText'
import {endpointName} from './spatial'

const coffeeWord=/커피(?:숍|샵|집|전문점)?|카페|까페/
const business=/창업|개업|입지|출점|설치|오픈|개점|차리|차릴|차려|열고싶|열까|열면|열어볼|열기좋|자리(?:가|를)?추천|상권|가게를?낼/
const protectedUse=/매출|이익|대박|수익|장사잘|유동인구|임대료|월세|돈벌|무조건|확실|성공률/
const scopeHelp='지도 중심이나 지명 한 곳을 알려 주세요. “서울역과 용산역 중 카페 입지 비교”처럼 두 곳도 비교할 수 있습니다.'
const safeName=(name:string)=>endpointName(name.replace(/\s*(?:근처|주변|부근|인근|근방|주위|옆|쪽)(?:에|에서|의)?$/,'').trim())

// 경쟁점 분포만 비교한다. 장소가 아닌 요청 문장은 주소 검색으로 넘기지 않는다.
export function sitingRequest(input:string,context:Context):Answer|undefined{
  const q=input.replace(/\s/g,'')
  if(!coffeeWord.test(q)||!business.test(q))return
  const explain=(text:string):Answer=>({reply:{text,suggestions:['지도 중심 카페 입지 분석','서울역과 용산역 중 카페 입지 비교']}})
  if(protectedUse.test(q))return explain('매출이나 수익성은 예측할 수 없어요. 주변에 같은 업종이 적은 방향이나 후보 두 곳의 카페 수를 비교할 수 있습니다.')
  if(/\d|반경|이내|추천해준|우리집|내위치|도보|자동차|지하철|버스|병원|대피소/.test(q))return explain('카페 입지 비교는 기준점마다 반경 500m의 카페 분포만 봅니다. '+scopeHelp)
  const token=input.match(/커피\s*(?:숍|샵|집|전문점)?|카페|까페/)
  if(!token)return explain(scopeHelp)
  const head=input.slice(0,token.index).trim().replace(/^(?:그러면|그럼|혹시)\s*/,'')
    .replace(/(?:어디(?:에|서)?|어느\s*(?:쪽|곳|지역)(?:에|이)?|어떤\s*곳에?)\s*$/,'').trim()
    .replace(/\s*(?:중에서|중|중에|사이에서)\s*$/,'').trim()
  const tail=input.slice(token.index!+token[0].length)
  if(/(?:역|동|구|읍|면|시청)(?:에서|쪽|에|주변|근처)|대전|제주|서울|부산|대구|광주|울산|인천/.test(tail.replace(/\s/g,'')))return explain(scopeHelp)
  const plan={tool:'place' as const,near:'카페' as const,radius:500,siting:true}
  const parts=head.split(/\s*(?:이랑|하고|,|(?<=[역동청구시])(?:와|과|랑))\s*/)
  if(parts.length>2)return explain(scopeHelp)
  try{
    if(parts.length===2){
      const [a,b]=parts.map(safeName)
      if(a===b||[a,b].some(name=>['여기','거기'].includes(name)))return explain(scopeHelp)
      return {query:input,assembled:true,plan:{...plan,a,b}}
    }
    const here=/^(?:지금)?(?:이|여기서?|이곳|이쪽|지도\s*중심)?(?:\s*(?:에|근처|주변|부근|인근|근방|주위)(?:에|에서)?)?$/.test(head)
    if(!head&&/^(?:그럼|그러면)/.test(q)&&context.nearby){
      const selected=context.nearby.center
      return {query:input,assembled:true,plan:{...plan,selected,a:selected.title}}
    }
    const a=here?'':safeName(head)
    return {query:input,assembled:true,plan:{...plan,a}}
  }catch{return explain(scopeHelp)}
}

export function personalFacility(input:string):Answer|undefined{
  const q=input.replace(/\s/g,'')
  const request=q.match(/^(?:혹시)?(?:지금|현재)?(?:내|제|나의|저의)(?:위치(?:에서|로부터|기준)?|주변|근처)(.*)$/)
  if(!request||/취소|말고|빼고|공유|추적|전송|삭제|아니|입원|거주|우리집|하지마|근무|연락처/.test(q))return
  const types=['병원','대피소','카페','편의점','약국'].filter(t=>request[1].replace(/커피(?:숍|샵|전문점)?/,'카페').includes(t))
  if(types.length!==1)return
  const limit=facilityLimit(q)
  if(limit)return limit
  const term=types[0]
  if(term==='병원'||term==='대피소')
    return {reply:{text:'반경은 100m부터 3km까지 지정할 수 있어요. “내 위치에서 500m 이내 '+term+' 찾아줘”처럼 한 가지 시설과 거리를 확인해 주세요.'}}
  return {reply:{text:'내 위치를 한 번 확인하고 지도가 이동한 뒤 “주변 '+term+'”으로 다시 물어보세요. 기기 위치를 쓰지 않고 현재 지도 중심에서 찾을 수도 있어요.',
    suggestions:['내 위치 조회','지도 중심 주변 '+term]}}
}

export function facilityLimit(input:string):Answer|undefined{
  const q=compactQuestion(input)
  if(/응급실|응급환자|긴급구조|구급차/.test(q))
    return {reply:{text:'긴급 상황이면 119에 연락하세요. 실시간 응급실 수용 여부는 확인할 수 없습니다.',source:'응급실'}}
  // 위치 자료만으로 운영 상태를 알 수 없다. 일반 검색과 기기 AI에 같은 기준을 적용한다.
  const open=/문을?(?:열|연|여는|닫)|열려|지금(?:여는|열린)|영업|24시간|운영중|운영시간/.test(q)
  if(/병원|의원/.test(q)&&(open||/진료중|지금진료|야간진료|치료|처방|입원가능|수용가능/.test(q)))
    return {reply:{text:'현재 진료·수용 여부는 확인할 수 없습니다. 의료기관에 확인하세요. 긴급 상황이면 119에 연락하세요.',source:'병원'}}
  if(/대피소|대피시설|대피장소/.test(q)&&(open||/지진|화학|민방위|수해|홍수|폭우|침수|산불|공습|안전|개방|대피해도|가도돼|수용/.test(q)))
    return {reply:{text:'재난 종류에 따라 대피시설이 달라요. 국민안전24의 대피시설과 현장 안내를 확인하세요. 개방 여부와 안전한 경로는 판단할 수 없습니다.',source:'대피소'}}
  if(open&&/근처|주변|인근|반경|약국|카페|커피|편의점|식당|주차장|도서관|주유소|영업|문열었|문연곳|지금열린|24시간/.test(q))
    return {reply:{text:'영업 여부와 영업시간은 제공되지 않습니다. 업소에 직접 확인하세요. 위치는 “근처 약국”처럼 검색할 수 있어요.'}}
  if(/병원|대피소/.test(q)&&/도보|걸어(?:가|갈|서)|보행|자전거|대중교통/.test(q))
    return {reply:{text:'도보·자전거·대중교통 경로는 지원하지 않습니다. 자동차 도로망으로 비교하려면 이동 수단을 다시 확인하세요.'}}
  if(/(?:커피|카페|병원|대피소|약국)(?:숍|샵|집)?(?:이랑|하고|와|랑|과|또는|이나|나|,)(?:커피|카페|병원|대피소|약국)/.test(q))
    return {reply:{text:'어떤 종류부터 찾을까요? 한 번에 한 종류를 선택해 주세요.',
      suggestions:/^(?:지금|현재)?(?:내|제)(?:위치|근처|주변)(?:에서|기준으로|기준)?(?:가장|제일)?(?:가까운)?(?:병원(?:이나|과|이랑|또는)대피소|대피소(?:나|와|랑|또는)병원)(?:가|이|는|은)?(?:어디야|찾아줘|알려줘)?[?？!]*$/.test(q)?
        ['내 위치 근처 병원','내 위치 근처 대피소']:undefined}}
}

// 명확한 시설과 질문 형식에만 적용해 병원 이름과 원래 지명을 보존한다.
export function nearWords(input:string){
  return input.replace(/\s/g,'')
    .replace(/^(?:뭐|어디|혹시)(?=주변|근처|인근|카페|커피|병원|대피소|약국|편의점)/,'')
    .replace(/^(?:지금|현재)?(?:이근처|여기서|여기|이곳에서|지도중심에서)(?:에서|에|서)?/,'주변')
    .replace(/근방|주위|부근/g,'근처')
    .replace(/(km|m|키로|킬로|미터)안쪽에?/i,'$1안에')
    .replace(/(km|m|키로|킬로|미터)이내의/i,'$1이내')
    .replace(/(이내|안에|내에)에?있는/,'$1')
    .replace(/^가까운(?:데|곳)(?:에서|에)?(?=[가-힣])/,'근처')
    .replace(/젤(?=가까|가깝)/,'제일')
    .replace(/(주변|근처|인근)(?:에)?어디에/,'$1')
    .replace(/(?:추천)?부탁(?:해|해요|합니다)$/,'찾아줘')
    .replace(/(?:은|는)?어디에?있나요$/,'')
    .replace(/있을까(?:요)?$/,'있어')
    .replace(/(?:커피|아메리카노|라떼)(?:를)?(?:한잔)?(?:마시고싶|하고싶|마시고싶은데)(?:어|어요|다|은데)?$/,'카페')
    .replace(/(중(?:에서)?)?(제일|가장)가까운곳(?:좀)?(?:알려|찾아|보여)줘$/,'$1$2가까운곳')
    .replace(/(주변|근처|인근)(?:에서|에)?(?:주변|근처|인근)?(?:어떤)?/,'$1')
    .replace(/(?:기준으로|에서)어떤/,'주변')
    .replace(/(?:커피|아메리카노|라떼)(?:를)?(?:한잔)?(?:마실|마시기|먹을)(?:만한|수있는|좋은)?(?:곳|데)(?:가)?/,'카페')
    .replace(/(?:커피샵|커피전문점)/,'커피숍')
    .replace(/책(?:을)?빌릴(?:수있는|만한)(?:곳|데)(?:가)?/,'도서관')
    .replace(/차(?:를)?(?:세울|세워둘)(?:수있는|만한)?(?:곳|데)(?:가)?/,'주차장')
    .replace(/기름(?:을)?넣을(?:수있는|만한)?(?:곳|데)(?:가)?/,'주유소')
    .replace(/(?:커피|아메리카노|라떼)한잔(?:할만한|할|마실만한)(?:데|곳)/,'카페')
    .replace(/(?:하나|한곳)(?=좀|알려|보여|찾아)/,'')
    .replace(/(?:이|가|는|은)?(?:중에서|중)?(?:어디가|어느곳이|어떤곳이)?(?:제일|가장)?(?:가까워|가깝|가까운곳|가까운거|가까운지)(?:은|이|나요|요|죠|니|어디야|알려줘|곳|까|지|어디인가요)?$/,'')
    .replace(/(?:은|는|이|가)?(?:어디인가|어딘가|어디있|어디예|어디에|어디죠)(?:요|어|나요)?$/,'')
    .replace(/(?:추천해|알려|보여|찾아)(?:줄래요?|주세요|줘요?)$/,'찾아줘')
}
