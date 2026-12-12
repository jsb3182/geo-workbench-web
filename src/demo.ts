import type {Feature,Polygon} from 'geojson'
import {union} from '@turf/union'
import {featureCollection} from '@turf/helpers'
import {sample,xy,shape,feature} from './geo'
import Papa from 'papaparse'
import init from 'sql.js'
import wasm from 'sql.js/dist/sql-wasm.wasm?url'

const limited='공개 예제는 수림동 4-1, 4-2, 4-3만 지원합니다. 실제 데이터는 데스크톱에서 처리하세요.'
const rows=sample.map((f,i)=>({...f.properties,address:f.properties.name,lon:xy([199965+i*35,600000])[0],lat:38,source:'합성 지도'}))
function locate(q:string){
  const row=rows.find(r=>q.trim()===r.address)
  if(!row)throw Error(limited)
  const [x,y]=xy([row.lon,row.lat],4326,5186)
  return {...row,x,y}
}
// 작은 공개 예제의 다각형을 표준 GeoPackage 이진 헤더와 2차원 WKB로 기록한다.
function binary(g:Polygon,srid:number){
  const size=g.coordinates.reduce((n,ring)=>n+4+16*ring.length,17)
  const buf=new Uint8Array(size),dv=new DataView(buf.buffer)
  buf.set([71,80,0,1]);dv.setInt32(4,srid,true)
  buf[8]=1;dv.setUint32(9,3,true);dv.setUint32(13,g.coordinates.length,true)
  let offset=17
  for(const ring of g.coordinates){
    dv.setUint32(offset,ring.length,true);offset+=4
    for(const [x,y] of ring){dv.setFloat64(offset,x,true);dv.setFloat64(offset+8,y,true);offset+=16}
  }
  return buf
}
const wgs='GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]]'
const korea='PROJCS["Korea 2000 / Central Belt 2010",GEOGCS["Korea 2000",DATUM["Geocentric_datum_of_Korea",SPHEROID["GRS 1980",6378137,298.257222101]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["latitude_of_origin",38],PARAMETER["central_meridian",127],PARAMETER["scale_factor",1],PARAMETER["false_easting",200000],PARAMETER["false_northing",600000],UNIT["metre",1],AUTHORITY["EPSG","5186"]]'
async function exportData(features:Feature[],format:string,epsg:number){
  const data=features.map(f=>({...f,geometry:shape(f.geometry,4326,epsg)}))
  if(format==='csv')return new Blob(['\ufeff',Papa.unparse(data.map(f=>({...f.properties,geometry:JSON.stringify(f.geometry)})),{escapeFormulae:true})])
  if(data.some(f=>f.geometry.type!=='Polygon'))throw Error('공개 예제에서 점과 복합 도형은 CSV로 내보내세요.')
  const SQL=await init({locateFile:()=>wasm}),db=new SQL.Database()
  try{
    db.run("PRAGMA application_id=1196444487; PRAGMA user_version=10300;"+
    "CREATE TABLE gpkg_spatial_ref_sys(srs_name TEXT NOT NULL,srs_id INTEGER PRIMARY KEY,organization TEXT NOT NULL,organization_coordsys_id INTEGER NOT NULL,definition TEXT NOT NULL,description TEXT);"+
    "CREATE TABLE gpkg_contents(table_name TEXT PRIMARY KEY,data_type TEXT NOT NULL,identifier TEXT UNIQUE,description TEXT DEFAULT '',last_change DATETIME NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')),min_x DOUBLE,min_y DOUBLE,max_x DOUBLE,max_y DOUBLE,srs_id INTEGER REFERENCES gpkg_spatial_ref_sys);"+
    "CREATE TABLE gpkg_geometry_columns(table_name TEXT NOT NULL REFERENCES gpkg_contents,column_name TEXT NOT NULL,geometry_type_name TEXT NOT NULL,srs_id INTEGER NOT NULL REFERENCES gpkg_spatial_ref_sys,z TINYINT NOT NULL,m TINYINT NOT NULL,PRIMARY KEY(table_name,column_name),UNIQUE(table_name));"+
    "CREATE TABLE result(fid INTEGER PRIMARY KEY,geom POLYGON,pnu TEXT,name TEXT)")
    for(const [id,s] of [[-1,'undefined'],[0,'undefined'],[4326,wgs],[5186,korea]] as const)
      db.run('INSERT INTO gpkg_spatial_ref_sys VALUES(?,?,?,?,?,NULL)',[String(id),id,id>0?'EPSG':'NONE',id,s])
    db.run("INSERT INTO gpkg_contents(table_name,data_type,identifier,srs_id) VALUES('result','features','result',?)",[epsg])
    db.run("INSERT INTO gpkg_geometry_columns VALUES('result','geom','POLYGON',?,0,0)",[epsg])
    for(const f of data) db.run('INSERT INTO result(geom,pnu,name) VALUES(?,?,?)',[binary(f.geometry as Polygon,epsg),f.properties?.pnu||'',f.properties?.name||''])
    return new Blob([new Uint8Array(db.export())])
  }finally{db.close()}
}
export async function demoApi(path:string,d:any):Promise<any>{
  switch(path){
    case '/health':return {profile:'demo'}
    case '/convert':return d.points.map((p:number[])=>xy(p,d.from,d.to))
    case '/geocode':return locate(d.address)
    case '/parcels':
      if(d.district!=='9900010100'||!/^4-[123](~[123])?$/.test(d.lots))throw Error(limited)
      const [a,b]=d.lots.slice(2).split('~').map(Number)
      const list=sample.slice(a-1,b||a)
      return {ids:list.map(f=>f.properties.pnu),features:d.search?list:[]}
    case '/dissolve':return union(featureCollection(d.features))?.geometry
    case '/export':return exportData(d.features,d.format,d.epsg)
    case '/batch/read':{
      const file=d.get('file') as File
      if(file.size>20971520)throw Error('20MB 이하 파일을 선택하세요.')
      if(file.name.endsWith('.xlsx')){
        const {readSheet}=await import('read-excel-file/browser')
        const [head,...items]=await readSheet(file)
        return items.map(row=>Object.fromEntries(head.map((key,i)=>[String(key),row[i]])))
      }
      return Papa.parse(await file.text(),{header:true,skipEmptyLines:true}).data
    }
    case '/batch':return d.rows.map((r:any)=>{
      try{
        const loc=locate(String(r[d.column]))
        return feature({type:'Point',coordinates:[loc.lon,loc.lat]},{...r,...loc})
      }catch{return {properties:{...r,error:'예제에 없는 주소'}}}
    })
    case '/snap':{
      if(d.epsg!==5186)throw Error('업로드 도형 검수는 데스크톱에서 사용할 수 있습니다.')
      const ring=d.target.coordinates[0],right=d.references[0].coordinates[0][0][0]
      const gap=right-ring[1][0]
      const after=JSON.parse(JSON.stringify(d.target))
      if(gap<=0.05)for(const i of [1,2])after.coordinates[0][i][0]=right
      const line={type:'LineString',coordinates:ring.slice(1,3)}
      const h=ring[2][1]-ring[1][1],w=ring[1][0]-ring[0][0]
      return {before:d.target,after,references:d.references,beforeArea:w*h,afterArea:(w+gap)*h,
        matchPercent:100*h/(2*(w+h)),vertexDiff:0,issues:['틈새','정점 불일치'].map(type=>({type,distance:gap,geometry:line}))}
    }
    case '/brief':return {evidence:d,tool:'브라우저 좌표 계산',text:'선택 지점은 경도 '+d.lon.toFixed(6)+', 위도 '+d.lat.toFixed(6)+'입니다. 공개 예제에는 실제 토지 이용 정보가 없습니다.'}
    case '/reviews':case '/feedback':throw Error('공개 예제에서는 기록을 전송하지 않습니다.')
    default:throw Error('실제 데이터 조회는 국내 API 또는 데스크톱을 이용하세요.')
  }
}
