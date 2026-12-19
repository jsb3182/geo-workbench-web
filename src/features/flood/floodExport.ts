import type {SqlJsStatic} from 'sql.js'
import Papa from 'papaparse'
import {floodTiming,intervals,timingBands,timingLabels,type Timing} from './floodTiming'
import {schema,binary} from '../snap/gpkgExport'
import {heightSummary,officialNote,type Evidence} from '../street/heightEvidence'
import {buildingStatus,excludedLabel,infiltrationModel,side,spacing,half,wetDepth,changeLabels,wetChange,changeAreas,type Result,type District} from './floodModel'

const warning='가상 실험 · 재난 예보와 대피 판단에 사용 금지 · 하수관망과 외부 유입 미반영'
const headers=['경과 시간 (분)','A 면적 (m²)','B 면적 (m²)','면적 차이 B-A (m²)','A 최대 수심 (cm)','B 최대 수심 (cm)','최대 수심 차이 B-A (cm)',
  'A 강우 (mm/h)','A 지속 (분)','A 배수·침투 (mm/h)','B 강우 (mm/h)','B 지속 (분)','B 배수·침투 (mm/h)',
  '격자 (m)','면적 기준 (cm 이상)','지형 출처','저장 시각 (UTC)','해석 주의',
  'B만 침수 (m²)','A만 침수 (m²)','모두 침수 (m²)','모두 침수 중 1cm 이상 깊어짐 (m²)','모두 침수 중 1cm 이상 얕아짐 (m²)','모두 침수 중 차이 1cm 미만 (m²)']
type SourceInfo={built?:string,count:number,buildError?:boolean,evidence?:Evidence}
function terrainName(source:District['source'],info?:SourceInfo){
  if(source==='national'){
    const built=info?.built&&/^\d{4}-\d{2}-\d{2}$/.test(info.built)?info.built+' 변환':'변환일 미확인'
    const status=info&&Number.isSafeInteger(info.count)&&info.count>=0?buildingStatus(info.count,info.buildError):'건물 상태 미확인'
    const report=info?.evidence
    const evidence=report?[heightSummary(report),officialNote(report),'외곽만 물길에 반영']:[]
    return ['Mapzen · Copernicus 지형 보간 · Overture · © OpenStreetMap contributors · GBHM',built,status,
      ...evidence,excludedLabel,'조석·해일 미반영'].filter(Boolean).join(' · ')
  }
  if(source==='practice')return '수림동 합성 지형'
  const base='국토교통부 브이월드 기반 모의 계산'
  if(!info?.evidence)return base
  const report=info.evidence
  return [base,report.state==='unavailable'?'':'Overture · © OpenStreetMap contributors · GBHM',
    buildingStatus(info.count),officialNote(report),heightSummary(report),'외곽만 물길에 반영'].filter(Boolean).join(' · ')
}
function timelineHeaders(run:Result){
  if(run.a.pervious===undefined)return headers
  return [...headers.map(h=>h.replace('배수·침투','배수')),
    'A 투수 면적 (%)','B 투수 면적 (%)','A 누적 침투량 (m³)','B 누적 침투량 (m³)','침투 모형']
}
function summary(run:Result,source:District['source'],time:string,info?:SourceInfo){
  const {a,b,frames,comparison}=run
  const origin=terrainName(source,info)
  return frames.map((f,i)=>{
    const g=comparison?.[i]
    const x=g?changeAreas(f.depth,g.depth):undefined
    const row=[i*2,f.area,g?.area??null,g?g.area-f.area:null,cm(f.max),g?cm(g.max):null,g?cm(g.max)-cm(f.max):null,
      a.rain,a.duration,a.loss,b?.rain??null,b?.duration??null,b?.loss??null,spacing,1,origin,time,warning,
      x?.added??null,x?.removed??null,x?.both??null,x?.deeper??null,x?.shallower??null,x?.similar??null]
    if(a.pervious!==undefined)row.push(a.pervious,b?.pervious??null,f.infiltrated??null,g?.infiltrated??null,infiltrationModel)
    return row
  })
}
function cm(m:number){return m===wetDepth?1:Number((m*100).toPrecision(8))}

// 지역명·검색어·좌표·원본 도형을 받지 않는다.
export function floodCSV(run:Result,source:District['source'],time:string,info?:SourceInfo){
  return Papa.unparse([timelineHeaders(run),...summary(run,source,time,info)])
}

