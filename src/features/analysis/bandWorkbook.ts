import {bandLabel,validDistances,type BandStats} from './distanceBands'
import {bufferSpec,webBudget} from '../snap/snap'
import {workbook,type WorkbookSheet} from '../table/tableReport'
import {verifyGroups,type BandGrouping} from './bandGroups'

const share=(amount:number,total:number)=>({percent:total?Math.min(100,amount*100/total):0})

export function bandWorkbook(stats:BandStats,grouping?:BandGrouping){
  const {bands,rows,checked,sources,multiple,overlap}=stats
  if(grouping)verifyGroups(stats,grouping)
  if(!rows.length||rows.length>webBudget.features||!validDistances(bands.map(b=>b.to)))
    throw Error('거리 구간과 필지 수를 확인하세요.')
  const labels=bands.map(bandLabel)
  const comparison=rows.map(({row,area,hits})=>{
    if(!Number.isSafeInteger(row)||row<1||!Number.isFinite(area)||area<=0||hits.length!==bands.length||
      hits.some(v=>!Number.isFinite(v)||v<0))throw Error('필지별 구간 면적을 확인하세요.')
    const total=hits.reduce((sum,v)=>sum+v,0)
    return [row,area,total,share(total,area),hits.filter(v=>v>0).length,...hits.flatMap(v=>[v,share(v,area)])]
  })
  const sheets:WorkbookSheet[]=[{
    title:'구간별 통계',widths:[20,15,15,23,15,22,19,20,25],filter:true,
    rows:[
      ['거리 구간','시작(m)','끝(m)','구간 면적(㎡)','필지 수','교차 면적(㎡)','교차 면적 비중','필지 수 증감','교차 면적 증감(㎡)'],
      ...bands.map((b,i)=>[labels[i],b.from,b.to,b.area,b.count,b.overlap,share(b.overlap,overlap),
        i?b.count-bands[i-1].count:'',i?b.overlap-bands[i-1].overlap:''])
    ]
  },{
    title:'필지별 비교',widths:[14,22,23,18,18,...labels.flatMap(()=>[25,24])],filter:true,
    rows:[['원본 행','필지 면적(㎡)','교차 합계(㎡)','전체 비율','걸친 구간 수',
      ...labels.flatMap(l=>[l+' 교차(㎡)',l+' 비율'])],...comparison]
  },{
    title:'집계 기준',widths:[30,70],rows:[
      ['항목','값 또는 산정 방식'],['사업 구역 수',sources],['검사 필지 수',checked],['고유 필지 수',rows.length],
      ['여러 구간에 걸친 필지 수',multiple],['교차 면적 합계(㎡)',overlap],['면적 좌표계','EPSG:5186'],
      ['범위','사업 구역을 합친 뒤 원본을 제외한 바깥 띠'],['모서리 근사','90도당 '+bufferSpec.segments+'개 선분'],
      ['필지 수','면적으로 겹치는 원본 행을 구간마다 한 번, 전체에서 한 번 집계'],
      ['교차 면적','원본 행별 교차 면적 합계. 서로 겹치는 대상 행은 각각 포함'],
      ['증감','현재 구간에서 직전 구간 값을 뺀 차이'],['교차 면적 비중','구간 교차 면적 ÷ 모든 구간의 교차 면적 합계'],
      ['필지별 비율','해당 행의 교차 면적 ÷ 필지 전체 면적']
    ]
  }]
  if(grouping){
    sheets[2].rows.push(['대상 속성 열',grouping.field],['빈 값','누락, 빈 문자열과 공백을 함께 집계'])
    sheets.push({
      title:'속성별 집계',widths:[32,14,16,22,...labels.flatMap(()=>[23,26])],filter:true,
      rows:[
        ['속성값','자료형','고유 필지 수','교차 합계(㎡)',...labels.flatMap(l=>[l+' 필지 수',l+' 교차(㎡)'])],
        ...grouping.groups.map(g=>[g.value,g.kind,g.count,g.overlap,...g.bands.flatMap(m=>[m.count,m.overlap])])
      ]
    })
  }
  return workbook(sheets)
}
