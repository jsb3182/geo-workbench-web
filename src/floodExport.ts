import type {SqlJsStatic} from 'sql.js'
import Papa from 'papaparse'
import {schema,binary} from './gpkgExport'
import {side,spacing,half,wetDepth,changeLabels,wetChange,changeAreas,type Result,type District} from './floodModel'

const warning='가상 실험 · 재난 예보와 대피 판단에 사용 금지 · 하수관망과 외부 유입 미반영'
const headers=['경과 시간 (분)','A 면적 (m²)','B 면적 (m²)','면적 차이 B-A (m²)','A 최대 수심 (cm)','B 최대 수심 (cm)','최대 수심 차이 B-A (cm)',
  'A 강우 (mm/h)','A 지속 (분)','A 배수·침투 (mm/h)','B 강우 (mm/h)','B 지속 (분)','B 배수·침투 (mm/h)',
  '격자 (m)','면적 기준 (cm 이상)','지형 출처','저장 시각 (UTC)','해석 주의',
  'B만 침수 (m²)','A만 침수 (m²)','모두 침수 (m²)','모두 침수 중 1cm 이상 깊어짐 (m²)','모두 침수 중 1cm 이상 얕아짐 (m²)','모두 침수 중 차이 1cm 미만 (m²)']
function summary(run:Result,source:District['source'],time:string){
  const {a,b,frames,comparison}=run
  const origin=source==='practice'?'수림동 합성 지형':'국토교통부 브이월드 기반 모의 계산'
  return frames.map((f,i)=>{
    const g=comparison?.[i]
    const x=g?changeAreas(f.depth,g.depth):undefined
    return [i*2,f.area,g?.area??null,g?g.area-f.area:null,cm(f.max),g?cm(g.max):null,g?cm(g.max)-cm(f.max):null,
      a.rain,a.duration,a.loss,b?.rain??null,b?.duration??null,b?.loss??null,spacing,1,origin,time,warning,
      x?.added??null,x?.removed??null,x?.both??null,x?.deeper??null,x?.shallower??null,x?.similar??null]
  })
}
function cm(m:number){return m===wetDepth?1:Number((m*100).toPrecision(8))}

// 지역명·검색어·좌표·원본 도형을 받지 않는다.
export function floodCSV(run:Result,source:District['source'],time:string){
  return Papa.unparse([headers,...summary(run,source,time)])
}

export function floodPackage(SQL:SqlJsStatic,d:District,run:Result,k:number,time:string){
  if(d.source!=='practice'||d.level!==0||!Number.isInteger(k)||!run.frames[k]||
    run.frames[k].depth.length!==side*side||d.field.blocked.length!==side*side)
    throw Error('합성 지형의 계산 결과만 공간 파일로 저장할 수 있습니다.')
  const db=new SQL.Database()
  try{
    schema(db)
    db.run(`BEGIN;
      CREATE TABLE flood_grid(fid INTEGER PRIMARY KEY,geom POLYGON,elapsed_min INTEGER,
        a_cm REAL,b_cm REAL,diff_cm REAL,a_wet_m2 INTEGER,b_wet_m2 INTEGER,notice TEXT,change_type TEXT);
      INSERT INTO gpkg_contents(table_name,data_type,identifier,srs_id)
        VALUES('flood_grid','features','flood_grid',5186);
      INSERT INTO gpkg_geometry_columns VALUES('flood_grid','geom','POLYGON',5186,0,0);
      CREATE TABLE timeline(fid INTEGER PRIMARY KEY,elapsed_min INTEGER,a_m2 INTEGER,b_m2 INTEGER,diff_m2 INTEGER,
        a_max_cm REAL,b_max_cm REAL,diff_max_cm REAL,a_rain_mmh REAL,a_min INTEGER,a_loss_mmh REAL,
        b_rain_mmh REAL,b_min INTEGER,b_loss_mmh REAL,grid_m INTEGER,threshold_cm REAL,source TEXT,saved_utc TEXT,notice TEXT,
        added_m2 INTEGER,removed_m2 INTEGER,both_m2 INTEGER,deeper_m2 INTEGER,shallower_m2 INTEGER,similar_m2 INTEGER);
      INSERT INTO gpkg_contents(table_name,data_type,identifier) VALUES('timeline','attributes','timeline');`)
    const insert=db.prepare('INSERT INTO timeline VALUES(NULL,'+headers.map(()=>'?').join(',')+')')
    try{for(const row of summary(run,d.source,time))insert.run(row)}finally{insert.free()}
    const bounds=[Infinity,Infinity,-Infinity,-Infinity]
    const stmt=db.prepare('INSERT INTO flood_grid VALUES(?,?,?,?,?,?,?,?,?,?)')
    const a=run.frames[k].depth,b=run.comparison?.[k].depth
    const wet=(v:number)=>v>=wetDepth?spacing**2:0
    try{
      for(let i=0;i<a.length;i++){
        if(d.field.blocked[i])continue
        // 합성 격자는 EPSG:5186의 가상 기준점에 배치하고 북서쪽부터 행 순서대로 기록한다.
        const x=200000-half+i%side*spacing,y=600000+half-Math.floor(i/side)*spacing
        const east=x+spacing,south=y-spacing
        const shape=binary({type:'Polygon',coordinates:[[[x,y],[x,south],[east,south],[east,y],[x,y]]]},5186,bounds)
        stmt.run([i+1,shape,k*2,cm(a[i]),b?cm(b[i]):null,b?cm(b[i])-cm(a[i]):null,wet(a[i]),b?wet(b[i]):null,
          '수림동 합성 자료 · 실제 위치와 무관 · '+warning,b?changeLabels[wetChange(a[i],b[i])]:null])
      }
    }finally{stmt.free()}
    db.run("UPDATE gpkg_contents SET min_x=?,min_y=?,max_x=?,max_y=? WHERE table_name='flood_grid'",bounds)
    db.run('COMMIT')
    return db.export()
  }finally{db.close()}
}
