import type {Evidence} from '../street/heightEvidence'
import {xy,type XY} from '../../core/geo'
import {streetBox,type Building} from '../street/streetData'

export const side=80,spacing=4,half=side*spacing/2
// blocked는 일반 지면 0, 지붕 1, 전국 지형의 표고 0m 이하 2로 구분한다.
export const offshore=2
export const excludedLabel='표고 0m 이하 · 계산 제외'
export function buildingStatus(count:number,buildError=false){
  return buildError?'건물 자료 확인 실패':count?'건물 외곽 '+count.toLocaleString('ko-KR')+'개':'등록 건물 없음'
}
export type Basin={size:number,ground:Float64Array,blocked:Uint8Array}
// 투수 면적을 지정하면 loss는 배수만 뜻한다. 미지정 시 기존 배수·침투 합산 방식을 쓴다.
export type Conditions={rain:number,duration:number,loss:number,pervious?:number}
export type DepthFrame={depth:Float32Array,max:number,area:number,infiltrated?:number}
export type Terrain={heights:Float64Array,level:number}
export type District=Terrain&{buildings:Building[],field:Basin,source:'practice'|'vworld'|'national',built?:string,buildError?:boolean,evidence?:Evidence}
export type Experiment={a:Conditions,b?:Conditions}
export type Result=Experiment&{frames:DepthFrame[],comparison?:DepthFrame[]}
// 집계·화면·저장에 같은 단정밀도 임곗값을 적용한다.
export const wetDepth=Math.fround(.01)

export type FloodLayer='a'|'b'|'change'
export const changeLabels={
  added:'B만 침수',removed:'A만 침수',deeper:'깊어짐',shallower:'얕아짐',similar:'차이 1cm 미만',dry:'모두 1cm 미만'
} as const

// 침수 여부를 먼저 구분한다. 두 조건 모두 침수된 칸은 수심 차이를 단정밀도 1cm 경계로 나눈다.
export function wetChange(a:number,b:number):keyof typeof changeLabels{
  if(a<wetDepth)return b<wetDepth?'dry':'added'
  if(b<wetDepth)return 'removed'
  if(b>=Math.fround(a+.01))return 'deeper'
  if(a>=Math.fround(b+.01))return 'shallower'
  return 'similar'
}

export function changeAreas(a:Float32Array,b:Float32Array){
  if(a.length!==b.length)throw Error('두 조건의 격자 크기가 다릅니다.')
  const areas={added:0,removed:0,both:0,deeper:0,shallower:0,similar:0}
  for(let i=0;i<a.length;i++){
    const key=wetChange(a[i],b[i])
    if(key!=='dry')areas[key]+=spacing**2
  }
  areas.both=areas.deeper+areas.shallower+areas.similar
  return areas
}

export function terrainPoints(center:XY){
  streetBox(center)
  const [x,y]=xy(center,4326,5186)
  return Array.from({length:(side+1)**2},(_,i)=>
    xy([x-half+i%(side+1)*spacing,y+half-Math.floor(i/(side+1))*spacing],5186,4326))
}

// 건물과 같은 미터 좌표계에서 격자 중심을 검사한다. 안뜰은 짝수·홀수 규칙으로 제외한다.
export function basin(heights:Float64Array,buildings:Building[],excludeSea=false):Basin{
  if(heights.length!==(side+1)**2||heights.some(v=>!Number.isFinite(v)||v< -500||v>4000))
    throw Error('지형 높이가 비어 있거나 범위를 벗어났습니다. 위치를 옮겨 다시 시도하세요.')
  const ground=new Float64Array(side*side),blocked=new Uint8Array(ground.length)
  for(let j=0;j<side;j++){
    for(let i=0;i<side;i++){
      const k=j*(side+1)+i
      ground[j*side+i]=(heights[k]+heights[k+1]+heights[k+side+1]+heights[k+side+2])/4
    }
    const z=(j+.5)*spacing-half
    for(const {rings} of buildings){
      const cuts:number[]=[]
      for(const ring of rings){
        let [u,v]=ring[ring.length-1]
        for(const [x,y] of ring){
          if((y>z)!==(v>z))cuts.push(x+(u-x)*(z-y)/(v-y))
          u=x;v=y
        }
      }
      cuts.sort((a,b)=>a-b)
      for(let k=1;k<cuts.length;k+=2){
        const from=Math.max(0,Math.ceil((cuts[k-1]+half)/spacing-.5))
        const until=Math.min(side,Math.ceil((cuts[k]+half)/spacing-.5))
        if(from<until)blocked.fill(1,j*side+from,j*side+until)
      }
    }
  }
  // 해수면으로 잘린 표고는 지붕과 겹쳐도 강우나 지표 저류의 대상이 아니다.
  if(excludeSea)for(let i=0;i<ground.length;i++)if(ground[i]<=0)blocked[i]=offshore
  return {size:side,ground,blocked}
}

// EPA SWMM 5.2의 호튼 침투식을 단일 강우 실험으로 단순화했다. 경과 시간 기준이며 건조 시 회복은 생략한다.
// https://github.com/USEPA/Stormwater-Management-Model/blob/07c371f8a0d477da1d9d4e7c0d75719664f62fec/src/solver/infil.c#L384-L449
const initial=40,minimum=5,decay=3
export const infiltrationModel=`호튼 가정 · 초기 ${initial} → 최저 ${minimum} mm/h · 감쇠 ${decay}/h · 건물 밖 면적 기준`
function capacity(sec:number,dt:number,pervious:number){
  // 한 구간의 침투능을 적분한 뒤 투수 비율을 반영하여 격자 전체의 등가 수심(m)으로 바꾼다.
  const hours=dt/3600
  const mm=minimum*hours+(initial-minimum)*Math.exp(-decay*sec/3600)*(-Math.expm1(-decay*hours))/decay
  return mm*pervious/100/1000
}

