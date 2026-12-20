import {sensitive} from '../chat/chatPlan'

export const tabs=['조망','그림자','일조','강우','경로','비교'] as const
export type Tab=typeof tabs[number]
export type Action={tab:Tab,suggested?:boolean,height?:number,minute?:number,radius?:number,rain?:number}
export function siteTopic(text:string):Tab|undefined{
  if(/진입로|(?:길|도로|경로).*(?:침수|잠기|물이차)|침수.*(길|경로)/.test(text))return '경로'
  if(/그림자|그늘|어두운곳|해를가리|빛을막/.test(text))return '그림자'
  if(/일조|햇빛|볕|해가잘?드는|양지/.test(text))return '일조'
  if(/조망|가시권|가시면적|시야|내다보|내다볼|(?:건물|아파트).*(?:가리|막|보이|보나)|산이보이/.test(text))return '조망'
  if(/강우|침수|비가(?:오|내|많이)|빗물|물이(?:차|고|얼마나고)|수심/.test(text))return '강우'
  if(/부지|개발안|두안|대안|설계별/.test(text))return '비교'
}
type Model=(q:string)=>Promise<string>
export async function interpret(query:string,height:number,selected:boolean,model?:Model,active?:string):Promise<Action>{
  const q=query.trim().replace(/\s+/g,'')
  if(!q||q.length>150||sensitive(query)||/저장|공유|삭제|전송|대피|안전|인허가|허가|통행가능|법적|정확한예측|내보내/.test(q))
    throw Error('이 창에서는 분석 조건만 바꿉니다. 자료 저장은 검토 후 직접 선택하세요.')
  if(/겨울|봄철|가을|여름|내일|오늘|어제|다음주|지난주|아침|저녁|주말|이번주/.test(q)||/오전|오후/.test(q)&&!/\d+시/.test(q))
    throw Error('분석 날짜와 한국 시각을 직접 지정한 뒤 질문해 주세요.')
  const explicit=[...q.matchAll(/([AB])안/gi)].map(m=>m[1].toUpperCase())
  if(explicit.some(n=>n!==active)||/(?:말아|않|금지|하지마|아니|말고|지마|취소)/.test(q))
    throw Error('현재 안과 변경할 조건을 확인하세요. 변경은 선택한 안에만 적용됩니다.')
  const h=q.match(/(\d+(?:\.\d+)?)(?:m(?!m)|미터)(?:만|를|로|씩)?(낮|높|올|내|줄|상향|하향|변경|설정|해)/i)
  const t=q.match(/(오전|오후)?(\d{1,2})시(?:(\d{1,2})분)?/)
  const r=q.match(/반경(\d+)(?:m|미터)/i),rain=q.match(/(\d+(?:\.\d+)?)mm/i)
  if(/[-−]\d|층|여러|모두바꿔/.test(q))throw Error('하나의 대상을 선택하고 양의 수와 단위를 사용하세요.')
  const result:Action={tab:siteTopic(q)??(r?'조망':rain?'강우':t?'그림자':'비교')}
  if(h){
    if(!selected||/몇|어느/.test(q))throw Error('먼저 가상 건물 한 동을 그리고 수정할 안을 선택하세요.')
    const n=Number(h[1])
    result.height=/낮|내|줄|하향/.test(h[2])?height-n:/높|올|상향/.test(h[2])?height+n:n
    if(!(n>0&&result.height>=1&&result.height<=300))throw Error('변경 후 높이는 1~300 m입니다.')
  }
  if(t){
    const hh=Number(t[2]),mm=Number(t[3]||0)
    if(mm>59||hh>23||t[1]&&(!hh||hh>12))throw Error('시각을 확인하세요.')
    result.minute=(t[1]?hh%12+(t[1]==='오후'?12:0):hh)*60+mm
  }
  if(r)result.radius=+r[1]
  if(rain)result.rain=+rain[1]
  if(/\d/.test(q.replace(h?.[0]??'','').replace(r?.[0]??'','').replace(t?.[0]??'','').replace(rain?.[0]??'','')))
    throw Error('해석하지 못한 수치가 있습니다. 한 번에 한 조건씩 입력하세요.')
  if(!h&&!t&&!rain&&!r&&!siteTopic(q)){
    if(!model)throw Error('조망·그늘·일조·강우·경로 또는 비교할 조건을 알려주세요.')
    const tool=(await model(query)).trim()
    const tab=tabs.find(a=>a===tool)
    if(!tab)throw Error('분석 도구를 특정할 수 없습니다. 조건을 더 알려주세요.')
    result.tab=tab
    result.suggested=true
  }
  return result
}
