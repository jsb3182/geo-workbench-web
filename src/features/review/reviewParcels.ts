import {changeCounts} from './historySummary'
import type {ChangeSlice} from './parcelHistory'
import type {Database,SqlJsStatic} from 'sql.js'
import GeoJSONWriter from 'jsts/org/locationtech/jts/io/GeoJSONWriter.js'
import {binary,schema} from '../snap/gpkgExport'
import type {ReviewedChange} from './groupChanges'
import {groupNumber,rowNumber,validatedGroups,type SavedGroups} from './savedGroups'
import {webLimit,type Layer,type Surface} from '../snap/snap'

type WriteParcels=(db:Database,saved:SavedGroups,columns:(face:number)=>[Uint8Array,string,number,number])=>void

// 두 가지 필지 파일 모두 검증한 도형을 그대로 쓰고 선택한 도형으로만 범위를 계산한다.
function parcelFile(SQL:SqlJsStatic,layer:Layer,table:'history_parcels'|'review_parcels',write:WriteParcels){
  if(layer.source.size>webLimit)throw Error('20MB 이하의 그룹 파일을 선택하세요.')
  const {saved,faces}=validatedGroups(layer)
  const db=new SQL.Database()
  try{
    db.run('PRAGMA page_size=4096; PRAGMA max_page_count='+webLimit/4096+'; PRAGMA foreign_keys=ON; BEGIN')
    schema(db)
    const writer=new GeoJSONWriter()
    const bounds=[Infinity,Infinity,-Infinity,-Infinity]
    write(db,saved,face=>{
      const {row,no}=saved.records[face]
      const shape=writer.write(faces[face]) as Surface
      const geom=shape.type==='Polygon'?{type:'MultiPolygon' as const,coordinates:[shape.coordinates]}:shape
      return [binary(geom,5186,bounds),String(row),no,faces[face].getArea()]
    })
    db.run(`INSERT INTO gpkg_contents(table_name,data_type,identifier,min_x,min_y,max_x,max_y,srs_id)
      VALUES(?,'features',?,?,?,?,?,5186)`,[table,table,...bounds])
    db.run("INSERT INTO gpkg_geometry_columns VALUES(?,'geom','MULTIPOLYGON',5186,0,0)",[table])
    db.run('COMMIT')
    return db.export()
  }finally{db.close()}
}

export function historyParcels(SQL:SqlJsStatic,layer:Layer,change:ChangeSlice){
  const counts=changeCounts(change)
  return parcelFile(SQL,layer,'history_parcels',(db,saved,columns)=>{
    db.run(`CREATE TABLE history_parcels(
      fid INTEGER PRIMARY KEY,geom MULTIPOLYGON NOT NULL,row_b TEXT NOT NULL UNIQUE,group_no INTEGER NOT NULL,
      area_m2 REAL NOT NULL,round_no INTEGER NOT NULL,state TEXT NOT NULL,issue_count INTEGER NOT NULL)`)
    const parcel=db.prepare('INSERT INTO history_parcels VALUES(?,?,?,?,?,?,?,?)')
    try{
      for(const [i,{face,row,events}] of change.tracks.entries()){
        if(face===undefined||!Number.isInteger(face)||!rowNumber(row)||saved.records[face]?.row!==row||
          events.some(e=>e.item.sheet!=='선택 필지'))throw Error('변화 항목과 필지의 연결을 확인하세요.')
        parcel.run([i+1,...columns(face),change.round,change.state,counts[i]])
      }
    }finally{parcel.free()}
  })
}

type Parcel={id:number,done:number,hold:number,pending:number}
const states=['잔여','신규','수정 전 확인','수정 후 확인']

export function reviewParcels(SQL:SqlJsStatic,layer:Layer,items:ReviewedChange[]):Uint8Array{
  return parcelFile(SQL,layer,'review_parcels',(db,saved,columns)=>{
    const parcels=new Map<number,Parcel>()
    for(const item of items){
      const {face,row,sheet,state,kind,review,group,beforeRow,excelRow}=item
      if(face===undefined)continue
      if(!Number.isInteger(face)||!rowNumber(row)||saved.records[face]?.row!==row||sheet!=='선택 필지'||
        !states.includes(state)||typeof kind!=='string'||!kind.length||kind.length>80||
        (group!==undefined&&!groupNumber(group))||(beforeRow!==undefined&&!rowNumber(beforeRow))||
        (excelRow!==undefined&&!rowNumber(excelRow)))throw Error('선택한 오류와 필지의 연결을 확인하세요.')
      const parcel=parcels.get(face)??{id:parcels.size+1,done:0,hold:0,pending:0}
      if(review==='검토 완료')parcel.done++
      else if(review==='보류')parcel.hold++
      else if(review==='미검토')parcel.pending++
      else throw Error('검토 상태를 확인하세요.')
      parcels.set(face,parcel)
    }
    if(!parcels.size)throw Error('연결된 필지가 있는 오류를 선택하세요.')

    db.run(`CREATE TABLE review_parcels(
      fid INTEGER PRIMARY KEY,geom MULTIPOLYGON NOT NULL,row_b TEXT NOT NULL UNIQUE,group_no INTEGER NOT NULL,
      area_m2 REAL NOT NULL,issue_count INTEGER NOT NULL,done_count INTEGER NOT NULL,hold_count INTEGER NOT NULL,pending_count INTEGER NOT NULL);
      CREATE TABLE review_issues(
      fid INTEGER PRIMARY KEY,parcel_id INTEGER NOT NULL REFERENCES review_parcels(fid),row_b TEXT NOT NULL,
      state TEXT NOT NULL,kind TEXT NOT NULL,review TEXT NOT NULL,sheet TEXT NOT NULL,before_row INTEGER,after_row INTEGER,group_no INTEGER);
      CREATE INDEX review_issues_parcel ON review_issues(parcel_id);`)
    const parcel=db.prepare('INSERT INTO review_parcels VALUES(?,?,?,?,?,?,?,?,?)')
    try{
      for(const [face,{id,done,hold,pending}] of parcels){
        parcel.run([id,...columns(face),done+hold+pending,done,hold,pending])
      }
    }finally{parcel.free()}

    // 오류 순번은 선택 엑셀과 일치시킨다. 도형이 없는 행을 건너뛰어도 뒤의 순번은 바꾸지 않는다.
    const issue=db.prepare('INSERT INTO review_issues VALUES(?,?,?,?,?,?,?,?,?,?)')
    try{
      for(const [i,item] of items.entries()){
        if(item.face===undefined)continue
        issue.run([i+1,parcels.get(item.face)!.id,String(item.row),item.state,item.kind,item.review,
          item.sheet,item.beforeRow??null,item.excelRow??null,item.group??null])
      }
    }finally{issue.free()}
    db.run("INSERT INTO gpkg_contents(table_name,data_type,identifier) VALUES('review_issues','attributes','review_issues')")
  })
}
