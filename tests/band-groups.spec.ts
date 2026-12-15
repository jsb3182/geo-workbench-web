import {test,expect} from '@playwright/test'
import {unzipSync,strFromU8} from 'fflate'
import {groupBands} from '../src/features/analysis/bandGroups'
import type {BandStats} from '../src/features/analysis/distanceBands'
import {bandWorkbook} from '../src/features/analysis/bandWorkbook'
import type {SourceRow} from '../src/features/snap/snap'

const stats:BandStats={
  checked:8,sources:2,multiple:2,overlap:44,
  bands:[{from:0,to:2,area:100,count:4,overlap:24},{from:2,to:4,area:130,count:3,overlap:20},{from:4,to:8,area:290,count:0,overlap:0}],
  rows:[[2,8,8,0,0],[3,8,4,4,0],[6,8,0,8,0],[7,16,8,8,0],[9,8,4,0,0]].map(([row,area,...hits])=>({row,area,hits}))
}
function rows():SourceRow[]{
  return [null,'대','대','외부','외부','전',' ',null,null].map((지목,i)=>({
    values:{지목,비공개:'원본값제외',코드:[0,0,'0',0,0,false,true,0,null][i]}
  }))
}

test('건너뛴 원본 행과 여러 구간에 걸친 필지를 속성별로 한 번씩 집계하고 빈 값을 묶는다',()=>{
  const input=rows()
  delete input[8].values.지목
  const report=groupBands(stats,input,'지목')
  expect(report.groups.map(g=>[g.value,g.kind,g.count,g.overlap,...g.bands.map(b=>[b.count,b.overlap])])).toEqual([
    ['빈 값','없음',2,20,[2,12],[1,8],[0,0]],
    ['대','문자',2,16,[2,12],[1,4],[0,0]],
    ['전','문자',1,8,[0,0],[1,8],[0,0]]
  ])
  expect(JSON.stringify(report)).not.toMatch(/외부|비공개|원본값제외/)
  expect(input[6].values.지목).toBe(' ')
  const kinds=groupBands(stats,input,'코드').groups.map(g=>g.kind).sort()
  expect(kinds).toEqual(['논리','논리','문자','숫자','없음'].sort())
  expect(()=>groupBands(stats,input,'없는열')).toThrow(/열/)
  expect(()=>groupBands(stats,input.slice(0,7),'지목')).toThrow(/행/)
  expect(()=>groupBands({...stats,overlap:43},input,'지목')).toThrow(/합계/)
  const wrong=structuredClone(stats)
  wrong.bands[1].count=2
  expect(()=>groupBands(wrong,input,'지목')).toThrow(/합계/)
})
test('잘못된 자료형과 상속 속성, 지나치게 긴 값은 자동 변환하지 않는다',()=>{
  const input=rows()
  expect(()=>groupBands(stats,input,'toString')).toThrow(/열/)
  for(const value of [Infinity,NaN,'a\0b',new Uint8Array(2),'x'.repeat(32768)]){
    input[1].values.지목=value
    expect(()=>groupBands(stats,input,'지목')).toThrow()
  }
})
test('선택한 열만 네 번째 시트에 문자로 내보내고 기본 저장은 기존 세 시트를 유지한다',()=>{
  const input=rows(),field='=분류<&>'
  input[1].values[field]='=1+1'
  input[2].values[field]='<f>test</f>'
  const report=groupBands(stats,input,field)
  expect(unzipSync(bandWorkbook(stats))['xl/worksheets/sheet4.xml']).toBeUndefined()
  const book=unzipSync(bandWorkbook(stats,report))
  const sheet=strFromU8(book['xl/worksheets/sheet4.xml'])
  expect(sheet).toContain('&lt;f&gt;test&lt;/f&gt;')
  expect(sheet).toContain('=1+1')
  expect(strFromU8(book['xl/worksheets/sheet3.xml'])).toContain('=분류&lt;&amp;&gt;')
  for(const data of Object.values(book))expect(strFromU8(data)).not.toMatch(/<f[ >]|externalLink|비공개|원본값제외|지목/)
  report.groups[0].bands[0].overlap++
  expect(()=>bandWorkbook(stats,report)).toThrow(/합계/)
})

test('서로 다른 속성 2만 개를 집계하고 엑셀 마지막 그룹까지 기록한다',()=>{
  const count=20000
  const source=Array.from({length:count},(_,i)=>({values:{분류:i+1}}))
  const data:BandStats={
    sources:1,checked:count,multiple:0,overlap:count,
    bands:[{from:0,to:1,count,overlap:count,area:100},{from:1,to:2,count:0,overlap:0,area:110}],
    rows:source.map((_,i)=>({row:i+1,area:1,hits:[1,0]}))
  }
  const report=groupBands(data,source,'분류')
  expect(report.groups).toHaveLength(count)
  const files=unzipSync(bandWorkbook(data,report))
  expect(strFromU8(files['xl/worksheets/sheet4.xml'])).toContain('autoFilter ref="A1:H20001"')
})
