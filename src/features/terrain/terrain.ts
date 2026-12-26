import type {XY} from '../../core/geo'

// 중심에서 동쪽으로 x칸, 남쪽으로 y칸이다. 실제 분석 영역 밖으로 한 칸씩 경사 계산 여백을 둔다.
export const step=30,limit=200
export const maxVertices=32
export type GroundMode='elevation'|'slope'|'profile'|'climb'|'contour'|'relief'
export type TerrainRun={
  mode:GroundMode,point?:XY,interval?:number,
  report:(text:string,point?:XY)=>void
}
export type TerrainMode=import('../site/ask').Tab|import('../site/ask').Action|GroundMode|TerrainRun
export function isTerrainRun(m?:TerrainMode):m is TerrainRun{return typeof m==='object'&&'mode' in m}
export function frame([x,y]:XY){
  if(!Number.isFinite(x)||!Number.isFinite(y)||!(x>=124&&x<132.5&&y>=32&&y<40))throw Error('전국 지형 범위 안에서 위치를 선택하세요.')
  // WGS84 중심 위도의 동서·남북 곡률 반지름으로 30m 간격을 경위도로 환산한다.
  const rad=Math.PI/180,a=6378137,e2=.00669437999014
  const q=1-e2*Math.sin(y*rad)**2,n=a/Math.sqrt(q)
  const dx=step/(rad*n*Math.cos(y*rad)),dy=step/(rad*n*(1-e2)/q)
  return {dx,dy,point:(i:number,j:number):XY=>[x+i*dx,y-j*dy]}
}

export function createSurface(center:XY,read:(point:XY)=>number){
  const {point}=frame(center)
  const side=limit+1,width=side*2+1
  const cells=new Float64Array(width*width)
  const index=(x:number,y:number)=>(y+side)*width+x+side
  for(let y=-side;y<=side;y++)for(let x=-side;x<=side;x++){
    const h=read(point(x,y))
    cells[index(x,y)]=h>0&&h<=4000?h:NaN
  }
  function height(x:number,y:number){
    if(Math.abs(x)>side||Math.abs(y)>side)return NaN
    const i=Math.floor(x),j=Math.floor(y),u=x-i,v=y-j,k=index(i,j)
    // 가중치가 0인 이웃의 결측값은 정확히 격자점에 놓인 표본에 섞지 않는다.
    const row=(p:number)=>u?cells[p]*(1-u)+cells[p+1]*u:cells[p]
    return v?row(k)*(1-v)+row(k+width)*v:row(k)
  }
  // Horn 3×3 차분으로 가장 가파른 방향의 경사비를 구한다. 이웃 하나라도 없으면 보류한다.
  function slope(x:number,y:number){
    if(!Number.isFinite(height(x,y)))return NaN
    const a=height(x-1,y-1),b=height(x,y-1),c=height(x+1,y-1)
    const d=height(x-1,y),f=height(x+1,y)
    const g=height(x-1,y+1),h=height(x,y+1),i=height(x+1,y+1)
    return Math.hypot(c+2*f+i-a-2*d-g,g+2*h+i-a-2*b-c)/(8*step)
  }
  return {point,height,slope}
}
export type Surface=ReturnType<typeof createSurface>
export const degrees=(ratio:number)=>Math.atan(ratio)*180/Math.PI
type Sample={x:number,y:number,z:number,distance:number}
export function profile(surface:Surface,line:XY[]){
  if(line.length<2||line.length>maxVertices||!line.every(p=>p.length===2&&p.every(x=>Number.isInteger(x)&&Math.abs(x)<=limit)))
    throw Error('단면 경로의 위치와 지점 수를 확인하세요.')
  const samples:Sample[]=[]
  let distance=0,up=0,down=0,gaps=0,min=Infinity,max=-Infinity
  for(let i=1;i<line.length;i++){
    const [x0,y0]=line[i-1],dx=line[i][0]-x0,dy=line[i][1]-y0
    const length=Math.hypot(dx,dy),count=Math.ceil(length)
    if(!count)throw Error('다른 위치를 선택하세요.')
    for(let j=i===1?0:1;j<=count;j++){
      const x=x0+dx*j/count,y=y0+dy*j/count,z=surface.height(x,y)
      const prev=samples.at(-1)
      if(Number.isFinite(z)){
        min=Math.min(min,z);max=Math.max(max,z)
        if(prev&&Number.isFinite(prev.z)){
          up+=Math.max(0,z-prev.z)
          down+=Math.max(0,prev.z-z)
        }
      }else if(!prev||Number.isFinite(prev.z))gaps++
      samples.push({x,y,z,distance:distance+length*step*j/count})
    }
    distance+=length*step
  }
  return {samples,distance,up,down,gaps,min:min===Infinity?undefined:min,max:max===-Infinity?undefined:max}
}
export type Profile=ReturnType<typeof profile>
