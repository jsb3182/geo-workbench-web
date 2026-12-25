import TinyQueue from 'tinyqueue'
import type {XY} from '../../core/geo'

export type RoadPath={meters:number,line:XY[],startGap:number,endGap:number,alternateStart?:boolean}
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

function graphLayout(g:Uint32Array){
  const n=g[0],m=g[1],off=2+2*n,to=off+n+1,len=to+m
  if(!n||!m||g.length!==len+m||g[off]!==0||g[to-1]!==m)throw Error(invalid)
  for(let i=0;i<n;i++){
    if(g[off+i]>g[off+i+1]||g[2+i]>18000000||g[2+n+i]>9000000)throw Error(invalid)
  }
  for(let j=0;j<m;j++){
    if(g[to+j]>=n||!g[len+j]||g[len+j]===inf)throw Error(invalid)
  }
  return {n,off,to,len}
}

export type RoadSegment=[XY,XY]
export const segmentLimit=6000

// 오류 위치를 중심으로 동서·남북 약 700m씩 펼친 경위도 범위다.
export function nearbyBounds(center:XY){
  if(!Array.isArray(center)||center.length!==2||!Number.isFinite(center[0])||!Number.isFinite(center[1])||
      center[0]<124||center[0]>132.5||center[1]<32||center[1]>40)throw Error('주변 도로를 확인할 국내 위치를 선택하세요.')
  const [x,y]=center,dy=700/111195,dx=dy/Math.cos(y*Math.PI/180)
  return {west:x-dx,east:x+dx,south:y-dy,north:y+dy}
}

export function nearbySegments(g:Uint32Array,center:XY):RoadSegment[]{
  const {west,east,south,north}=nearbyBounds(center)
  const {n,off,to}=graphLayout(g)
  const lines:RoadSegment[]=[],seen=new Set<string>()
  // 노드가 둘 다 밖에 있는 긴 도로도 남기기 위해 각 축의 교차 구간을 구한다.
  for(let i=0;i<n;i++){
    const x=g[2+i]/1e5,y=g[2+n+i]/1e5
    for(let j=g[off+i];j<g[off+i+1];j++){
      const k=g[to+j],u=g[2+k]/1e5,v=g[2+n+k]/1e5
      if(x<west&&u<west||x>east&&u>east||y<south&&v<south||y>north&&v>north)continue
      const dx=u-x,dy=v-y
      if(!dx&&!dy)continue
      let from=0,end=1
      if(dx){
        from=Math.max(from,((dx>0?west:east)-x)/dx)
        end=Math.min(end,((dx>0?east:west)-x)/dx)
      }
      if(dy){
        from=Math.max(from,((dy>0?south:north)-y)/dy)
        end=Math.min(end,((dy>0?north:south)-y)/dy)
      }
      if(from>=end)continue
      // 서로 다른 노드 번호가 같은 좌표를 나타내기도 한다. 방향과 무관하게 한 번만 그린다.
      const key=x<u||x===u&&y<v?x+','+y+':'+u+','+v:u+','+v+':'+x+','+y
      if(seen.has(key))continue
      seen.add(key)
      lines.push([[x+dx*from,y+dy*from],[u-dx*(1-end),v-dy*(1-end)]])
      if(lines.length===segmentLimit)return lines
    }
  }
  return lines
}

// 워커가 소유한 읽기 전용 도로망을 한 번만 검증하고 0.025도 격자로 색인한다.
export function prepareRoutes(g:Uint32Array){
  const layout=graphLayout(g)
  const {n}=layout
  const heads=new Map<number,number>(),next=new Uint32Array(n)
  for(let i=n-1;i>=0;i--){
    const cell=Math.floor(g[2+i]/2500)+7201*Math.floor(g[2+n+i]/2500)
    next[i]=heads.get(cell)??0
    heads.set(cell,i+1)
  }
  return (a:XY,targets:XY[],fixedStart=false)=>search(g,layout,a,targets,fixedStart,{heads,next})
}

export function pathsFrom(g:Uint32Array,a:XY,targets:XY[],fixedStart=false):RoadOutcome[]{
  return search(g,graphLayout(g),a,targets,fixedStart)
}

function search(g:Uint32Array,{n,off,to,len}:ReturnType<typeof graphLayout>,a:XY,targets:XY[],fixedStart:boolean,
  grid?:{heads:Map<number,number>,next:Uint32Array}):RoadOutcome[]{
  if(!Array.isArray(targets)||targets.length>9)throw Error('목적지는 최대 9곳까지 지정하세요.')
  function point(i:number):XY{return [g[2+i]/1e5,g[2+n+i]/1e5]}
  function candidates(p:XY){
    const list:Candidate[]=[]
    if(!Array.isArray(p)||p.length!==2||!Number.isFinite(p[0])||!Number.isFinite(p[1]))return list
    const [x,y]=p,cos=Math.cos(y*Math.PI/180)
    function visit(i:number){
      const dx=(g[2+i]/1e5-x)*cos,dy=g[2+n+i]/1e5-y
      const d=dx*dx+dy*dy
      if(d>(1500/111195)**2)return
      // 가까운 12개만 보관한다. 반올림한 거리가 같으면 기존 노드 순서를 유지한다.
      const gap=Math.round(Math.sqrt(d)*111195)
      let pos=list.length
      while(pos&&(list[pos-1].gap>gap||list[pos-1].gap===gap&&list[pos-1].index>i))pos--
      if(pos<12){
        list.splice(pos,0,{index:i,gap})
        if(list.length>12)list.pop()
      }
    }
    // 국내 위도에서 1.5km는 각 축으로 한 칸 이내다. 경계와 동률도 전수 탐색과 동일하게 처리한다.
    if(grid&&x>=124&&x<=132.5&&y>=32&&y<=40){
      const center=Math.floor(x*40)+7201*Math.floor(y*40)
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
        let link=grid.heads.get(center+dy*7201+dx)??0
        while(link){visit(link-1);link=grid.next[link-1]}
      }
    }else for(let i=0;i<n;i++)visit(i)
    return list
  }

  // 목적지와 관계없이 인접 후보 크기(12개)를 넘는 방향 연결망까지 이어지는지 확인한다.
  // 작은 도서 지역처럼 모든 후보가 고립돼 있으면 가장 가까운 원래 도로를 유지한다.
  function connected({index,gap}:Candidate){
    if(gap>150)return false
    const seen=new Set([index])
    for(const v of seen){
      for(let j=g[off+v];j<g[off+v+1];j++){
        seen.add(g[to+j])
        if(seen.size>12)return true
      }
    }
    return false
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
  // 후보 간 비교에서는 같은 출발 노드에서 닿지 않는 목적지를 따로 보류한다.
  const origins=fixedStart?[starts.find(connected)??starts[0]]:starts
  for(const origin of origins){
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
      results[slot]={meters:dist[dest.index]/10,line:line.reverse(),startGap:origin.gap,endGap:dest.gap,
        ...(fixedStart&&origin!==starts[0]?{alternateStart:true}:{})}
    }
    pending=unresolved
  }
  return results
}
