import {test,expect} from '@playwright/test'
import init from 'sql.js'
import readXlsxFile from 'read-excel-file/universal-single-thread'
import {changeEntries,parcelHistory} from '../src/features/review/parcelHistory'
import {changeSlice,connectedFace} from '../src/features/review/historyMap'
import {historyParcels} from '../src/features/review/reviewParcels'
import {missingHistoryWorkbook} from '../src/features/review/historyWorkbook'
import {emptyCounts} from '../src/features/review/historySummary'
import type {HistoryItem} from '../src/features/review/revisionHistory'
import {webLimit,type Layer} from '../src/features/snap/snap'

const big=Number.MAX_SAFE_INTEGER
const area:HistoryItem={sheet:'선택 필지',kind:'면적 다름',state:'지속',row:big,face:0,count:2}
const missing:HistoryItem={sheet:'그룹 비교',kind:'그룹 합계 다름',state:'지속',group:2,count:3}
const records=[big,4].map(row=>({no:1,row,source:16,overlap:8}))
function fixture():Layer{
  return {name:'파일명제외',crs:'5186',source:{size:1},xyOnly:true,groupPackage:true,
    faces:records.map((_,i)=>({type:'Polygon',coordinates:[[[0,0],[2,0],[2,4],[0,4],[0,0]]
      .map(([x,y])=>[200000+x+i*20,600000+y])]})),
    rows:records.map(({row},face)=>({face,values:{
      group_no:1,row_b:row,from_m:2,to_m:4,source_m2:16,overlap_m2:8,ratio_pct:50,area_m2:8,
      group_value:'=2+2',value_type:'문자',기타:'원본값제외'
    }}))}
}
function slice(mapped:boolean,...items:HistoryItem[]){
  const all=parcelHistory([[{...area,count:40}],items].map(items=>({items,total:0,counts:emptyCounts()})))
  const rows=changeEntries(all,new Set(all.filter(t=>t.row!==4)),2,'지속')
  const layer=fixture()
  return changeSlice(rows,2,'지속',t=>connectedFace(layer.rows,records,t),mapped)
}

test('선택한 회차와 유형의 반복 오류만 합산하고 교차 부분의 실제 면적과 범위를 쓴다',async()=>{
  const SQL=await init()
  const items=[area,{...area,kind:'비율 다름',count:4},{...area,state:'해결' as const},missing,{...area,row:4,face:1}]
  const bytes=historyParcels(SQL,fixture(),slice(true,...items))
  expect(Buffer.from(bytes).toString()).not.toMatch(/파일명제외|원본값제외|=2\+2|group_value|value_type/)
  const db=new SQL.Database(bytes)
  try{
    expect(db.exec('SELECT row_b,group_no,area_m2,round_no,state,issue_count FROM history_parcels')[0].values)
      .toEqual([[String(big),1,8,2,'지속',6]])
    expect(db.exec('SELECT min_x,min_y,max_x,max_y FROM gpkg_contents')[0].values)
      .toEqual([[200000,600000,200002,600004]])
  }finally{db.close()}
  const [rows,detail]=await readXlsxFile(missingHistoryWorkbook(slice(false,...items)))
  expect(rows.data.slice(1)).toEqual([[2,'지속','그룹 비교 / 2번 그룹 / 그룹 합계 다름',3,null]])
  expect(detail.data.length).toBe(2)
  expect(6+Number(rows.data[1][3])).toBe(9)
})

test('도형 연결이 모호하면 긴 원본 번호를 보존하고 누락 엑셀 한 항목에 여러 오류를 묶는다',async()=>{
  const change=slice(false,{...area,face:1},{...area,kind:'비율 다름',count:1})
  const [rows,detail]=await readXlsxFile(missingHistoryWorkbook(change))
  expect(rows.data.slice(1)).toEqual([[2,'지속','원본 '+big+'행',3,String(big)]])
  expect(detail.data.slice(1).map(row=>[row[2],row[3],row[7]])).toEqual([['면적 다름',2,'불가'],['비율 다름',1,'불가']])
})

test('비어 있거나 변조된 회차·상태·도형·집계와 수식형 오류명은 내보내지 않는다',async()=>{
  const SQL=await init()
  const change=slice(true,area)
  const save=(s=change,layer=fixture())=>historyParcels(SQL,layer,s)
  expect(()=>save(slice(true,missing))).toThrow()
  expect(()=>save({...change,round:3})).toThrow()
  expect(()=>save({...change,state:'신규'})).toThrow()
  expect(()=>save(slice(false,missing))).toThrow()
  expect(()=>save(slice(true,{...area,count:-1}))).toThrow()
  const layer=fixture()
  layer.rows![0].values.row_b=5
  expect(()=>save(change,layer)).toThrow()
  expect(()=>save(change,{...fixture(),source:{size:webLimit+1}})).toThrow()
  expect(()=>missingHistoryWorkbook(change)).toThrow()
  expect(()=>missingHistoryWorkbook(slice(false,{...missing,kind:'=2+2'}))).toThrow()
  expect(()=>missingHistoryWorkbook(slice(false,{...missing,count:1.2}))).toThrow()
})