// 각 지도별 면적을 따로 읽는다. 종료 시 침수는 해당 구간 전체의 일부다.
export function timingCSV(run:Result,source:District['source'],time:string,info?:SourceInfo){
  const origin=terrainName(source,info)
  const rows:(string|number)[][]=[
    ['조건','지도','구간 (분)','침수 면적 (m²)','종료 시 침수 면적 (m²)','모의 시간 (분)','강우 (mm/h)','지속 (분)',
      '배수·침투 (mm/h)','격자 (m)','면적 기준 (cm 이상)','지형 출처','저장 시각 (UTC)','집계 방법','해석 주의']
  ]
  if(run.a.pervious!==undefined){
    rows[0][8]='배수 (mm/h)'
    rows[0].push('투수 면적 (%)','종료 시 누적 침투량 (m³)','침투 모형')
  }
  function append(name:string,frames:Result['frames'],plan:Result['a']){
    const t=floodTiming(frames)
    const extra=plan.pervious===undefined?[]:[plan.pervious,frames.at(-1)!.infiltrated!,infiltrationModel]
    for(const mode of ['first','duration'] as const){
      const {areas,endAreas}=timingBands(t,mode)
      intervals.forEach((bin,i)=>rows.push([name,timingLabels[mode],bin,areas[i],endAreas[i],t.minutes,
        plan.rain,plan.duration,plan.loss,spacing,1,origin,time,
        '2분 간격 · 각 구간 시작 수심으로 누적 · 마지막 기록 이후 제외',warning,...extra]))
    }
  }
  append('A',run.frames,run.a)
  if(run.comparison&&run.b)append('B',run.comparison,run.b)
  return Papa.unparse(rows)
}

function timingFields(t:Timing|undefined,i:number){
  return t?[t.first[i]===-1?null:t.first[i],t.duration[i],t.events[i],t.endWet[i]]:[null,null,null,null]
}

export function floodPackage(SQL:SqlJsStatic,d:District,run:Result,k:number,time:string){
  if(d.source!=='practice'||d.level!==0||!Number.isInteger(k)||!run.frames[k]||
    run.frames[k].depth.length!==side*side||d.field.blocked.length!==side*side)
    throw Error('합성 지형의 계산 결과만 공간 파일로 저장할 수 있습니다.')
  const db=new SQL.Database()
  try{
    schema(db)
    const horton=run.a.pervious!==undefined
    const extra=horton?',a_pervious_pct REAL,b_pervious_pct REAL,a_infiltrated_m3 REAL,b_infiltrated_m3 REAL,infiltration_model TEXT':''
    const notice='수림동 합성 자료 · 실제 위치와 무관 · '+warning+(horton?' · 호튼 침투 조건은 timeline 참조':'')
    db.run(`BEGIN;
      CREATE TABLE flood_grid(fid INTEGER PRIMARY KEY,geom POLYGON,elapsed_min INTEGER,
        a_cm REAL,b_cm REAL,diff_cm REAL,a_wet_m2 INTEGER,b_wet_m2 INTEGER,notice TEXT,change_type TEXT,
        a_first_min INTEGER,a_wet_min INTEGER,a_events INTEGER,a_end_wet INTEGER,
        b_first_min INTEGER,b_wet_min INTEGER,b_events INTEGER,b_end_wet INTEGER);
      INSERT INTO gpkg_contents(table_name,data_type,identifier,srs_id)
        VALUES('flood_grid','features','flood_grid',5186);
      INSERT INTO gpkg_geometry_columns VALUES('flood_grid','geom','POLYGON',5186,0,0);
      CREATE TABLE timeline(fid INTEGER PRIMARY KEY,elapsed_min INTEGER,a_m2 INTEGER,b_m2 INTEGER,diff_m2 INTEGER,
        a_max_cm REAL,b_max_cm REAL,diff_max_cm REAL,a_rain_mmh REAL,a_min INTEGER,a_loss_mmh REAL,
        b_rain_mmh REAL,b_min INTEGER,b_loss_mmh REAL,grid_m INTEGER,threshold_cm REAL,source TEXT,saved_utc TEXT,notice TEXT,
        added_m2 INTEGER,removed_m2 INTEGER,both_m2 INTEGER,deeper_m2 INTEGER,shallower_m2 INTEGER,similar_m2 INTEGER${extra});
      INSERT INTO gpkg_contents(table_name,data_type,identifier) VALUES('timeline','attributes','timeline');`)
    const insert=db.prepare('INSERT INTO timeline VALUES(NULL,'+timelineHeaders(run).map(()=>'?').join(',')+')')
    try{for(const row of summary(run,d.source,time))insert.run(row)}finally{insert.free()}
    const bounds=[Infinity,Infinity,-Infinity,-Infinity]
    const stmt=db.prepare('INSERT INTO flood_grid VALUES('+Array(18).fill('?').join(',')+')')
    const ta=floodTiming(run.frames),tb=run.comparison?floodTiming(run.comparison):undefined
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
          notice,b?changeLabels[wetChange(a[i],b[i])]:null,
          ...timingFields(ta,i),...timingFields(tb,i)])
      }
    }finally{stmt.free()}
    db.run("UPDATE gpkg_contents SET min_x=?,min_y=?,max_x=?,max_y=? WHERE table_name='flood_grid'",bounds)
    db.run('COMMIT')
    return db.export()
  }finally{db.close()}
}
