import type {Polygon} from 'geojson'
import {districtPoint,riverY,seoul,type XY} from '../../core/geo'
import {zones,type Zone} from '../../api/traffic'

// 교통 지도와 같은 도심 기준점을 재사용한다. 지역 목록은 이동 편의용이며 검색 범위를 제한하지 않는다.
const city=(id:Zone):XY=>[zones[id][1],zones[id][2]]
export const streets={
  '서울 시청':seoul,'부산 해운대':[129.1603,35.1587],'대구 동성로':[128.595,35.869],
  '인천 송도':[126.6381,37.3924],'광주 시청':[126.8515,35.1601],'대전 시청':[127.3845,36.3504],
  '울산 도심':city('ulsan'),'세종 나성동':[127.258,36.4865],'경기 수원':city('suwon'),
  '강원 춘천':city('chuncheon'),'충북 청주':city('cheongju'),'충남 천안':city('cheonan'),
  '전북 전주':city('jeonju'),'전남 목포':city('mokpo'),'경북 포항':city('pohang'),
  '경남 창원':city('changwon'),'제주 제주시':city('jeju'),
  '강원 강릉':city('gangneung'),'경북 울릉 도동':[130.9057,37.4845],'제주 서귀포':city('jejuSouth')
} satisfies Record<string,XY>
export const places={
  '전국':[127.98,35.95],...streets,'서울 남산':[126.9882,37.5512],
  '강릉 경포대':[128.896,37.795],'제주 한라산':[126.529,33.3617]
} satisfies Record<string,XY>
export function regionView(name:keyof typeof places,width:number,height:number){
  const far=name==='전국'
  // 동서 940km, 남북 900km의 여유를 두고 작은 화면에서도 한반도 남쪽과 섬을 함께 보인다.
  const zoom=far?Math.log2(63000*Math.min(width/940000,height/900000)):name==='제주 한라산'?11.2:15.2
  return {center:places[name],zoom:Math.max(4,Math.min(far?6.8:18,zoom)),bearing:0}
}
const pad=(v:number)=>String(v).padStart(2,'0')
export const clockText=(m:number)=>pad(Math.floor(m/60)%24)+':'+pad(m%60)
export const kstDay=(date=new Date())=>new Date(date.getTime()+9*3600000).toISOString().slice(0,10)
export function koreaTime(day:string,minutes:number){
  const d=new Date(day+'T00:00:00+09:00')
  if(!/^(19|20)\d\d-\d\d-\d\d$/.test(day)||!Number.isFinite(d.getTime())||kstDay(d)!==day||
    !Number.isInteger(minutes)||minutes<0||minutes>=1440)throw Error('한국 날짜와 시각을 확인하세요.')
  return new Date(d.getTime()+minutes*60000)
}
// 합성 지도에서만 사용하는 단순 조명 곡선이다. 실제 지도에서는 Cesium의 태양 위치를 사용한다.
export function lightAt(minutes:number){
  const elevation=Math.cos((minutes-750)*Math.PI/720)
  const day=Math.min(1,Math.max(0,(elevation+.18)*2.7))
  return {day,intensity:.14+.65*day,azimuth:minutes/4,polar:90-62*Math.max(0,elevation)}
}

