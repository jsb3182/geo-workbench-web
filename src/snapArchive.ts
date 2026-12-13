import init from 'sql.js'
import wasm from 'sql.js/dist/sql-wasm.wasm?url'
import {schema,binary,cell,fieldsFor} from './gpkgExport'
import {definitions} from './snapCrs'
import type {Layer,SourceRow} from './snap'

export function reference(l:Layer,i:number){
  if(l.crs==='wkt'&&l.wkt)return {id:100000+i,definition:l.wkt}
  const id=Number(l.crs)
  if(!Object.hasOwn(definitions,id))throw Error('저장 전 좌표계를 지정하세요.')
  return {id,definition:definitions[id]}
}
export function originalRows(l:Layer):SourceRow[]{
  if(!l.xyOnly||!l.rows)throw Error('2차원 면만 저장할 수 있습니다. Z·M 좌표를 원본에서 확인하세요.')
  const keys=new Set<string>()
  for(const r of l.rows){
    for(const key of Object.keys(r.values))keys.add(key)
    if(keys.size>256||keys.size*l.rows.length>1000000)throw Error('내보낼 속성이 너무 많습니다. 파일을 나눠 주세요.')
  }
  return l.rows
}
export async function reviewPackage(layers:Layer[]){
  const SQL=await init({locateFile:()=>wasm})
  const db=new SQL.Database()
  try{
    schema(db)
    db.run('BEGIN')
    for(const [i,l] of layers.entries()){
      const rows=originalRows(l),table='layer_'+(i+1)
      const {id,definition}=reference(l,i)
      const fields=fieldsFor(rows.map(r=>({properties:r.values})))
      const family=l.faces.some(g=>g.type==='MultiPolygon')?'MULTIPOLYGON':'POLYGON'
      db.run('INSERT OR IGNORE INTO gpkg_spatial_ref_sys VALUES(?,?,?,?,?,NULL)',[String(id),id,l.crs==='wkt'?'NONE':'EPSG',id,definition])
      db.run('CREATE TABLE '+table+'(fid INTEGER PRIMARY KEY,geom '+family+fields.map(f=>','+f.sql).join('')+')')
      db.run("INSERT INTO gpkg_geometry_columns VALUES(?,'geom',?,?,0,0)",[table,family,id])
      const stmt=db.prepare('INSERT INTO '+table+' VALUES(?,?'+',?'.repeat(fields.length)+')')
      const bounds=[Infinity,Infinity,-Infinity,-Infinity]
      try{
        for(const r of rows){
          const face=r.face===undefined?null:l.faces[r.face]
          const geom=face?.type==='Polygon'&&family==='MULTIPOLYGON'?{type:'MultiPolygon' as const,coordinates:[face.coordinates]}:face
          stmt.run([r.fid??null,geom?binary(geom,id,bounds):null,...fields.map(({key})=>Object.hasOwn(r.values,key)?cell(r.values[key]):null)])
        }
      }finally{stmt.free()}
      db.run("INSERT INTO gpkg_contents(table_name,data_type,identifier,min_x,min_y,max_x,max_y,srs_id) VALUES(?,'features',?,?,?,?,?,?)",[table,l.name,...bounds,id])
    }
    db.run('COMMIT')
    return db.export()
  }finally{db.close()}
}
