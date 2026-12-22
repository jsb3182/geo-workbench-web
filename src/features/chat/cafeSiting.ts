import type {Feature} from 'geojson'
import {feature} from '../../core/geo'
import {circle} from './spatial'
import type {LocalSearch} from './nearby'

export type CafeStat={name:string,count:number,closest?:number}
export type CafeComparison={text:string,rows:Feature[],stats:CafeStat[]}

const directions=['북동','남동','남서','북서']
const stat=(name:string):CafeStat=>({name,count:0})
function add(bucket:CafeStat,meters:number){
  bucket.count++
  bucket.closest=Math.min(meters,bucket.closest??Infinity)
}

// 반경과 면적이 같은 범위만 대조한다. 축 위의 점은 시계 방향 구간에 한 번만 넣는다.
export function compareCafeSites(sites:LocalSearch[],radius:number):CafeComparison{
  if(sites.length<1||sites.length>2)throw Error('입지 후보는 한 곳 또는 두 곳을 선택하세요.')
  const single=sites.length===1
  const stats=single?directions.map(stat):sites.map(site=>stat(site.center.title))
  const rows:Feature[]=[]
  let coincident=0
  for(const [index,{center,found}] of sites.entries()){
    const [x,y]=center.point
    const edge=circle(center.point,radius)
    for(const {point:[lon,lat],meters} of found){
      if(!single){add(stats[index],meters);continue}
      if(lon===x&&lat===y){coincident++;continue}
      const sector=lon>=x&&lat>y?0:lon>x&&lat<=y?1:lon<=x&&lat<y?2:3
      add(stats[sector],meters)
    }
    if(single){
      for(const [i,s] of stats.entries()){
        const arc=edge.slice(i*30,i*30+31)
        rows.push(feature({type:'Polygon',coordinates:[[center.point,...arc,center.point]]},{구역:s.name,검색건수:s.count}))
      }
    }else{
      rows.push(feature({type:'Polygon',coordinates:[edge]},{후보:center.title,검색건수:found.length}))
    }
    rows.push(feature({type:'Point',coordinates:center.point},{terminal:index?'end':'start',기준점:center.title}))
  }
  const min=Math.min(...stats.map(s=>s.count))
  const fewest=stats.filter(s=>s.count===min)
  const problem=sites.some(s=>s.partial)?'조회 한도를 넘어 일부만 비교했습니다.':
    sites.some(s=>!s.found.length)?'검색 결과가 없는 범위가 있습니다.':
    fewest.length!==1?'가장 적은 구역이 동률입니다.':''
  const lead=single?sites[0].center.title+' 주변 네 방향':'후보 두 곳'
  const explain=problem?'추천 보류 · '+problem:
    fewest[0].name+' 쪽을 먼저 검토해 보세요. 카페 명칭 검색 결과가 '+min+'곳으로 가장 적습니다.'
  return {stats,rows,text:lead+' · 반경 '+radius.toLocaleString('ko-KR')+' m\n'+explain+
    (coincident?'\n중심 일치 '+coincident+'곳은 방향 비교에서 제외했습니다.':'')+
    '\n브이월드 명칭 기준입니다. 미검색은 실제 매장 부재를 뜻하지 않습니다. 유동인구·임대료·매출은 반영하지 않았습니다.'}
}
