export const zones={"seoul":["서울 도심",126.98,37.565],
  "gangnam":["서울 강남",127.03,37.5],
  "yeouido":["서울 여의도",126.925,37.525],
  "incheon":["인천",126.706,37.456],
  "suwon":["수원",127.03,37.27],
  "seongnam":["성남",127.13,37.43],
  "goyang":["고양",126.83,37.66],
  "busan":["부산",129.075,35.18],
  "daegu":["대구",128.6,35.87],
  "daejeon":["대전",127.39,36.35],
  "gwangju":["광주광역시",126.87,35.15],
  "ulsan":["울산",129.31,35.54],
  "sejong":["세종",127.29,36.49],
  "gangneung":["강릉",128.9,37.755],
  "wonju":["원주",127.94,37.34],
  "chuncheon":["춘천",127.73,37.88],
  "cheongju":["청주",127.49,36.64],
  "cheonan":["천안",127.15,36.81],
  "jeonju":["전주",127.145,35.825],
  "mokpo":["목포",126.39,34.81],
  "pohang":["포항",129.36,36.02],
  "changwon":["창원",128.68,35.23],
  "jeju":["제주",126.52,33.5],
  "jejuSouth":["서귀포",126.56,33.25]} as const
export type Zone=keyof typeof zones
export type Speeds={area:string,count:number,items:{road:string,speed:number,time:string,link:string}[]}
export function nearestZone([x,y]:number[]){
  const d=([,a,b]:readonly[string,number,number])=>Math.hypot(.8*(x-a),y-b)
  const zone=(Object.keys(zones) as Zone[]).sort((a,b)=>d(zones[a])-d(zones[b]))[0]
  if(d(zones[zone])>.04)throw Error('이 주변은 교통 조회 범위 밖입니다. 목록에서 가까운 도심을 선택하세요.')
  return zone
}
export async function traffic(zone:Zone):Promise<Speeds>{
  const r=await fetch('/traffic?zone='+zone,{headers:{'X-Map-Client':'geo-workbench'},referrerPolicy:'origin',
    redirect:'error',credentials:'omit',signal:AbortSignal.timeout(16000)})
  if(!r.ok||!r.headers.get('content-type')?.includes('json'))throw Error('교통 자료를 받지 못했습니다. 잠시 후 다시 시도하거나 국가교통정보센터를 확인하세요.')
  return r.json()
}
