import {feature,type XY} from '../../core/geo'
import type {RoadOutcome,RoadPath} from '../roads/publicGraph'
import type {createRoadClient} from '../roads/roadClient'
import type {Facility,LocalSearch} from './nearby'
import {facilityLimit} from './facilityIntent'
import {compactQuestion,spokenRequest} from './questionText'
import {sensitive} from './chatPlan'

export type RoadQuestion={query:string,term:Facility,radius:number}
export type FacilityRoute={title:string,detail?:string,straight:number,path:RoadPath}
export type RoadComparison={summary:string,routes:FacilityRoute[],unresolved:{title:string,reason:string}[]}

// 내 위치를 출발지로 명시한 단일 시설 요청만 허용한다. 익숙하지 않은 수식어는 버리지 않는다.
export function roadQuestion(query:string):RoadQuestion|undefined{
  if(query.length>160||sensitive(query)||facilityLimit(query)||/[\x00-\x1f<>]|\d\s+\d/.test(query))return
  const q=compactQuestion(spokenRequest(query))
    .replace(/^(?:가장|제일|젤)?가까운(병원|대피소)(?:을|를)?((?:내|제)위치(?:에서|기준으로|기준))/,'$2가까운$1')
  const from=q.match(/^(?:혹시)?(?:지금|현재)?(?:내위치|제위치|내주변|제주변|내근처|제근처|내가있는곳|제가있는곳|현위치|현재위치)(?:를?기준(?:으로)?|에서|로부터|주변|근처|인근)?(?:에)?/)
  if(!from)return
  let rest=q.slice(from[0].length)
  const amount=rest.match(/(?:반경)?(\d{1,4}(?:\.\d{1,2})?)(km|미터|m|킬로미터|키로|킬로)(?:안[에의]?|이내[에의]?|내[에의]?)?/i)
  const radius=amount?(/^(m|미터)$/i.test(amount[2])?Number(amount[1]):Math.round(Number(amount[1])*1000)):1000
  if(radius<100||radius>3000||!Number.isInteger(radius))return
  if(amount)rest=rest.replace(amount[0],'')
  const term=rest.match(/병원|대피소/)?.[0]
  if(term!=='병원'&&term!=='대피소')return
  rest=rest.replace(term,'').replace(/(?:도로최단거리|도로거리|자동차로|자동차|도로로|도로|차량으로|차로|가장|제일|젤|가까운|가까워요?|가깝나요|가까이|가까울까|근처|주변|인근|어디가|어디야|어디죠|어디인가요|어딘가요|어디에|어딘지|어디|위치|가는길|길(?=좀?(?:알려|찾아|보여))|최단거리|최단|거리|경로|길찾기|지도에|지도|비교|찾아|알려|보여|가르쳐|표시|검색|추천|한곳|있는|곳|있나요|있어|주실래|주시겠어요|주세요|줄래|쥐|줘|해|까지|중|좀|은|는|이|가|을|를|들|에|랑|으로|로|요)/g,'')
  if(rest)return
  return {term,radius,query}
}

type Candidates=LocalSearch['found']
type Search=(targets:XY[])=>Promise<RoadOutcome[]>

// 워커의 기존 9곳 제한을 지키며 직선거리로 미리 순위를 잘라내지 않는다.
export async function rankFacilities(found:Candidates,partial:boolean,paths:Search,signal:AbortSignal):Promise<RoadComparison>{
  signal.throwIfAborted()
  if(partial||found.length>90)throw Error('검색 상한을 넘거나 후보가 90곳보다 많습니다. 반경을 줄여 전체 후보를 다시 비교하세요.')
  const routes:FacilityRoute[]=[],unresolved:RoadComparison['unresolved']=[]
  let origin:XY|undefined
  for(let i=0;i<found.length;i+=9){
    const batch=found.slice(i,i+9)
    const results=await paths(batch.map(item=>item.point))
    signal.throwIfAborted()
    if(results.length!==batch.length)throw Error('도로 분석 건수가 맞지 않습니다.')
    results.forEach((path,j)=>{
      const {title,detail,meters}=batch[j]
      if('error' in path)unresolved.push({title,reason:path.error})
      else if(Math.max(path.startGap,path.endGap)>150)unresolved.push({title,reason:'도로 연결점이 150 m보다 멉니다.'})
      else{
        origin??=path.line[0]
        if(origin[0]!==path.line[0][0]||origin[1]!==path.line[0][1])
          throw Error('비교 경로의 출발점이 달라 순위를 표시할 수 없습니다.')
        routes.push({title,detail,straight:meters,path})
      }
    })
  }
  routes.sort((a,b)=>a.path.meters-b.path.meters||a.title.localeCompare(b.title,'ko'))
  const tied=routes.filter(e=>e.path.meters===routes[0].path.meters).length
  const summary=!found.length?'명칭 검색 결과가 없습니다. 반경을 넓혀 보세요.':
    !routes.length?'계산할 수 있는 경로가 없어 최단 판단을 보류합니다.':
    (unresolved.length?'일부 후보의 도로가 연결되지 않아 전체 최단 판단은 보류합니다. ':'')+
    (tied>1?'계산한 최단거리 동률 '+tied+'곳입니다.':(unresolved.length?'비교 가능한 후보 중 ':'검색 후보 중 ')+'도로 최단 · '+routes[0].title)
  const offset=routes[0]?.path
  const note=offset?.alternateStart?'\n가장 가까운 노드의 연결이 제한되어 '+offset.startGap+' m 떨어진 도로에서 모두 출발합니다. 그곳까지 이동 가능한지 확인하세요.':''
  return {summary:summary+note,unresolved,routes}
}

// 같은 출발 노드를 모든 묶음에 고정한다. 기기 위치와 지정 장소에서 같은 비교 규칙을 사용한다.
export function compareRoads(search:LocalSearch,roads:ReturnType<typeof createRoadClient>,signal:AbortSignal,message:(s:string)=>void){
  const {found,partial,center}=search
  let n=0
  return rankFacilities(found,partial,targets=>{
    n+=targets.length
    message('자동차 도로 최단거리 계산 중 · '+n+' / '+found.length+'곳')
    return roads.paths(center.point,targets,signal,message,true)
  },signal)
}

// 이미 계산한 목록의 경로만 전환한다. 새 목적지나 다른 출발지가 섞이면 재사용하지 않는다.
export function roadChoice(input:string){
  if(/\d\s+\d/.test(input))return
  const q=compactQuestion(spokenRequest(input))
  const match=q.match(/^(?:그럼|이번엔)?(?:(\d{1,2})번(?:째)?|(첫|두|세|네|다섯)번째)(?:의)?(?:도로)?경로(?:를|로|도)?(?:지도에)?(?:바꿔줘|보여줘|표시해줘|볼래|봐줘)?$/)
  if(match)return match[1]?Number(match[1]):['첫','두','세','네','다섯'].indexOf(match[2])+1
}

// 지도에는 도로망의 연결점만 그린다. 기기의 원본 좌표나 미연결 구간을 경로에 덧붙이지 않는다.
export function routeRows({path:{line}}:FacilityRoute){
  return [feature({type:'LineString',coordinates:line},{osm:true,analysisLine:true}),
    feature({type:'Point',coordinates:line[0]},{terminal:'start'}),
    feature({type:'Point',coordinates:line[line.length-1]},{terminal:'end'})]
}
