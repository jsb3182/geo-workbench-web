import TinyQueue from 'tinyqueue'
import type {XY} from './geo'

export function pathBetween(g:Uint32Array,a:XY,b:XY){
  const n=g[0],m=g[1],off=2+2*n,to=off+n+1,len=to+m
  if(!n||!m||g.length!==len+m||g[to-1]!==m)throw Error('도로망 형식을 확인할 수 없습니다.')
  function point(i:number):XY{return [g[2+i]/1e5,g[2+n+i]/1e5]}
  function closest([x,y]:XY){
    const cos=Math.cos(y*Math.PI/180)
    let d=Infinity,index=-1
    for(let i=0;i<n;i++){
      const dx=(g[2+i]/1e5-x)*cos,dy=g[2+n+i]/1e5-y
      const r=dx*dx+dy*dy
      if(r<d){d=r;index=i}
    }
    const gap=Math.round(Math.sqrt(d)*111195)
    if(gap>1500)throw Error('1.5 km 안에 연결할 도로가 없습니다. 도로 가까운 지점을 선택하세요.')
    return {index,gap}
  }
  const origin=closest(a),dest=closest(b)
  const start=origin.index,end=dest.index
  if(start===end)throw Error('두 지점이 같은 도로 노드에 연결됩니다. 직선거리로 확인하세요.')
  const dist=new Uint32Array(n).fill(0xffffffff),prev=new Uint32Array(n)
  const queue=new TinyQueue<{i:number,d:number}>([],(a,b)=>a.d-b.d)
  dist[start]=0
  queue.push({i:start,d:0})
  while(queue.length){
    const {i,d}=queue.pop()!
    if(dist[i]!==d)continue
    if(i===end){
      const line:XY[]=[]
      for(let v=i;v!==start;v=prev[v])line.push(point(v))
      line.push(point(start))
      return {meters:d/10,line:line.reverse(),startGap:origin.gap,endGap:dest.gap}
    }
    for(let j=g[off+i];j<g[off+i+1];j++){
      const next=g[to+j],alt=d+g[len+j]
      if(alt>=dist[next])continue
      dist[next]=alt
      prev[next]=i
      queue.push({i:next,d:alt})
    }
  }
  throw Error('두 지점 사이에 연결된 자동차 경로가 없습니다. 가까운 교차로로 다시 시도하세요.')
}
