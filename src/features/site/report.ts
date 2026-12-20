import {zipSync,strToU8,strFromU8} from 'fflate'
import type {SqlJsStatic} from 'sql.js'
import type {Feature} from 'geojson'
import {geoPackage} from '../snap/gpkgExport'
import {workbook} from '../table/tableReport'
import {changes} from './lots'
import {visibilityNote} from './sight'
import {delta} from './light'
import {metrics,num,time,type Study} from './calculate'
import {world,type Location,type Settings} from './siteSource'
import {validate} from './validate'

export const caveat='30 m급 표면 표고의 보간값입니다. 영역 밖 차폐·배관·기상을 반영하지 않습니다. 결측과 미확인 도로는 판단을 보류합니다. 인허가·재난 예보·통행 결정에 쓰지 마세요.'
export const credits='Mapzen · Copernicus DEM / Overture · GBHM · © OpenStreetMap contributors / 서울 선택 시 국토교통부 GIS건물통합정보 2026-12-09 CC BY 2.0 KR, 외곽 격자화 / 태양 NOAA 근사식'
export const palette=['#e6ebf0','#22816f','#ad4625','#575974']
export function comparison(r:Study,index:number){
  const b=metrics(r.b,index)
  return metrics(r.a,index).map(([title,a],i)=>({title,a,b:b[i][1],diff:delta(a,b[i][1])}))
}
const schema='gw-site-1'
export function equal(a:Uint8Array,b:Uint8Array){return a.length===b.length&&a.every((v,i)=>v===b[i])}
const xml=(s:string|number)=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const table=(rows:(string|number)[][])=>'<table>'+rows.map((row,i)=>'<tr>'+row.map(v=>i?'<td>'+xml(typeof v==='number'?num(v):v)+'</td>':'<th>'+xml(v)+'</th>').join('')+'</tr>').join('')+'</table>'
function diagram(data:Uint8Array,n:number,label:string){
  const paths=palette.map((color,k)=>{
    let d=''
    for(let i=0;i<data.length;){
      if(data[i]!==k){i++;continue}
      const start=i++
      while(i%n&&i<data.length&&data[i]===k)i++
      d+='M'+(start%n)+' '+Math.floor(start/n)+'h'+(i-start)+'v1H'+(start%n)+'Z'
    }
    return '<path fill="'+color+'" d="'+d+'"/>'
  })
  return '<svg width="46%" role="img" aria-label="'+label+'" viewBox="0 0 '+n+' '+n+'">'+paths.join('')+'</svg>'
}
const val=(v:number|null)=>v??'판단 불가'
export async function bundle(site:Location,s:Settings,r:Study,frame:number,SQL?:SqlJsStatic){
  const {grid,version,built,kind,source,at}=site
  validate(grid,s)
  const plan=s.plan.map(p=>[p.line.length?p.height:'배치 없음',p.paved])
  const conditions=[
    ['검토 기준','값'],['형식',schema],['자료',source],['표고 구축일',built],['버전',version],['격자 간격 m',grid.d],
    ['날짜 · 한국 시각',s.date+' '+time(s.minute)],['일조 간격 분',s.interval],['눈높이 m',s.eye],['목표 높이 m',s.target],
    ['반경 m',s.radius],['A 높이 m',plan[0][0]],['B 높이 m',plan[1][0]],['건물 수',site.blocks.length],
    ['A안 조망',visibilityNote(r.a.visibility.area)],['B안 조망',visibilityNote(r.b.visibility.area)],
    ['분석 한계',caveat],['출처',credits],['경로',s.roads.length],['지상 확인',s.roads.filter(l=>l.ground).length],
    ...(r.a.water?[['강우 mm/h',s.rain],['지속 분',s.duration],['배수 mm/h',s.loss],['경과 분',frame*2],
      ['A 불투수 %',plan[0][1]],['B 불투수 %',plan[1][1]]]:[])
  ]
  const summary=[['지표','A','B','B − A'],...comparison(r,frame).map(v=>[v.title,val(v.a),val(v.b),val(v.diff)])]
  const rows=[['필지','전체 ㎡',...changes.map(c=>c+' ㎡'),'유효 중 새로 가림 %'],...r.rows.map(l=>[l.id,l.total,...l.areas,val(l.ratio)])]
  const day=[['한국 시각 · 시작','A 그늘 ㎡','B 그늘 ㎡','A 제외 ㎡','B 제외 ㎡'],...r.a.day.rows.map((v,i)=>
    [time(v.minute),v.shadow,r.b.day.rows[i].shadow,v.gap,r.b.day.rows[i].gap])]
  const rain=[['경과 분','A 침수 ㎡','B 침수 ㎡','A 겹침 m','B 겹침 m','A 보류 m','B 보류 m'],
    ...r.a.water?.frames.map((f,i)=>[i*2,f.area,r.b.water!.frames[i].area,...[11,12].flatMap(k=>[val(metrics(r.a,i)[k][1]),val(metrics(r.b,i)[k][1])])])??[]]
  const digest=await crypto.subtle.digest('SHA-256',strToU8(JSON.stringify([grid.z,site.blocks.map(b=>[b.rings,b.height,b.heightSource])])) as Uint8Array<ArrayBuffer>)
  const key=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
  const file={schema,kind,version,built,frame,...(SQL?{at,settings:s,key}:{criteria:conditions})}
  // 자료 버전 날짜를 기록 시각으로 고정해 다른 기기의 파일도 같은 조건에서 대조한다.
  const mtime=new Date(built+'T12:00:00')
  const print='<!doctype html><html lang="ko"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">'+
    '<title>부지 검토서</title><style>body{font:15px/1.5 sans-serif;color:#192534;margin:3%}table{border-collapse:collapse;width:100%;overflow-wrap:anywhere}td,th{padding:5px;border:1px solid #a0acba}tr{break-inside:avoid}svg{margin:1%}@media print{body{font-size:10pt}}</style>'+
    '<h1>부지 검토서</h1><p>'+caveat+'</p><h2>A안과 B안 조망 · 북쪽이 위</h2>'+
    diagram(r.a.visibility.cells,grid.n,'A안')+diagram(r.b.visibility.cells,grid.n,'B안')+
    '<p>초록은 보임, 적갈색은 가려짐, 보라는 미확인, 회색은 반경 밖입니다.</p>'+table(summary)+
    '<h2>필지 변화</h2>'+table(rows)+'<h2>조건과 근거</h2>'+table(conditions)+
    '<h2>시간대별 그늘 · '+(s.lots.length?'필지 1의 영역 안':'전체 격자')+'</h2>'+table(day)+(rain.length>1?'<h2>가상 강우</h2>'+table(rain):'')+'</html>'
  const files:Record<string,Uint8Array>={
    'conditions.json':strToU8(JSON.stringify(file)),
    'review.xlsx':workbook([{title:'비교 기준',rows:conditions,widths:[28,76]},{title:'비교 요약',rows:summary,widths:[26,18,18,18]},
      {title:'필지별 비교',rows,widths:Array(8).fill(23)},{title:'일조 구간',rows:day,widths:Array(5).fill(22)},
      {title:'강우 경로',rows:rain,widths:Array(7).fill(20)}],mtime),
    'review.html':strToU8(print)
  }
  if(SQL&&s.lots.length){
    const features=s.lots.map(({id,polygons},i):Feature=>{
      const {areas,total,ratio}=r.rows[i]
      return {type:'Feature',geometry:{type:'MultiPolygon',coordinates:polygons.map(p=>p.map(line=>line.map(pt=>world(at,pt))))},
        properties:{lot_no:id,total_m2:total,visible_m2:areas[0],lost_m2:areas[1],gain_m2:areas[2],hidden_m2:areas[3],unknown_m2:areas[4],lost_pct:ratio}}
    })
    files['lots.gpkg']=geoPackage(SQL,features,5186,built+'T00:00:00.000Z')
  }
  return zipSync(files,{level:0,mtime})
}
// 미신뢰 ZIP은 풀지 않는다. 우리 형식의 첫 번째 비압축 조건 파일만 제한된 길이로 읽는다.
export function restore(input:Uint8Array,site:Location):{settings:Settings,frame:number}{
  const dv=new DataView(input.buffer,input.byteOffset,input.byteLength)
  const fail=()=>{throw Error('공간자료 포함 ZIP과 동일한 위치·자료 버전을 먼저 선택하세요.')}
  if(input.length<60||input.length>4000000||dv.getUint32(0,true)!==0x04034b50||dv.getUint16(8,true)!==0)return fail()
  const size=dv.getUint32(18,true),head=30+dv.getUint16(26,true)
  if(size>900000||head!==45||head+size>input.length||dv.getUint16(28,true)||strFromU8(input.subarray(30,head))!=='conditions.json')return fail()
  const f=JSON.parse(strFromU8(input.subarray(head,head+size)),(k,v)=>{
    if(['__proto__','constructor','prototype'].includes(k))return fail()
    return v
  })
  if(f.schema!==schema||f.kind!==site.kind||f.version!==site.version||f.built!==site.built||JSON.stringify(f.at)!==JSON.stringify(site.at)||
    !Number.isInteger(f.frame)||f.frame<0||f.frame>90||!f.settings)return fail()
  validate(site.grid,f.settings)
  if(f.frame>(f.settings.duration+60)/2)return fail()
  return {settings:f.settings,frame:f.frame}
}
