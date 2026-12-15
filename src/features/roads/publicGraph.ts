import TinyQueue from 'tinyqueue'
import type {XY} from '../../core/geo'

export function pathBetween(g:Uint32Array,a:XY,b:XY){
  const n=g[0],m=g[1],off=2+2*n,to=off+n+1,len=to+m
  if(!n||!m||g.length!==len+m||g[to-1]!==m)throw Error('도로망 형식을 확인할 수 없습니다.')
  function point(i:number):XY{return [g[2+i]/1e5,g[2+n+i]/1e5]}
  const direct=Math.hypot((a[0]-b[0])*.8,a[1]-b[1])*111195
  function candidates([x,y]:XY){
    const cos=Math.cos(y*Math.PI/180)
    const list:{index:number,gap:number}[]=[]
    for(let i=0;i<n;i++){
      const dx=(g[2+i]/1e5-x)*cos,dy=g[2+n+i]/1e5-y
      const d=dx*dx+dy*dy
      if(d<=(1500/111195)**2)list.push({index:i,gap:Math.round(Math.sqrt(d)*111195)})
    }
    if(!list.length)throw Error('1.5 km 안에 연결할 도로가 없습니다. 도로 가까운 지점을 선택하세요.')
    list.sort((p,q)=>p.gap-q.gap)
    // 좁은 구간의 일방통행을 건너뛰지 않도록 대체 후보의 범위를 제한한다.
    return list.slice(0,12).filter((v,i)=>i===0||v.gap<=Math.min(list[0].gap+180,direct/4))
  }
  const starts=candidates(a),ends=candidates(b)
  if(starts[0].index===ends[0].index)throw Error('두 지점이 같은 도로 노드에 연결됩니다. 직선거리로 확인하세요.')
  const inf=0xffffffff
  const dist=new Uint32Array(n).fill(inf),prev=new Uint32Array(n)
  // 출발지에서 가까운 순서로 시도한다. 이전에 전부 탐색하고 실패한 영역은 재방문하지 않는다.
  for(const origin of starts){
    const start=origin.index
    if(dist[start]!==inf)continue
    const queue=new TinyQueue<{i:number,d:number}>([],(a,b)=>a.d-b.d)
    dist[start]=0
    queue.push({i:start,d:0})
    while(queue.length){
      const {i,d}=queue.pop()!
      if(dist[i]!==d)continue
      if(i===ends[0].index)break
      for(let j=g[off+i];j<g[off+i+1];j++){
        const next=g[to+j],alt=d+g[len+j]
        if(alt>=dist[next])continue
        dist[next]=alt
        prev[next]=i
        queue.push({i:next,d:alt})
      }
    }
    const dest=ends.find(v=>dist[v.index]!==inf)
    if(!dest)continue
    const line:XY[]=[]
    for(let v=dest.index;v!==start;v=prev[v])line.push(point(v))
    line.push(point(start))
    return {meters:dist[dest.index]/10,line:line.reverse(),startGap:origin.gap,endGap:dest.gap}
  }
  throw Error('두 지점 사이에 연결된 자동차 경로가 없습니다. 가까운 교차로로 다시 시도하세요.')
}
