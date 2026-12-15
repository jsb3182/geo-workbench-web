import type {Feature,Position} from 'geojson'
import type {XY} from '../../core/geo'

// 짧은 한국어 예문에서 문자 2~3그램을 학습하는 최근접 이웃 분류기.
// 문장은 브라우저 메모리에만 남기고 도구가 요구하는 인자는 별도로 검증한다.
const examples={
  route:['도로 최단거리','차로 제일 짧은 길','자동차 길찾기','최단 경로 알려줘','도로 거리','도로로 얼마나 멀어','가는 길','몇 km야'],
  line:['직선거리','직선으로 얼마나 멀어','두 점 사이 거리','일직선으로 거리 재줘','두 곳의 직선 길이'],
  buffer:['주변 반경','원을 그려 줘','버퍼 만들어줘','주변 범위 표시','반지름','이내 지역','여기서 반경'],
  traffic:['교통','교통 소통','주변 교통상황','지금 차 많이 막혀','정체 구간','도로 속도','교통정보','통행 속도','혼잡도','주변 교통'],
  area:['넓이','면적','보이는 면적 합계','넓이 계산','몇 제곱미터','폴리곤 면적','현재 필지 면적','전체 면적','몇 평이야'],
  position:['좌표','경위도','위도','경도','위치 좌표','위도 경도','경위도 알려줘','지도 중심 좌표','좌표 변환','현재 위치 알려줘'],
  place:['찾아줘','지도에서 찾아줘','위치 찾아줘','보여 줘','지도에 표시','어디야','검색해 줘','이동해줘']
}
type Tool=keyof typeof examples
function grams(text:string){
  const s=text.toLowerCase().replace(/\s+/g,'')
  const out=new Set<string>()
  for(const size of [2,3])for(let i=0;i<=s.length-size;i++)out.add(s.slice(i,i+size))
  return out
}
const model=(Object.keys(examples) as Tool[]).flatMap(tool=>examples[tool].map(t=>({tool,v:grams(t)})))
function predict(text:string){
  const q=grams(text)
  let best=0,tool:Tool|undefined
  for(const row of model){
    let matches=0
    for(const word of row.v)if(q.has(word))matches++
    const score=matches/Math.sqrt(row.v.size*q.size)
    if(score>best){best=score;tool=row.tool}
  }
  return best>=.18?tool:undefined
}

export type Plan={tool:Tool,a?:string,b?:string,radius?:number}
const clean=(s:string)=>s.trim().replace(/^(?:지도에서\s*|출발지\s*|목적지\s*)/,'').replace(/\s*(에서|부터|주변|근처|인근|기준으로|중심으로|을|를|에)$/,'').trim()
export function understand(input:string):Plan{
  const q=input.trim()
  if(!q||q.length>160||/[<\r\n]|제외|경유|왕복|거쳐|가장 빠른|최단시간|소요\s*시간|몇\s*분|도보|자전거|대중교통|예측|내일/.test(q))
    throw Error('자동차 최단거리, 직선거리, 반경, 면적, 위치 또는 교통소통 중 하나를 물어보세요.')
  const arrow=q.match(/^(.+?)\s*(?:→|->)\s*(.+?)(?:\s+(최단거리|최단경로|직선거리))?$/)
  if(arrow&&!q.includes('까지')&&!/→|->/.test(arrow[2]))return {tool:arrow[3]==='직선거리'?'line':'route',a:arrow[1].trim(),b:arrow[2].trim()}
  const pair=q.match(/^(.+?)\s*(?:에서|부터|→|->)\s*(.+?)\s*까지(.*)$/)
  if(pair&&!/주변|반경/.test(pair[2])){
    const a=pair[1].trim(),b=pair[2].trim()
    if(/에서|부터|까지/.test(b+pair[3])||!a||!b)throw Error('출발지와 도착지를 한 곳씩 지정하세요.')
    return {tool:pair[3].includes('직선')||predict(pair[3])==='line'?'line':'route',a,b}
  }
  const range=q.match(/^(.*?)(?:반경|반지름|버퍼)?\s*(\d+(?:\.\d+)?)\s*(km|킬로미터|키로|미터|m)/i)
  if(range&&/반경|반지름|이내|버퍼|원|주변/.test(q)){
    if(/[-+~]|\d.*\d\s*(?:m|km).*?\d/i.test(q)||/교통|식당|편의점|병원|학교/.test(q))
      throw Error('한 지점과 반경 한 개를 지정하세요. 반경 안의 시설 검색은 지원하지 않습니다.')
    const radius=Number(range[2])*(/^(km|킬로미터|키로)$/i.test(range[3])?1000:1)
    if(radius<10||radius>50000)throw Error('반경은 10 m부터 50 km까지 지원합니다.')
    return {tool:'buffer',a:clean(range[1]),radius}
  }
  // 긴 도로명주소가 짧은 요청 단어의 유사도를 희석하지 않게 한다.
  const intent=q.match(/(?:교통|정체|혼잡|통행\s*속도|도로\s*속도|위도|경도|경위도|좌표|면적|넓이|어디야|보여\s*줘|찾아\s*줘|검색해).*/)?.[0]
  const tool=predict(intent||q)
  if(tool==='area')return {tool}
  if(tool==='traffic'||tool==='position'||tool==='place'){
    const prefix=q.split(/주변|근처|교통|차\s*많이|정체|혼잡|도로\s*속도|통행|위도|경도|위치|좌표|경위도|보여|어디|찾아|검색|지도에|이동/)[0]
    const a=clean(prefix)
    return {tool,a:/^(이|이곳|지금|현재|지도|지도 중심|현재 지도 중심|오늘|이 주변|이 근처)$/.test(a)?'':a}
  }
  throw Error('예를 들어 “서울역에서 용산역까지 최단거리” 또는 “여기 반경 500m”처럼 요청하세요.')
}

const rad=Math.PI/180,earth=6371008.8
export function straight(a:XY,b:XY){
  const h=Math.sin((b[1]-a[1])*rad/2)**2+Math.cos(a[1]*rad)*Math.cos(b[1]*rad)*Math.sin((b[0]-a[0])*rad/2)**2
  return 2*earth*Math.asin(Math.sqrt(h))
}
export function circle([x,y]:XY,r:number){
  const d=r/earth,lat=y*rad
  const ring=Array.from({length:120},(_,i)=>{
    const b=i*3*rad
    const p=Math.asin(Math.sin(lat)*Math.cos(d)+Math.cos(lat)*Math.sin(d)*Math.cos(b))
    return [x+Math.atan2(Math.sin(b)*Math.sin(d)*Math.cos(lat),Math.cos(d)-Math.sin(lat)*Math.sin(p))/rad,p/rad]
  })
  return [...ring,ring[0]]
}
function ringArea(r:Position[]){
  let s=0
  for(let i=1;i<r.length;i++)s+=(r[i][0]-r[i-1][0])*rad*(Math.sin(r[i][1]*rad)+Math.sin(r[i-1][1]*rad))
  return Math.abs(s)*earth*earth/2
}
export function surface(features:Feature[]){
  let total=0,count=0
  for(const {geometry:g} of features){
    const shapes=g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[]
    for(const [outer,...holes] of shapes){
      total+=ringArea(outer)-holes.reduce((a,r)=>a+ringArea(r),0)
      count++
    }
  }
  if(!count||!(total>0))throw Error('필지나 면 레이어를 지도에 표시하거나 반경을 먼저 그려 주세요.')
  return {total,count}
}