// 단순 강우·지표 유출 실험. 수면 차로 한 번에 네 방향으로 분배하며 외부 유입은 두지 않는다.
export function simulate({size:n,ground,blocked}:Basin,{rain,duration,loss,pervious}:Conditions,until=duration+60){
  if(![90,120,180].includes(until)||until<duration+60||![30,60,120].includes(duration)||!Number.isFinite(rain)||rain<0||rain>200||
    (pervious!==undefined&&(!Number.isFinite(pervious)||pervious<0||pervious>100))||
    !Number.isFinite(loss)||loss<0||loss>100||!Number.isInteger(n)||n<2||n>side||
    ground.length!==n*n||blocked.length!==n*n||blocked.some(v=>v>offshore)||ground.some(v=>!Number.isFinite(v)))
    throw Error('강우·배수·투수 조건 또는 지형 범위를 확인하세요.')
  const cells=n*n,dt=5,area=spacing**2
  const supply=new Float64Array(cells)
  const owner=new Int32Array(cells).fill(-1),open:number[]=[]
  for(let i=0;i<cells;i++)if(!blocked[i]){owner[i]=i;open.push(i)}
  if(!open.length)throw Error('건물 밖의 지면이 없습니다. 중심 위치를 옮기세요.')
  // 지붕에 내린 비는 상하좌우 거리로 가장 가까운 열린 셀로 돌린다.
  const queue=open.slice()
  for(let k=0;k<queue.length;k++){
    const i=queue[k]
    for(const j of [i%n?i-1:-1,(i+1)%n?i+1:-1,i-n,i+n]){
      if(j>=0&&j<cells&&blocked[j]!==offshore&&owner[j]<0){owner[j]=owner[i];queue.push(j)}
    }
  }
  // 사방이 바다로 막혀 육지로 빠져나갈 수 없는 지붕의 강우는 곧바로 외부 유출로 집계한다.
  const drop=rain*dt/3600000
  let direct=0
  for(let i=0;i<cells;i++){
    if(owner[i]>=0)supply[owner[i]]+=drop
    else if(blocked[i]===1)direct+=drop
  }
  const edges:number[]=[],exits:number[]=[]
  for(const i of open){
    if((i+1)%n&&!blocked[i+1])edges.push(i,i+1)
    if(i+n<cells&&!blocked[i+n])edges.push(i,i+n)
    // 바다에 닿는 각 변을 열린 경계로 센다. 바다에서 육지 방향으로 물이 들어오지는 않는다.
    if(i%n&&blocked[i-1]===offshore)exits.push(i)
    if((i+1)%n&&blocked[i+1]===offshore)exits.push(i)
    if(i>=n&&blocked[i-n]===offshore)exits.push(i)
    if(i+n<cells&&blocked[i+n]===offshore)exits.push(i)
    // 영역 외곽은 경계 쪽으로 지형이 내려가는 경우에만 출구를 둔다.
    if(!(i%n)&&ground[i]<ground[i+1])exits.push(i)
    if(!((i+1)%n)&&ground[i]<ground[i-1])exits.push(i)
    if(i<n&&ground[i]<ground[i+n])exits.push(i)
    if(i>=cells-n&&ground[i]<ground[i-n])exits.push(i)
  }
  const h=new Float64Array(cells),change=new Float64Array(cells)
  const frames:DepthFrame[]=[]
  const drain=loss*dt/3600000
  let removed=0,outflow=0,infiltrated=0
  for(let sec=0;sec<=until*60;sec+=dt){
    if(sec%120===0){
      let max=0,wet=0
      const depth=Float32Array.from(h)
      for(const i of open){max=Math.max(max,depth[i]);if(depth[i]>=wetDepth)wet++}
      frames.push({depth,area:wet*area,max,infiltrated:pervious===undefined?undefined:infiltrated*area})
    }
    if(sec===until*60)break
    if(sec<duration*60)outflow+=direct
    const potential=pervious?capacity(sec,dt,pervious):0
    for(const i of open){
      if(sec<duration*60)h[i]+=supply[i]
      if(potential){
        const actual=Math.min(potential,h[i])
        h[i]-=actual;infiltrated+=actual
      }
      const d=Math.min(drain,h[i])
      h[i]-=d;removed+=d
      change[i]=0
    }
    // 5초에 인접 수면 차와 가용 수심 중 작은 양의 20%를 이동한다. 네 방향 총량이 보유량을 넘지 않는다.
    for(let k=0;k<edges.length;k+=2){
      const a=edges[k],b=edges[k+1]
      const diff=ground[a]+h[a]-ground[b]-h[b]
      const flux=.2*(diff>0?Math.min(h[a],diff):-Math.min(h[b],-diff))
      change[a]-=flux;change[b]+=flux
    }
    for(const i of exits){
      const flux=.2*h[i]
      change[i]-=flux;outflow+=flux
    }
    for(const i of open)h[i]+=change[i]
  }
  return {frames,removed:removed*area,outflow:outflow*area}
}

// 비가 먼저 그친 조건도 같은 시각까지 유출과 배수를 계속 계산한다.
export function calculate(field:Basin,a:Conditions,b?:Conditions):Result{
  if(b&&(a.pervious===undefined)!==(b.pervious===undefined))throw Error('두 조건의 침투 계산 방식을 맞춰 주세요.')
  const until=Math.max(a.duration,b?.duration??0)+60
  return {a,b,frames:simulate(field,a,until).frames,comparison:b?simulate(field,b,until).frames:undefined}
}
