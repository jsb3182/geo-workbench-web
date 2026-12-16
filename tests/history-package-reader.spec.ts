import {test,expect} from '@playwright/test'
import init from 'sql.js'
import {historyParcels} from '../src/features/review/reviewParcels'
import {readHistoryPackage} from '../src/features/review/historyPackageReader'
import {binary} from '../src/features/snap/gpkgExport'
import {webLimit,type Layer} from '../src/features/snap/snap'

const big=Number.MAX_SAFE_INTEGER
async function fixture(){
  const SQL=await init()
  const layer:Layer={
    name:'시험',crs:'5186',source:{size:1},xyOnly:true,groupPackage:true,
    faces:[{type:'Polygon',coordinates:[[[0,0],[2,0],[2,4],[0,4],[0,0]]]}],
    rows:[{face:0,values:{group_no:2,row_b:big,from_m:0,to_m:1,area_m2:8,source_m2:8,overlap_m2:4,ratio_pct:50}}]
  }
  const bytes=historyParcels(SQL,layer,{round:2,state:'지속',tracks:[{row:big,face:0,events:[{
    round:2,item:{sheet:'선택 필지',kind:'면적 다름',row:big,face:0,count:3,state:'지속'}
  }]}]})
  function edited(sql:string){
    const db=new SQL.Database(bytes)
    try{db.run(sql);return db.export()}finally{db.close()}
  }
  return {SQL,bytes,edited}
}

test('변화 필지 저장본의 긴 원본 번호를 보존하며 빈 레이어와 다른 회차의 0건도 대조에 넘긴다',async()=>{
  const {SQL,bytes,edited}=await fixture()
  const original=bytes.slice()
  expect(readHistoryPackage(SQL,bytes)).toEqual([{row:big,count:3,round:2,state:'지속',area:8,group:2}])
  expect(bytes).toEqual(original)
  expect(readHistoryPackage(SQL,edited("UPDATE history_parcels SET round_no=20,state='확인 필요',issue_count=0")))
    .toEqual([{row:big,count:0,round:20,state:'확인 필요',area:8,group:2}])
  expect(readHistoryPackage(SQL,edited('DELETE FROM history_parcels'))).toEqual([])
})

test('고유 제약이 없는 복사본에서도 중복 필지를 합치지 않는다',async()=>{
  const {SQL,edited}=await fixture()
  const copy=edited(`ALTER TABLE history_parcels RENAME TO original;
    CREATE TABLE history_parcels AS SELECT * FROM original;
    INSERT INTO history_parcels SELECT 2,geom,row_b,group_no,area_m2,round_no,state,5 FROM original;
    DROP TABLE original`)
  expect(readHistoryPackage(SQL,copy).map(p=>[p.row,p.count])).toEqual([[big,3],[big,5]])
})

test('잘못된 파일·뷰·좌표계·도형과 손상된 속성을 거부한다',async()=>{
  const {SQL,bytes,edited}=await fixture()
  for(const input of [new Uint8Array(),new Uint8Array(webLimit+1),bytes.slice(0,100)]){
    expect(()=>readHistoryPackage(SQL,input)).toThrow()
  }
  for(const sql of [
    'PRAGMA application_id=0',
    'ALTER TABLE history_parcels RENAME TO original; CREATE VIEW history_parcels AS SELECT * FROM original',
    'UPDATE gpkg_geometry_columns SET srs_id=4326',
    'UPDATE gpkg_contents SET srs_id=4326',
    "UPDATE gpkg_spatial_ref_sys SET organization='기타' WHERE srs_id=5186",
    "UPDATE history_parcels SET geom=substr(geom,1,length(geom)-1)",
    "UPDATE history_parcels SET geom=zeroblob(length(geom))",
    "UPDATE history_parcels SET row_b='9007199254740993'",
    "UPDATE history_parcels SET row_b='01'",
    'UPDATE history_parcels SET issue_count=-1',
    'UPDATE history_parcels SET issue_count=1.5',
    'UPDATE history_parcels SET group_no=0',
    'UPDATE history_parcels SET round_no=0',
    'UPDATE history_parcels SET area_m2=0',
    'UPDATE history_parcels SET area_m2=7',
    "UPDATE history_parcels SET state='지속'||char(0)",
    "UPDATE history_parcels SET row_b='5'||char(0)"
  ]){
    const data=edited(sql)
    expect(()=>readHistoryPackage(SQL,data),sql).toThrow()
  }
})

test('웹에서 허용하는 2만 필지까지만 읽는다',async()=>{
  const {SQL,edited}=await fixture()
  const rows=(n:number)=>edited(`WITH RECURSIVE seq(i) AS (VALUES(2) UNION ALL SELECT i+1 FROM seq WHERE i<${n})
    INSERT INTO history_parcels SELECT i,geom,CAST(i AS TEXT),group_no,area_m2,round_no,state,issue_count
    FROM seq,history_parcels WHERE fid=1`)
  expect(readHistoryPackage(SQL,rows(20000))).toHaveLength(20000)
  const oversized=rows(20001)
  expect(()=>readHistoryPackage(SQL,oversized)).toThrow()
})

test('범위 헤더가 있는 복합 면의 구멍을 빼고, 좌표계 불일치와 열린 경계를 거부한다',async()=>{
  const {SQL,bytes}=await fixture()
  const raw=binary({type:'MultiPolygon',coordinates:[[
    [[0,0],[4,0],[4,3],[0,3],[0,0]],[[1,0.5],[1,2.5],[3,2.5],[3,0.5],[1,0.5]]
  ],[[[5,0],[7,0],[7,2],[5,2],[5,0]]]]},5186,[Infinity,Infinity,-Infinity,-Infinity])
  const blob=new Uint8Array(raw.length+32)
  blob.set(raw.slice(0,8))
  blob[3]=3
  const dv=new DataView(blob.buffer)
  for(const [i,n] of [0,7,0,3].entries())dv.setFloat64(8+i*8,n,true)
  blob.set(raw.slice(8),40)
  function read(){
    const db=new SQL.Database(bytes)
    try{
      db.run('UPDATE history_parcels SET geom=?,area_m2=12',[blob])
      return readHistoryPackage(SQL,db.export())
    }finally{db.close()}
  }
  expect(read()[0].area).toBe(12)
  dv.setInt32(4,4326,true)
  expect(read).toThrow()
  dv.setInt32(4,5186,true)
  dv.setFloat64(blob.length-16,6,true)
  expect(read).toThrow()
})