export type Flood={times:string[],cells:{geometry:Polygon,depths:number[]}[]}
export const depthColors=['#7bd9f4','#1b9be5','#1853d1','#452ba6']
export function band(d:number){return d<=0?-1:d<.3?0:d<.5?1:d<1?2:3}
export function summary(data:Flood,i:number){
  let wet=0,max=0
  for(const {depths} of data.cells){
    if(depths[i]>0)wet++
    max=Math.max(max,depths[i])
  }
  return {wet,max}
}
// 지정한 시각의 수면보다 낮고 수원과 네 방향으로 이어진 칸만 채운다. 유속·배수는 계산하지 않는다.
export function connectedDepth(z:number[],width:number,seeds:number[],level:number){
  const depths=z.map(()=>0),queue:number[]=[]
  function visit(i:number){
    if(i>=0&&i<z.length&&!depths[i]&&z[i]<level){
      depths[i]=level-z[i]
      queue.push(i)
    }
  }
  seeds.forEach(visit)
  for(let k=0;k<queue.length;k++){
    const i=queue[k]
    if(i%width)visit(i-1)
    if((i+1)%width)visit(i+1)
    visit(i-width);visit(i+width)
  }
  return depths
}
export function exampleFlood(peak:number):Flood{
  const width=48,z:number[]=[],seeds:number[]=[],cells:Flood['cells']=[]
  const raster:number[]=[]
  for(let j=0;j<32;j++)for(let i=0;i<width;i++){
    const x=(i-width/2)*20,y=(j-21)*20
    const offset=Math.abs(y+10-riverY(x+10))
    if(offset<38){
      seeds.push(z.length)
      z.push(-1)
      continue
    }
    raster.push(z.length)
    z.push(Math.max(.15,(offset-38)*.009+.54+.36*Math.cos(x/82)+.26*Math.sin(y/32)))
    const ring=[[x,y],[x+20,y],[x+20,y+20],[x,y+20],[x,y]].map(([u,v])=>districtPoint(u,v))
    cells.push({geometry:{type:'Polygon',coordinates:[ring]},depths:[]})
  }
  const times=Array.from({length:25},(_,i)=>{
    const level=peak*Math.sin(i*Math.PI/24)**2
    const depths=connectedDepth(z,width,seeds,level)
    cells.forEach((cell,k)=>cell.depths.push(Math.round(depths[raster[k]]*100)/100))
    return '+'+clockText(i*10)
  })
  return {times,cells}
}

export const floodBytes=5*1024*1024
function invalid():never{throw Error('침수심 GeoJSON의 한국 시각·간격·면 좌표와 단계별 수심을 확인하세요.')}
export function readFlood(raw:unknown):Flood{
  const file=raw as any
  if(file?.type!=='FeatureCollection'||typeof file.start!=='string'||!Array.isArray(file.features)||
    !file.features.length||file.features.length>2000||!Number.isInteger(file.stepMinutes)||file.stepMinutes<1||file.stepMinutes>1440)invalid()
  const match=/^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)\+09:00$/.exec(file.start)
  if(!match)invalid()
  const start=koreaTime(match[1],Number(match[2])*60+Number(match[3]))
  let vertices=0,steps=0
  const cells:Flood['cells']=[]
  for(const f of file.features){
    const arr=f?.properties?.depthsM,rings=f?.geometry?.coordinates
    if(f?.type!=='Feature'||f.geometry?.type!=='Polygon'||!Array.isArray(rings)||rings.length!==1||
      !Array.isArray(arr)||arr.length<2||arr.length>144||steps&&steps!==arr.length||
      arr.some(v=>!Number.isFinite(v)||v<0||v>100))invalid()
    steps=arr.length
    const ring=rings[0]
    if(!Array.isArray(ring)||ring.length<4||ring.length>2048||(vertices+=ring.length)>80000)invalid()
    const points:XY[]=ring.map((p:unknown)=>{
      if(!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)||p[0]<124||p[0]>132.5||p[1]<32||p[1]>40)invalid()
      return [p[0],p[1]]
    })
    const [x,y]=points[0],last=points[points.length-1]
    if(last[0]!==x||last[1]!==y)invalid()
    let area=0
    for(let i=1;i<points.length;i++)area+=(points[i-1][0]-x)*(points[i][1]-y)-(points[i][0]-x)*(points[i-1][1]-y)
    if(Math.abs(area)<1e-14)invalid()
    cells.push({geometry:{type:'Polygon',coordinates:[points]},depths:arr})
  }
  const times=Array.from({length:steps},(_,i)=>{
    const t=new Date(start.getTime()+(9*60+i*file.stepMinutes)*60000)
    return t.toISOString().slice(5,16).replace('T',' ')
  })
  return {times,cells}
}
