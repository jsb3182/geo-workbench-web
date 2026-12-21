import type {XY} from '../../core/geo'
import type {Tab} from './ask'
import {center,labels} from './sight'
import {source} from './blocks'
import {num,type Study} from './calculate'
import {changes} from './lots'
import {palette} from './report'
import {roadRisk} from './water'
import {wetDepth} from '../flood/floodModel'
import type {Location,Settings} from './siteSource'

const shadow=['야간','범위 내 햇빛','그늘','결측','건물']
const water=['미확인','1 cm 미만','1 cm 이상','10 cm 이상','건물']
const lightColors=['#253657','#ffe29a','#5a6098','#bfbfc7','#29343e']
const rainColors=['#9796a6','#f3f5ea','#58b5e5','#004982','#415a65']
const diffColors=['#028979','#b54b15','#247ad7','#5f526b','#e1e5ea']
export function paint(tab:Tab,r:Study,active:number,t:number){
  const v=active?r.b:r.a
  if(tab==='비교')return {values:r.changes,colors:diffColors,names:changes}
  if(tab==='그림자'||tab==='일조')return {values:v.lights,colors:lightColors,names:shadow}
  if(tab==='강우'||tab==='경로'){
    const w=v.water
    if(!w)return
    const values=Uint8Array.from(w.frames[t].depth,(h,i)=>w.blocked[i]===2?0:w.blocked[i]?4:h>=Math.fround(.1)?3:h>=wetDepth?2:1)
    return {values,colors:rainColors,names:water}
  }
  return {values:v.visibility.cells,colors:palette,names:labels}
}
export function blockLabel(i:number,site:Location,owner?:Int32Array){
  const id=owner?.[i]??-1
  if(id===-2)return '외곽 겹침 · 보류'
  if(id<0)return '지형'
  const b=site.blocks[id]
  if(!b)return '가상 건물'
  return b.heightSource&&b.heightSource!=='assumed'&&b.height?
    '건물 '+(id+1)+' · '+source[b.heightSource]+' '+num(b.height)+' m':'건물 '+(id+1)+' · 높이 미확인'
}
type Display={site:Location,s:Settings,index:number,data?:ReturnType<typeof paint>,line:XY[],cursor:number,
  selected:number,study?:Study,tab:Tab,frame:number}
export function draw(canvas:HTMLCanvasElement,{site,s,index,data,line,cursor,selected,study,tab,frame}:Display){
  const c=canvas.getContext('2d')
  if(!c)return
  const g=site.grid,n=g.n,unit=canvas.width/n,scale=unit/g.d
  const xy=([x,y]:XY):XY=>[x*scale+canvas.width/2,y*scale+canvas.height/2]
  const z=g.z.filter(Number.isFinite),low=Math.min(...z),span=Math.max(1,Math.max(...z)-low)
  g.z.forEach((v,i)=>{
    c.fillStyle=data?data.colors[data.values[i]]:!Number.isFinite(v)?'#b9bdc8':'hsl(157 20% '+(94-36*(v-low)/span)+'%)'
    c.fillRect(Math.floor(i%n*unit),Math.floor(i/n)*unit,Math.ceil(unit),Math.ceil(unit))
  })
  const trace=(points:XY[],color:string,width:number,closed=false)=>{
    if(!points.length)return
    c.beginPath()
    for(const p of points)c.lineTo(...xy(p))
    if(closed)c.closePath()
    c.strokeStyle=color;c.lineWidth=width;c.stroke()
  }
  const edge=(points:XY[],color:string,width:number,closed=false)=>{
    trace(points,'#fff',width+3,closed);trace(points,color,width,closed)
  }
  for(const b of site.blocks)for(const ring of b.rings)trace(ring,'#35434e',1.7,true)
  s.lots.forEach((lot,i)=>{
    for(const f of lot.polygons)for(const p of f)edge(p,i===selected?'#2033bd':'#37224e',i===selected?5:3,true)
  })
  edge(s.plan[index].line,'#7a104e',5,true)
  const plan=study&&(index?study.b:study.a)
  if(tab==='경로'&&plan?.water){
    const risk=roadRisk(plan.g,s.roads,plan.water.frames[frame].depth)
    for(const part of risk.sections)edge([part.a,part.b],['','#0a532f','#b51d0f','#644d83'][part.state],7)
  }else for(const road of s.roads)edge(road.line,'#633988',4)
  c.setLineDash([10,8])
  edge([center(g,s.from),center(g,s.to)],'#192534',3)
  c.setLineDash([])
  edge(line,'#7a104e',4)
  const circle=(p:XY,r:number,color:string,text='')=>{
    const [x,y]=xy(p)
    c.beginPath();c.arc(x,y,r,0,2*Math.PI);c.fillStyle=color;c.fill()
    c.strokeStyle='#fff';c.lineWidth=3;c.stroke()
    c.fillStyle='#fff';c.font='bold 21px sans-serif';c.textAlign='center';c.textBaseline='middle'
    c.fillText(text,x,y)
  }
  for(const p of line)circle(p,7,'#7a104e')
  circle(center(g,s.from),18,'#154876','관')
  circle(center(g,s.to),18,'#a2311e','목')
  const [x,y]=xy(center(g,cursor))
  c.strokeStyle='#fff';c.lineWidth=6;c.strokeRect(x-10,y-10,20,20)
  c.strokeStyle='#0d0f19';c.lineWidth=3;c.strokeRect(x-10,y-10,20,20)
}
export function section(samples:Study['a']['line']['samples']){
  const z=samples.flatMap(s=>[s.floor,s.ray,s.top]).filter(Number.isFinite)
  const min=Math.min(...z),max=Math.max(...z)
  function path(k:'floor'|'ray'|'top'){
    let d='',cmd='M'
    samples.forEach((p,i)=>{
      if(!Number.isFinite(p[k])){cmd='M';return}
      d+=cmd+400*i/(samples.length-1)+' '+(110-100*(p[k]-min)/Math.max(.1,max-min))
      cmd='L'
    })
    return d
  }
  return {min,max,ground:path('floor'),tops:path('top'),ray:path('ray')}
}
