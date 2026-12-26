import type {XY} from '../../core/geo'
import {places} from '../scene/sceneTime'
import type {GroundMode} from '../terrain/terrain'
import {landmarks} from './chatAnalysis'
import {compactQuestion,screenSubject,spokenRequest,terrainQuestion} from './questionText'

export type TerrainPlan={mode:GroundMode,title:string,point?:XY,interval?:number}
type Reply={plan:TerrainPlan}|{help:string,suggestions?:string[]}
const targets=new Map<string,{title:string,point:XY}>()
for(const [title,point] of Object.entries(places)){
  if(title==='전국')continue
  targets.set(title.replaceAll(' ',''),{title,point})
  const name=title.split(' ')[1]
  if(name&&!['시청','도심'].includes(name))targets.set(name,{title,point})
}
for(const [title,point] of Object.entries(landmarks))targets.set(title,{title,point})
const keys=[...targets.keys()].sort((a,b)=>b.length-a.length)

const tips={help:'기준 위치와 분석 한 가지를 알려 주세요. 등고 간격은 10·20·50·100 m입니다. 다른 장소는 먼저 검색한 뒤 “거기 등고선 보여 줘”라고 물어보세요.',
  suggestions:['한라산 3D 등고선','현재 지도 경사도']}
const first={help:'먼저 장소를 찾거나 지형을 선택하세요. “여기”는 지도 중심이고 “거기”는 직전 지점입니다.'}
const map={title:'현재 지도 중심'}

// 지명은 전국 지형 메뉴의 기준점 또는 승인한 분석의 위치만 쓴다. 모르는 장소를 지도 중심으로 바꾸지 않는다.
export function terrainPlan(input:string,previous?:XY,last?:TerrainPlan):Reply|undefined{
  if(!input||input.length>160||/[\x00-\x1f<>{}@;]/.test(input))return
  const original=compactQuestion(spokenRequest(input))
  const q=original.replace(/^(?:그럼|그러면|이번엔|이번에는|그렇다면)[,，]?/,'')
  const adjustment=/^(?:(?:등고선?|등고선의)?간격(?:은|을|만)?)?\d+(?:m|미터)(?:간격)?(?:으로|로)?(?:바꿔줘|변경해줘|해줘|다시|로봐줘)?$/i.test(q)
  const change=/^(?:[23]d|입체|평면)(?:로|으로)?(?:바꿔줘|변경해줘|해줘|다시|보여줘|볼래)?$/i.test(q)
  if(!/등고선|등고간격|지형|경사|고도|해발|표고|단면|누적(?:상승|하강)|가파른/.test(q)&&!(last&&(adjustment||change)))return
  if(/뜻|의미|설명|뭐야|뭔지|예시|차이|사용법/.test(q))return
  const contour=/등고선|등고간격|3d지형|입체지형|삼차원지형/i.test(q)
  const failed=contour||change||adjustment?tips:undefined
  if(/\d\s+\d/.test(input))return failed
  const key=keys.find(k=>q.startsWith(k))
  const back=q.match(/^(?:거기|그곳|그지점|직전위치|아까거기|같은곳|같은위치)/)?.[0]
  const prefix=key||back
  let rest=prefix?q.slice(prefix.length).replace(/^(?:에서|주변|근처|에|의|은|는)/,''):screenSubject(q)
  const here=!prefix&&(q!==rest||/^(?:지도중심|이지점|이지역)/.test(q))
  const anchor:{title:string,point?:XY}|undefined=key?targets.get(key)!:back?last??(previous&&{point:previous,title:'직전 위치'}):here?map:last??map
  if(!anchor)return first

  // 명시한 수치가 단 하나이고, 간격을 뜻하는 경우에만 분리한다. 다른 수치나 조건은 남아 전체 일치를 막는다.
  const spacing=rest.match(/(?:등고간격|간격)?(?:을|은)?(100|50|20|10)(?:m|미터)(?:간격)?(?:으로|로|마다|씩)?/i)
  if(spacing&&spacing.index&&/[+\-.,\d]/.test(rest[spacing.index-1]))return tips
  if(spacing)rest=rest.replace(spacing[0],'')
  rest=rest.replace(/(?:좀)?(?:표시해줘|보여줘|그려줘|알려줘|열어줘|봐줘|보고싶어|볼래|바꿔줘|변경해줘|해줘|다시)$/,'')
  let mode=terrainQuestion(rest)||terrainQuestion(prefix?rest:q)
  if(!mode&&/^(?:3d|입체|삼차원)(?:로|으로)?(?:지형)?(?:의)?등고선(?:을|도|이)?$/i.test(rest))mode='relief'
  if(!mode&&/^(?:(?:2d|평면)(?:로|으로)?등고선(?:을|도)?|등고선(?:을|도)?(?:2d|평면|지도)(?:로|으로)?)$/i.test(rest))mode='contour'
  if(!mode&&/^경사(?:도|율)?(?:는|은|가|이|도)?(?:어때|얼마나돼|얼마야|몇도야)?$/.test(rest))mode='slope'
  if(!mode&&/^(?:해발|고도|표고)(?:는|은|가|이|도)?(?:어때|얼마나돼|얼마야)?$/.test(rest))mode='elevation'
  if(last&&change)mode=/^(?:3d|입체)/i.test(q)?'relief':'contour'
  if(adjustment&&spacing&&!rest&&last)mode=last.mode==='relief'?'relief':'contour'
  if(!mode){
    if(adjustment&&!last)return first
    return failed??(prefix||/경사도|표고|해발고도/.test(q)?tips:undefined)
  }
  const lines=mode==='relief'||mode==='contour'
  if(spacing&&!lines)return tips
  const interval=lines?(spacing?Number(spacing[1]):anchor===last?last?.interval??20:20):undefined
  return {plan:{title:anchor.title,point:anchor.point,mode,interval}}
}
