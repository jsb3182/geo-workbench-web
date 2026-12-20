import type {Feature,Point,LineString,Polygon,MultiPolygon} from 'geojson'
import type {SqlJsStatic} from 'sql.js'
import {shape} from '../../core/geo'

const wgs='GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]]'
const korea='PROJCS["Korea 2000 / Central Belt 2010",GEOGCS["Korea 2000",DATUM["Geocentric_datum_of_Korea",SPHEROID["GRS 1980",6378137,298.257222101]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["latitude_of_origin",38],PARAMETER["central_meridian",127],PARAMETER["scale_factor",1],PARAMETER["false_easting",200000],PARAMETER["false_northing",600000],UNIT["metre",1],AUTHORITY["EPSG","5186"]]'

type Geometry=Point|LineString|Polygon|MultiPolygon
type Rings=Polygon['coordinates']
const polygonBytes=(rings:Rings)=>rings.reduce((n,ring)=>n+4+16*ring.length,9)

// 표준 GeoPackage 헤더와 XY 좌표의 리틀 엔디언 WKB를 쓴다.
export function binary(g:Geometry,srid:number,bounds:number[]){
  const size=g.type==='Point'?21:g.type==='LineString'?9+16*g.coordinates.length:g.type==='Polygon'?polygonBytes(g.coordinates):
    g.coordinates.reduce((sum,rings)=>sum+polygonBytes(rings),9)
  const buf=new Uint8Array(8+size),dv=new DataView(buf.buffer)
  buf.set([71,80,0,1]);dv.setInt32(4,srid,true)
  let offset=8
  function uint(v:number){dv.setUint32(offset,v,true);offset+=4}
  function header(type:number){buf[offset++]=1;uint(type)}
  function point([x,y]:number[]){
    if(!Number.isFinite(x)||!Number.isFinite(y))throw Error('유효한 좌표가 필요합니다.')
    bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y)
    bounds[2]=Math.max(bounds[2],x);bounds[3]=Math.max(bounds[3],y)
    dv.setFloat64(offset,x,true);dv.setFloat64(offset+8,y,true);offset+=16
  }
  function polygon(rings:Rings){
    header(3);uint(rings.length)
    for(const ring of rings){uint(ring.length);ring.forEach(point)}
  }
  if(g.type==='Point'){header(1);point(g.coordinates)}
  else if(g.type==='LineString'){header(2);uint(g.coordinates.length);g.coordinates.forEach(point)}
  else if(g.type==='Polygon')polygon(g.coordinates)
  else{header(6);uint(g.coordinates.length);g.coordinates.forEach(polygon)}
  return buf
}

export function fieldsFor(features:{properties?:Feature['properties']}[]){
  const used=new Set(['fid','geom','rowid','oid','_rowid_'])
  const types=new Map<string,string>()
  for(const f of features)for(const [key,value] of Object.entries(f.properties||{})){
    const old=types.get(key)
    const kind=value==null?'':value instanceof Uint8Array?'BLOB':typeof value==='number'?'REAL':typeof value==='boolean'?'BOOLEAN':'TEXT'
    types.set(key,old&&kind&&old!==kind?'TEXT':old||kind)
  }
  return Array.from(types,([key,type])=>{
    const base=key.replace(/[\u0000-\u001f]/g,'_').trim()||'field'
    let name=base
    for(let i=2;used.has(name.toLowerCase());i++)name=base+'_'+i
    used.add(name.toLowerCase())
    return {key,sql:'"'+name.replaceAll('"','""')+'" '+(type||'TEXT')}
  })
}
export function cell(value:unknown){
  if(value instanceof Uint8Array)return value
  if(value==null)return null
  if(typeof value==='boolean')return Number(value)
  if(value instanceof Date)return value.toISOString()
  if(typeof value==='object')return JSON.stringify(value)
  return typeof value==='number'?value:String(value)
}

export function schema(db:import('sql.js').Database){
    db.run("PRAGMA application_id=1196444487; PRAGMA user_version=10300;"+
    "CREATE TABLE gpkg_spatial_ref_sys(srs_name TEXT NOT NULL,srs_id INTEGER PRIMARY KEY,organization TEXT NOT NULL,organization_coordsys_id INTEGER NOT NULL,definition TEXT NOT NULL,description TEXT);"+
    "CREATE TABLE gpkg_contents(table_name TEXT PRIMARY KEY,data_type TEXT NOT NULL,identifier TEXT UNIQUE,description TEXT DEFAULT '',last_change DATETIME NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')),min_x DOUBLE,min_y DOUBLE,max_x DOUBLE,max_y DOUBLE,srs_id INTEGER REFERENCES gpkg_spatial_ref_sys);"+
    "CREATE TABLE gpkg_geometry_columns(table_name TEXT NOT NULL REFERENCES gpkg_contents,column_name TEXT NOT NULL,geometry_type_name TEXT NOT NULL,srs_id INTEGER NOT NULL REFERENCES gpkg_spatial_ref_sys,z TINYINT NOT NULL,m TINYINT NOT NULL,PRIMARY KEY(table_name,column_name),UNIQUE(table_name));")
    for(const [id,s] of [[-1,'undefined'],[0,'undefined'],[4326,wgs],[5186,korea]] as const)
      db.run('INSERT INTO gpkg_spatial_ref_sys VALUES(?,?,?,?,?,NULL)',[String(id),id,id>0?'EPSG':'NONE',id,s])
}
export function geoPackage(SQL:SqlJsStatic,features:Feature[],epsg:number,modified?:string,input:4326|5186=4326){
  if(!features.length||![4326,5186].includes(epsg))throw Error('내보낼 도형과 출력 좌표계를 확인하세요.')
  const types=new Set(features.map(f=>f.geometry.type))
  const family=types.size===1&&types.has('Point')?'POINT':types.size===1&&types.has('LineString')?'LINESTRING':types.has('MultiPolygon')?'MULTIPOLYGON':'POLYGON'
  if(family!=='POINT'&&family!=='LINESTRING'&&features.some(f=>!['Polygon','MultiPolygon'].includes(f.geometry.type)))
    throw Error('점과 면은 따로 내보내세요.')
  const fields=fieldsFor(features)
  const columns=fields.map(f=>','+f.sql).join('')
  const bounds=[Infinity,Infinity,-Infinity,-Infinity]
  const db=new SQL.Database()
  try{
    schema(db)
    db.run("CREATE TABLE result(fid INTEGER PRIMARY KEY,geom "+family+columns+")")
    db.run("INSERT INTO gpkg_contents(table_name,data_type,identifier,srs_id) VALUES('result','features','result',?)",[epsg])
    db.run("INSERT INTO gpkg_geometry_columns VALUES('result','geom',?,?,0,0)",[family,epsg])
    const stmt=db.prepare('INSERT INTO result VALUES(NULL,?'+',?'.repeat(fields.length)+')')
    try{
      for(const f of features){
        const g=(epsg===input?f.geometry:shape(f.geometry,input,epsg)) as Geometry
        const out:Geometry=g.type==='Polygon'&&family==='MULTIPOLYGON'?{type:'MultiPolygon',coordinates:[g.coordinates]}:g
        const row=f.properties||{}
        stmt.run([binary(out,epsg,bounds),...fields.map(({key})=>Object.hasOwn(row,key)?cell(row[key]):null)])
      }
    }finally{stmt.free()}
    db.run("UPDATE gpkg_contents SET min_x=?,min_y=?,max_x=?,max_y=? WHERE table_name='result'",bounds)
    if(modified)db.run('UPDATE gpkg_contents SET last_change=?',[modified])
    return db.export()
  }finally{db.close()}
}
