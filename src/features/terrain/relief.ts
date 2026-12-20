import {degrees,type Surface} from './terrain'

// 고도는 현재 영역의 최저·최고값에, 경사도는 고정된 0~45도에 대응한다.
const green=[[30,91,85],[95,145,110],[174,192,131],[221,207,156],[183,133,91],[248,237,208]]
const orange=[[236,243,215],[215,216,128],[248,184,91],[231,120,64],[173,60,55],[97,35,58]]
export function drawRelief(canvas:HTMLCanvasElement,surface:Surface,r:number,slope:boolean){
  const ctx=canvas.getContext('2d')
  if(!ctx)throw Error('지형을 그릴 수 없습니다.')
  const size=2*r+1
  canvas.width=canvas.height=size
  const pixels=ctx.createImageData(size,size),rgba=pixels.data
  let min=Infinity,max=-Infinity
  const values=new Float32Array(size*size)
  for(let y=-r,i=0;y<=r;y++)for(let x=-r;x<=r;x++,i++){
    const value=slope?degrees(surface.slope(x,y)):surface.height(x,y)
    values[i]=value
    if(Number.isFinite(value)){min=Math.min(min,value);max=Math.max(max,value)}
  }
  const palette=slope?orange:green
  for(let i=0;i<values.length;i++){
    if(!Number.isFinite(values[i]))continue
    const range=slope?values[i]/45:(values[i]-min)/Math.max(1,max-min)
    const t=Math.max(0,Math.min(1,range))*5,k=Math.min(4,Math.floor(t))
    // 0m 이하 또는 결측 칸과의 차이는 음영에 반영하지 않는다.
    const delta=values[i+size]+values[i+1]-values[i-size]-values[i-1]
    const interior=i%size!==0&&i%size!==size-1
    const light=!slope&&interior&&Number.isFinite(delta)?36*Math.tanh(delta/34):0
    for(let c=0;c<3;c++)rgba[4*i+c]=palette[k][c]*(1-t+k)+palette[k+1][c]*(t-k)+light
    rgba[4*i+3]=255
  }
  ctx.putImageData(pixels,0,0)
  return {min,max,colors:palette.map(c=>'rgb('+c.join(',')+')')}
}
