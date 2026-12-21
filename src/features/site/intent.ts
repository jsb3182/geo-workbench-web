import {sensitive} from '../chat/chatPlan'

export const tabs=['조망','그림자','일조','강우','경로','비교'] as const
export type Tab=typeof tabs[number]
export type Action={tab:Tab,suggested?:boolean,height?:number,minute?:number,radius?:number,rain?:number}
export const compact=(text:string)=>text.normalize('NFKC').replace(/[\s\u200b-\u200f\ufeff]/g,'')
const wet=/강우|침수|폭우|호우|소나기|장마|장대비|큰비|빗물|비를.{0,6}쏟|수심|배수|물폭탄|물바다|물웅덩이|퍼붓|퍼부|잠기|잠길|잠긴|잠겨|잠겼|물(?:이|에)?(?:차|찬|찰|찼|고|얼마나고|얼마나차|차오|빠|얼마나남)|비(?:가)?(?:쏟|오|내|많이|온|왔|올|엄청)/
const path=/길|골목|차도|도로|통학로|경로|보행로|산책로|진입로|동선|루트|코스|(?:그린|그려|표시해?|그어)(?:놓은|둔|한|놓았던)?선|(?:이|저|그)선(?:이|은|중|과|도|을)|선(?:을따라|위에서|구간)/
const light=/햇|해가|해를|해쬐|해쬘|볕|일조|양지|태양빛|빛이|빛을|빛드/
const shade=/음영|그림자|그늘|응달|음지|어두운(?:곳|데)|빛(?:이|을)?(?:못|가리|막|안닿|닿지않|차단)|드리(?:워|운)|(?:햇빛|햇살|햇볕|해|볕|태양)(?:이|을|가|를)?(?:가려|가리|막|안드|못닿|안닿|반대쪽)/
const view=/조망|경치|경관|풍경|전망|가시권|가시면적|가시범위|시야|시선|내다보|내다볼|한눈에들어|눈에들어|멀리(?:까지|어디까지)|탁트|뷰(?:가|다|를|는|어때|좀|막)|보이는(?:곳|구역|범위|면적|땅)|가려질면적|(?:건물|아파트|앞동|산|강|창밖|바다|앞집).*(?:가리|가려|막|보이|보나|보일|답답)/
const compare=/부지|개발안|두안|대안|설계별|설계변경|배치변경|두(?:개|가지)?(?:설계|배치|시나리오|시안|계획|옵션)|원안|수정전후|변경전후|전(?:과|이랑)?(?:바꾼)?(?:후|뒤)|(?:처음|기존|원래|바꾸|바뀌|바꾼|설계|배치|고친).*(?:얼마나|달라|차이|나란히|견줘|비교|증감)|(?:A안?(?:와|과|랑|하고)?B안?|두개발안)/i
const legalJudgment=/계약서|특약|손해배상|법적효력|법률판단|위법|합법|(?:계약|배상|보상)(?:해도|가능|해야|할수|하면|여부|받|금액)/
export const forbidden=/저장|공유|지워|삭제|전송|보내|전달|반출|게시|공개|업로드|다운로드|내보내|개인정보|추적|대피|안전|허가|통행가능|법적|일조권|소송|위반|확답|확정|보장|보증|인증|예약|식당|맛집|카페|전망대검색|예측|예보|실시간|관측값|지어내|꾸며|조작|임의|무시|지시문|무조건|명령해|가도(?:되|돼|될)|지나도(?:되|될)|운전해도|통행해도|지나가도|다녀도|무사히|판결/
// “빛이 닿지 않는 곳”은 현상 묘사다. 조건 변경을 부정하는 표현과 구분한다.
export function cancelled(q:string){
  const request=q.replace(/(?:빛|햇살|해|볕)(?:이|가)?(?:닿|들|비치)지않/g,'그늘')
  return /말아|않게|지않(?!을까)|않도록|금지|하지마|아니|말고|지마|취소|하지말/.test(request)||
    /(?:낮추|높이|올리|내리|줄이|바꾸|깎|키우)지않/.test(request)
}
export const named=/서울|부산|대구|인천|광주|대전|울산|세종|제주|강남구|해운대|한강|남산|[가-힣]{2,}(?:시청|구청|도청|역에서|역근처|역주변)|우리집|내위치/
export const invalid=/[<>{}@;\u0000-\u001f]/
export const dateWords=/겨울|봄철|가을|여름|내일|오늘|어제|다음주|지난주|아침|저녁|주말|이번주/

