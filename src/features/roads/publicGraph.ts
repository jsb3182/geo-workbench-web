import TinyQueue from 'tinyqueue'
import type {XY} from '../../core/geo'

export type RoadPath={meters:number,line:XY[],startGap:number,endGap:number}
export type RoadOutcome=RoadPath|{error:string}
type Candidate={index:number,gap:number}
type Target={slot:number,ends:Candidate[],startLimit:number}
const invalid='도로망 형식을 확인할 수 없습니다.'
const missing='1.5 km 안에 연결할 도로가 없습니다. 도로 가까운 지점을 선택하세요.'
const same='두 지점이 같은 도로 노드에 연결됩니다. 직선거리로 확인하세요.'
const disconnected='두 지점 사이에 연결된 자동차 경로가 없습니다. 가까운 교차로로 다시 시도하세요.'
const inf=0xffffffff

export function pathBetween(g:Uint32Array,a:XY,b:XY):RoadPath{
  const result=pathsFrom(g,a,[b])[0]
  if('error' in result)throw Error(result.error)
  return result
}

export function pathsFrom(g:Uint32Array,a:XY,targets:XY[]):RoadOutcome[]{
  if(!Array.isArray(targets)||targets.length>9)throw Error('목적지는 최대 9곳까지 지정하세요.')
  const n=g[0],m=g[1],off=2+2*n,to=off+n+1,len=to+m
  if(!n||!m||g.length!==len+m||g[off]!==0||g[to-1]!==m)throw Error(invalid)
  for(let i=0;i<n;i++){
    if(g[off+i]>g[off+i+1]||g[2+i]>18000000||g[2+n+i]>9000000)throw Error(invalid)
  }
  for(let j=0;j<m;j++){
    if(g[to+j]>=n||!g[len+j]||g[len+j]===inf)throw Error(invalid)
  }
  function point(i:number):XY{return [g[2+i]/1e5,g[2+n+i]/1e5]}
  function candidates(p:XY){
    const list:Candidate[]=[]
    if(!Array.isArray(p)||p.length!==2||!Number.isFinite(p[0])||!Number.isFinite(p[1]))return list
    const [x,y]=p,cos=Math.cos(y*Math.PI/180)
    for(let i=0;i<n;i++){
      const dx=(g[2+i]/1e5-x)*cos,dy=g[2+n+i]/1e5-y
      const d=dx*dx+dy*dy
      if(d>(1500/111195)**2)continue
      // 가까운 12개만 보관한다. 반올림한 거리가 같으면 기존 노드 순서를 유지한다.
      const gap=Math.round(Math.sqrt(d)*111195)
      let pos=list.length
      while(pos&&list[pos-1].gap>gap)pos--
      if(pos<12){
        list.splice(pos,0,{index:i,gap})
        if(list.length>12)list.pop()
      }
    }
    return list
  }

  const results:RoadOutcome[]=Array.from(targets,()=>({error:missing}))
  if(!targets.length)return results
  const starts=candidates(a)
  if(!starts.length)return results
  let pending:Target[]=[]
  for(const [slot,b] of targets.entries()){
    const ends=candidates(b)
    if(!ends.length)continue
    if(ends[0].index===starts[0].index){results[slot]={error:same};continue}
    // 일방통행을 건너뛰지 않도록 출발·도착 대체 후보 모두 목적지별 직선거리의 1/4로 제한한다.
    const quarter=Math.hypot((a[0]-b[0])*.8,a[1]-b[1])*111195/4
    const endLimit=Math.min(ends[0].gap+180,quarter)
    pending.push({slot,ends:ends.filter((v,i)=>!i||v.gap<=endLimit),startLimit:Math.min(starts[0].gap+180,quarter)})
    results[slot]={error:disconnected}
  }
  if(!pending.length)return results
  const dist=new Uint32Array(n).fill(inf),prev=new Uint32Array(n)
  for(const origin of starts){
    const start=origin.index
    if(origin!==starts[0])pending=pending.filter(t=>origin.gap<=t.startLimit)
    if(!pending.length)break
    // 미해결 목적지가 남았으면 직전 탐색은 큐를 비웠다. 이미 닿은 출발 노드는 다시 탐색하지 않는다.
    if(dist[start]!==inf)continue
    const goals=new Set(pending.map(t=>t.ends[0].index))
    const queue=new TinyQueue<{i:number,d:number}>([],(a,b)=>a.d-b.d)
    dist[start]=0
    queue.push({i:start,d:0})
    while(queue.length){
      const {i,d}=queue.pop()!
      if(dist[i]!==d)continue
      if(goals.delete(i)&&!goals.size)break
      for(let j=g[off+i];j<g[off+i+1];j++){
        const next=g[to+j],alt=d+g[len+j]
        if(alt>=inf)throw Error(invalid)
        if(alt>=dist[next])continue
        dist[next]=alt
        prev[next]=i
        queue.push({i:next,d:alt})
      }
    }
    const unresolved:Target[]=[]
    for(const target of pending){
      const {slot,ends}=target
      const dest=ends.find(v=>dist[v.index]!==inf)
      if(!dest){unresolved.push(target);continue}
      if(dest.index===start){results[slot]={error:same};continue}
      const line:XY[]=[]
      for(let v=dest.index;v!==start;v=prev[v])line.push(point(v))
      line.push(point(start))
      results[slot]={meters:dist[dest.index]/10,line:line.reverse(),startGap:origin.gap,endGap:dest.gap}
    }
    pending=unresolved
  }
  return results
}
