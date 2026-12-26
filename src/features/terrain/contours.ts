import {limit,type Surface} from './terrain'

export const intervals=[10,20,50,100]
export type Contour={height:number,segments:number[]}
export type Grid=ReturnType<typeof triangulate>

// 같은 대각선으로 자른 삼각형을 3D와 등고선이 공유한다. 빈 칸은 연결하지 않는다.
export function triangulate(surface:Pick<Surface,'height'>,radius:number){
  if(!Number.isInteger(radius)||radius<1||radius>limit)throw Error('분석 폭을 확인하세요.')
  const width=radius*2+1,heights=new Float64Array(width*width)
  const indices=new Uint32Array((width-1)**2*6)
  let count=0,min=Infinity,max=-Infinity
  for(let i=0;i<heights.length;i++){
    const x=i%width,y=Math.floor(i/width),z=surface.height(x-radius,y-radius)
    if(!(z>0&&z<=4000))continue
    heights[i]=z
    if(!x||!y)continue
    const nw=i-width-1,ne=i-width,sw=i-1
    if(!heights[nw]||!heights[ne]||!heights[sw])continue
    min=Math.min(min,z,heights[nw],heights[ne],heights[sw])
    max=Math.max(max,z,heights[nw],heights[ne],heights[sw])
    indices[count++]=nw;indices[count++]=sw;indices[count++]=i
    indices[count++]=nw;indices[count++]=i;indices[count++]=ne
  }
  return {radius,width,heights,indices:indices.subarray(0,count),min,max}
}

export function contours({radius,width,heights,indices}:Grid,interval:number){
  if(!intervals.includes(interval))throw Error('등고 간격을 확인하세요.')
  const levels=new Map<number,number[]>(),flatEdges=new Set<number>()
  let total=0
  // 같은 변은 어느 삼각형에서도 동일한 방향으로 보간해 내보낼 때 끊김을 막는다.
  function cross(path:number[],i:number,j:number,z:number){
    const a=Math.min(i,j),b=Math.max(i,j),t=(z-heights[a])/(heights[b]-heights[a])
    path.push(a%width-radius+(b%width-a%width)*t,
      Math.floor(a/width)-radius+(Math.floor(b/width)-Math.floor(a/width))*t)
  }
  for(let i=0;i<indices.length;i+=3){
    let a=indices[i],b=indices[i+1],c=indices[i+2]
    if(heights[a]>heights[b])[a,b]=[b,a]
    if(heights[b]>heights[c])[b,c]=[c,b]
    if(heights[a]>heights[b])[a,b]=[b,a]
    // 아래쪽은 포함하고 위쪽은 제외한다. 단일 꼭짓점에는 선을 만들지 않는다.
    for(let z=Math.ceil(heights[a]/interval)*interval;z<heights[c];z+=interval){
      if(z===heights[a]){
        if(z!==heights[b])continue
        const key=Math.min(a,b)*heights.length+Math.max(a,b)
        if(flatEdges.has(key))continue
        flatEdges.add(key)
      }
      if(++total>120000)return {limited:true,lines:[] as Contour[]}
      const line=levels.get(z)??[]
      if(!line.length)levels.set(z,line)
      cross(line,a,c,z)
      if(z<heights[b])cross(line,a,b,z)
      else cross(line,b,c,z)
    }
  }
  const lines=Array.from(levels,([height,segments])=>({height,segments})).sort((a,b)=>a.height-b.height)
  return {lines,limited:false}
}

// 기준선은 다섯 간격마다 굵게 그린다. 3D도 이 지도를 같은 격자에 얹는다.
export function paintContours(ctx:CanvasRenderingContext2D,lines:Contour[],radius:number,interval:number){
  const scale=ctx.canvas.width/(2*radius)
  ctx.lineJoin='round'
  for(const {segments:s,height} of lines){
    const major=height%(5*interval)===0
    ctx.beginPath()
    for(let i=0;i<s.length;i+=4){
      ctx.moveTo((s[i]+radius)*scale,(s[i+1]+radius)*scale)
      ctx.lineTo((s[i+2]+radius)*scale,(s[i+3]+radius)*scale)
    }
    ctx.strokeStyle=major?'rgba(39,29,16,.92)':'rgba(44,38,26,.64)'
    ctx.lineWidth=major?2.8:1.25
    ctx.stroke()
  }
}
