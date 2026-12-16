import type {Database,SqlJsStatic} from 'sql.js'
import {webBudget,webLimit} from '../snap/snap'
import {groupNumber,near,rowNumber} from './savedGroups'
import {historyStates,maxRevisions} from './historySummary'

type Parcel={round:number,state:string,row:number,count:number,group:number,area:number}

function invalid():never{
  throw Error('변화 필지 GeoPackage의 형식과 도형을 확인하세요.')
}

function checkTables(db:Database){
  // 사용자 파일의 뷰나 가상 테이블을 통해 조회하지 않는다.
  const tables=db.exec(`SELECT count(*) FROM sqlite_schema WHERE type='table' AND rootpage>0
    AND name IN ('history_parcels','gpkg_contents','gpkg_geometry_columns','gpkg_spatial_ref_sys')`)
  if(tables[0].values[0][0]!==4||db.exec('PRAGMA quick_check(1)')[0].values[0][0]!=='ok')invalid()
  const meta=db.exec(`SELECT 1 WHERE
    EXISTS(SELECT 1 FROM gpkg_contents WHERE table_name='history_parcels' AND data_type='features' AND srs_id=5186)
    AND EXISTS(SELECT 1 FROM gpkg_geometry_columns WHERE table_name='history_parcels' AND column_name='geom'
      AND upper(geometry_type_name)='MULTIPOLYGON' AND srs_id=5186 AND z=0 AND m=0)
    AND EXISTS(SELECT 1 FROM gpkg_spatial_ref_sys WHERE srs_id=5186 AND upper(organization)='EPSG' AND organization_coordsys_id=5186)`)
  if(!meta.length)invalid()
}

// XY 다중 폴리곤의 닫힌 고리와 면적만 검사한다. 정점 배열을 보관하지 않는다.
function checkGeometry(raw:Uint8Array,area:number,vertices:number){
  const dv=new DataView(raw.buffer,raw.byteOffset,raw.byteLength)
  const flags=raw[3]
  if(raw[0]!==71||raw[1]!==80||raw[2]!==0||(flags&252)||dv.getInt32(4,!!(flags&1))!==5186)invalid()
  let pos=flags&2?40:8
  let little=true
  function size(){
    const n=dv.getUint32(pos,little)
    pos+=4
    if(!n)invalid()
    return n
  }
  function header(type:number){
    const order=dv.getUint8(pos++)
    little=order===1
    if(order>1||size()!==type)invalid()
    return size()
  }
  let measured=0
  for(let parts=header(6);parts>0;parts--){
    const rings=header(3)
    let surface=0
    for(let i=0;i<rings;i++){
      const count=size()
      vertices+=count
      if(count<4||vertices>webBudget.vertices||pos+16*count>dv.byteLength)invalid()
      const ox=dv.getFloat64(pos,little),oy=dv.getFloat64(pos+8,little)
      pos+=16
      // 첫 점을 원점으로 옮겨 큰 좌표에서 생기는 소수점 손실을 줄인다.
      let x=0,y=0,twice=0
      for(let j=1;j<count;j++){
        const u=dv.getFloat64(pos,little)-ox,v=dv.getFloat64(pos+8,little)-oy
        twice+=x*v-u*y
        x=u
        y=v
        pos+=16
      }
      if(x!==0||y!==0||!Number.isFinite(twice)||twice===0)invalid()
      surface+=(i===0?1:-1)*Math.abs(twice)/2
    }
    if(surface<=0)invalid()
    measured+=surface
  }
  if(pos!==dv.byteLength||!Number.isFinite(measured)||!near(measured,area))invalid()
  return vertices
}

export function readHistoryPackage(SQL:SqlJsStatic,bytes:Uint8Array):Parcel[]{
  if(bytes.length<100||bytes.length>webLimit||new TextDecoder().decode(bytes.subarray(0,16))!=='SQLite format 3\0'||
    new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(68)!==0x47504b47)invalid()
  const db=new SQL.Database(bytes)
  try{
    db.run('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON')
    checkTables(db)
    // 빈 레이어와 같은 원본 행의 반복도 대조 결과에 필요하다.
    const rows:Parcel[]=[]
    let vertices=0
    const stmt=db.prepare(`SELECT round_no,state,row_b,issue_count,group_no,area_m2,geom,
      instr(row_b,char(0)),instr(state,char(0)) FROM history_parcels`)
    try{
      while(stmt.step()){
        if(rows.length>=webBudget.features)invalid()
        const [round,state,source,count,group,area,raw,rowNul,stateNul]=stmt.get()
        if(typeof source!=='string'||source.length>16)invalid()
        const row=Number(source)
        if(!rowNumber(round)||round>maxRevisions||typeof state!=='string'||!historyStates.some(s=>s===state)||
          !rowNumber(row)||String(row)!==source||rowNul||stateNul||!groupNumber(group)||
          typeof count!=='number'||!Number.isSafeInteger(count)||count<0||
          typeof area!=='number'||!Number.isFinite(area)||area<=0||!(raw instanceof Uint8Array))invalid()
        vertices=checkGeometry(raw,area,vertices)
        rows.push({round,state,row,count,group,area})
      }
    }finally{stmt.free()}
    return rows
  }finally{db.close()}
}
