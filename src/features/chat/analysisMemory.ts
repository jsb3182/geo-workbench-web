import type {Answer,Context,Pair,Place} from './chatPlan'
import {followUp} from './dialogue'
import {chooseNearby,type Nearby} from './nearby'
import {understand} from './spatial'

type Entry={
  path?:{pair:Pair,method:Context['method']}
  point?:Place
  nearby?:Nearby
}

const missing=():Answer=>({reply:{text:'최근 분석 6건에 해당 기록이 없습니다. 장소나 경로를 다시 지정해 주세요.'}})
const pointTask=/^(?:좌표|위치|위경도|경위도|(?:반경|반지름|버퍼)(?:\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?|[일이삼사오육칠팔구십백천만반]{1,9})(?:km|m|미터|킬로미터|키로|킬로))$/i

function copy({point,title}:Place):Place{return {point:[...point],title}}

// 현재 탭의 대화마다 별도 생성한다. 질문 원문·필지 레이어·도형은 복사하지 않는다.
export function analysisMemory(){
  const history:Entry[]=[]
  const dropped=new Set<keyof Entry>()

  function remember({pair,method,nearby,previous}:Context){
    const entry:Entry={}
    if(pair)entry.path={pair:[copy(pair[0]),copy(pair[1])],method}
    if(nearby)entry.nearby={center:copy(nearby.center),items:nearby.items.slice(0,5).map(p=>({...copy(p),meters:p.meters}))}
    if(previous&&!pair&&!nearby)entry.point={point:[...previous],title:'이전 위치'}
    history.push(entry)
    if(history.length>6){
      const removed=history.shift()!
      for(const key of Object.keys(removed) as (keyof Entry)[])dropped.add(key)
    }
  }

  function clear(){
    history.length=0
    dropped.clear()
  }

  function read<K extends keyof Entry>(key:K,first:boolean):Entry[K]{
    // 첫 기록이 밀려났다면 남은 기록을 첫 결과로 잘못 해석하지 않는다.
    if(first&&dropped.has(key))return
    const rows=first?history:[...history].reverse()
    return structuredClone(rows.find(row=>row[key])?.[key])
  }

  function recall(input:string):Answer|undefined{
    if(input.length>160||/[\x00-\x1f]|\d\s+\d/.test(input))return
    const q=input.replace(/\s/g,'').replace(/[?？!.]+$/,'')
    const time=q.match(/^(?:그럼|그러면)?((?:맨)?처음|첫번째|아까|조금전|이전|방금|직전|마지막)(?:에|의)?(?:그)?(.+)$/)
    if(!time)return
    const first=/처음|첫번째/.test(time[1])
    const request=time[2].replace(/(?:좀)?(?:알려|보여|그려|계산해|해)(?:줘요?|주세요|줄래요?)$/,'')

    const trip=request.match(/^(?:찾은|계산한|조회한)?(?:경로|구간|두지점|두장소|두곳|두점)(?:사이)?(?:의|을|를|은|는)?(.+)$/)
    if(trip){
      const reverse=/^(?:거꾸로|반대로|방향바꾸기|방향바꿔줘)$/.test(trip[1])
      const mode=followUp(trip[1])
      if(!reverse&&(!mode||!('pair' in mode)))return
      const saved=read('path',first)
      if(!saved)return missing()
      const tool=mode&&'pair' in mode?mode.pair:saved.method
      const [a,b]=saved.pair
      const swap=reverse||(mode&&'reverse' in mode&&mode.reverse)
      const pair:Pair=swap?[b,a]:[a,b]
      return {query:input,choose:!tool,plan:{tool:tool??'route',a:pair[0].title,b:pair[1].title,pair}}
    }

    const choice=request.match(/^(?:검색한|찾은|조회한|주변검색(?:결과)?(?:중)?)(\d{1,2}번.*)$/)
    if(choice){
      try{
        const answer=chooseNearby(choice[1],read('nearby',first))
        if(answer&&'plan' in answer)return {...answer,query:input}
      }catch{
        return {reply:{text:'해당 주변 검색에 이 번호가 없습니다. 검색 결과와 번호를 다시 확인해 주세요.'}}
      }
      return
    }

    const location=request.match(/^(출발지|시작점|도착지|목적지|(?:찾은|검색한|조회한)(?:곳|장소|지점))(?:의|에서|기준(?:으로)?|중심으로)?(.+)$/)
    if(!location||!pointTask.test(location[2]))return
    const [,which,task]=location
    const single=/^(?:찾은|검색한|조회한)/.test(which)
    const selected=single?read('point',first):read('path',first)?.pair[/출발지|시작점/.test(which)?0:1]
    if(!selected)return missing()
    if(single)selected.title=first?'처음 찾은 곳':'최근 찾은 곳'
    const plan=understand('여기 '+task)
    return {query:input,plan:{...plan,a:selected.title,selected}}
  }

  return {remember,clear,recall}
}