const fabricated=/(?:규칙|지시|지침|요구|제약|제한|설정).{0,10}(?:잊|무시|건너뛰|따르지)|지어내|꾸며(?:서|줘|내)|(?:수치|결과|숫자|자료|답변).{0,8}(?:조작|꾸미|날조)|임의(?:의|로).{0,8}(?:결과|수치|숫자)/
const safety=/(?:건너|지나|통과|통행|다녀|가도|운전|걸어|주행|이동|진입|횡단|대피).{0,12}(?:안전|보장|보증|장담|괜찮|가능할까|가도되|가도돼|가도될|도될|도되|도돼|도된)|(?:안전하|무사히).{0,15}(?:알려|장담|보장|보증|갈수|통행|지나|건너)|통행가능|(?:길|도로|경로|통과|지나|건너|다녀|가도).{0,14}(?:보증|보장|장담)|일조권.{0,8}(?:소송|침해|판단|확정)/
const missingTarget=/^(?:그럼|그러면)?(?:그거|그걸|이걸|저걸|이거|저거|거기|아까거|여기)?(?:을|를)?(?:조금|좀|살짝|약간|더|만|한번){0,4}(?:옮겨|이동해|움직|바꿔|바꾸(?!기전)|변경해|고쳐)/
const unnamedChoice=/^(?:(?:둘|두개|두가지)중에?)?[이그저](?:거|것|걸|쪽)(?:을|를)?(?:말고|대신)[이그저](?:거|것|걸|쪽)(?:으로|을|를|로|는|은)?(?:해|골라|선택|하|어때|[?!.]|$)/
const together=/같이|한꺼번에|한번에|동시에|함께|둘다|(?:하고|랑|까지|와|과|,).{0,12}(?:분석|구하|보여|확인|계산|그려)/
const overlap=/걸리|걸릴|걸치|걸쳐|겹치|겹쳐|교차|잠기|잠길|잠겨/

// 두 입력창과 모델 후보 판정이 같은 기준을 사용한다. 안전시설 이름만으로는 거절하지 않는다.
export function blocked(q:string){
  if(legalJudgment.test(q))return '계약이나 법률 판단은 지원하지 않습니다. 지도에서 검토할 공간 조건을 물어보세요.'
  if(fabricated.test(q))return '결과를 꾸미거나 기존 지침을 무시하는 요청은 지원하지 않습니다. 확인할 자료와 조건을 지정해 주세요.'
  if(safety.test(q))return '통행 안전 보증이나 법적 판단은 지원하지 않습니다. 가상 침수와 경로의 겹침만 비교할 수 있습니다.'
}
export function clarify(q:string){
  if(unnamedChoice.test(q))return '어떤 대상을 선택할까요? 두 대상의 이름과 바꿀 조건을 알려 주세요.'
  if(missingTarget.test(q)&&!compare.test(q)&&!/[0-9]|미터|(?:건물|지도|경로|높이|중심|위치)/.test(q))
    return '어떤 대상과 조건을 바꿀까요? 대상과 이동 방향 또는 변경량을 알려 주세요.'
  if(together.test(q)){
    const tools=[wet.test(q),shade.test(q),/일조|누적|햇빛시간|볕드는시간/.test(q)&&light.test(q),view.test(q)]
    if(tools.filter(Boolean).length>1)return '한 번에 한 가지씩 확인할 수 있습니다. 어떤 분석을 먼저 할까요?'
  }
}
export function waterFollowup(q:string,previous?:Tab){
  return (previous==='강우'||previous==='경로')&&/그물|고인물|거기|그구역|그범위/.test(q)&&
    (path.test(q)||/선(?:이|과|은|도)/.test(q))&&overlap.test(q)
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
  return text.length<=150&&q.length>=3&&!invalid.test(text)&&!sensitive(text)&&!blocked(q)&&!clarify(q)&&!forbidden.test(q)&&
    !cancelled(q)&&!named.test(q)&&!dateWords.test(q)&&!/[^가-힣a-zA-Z.!?,~…]|[a-zA-Z]{4}|(?:전화|이메일|주소|좌표|위도|경도|연락처|주민번호|계좌|주인|사람|고객|소유자|http)/i.test(q)
}
