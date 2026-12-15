import {expect,test} from '@playwright/test'
import init from 'sql.js'
import proj4 from 'proj4'
import {reviewParcels} from '../src/features/review/reviewParcels'
import {webLimit,type Layer} from '../src/features/snap/snap'
import type {ReviewedChange} from '../src/features/review/groupChanges'

const big=Number.MAX_SAFE_INTEGER
function fixture(clip=false):Layer{
  const ring=(x:number,y:number,w:number,h:number)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]].map(([a,b])=>[200000+a,600000+b])
  return {name:'파일명제외',crs:'5186',source:{size:1},xyOnly:true,groupPackage:true,
    faces:[
      {type:'Polygon',coordinates:[ring(0,0,2,4)]},
      {type:'MultiPolygon',coordinates:[[ring(5,0,4,4),ring(6,1,2,2).reverse()],[ring(10,0,1,2)]]},
      {type:'Polygon',coordinates:[ring(20,0,2,2)]}
    ],
    rows:[8,14,4].map((area,face)=>({face,values:{
      group_no:face+1,row_b:[big,3,4][face],from_m:2,to_m:4,source_m2:clip?area*2:area,
      overlap_m2:clip?area:area/2,ratio_pct:50,area_m2:area,group_value:'=2+2',value_type:'문자',기타:'원본값제외'
    }}))}
}
const first:ReviewedChange={face:0,sheet:'선택 필지',state:'잔여',kind:'면적 다름',review:'보류',row:big,group:1,beforeRow:7,excelRow:4}
const second:ReviewedChange={face:1,sheet:'선택 필지',state:'신규',kind:'비율 다름',review:'검토 완료',row:3,group:2,excelRow:5}
const missing:ReviewedChange={sheet:'선택 필지',state:'신규',kind:'공간자료 누락',review:'보류',row:99,group:3,excelRow:6}

test('여러 건을 필지 한 개에 연결하며 도형이 없는 오류도 선택 순번에서 자리를 유지한다',async()=>{
  const SQL=await init()
  const bytes=reviewParcels(SQL,fixture(),[second,missing,first,{...second,review:'미검토'},second])
  expect(Buffer.from(bytes).toString()).not.toMatch(/파일명제외|원본값제외|=2\+2|group_value|value_type/)
  const db=new SQL.Database(bytes)
  try{
    const rows=(sql:string)=>db.exec(sql)[0].values
    expect(rows('PRAGMA integrity_check')).toEqual([['ok']])
    expect(db.exec('PRAGMA foreign_key_check')).toEqual([])
    expect(rows('PRAGMA foreign_key_list(review_issues)')[0].slice(2,5)).toEqual(['review_parcels','parcel_id','fid'])
    expect(rows('SELECT table_name,data_type,srs_id FROM gpkg_contents ORDER BY table_name'))
      .toEqual([['review_issues','attributes',null],['review_parcels','features',5186]])
    expect(rows("SELECT min_x,min_y,max_x,max_y FROM gpkg_contents WHERE table_name='review_parcels'"))
      .toEqual([[200000,600000,200011,600004]])
    expect(rows('SELECT table_name,column_name,geometry_type_name,srs_id,z,m FROM gpkg_geometry_columns'))
      .toEqual([['review_parcels','geom','MULTIPOLYGON',5186,0,0]])
    expect(rows('SELECT row_b,group_no,area_m2,issue_count,done_count,hold_count,pending_count FROM review_parcels ORDER BY group_no'))
      .toEqual([[String(big),1,8,1,0,1,0],['3',2,14,3,2,0,1]])
    expect(rows('SELECT i.fid,p.row_b,i.row_b,i.state,i.kind,i.review,i.sheet,i.before_row,i.after_row,i.group_no FROM review_issues i JOIN review_parcels p ON p.fid=i.parcel_id ORDER BY i.fid'))
      .toEqual([[1,'3','3','신규','비율 다름','검토 완료','선택 필지',null,5,2],
        [3,String(big),String(big),'잔여','면적 다름','보류','선택 필지',7,4,1],
        [4,'3','3','신규','비율 다름','미검토','선택 필지',null,5,2],
        [5,'3','3','신규','비율 다름','검토 완료','선택 필지',null,5,2]])
    const raw=Buffer.from(rows('SELECT geom FROM review_parcels WHERE group_no=2')[0][0] as Uint8Array)
    expect(raw.readUInt32LE(9)).toBe(6)
    expect(raw.readUInt32LE(13)).toBe(2)
    expect(raw.readUInt32LE(22)).toBe(2)
  }finally{db.close()}
})

test('경위도로 저장된 교차 면은 5186으로 변환하고 원본 전체 면적 대신 선택한 경계 면적을 사용한다',async()=>{
  const SQL=await init()
  const layer=fixture(true)
  layer.crs='4326'
  for(const g of layer.faces){
    const parts=g.type==='Polygon'?[g.coordinates]:g.coordinates
    for(const poly of parts)for(const ring of poly)for(const p of ring){
      const [lon,lat]=proj4('EPSG:5186','EPSG:4326',p)
      p[0]=lon;p[1]=lat
    }
  }
  const db=new SQL.Database(reviewParcels(SQL,layer,[first]))
  try{
    const [[area,geom]]=db.exec('SELECT area_m2,geom FROM review_parcels')[0].values
    expect(area).toBeCloseTo(8,5)
    const wkb=Buffer.from(geom as Uint8Array)
    expect(wkb.readInt32LE(4)).toBe(5186)
    expect(wkb.readUInt32LE(13)).toBe(1)
    expect(wkb.readDoubleLE(30)).toBeCloseTo(200000,5)
    expect(wkb.readDoubleLE(38)).toBeCloseTo(600000,5)
  }finally{db.close()}
})

test('빈 선택과 잘못된 행 연결, 검토 상태, 경계 및 파일 크기에서는 부분 저장하지 않는다',async()=>{
  const SQL=await init(),layer=fixture()
  for(const items of [[],[missing]])expect(()=>reviewParcels(SQL,layer,items)).toThrow()
  for(const change of [{row:3},{face:1},{face:9},{face:-1},{face:0.5},{state:'해결'},{review:'실패'},{sheet:'그룹 비교'}]){
    expect(()=>reviewParcels(SQL,layer,[first,{...first,...change} as ReviewedChange])).toThrow()
  }
  expect(()=>reviewParcels(SQL,{...layer,source:{size:webLimit+1}},[first])).toThrow()
  layer.rows![0].values.area_m2=9
  expect(()=>reviewParcels(SQL,layer,[first])).toThrow()
})
