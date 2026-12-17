import {attributes} from './snapDbf'
import {identifyLayers,sourcePart} from './projectSource'
import {unzipSync} from 'fflate'
import {parseShp} from 'shpjs'
import init from 'sql.js'
import wasm from 'sql.js/dist/sql-wasm.wasm?url'
import type {Geometry,Polygon} from 'geojson'
import {codes,webBudget,type Usage,type Surface,type Layer,type SourceRow,type Attributes} from './snap'

const text=(b:Uint8Array)=>new TextDecoder().decode(b).trim()
const extension=(name:string)=>name.split('.').pop()?.toLowerCase()
const onlyFaces='면 도형(Polygon, MultiPolygon)만 검사할 수 있습니다.'
const oversized='웹 검수는 압축을 푼 파일까지 합계 20MB 이하로 선택하세요.'
const limit='레이어는 최대 8개까지 추가할 수 있습니다.'
function crs(code:string,wkt=''){
  if(codes.includes(code))return {crs:code}
  if(/^(PROJCS|GEOGCS|PROJCRS|GEOGCRS|GEODCRS)\s*\[/i.test(wkt))return {crs:'wkt',wkt}
  return {crs:''}
}
function checkUsage(usage:Usage){
  if(usage.features>webBudget.features||usage.vertices>webBudget.vertices)
    throw Error('웹 검수는 면 2만 건, 정점 40만 개까지 지원합니다. 파일을 나눠서 추가하세요.')
}
function layer(name:string,items:(Geometry|null)[],system:{crs:string,wkt?:string},source:{size:number},labels:string[],rows:SourceRow[]=items.map(()=>({values:{}}))):Layer{
  let xyOnly=true
  const faces:Surface[]=[]
  const records:string[]=[]
  let vertices=0
  for(const [i,g] of items.entries()){
    if(g===null)continue
    if(!g||!(g.type==='Polygon'||g.type==='MultiPolygon'))throw Error(onlyFaces)
    const parts=g.type==='Polygon'?[g.coordinates]:g.coordinates
    if(!parts?.length)throw Error('빈 면이 있습니다.')
    for(const polygon of parts){
      if(!polygon.length)throw Error('외곽선이 없습니다.')
      for(const ring of polygon){
        if(!Array.isArray(ring)||ring.length<4||ring.some(p=>!Array.isArray(p)||!Number.isFinite(p[0])||!Number.isFinite(p[1])))
          throw Error('면의 정점 좌표를 확인하세요.')
        if(ring.some(p=>p.length!==2))xyOnly=false
        vertices+=ring.length
        if(ring[0][0]!==ring.at(-1)![0]||ring[0][1]!==ring.at(-1)![1])throw Error('닫히지 않은 경계가 있습니다.')
      }
    }
    records.push(labels[i]||String(i+1)+'번')
    rows[i].face=faces.length
    faces.push({type:g.type,coordinates:g.coordinates} as Surface)
  }
  if(!faces.length)throw Error('검사할 면이 없습니다.')
  return {name,faces,records,vertices,source,...system,rows,xyOnly}
}

// 표준 GeoPackage 헤더의 바이트 순서, 선택적 범위, WKB 하위 도형별 차원을 따로 읽는다.
function gpGeometry(raw:Uint8Array,srid:number,mixed:boolean,onExtra:()=>void):Surface|null{
  const dv=new DataView(raw.buffer,raw.byteOffset,raw.byteLength)
  const flags=raw[3],size=[0,32,48,48,64][(flags>>1)&7]
  if(raw[0]!==71||raw[1]!==80||raw[2]!==0||size===undefined||(flags&224)||dv.getInt32(4,!!(flags&1))!==srid)
    throw Error('GeoPackage 도형 헤더와 좌표계를 확인하세요.')
  if(flags&16)return null
  let pos=8+size
  function read(child:boolean):Surface|null{
    const order=dv.getUint8(pos++)
    if(order>1)throw Error('WKB 바이트 순서가 올바르지 않습니다.')
    const little=order===1
    const uint=()=>{const v=dv.getUint32(pos,little);pos+=4;return v}
    const type=uint(),family=type%1000,extra=Math.floor(type/1000)
    if(extra)onExtra()
    if(extra>3)throw Error(onlyFaces)
    // 일반 GEOMETRY 열은 점·선·도형 모음이 섞일 수 있다. 면 전용 열과 복합 면 내부는 엄격히 읽는다.
    if(mixed&&!child&&[1,2,4,5,7].includes(family))return null
    const n=uint()
    if(family===6&&!child){
      const coordinates:Polygon['coordinates'][]=[]
      for(let i=0;i<n;i++)coordinates.push((read(true) as Polygon).coordinates)
      return {type:'MultiPolygon',coordinates}
    }
    if(family!==3)throw Error(onlyFaces)
    const coordinates:Polygon['coordinates']=[]
    for(let i=0;i<n;i++){
      const ring:number[][]=[],count=uint()
      for(let j=0;j<count;j++){
        ring.push([dv.getFloat64(pos,little),dv.getFloat64(pos+8,little)])
        pos+=extra===0?16:extra===3?32:24
      }
      coordinates.push(ring)
    }
    return {type:'Polygon',coordinates}
  }
  const result=read(false)
  if(result&&pos!==dv.byteLength)throw Error('GeoPackage의 도형 길이가 올바르지 않습니다.')
  return result
}
const quote=(s:string)=>'"'+s.replaceAll('"','""')+'"'
async function gpkg(bytes:Uint8Array,name:string,source:{size:number},remaining:number,usage?:Usage){
  if(text(bytes.subarray(0,15))!=='SQLite format 3')throw Error('GeoPackage 파일을 확인하세요.')
  const SQL=await init({locateFile:()=>wasm})
  const db=new SQL.Database(bytes)
  try{
    db.run('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;')
    const rows=db.exec("SELECT g.table_name,g.column_name,g.srs_id,s.organization,s.organization_coordsys_id,s.definition,upper(g.geometry_type_name) "+
      "FROM gpkg_geometry_columns g JOIN gpkg_contents c ON c.table_name=g.table_name "+
      "JOIN gpkg_spatial_ref_sys s ON s.srs_id=g.srs_id JOIN sqlite_schema t ON t.type='table' AND t.name=g.table_name "+
      "WHERE c.data_type='features' AND upper(g.geometry_type_name) IN ('POLYGON','MULTIPOLYGON','GEOMETRY') ORDER BY g.table_name")[0]?.values||[]
    const layers:Layer[]=[]
    for(const [table,column,srid,org,id,wkt,kind] of rows){
      // SQLite의 64비트 기본키는 숫자로 변환하지 않고 원문 그대로 보존한다.
      const pk=db.exec('SELECT name FROM pragma_table_info(?) WHERE pk=1 AND upper(type)=\'INTEGER\'',[String(table)])[0]?.values[0]?.[0]
      const idExpr=pk?'CAST('+quote(String(pk))+' AS TEXT)':'NULL'
      const cols=(db.exec('SELECT name,type FROM pragma_table_info(?)',[String(table)])[0]?.values||[])
        .filter(([key])=>key!==column&&key!==pk)
      if(cols.length>256)throw Error('속성 열은 256개까지 지원합니다.')
      const fields=cols.map(([key,type])=>{
        const k=quote(String(key))
        return /INT/i.test(String(type))?'CAST('+k+' AS TEXT)':k
      })
      const stmt=db.prepare('SELECT '+[quote(String(column)),idExpr,...fields].join(',')+' FROM '+quote(String(table)))
      const items:(Surface|null)[]=[],labels:string[]=[],originals:SourceRow[]=[]
      let hasFace=false,skipped=0,xy=true
      let row=0
      try{
        while(stmt.step()){
          row++
          if(row>100000||row*cols.length>1000000)throw Error('속성 수가 많습니다. 파일을 나눠 주세요.')
          const [raw,id,...cells]=stmt.get()
          if(raw!==null&&!(raw instanceof Uint8Array))throw Error('도형 열이 올바르지 않습니다.')
          const g=raw===null?null:gpGeometry(raw,Number(srid),kind==='GEOMETRY',()=>{xy=false})
          if(!g&&raw instanceof Uint8Array&&!(raw[3]&16)){skipped++;continue}
          const values=Object.fromEntries(cols.map(([key,type],i)=>{
            const v=cells[i]
            return [String(key),/INT/i.test(String(type))&&v!==null&&Number.isSafeInteger(Number(v))?Number(v):v]
          }))
          originals.push({fid:id===null?undefined:String(id),values})
          labels.push(id===null?row+'번':'FID '+id)
          items.push(g)
          if(!g)continue
          hasFace=true
          if(layers.length>=remaining)throw Error(limit)
          if(usage){
            usage.features++
            const polygons=g.type==='Polygon'?[g.coordinates]:g.coordinates
            for(const polygon of polygons)for(const ring of polygon)usage.vertices+=ring.length
            checkUsage(usage)
          }
        }
      }finally{stmt.free()}
      if(!hasFace)continue
      const system=crs(String(org).toUpperCase()==='EPSG'?String(id):'',String(wkt))
      const result=layer(name+' / '+table,items,system,source,labels,originals)
      if(skipped)result.warning='면 이외의 도형 '+skipped+'건은 제외됩니다.'
      result.xyOnly=xy
      result.groupPackage=['group_no','row_b','overlap_m2'].every(field=>cols.some(([name])=>name===field))
      layers.push(result)
    }
    if(!layers.length)throw Error('GeoPackage에 검사할 면 레이어가 없습니다.')
    return layers
  }finally{db.close()}
}

function shapefile(name:string,b:Uint8Array,prj:string,source:{size:number},dbf?:Uint8Array,cpg=''){
  const dv=new DataView(b.buffer,b.byteOffset,b.byteLength)
  const type=dv.getInt32(32,true)
  if(dv.getInt32(0)!==9994||dv.getInt32(24)*2!==b.length||dv.getInt32(28,true)!==1000)throw Error('SHP 헤더가 올바르지 않습니다.')
  if(![5,15,25].includes(type))throw Error(onlyFaces)
  const labels:string[]=[]
  for(let offset=100;offset<b.length;){
    const len=dv.getInt32(offset+4)*2,record=dv.getInt32(offset+8,true)
    if(len<4||offset+8+len>b.length||(record!==0&&record!==type))throw Error('SHP 도형이 손상되었습니다.')
    labels.push('레코드 '+dv.getInt32(offset))
    offset+=8+len
  }
  const shapes=parseShp(b)
  // 경위도로 보이는 SHP도 화면에서 좌표계를 바꿀 수 있다.
  const authority=prj.match(/(?:AUTHORITY|ID)\s*\[\s*"EPSG"\s*,\s*"?(\d+)"?\s*\]\s*\]$/i)
  const attrs=attributes(dbf,cpg,shapes.length)
  const result=layer(name,shapes,crs(authority?.[1]||'',prj),source,labels,shapes.map((_,i)=>({
    fid:labels[i].slice(4),values:attrs.rows[i]||{}
  })))
  result.warning=attrs.warning
  if(type!==5)result.xyOnly=false
  if(!prj&&result.faces.every(g=>{
    const p=g.type==='Polygon'?g.coordinates[0][0]:g.coordinates[0][0][0]
    return Math.abs(p[0])<=180&&Math.abs(p[1])<=90
  }))result.crs='4326'
  return result
}

export async function readLayers(files:File[],remaining:number,available:number,used:Usage={features:0,vertices:0}){
  const usage=Number.isFinite(available)?{...used}:undefined
  let entries=0
  if(!remaining)throw Error(limit)
  if(files.reduce((total,f)=>total+f.size,0)>available)throw Error(oversized)
  const result:Layer[]=[]
  const sidecars=['prj','dbf','shx','cpg','qpj','sbn','sbx','qix','xml']
  const standalone=files.filter(f=>extension(f.name)==='shp')
  const side=files.filter(f=>sidecars.includes(extension(f.name)||''))
  const stem=(s:string)=>s.replace(/\.[^.]+$/,'').toLowerCase()
  for(const file of files){
    const {name}=file,ext=extension(name)
    if(side.includes(file))continue
    const start=result.length
    if(result.length>=remaining)throw Error(limit)
    const b=new Uint8Array(await file.arrayBuffer())
    const source={size:file.size}
    let parts:ReturnType<typeof sourcePart>[]|undefined
    try{
      if(ext==='gpkg')result.push(...await gpkg(b,name,source,remaining-result.length,usage))
      else if(ext==='geojson'||ext==='json'){
        const parse=JSON.parse as (s:string,fn:(key:string,v:unknown,ctx?:{source?:string})=>unknown)=>any
        const data=parse(text(b),(_key,v,ctx)=>{
          if(typeof v==='number'&&Number.isInteger(v)&&!Number.isSafeInteger(v)){
            if(!ctx?.source)throw Error('큰 정수 보존을 지원하는 최신 브라우저를 사용하세요.')
            return ctx.source
          }
          return v
        })
        const items=data.type==='FeatureCollection'?data.features.map((f:{geometry:Geometry})=>f.geometry):
          [data.type==='Feature'?data.geometry:data]
        const declared=String(data.crs?.properties?.name||data.crs?.properties?.code||'')
        const code=!declared||/CRS84$/i.test(declared)?'4326':declared.match(/\d+$/)?.[0]||''
        const features=data.type==='FeatureCollection'?data.features:[data]
        const labels=features.map((f:{id?:unknown},i:number)=>
          typeof f.id==='string'||typeof f.id==='number'?'ID '+f.id:(i+1)+'번')
        const originals=features.map((f:{id?:unknown,properties?:Attributes})=>{
          const values={...f.properties}
          if(f.id!==undefined){
            let field='gw_id'
            while(Object.hasOwn(values,field))field+='_'
            values[field]=String(f.id)
          }
          return {values}
        })
        result.push(layer(name,items,crs(code),source,labels,originals))
      }else if(ext==='shp'){
        const related=side.filter(s=>stem(s.name)===stem(name)||s.name.toLowerCase()===name.toLowerCase()+'.xml')
        source.size+=related.reduce((n,f)=>n+f.size,0)
        parts=related.map(sourcePart)
        const find=(kind:string)=>parts?.find(p=>p.kind===kind)
        const prj=await (find('prj')??find('qpj'))?.read(),cpg=await find('cpg')?.read()
        result.push(shapefile(name,b,prj?text(prj):'',source,await find('dbf')?.read(),cpg?text(cpg):''))
      }else if(ext==='zip'){
        let total=0
        // fflate는 UTF-8 표시가 있는 이름을 직접 읽는다. 구형 윈도우 ZIP에만 CP949를 적용한다.
        const decoder=new TextDecoder('euc-kr')
        const contents=unzipSync(b,{filenameDecoder:bytes=>decoder.decode(bytes),filter:entry=>{
          if(usage&&++entries>webBudget.entries)throw Error('한 번에 추가하는 ZIP 파일의 항목을 512개 이하로 줄여 주세요.')
          total+=entry.originalSize
          if(!Number.isSafeInteger(total)||total>available)throw Error(oversized)
          return !/(^|\/)(__MACOSX\/|\._)/i.test(entry.name)&&/\.(shp|prj|qpj|dbf|cpg)$/i.test(entry.name)
        }})
        source.size=Math.max(source.size,total)
        const keys=Object.keys(contents)
        const names=keys.filter(k=>/\.shp$/i.test(k))
        if(!names.length)throw Error('ZIP 안에 SHP 파일이 없습니다.')
        if(names.length+result.length>remaining)throw Error(limit)
        for(const key of names){
          const prj=keys.find(k=>stem(k)===stem(key)&&/\.(prj|qpj)$/i.test(k))
          const find=(ext:string)=>keys.find(k=>stem(k)===stem(key)&&extension(k)===ext)
          const dbf=find('dbf'),cpg=find('cpg')
          result.push(shapefile(name+' / '+key,contents[key],prj?text(contents[prj]):'',source,dbf?contents[dbf]:undefined,cpg?text(contents[cpg]):''))
        }
      }else throw Error('지원하지 않는 파일 형식입니다.')
      if(usage&&ext!=='gpkg'){
        for(const item of result.slice(start)){
          usage.features+=item.faces.length
          usage.vertices+=item.vertices||0
        }
        checkUsage(usage)
      }
      available-=source.size
      if(available<0)throw Error(oversized)
      await identifyLayers(result.slice(start),b,parts)
    }catch(e){
      const message=e instanceof Error&&/[가-힣]/.test(e.message)?e.message:'파일 형식이나 손상 여부를 확인하세요.'
      throw Error(name+' — '+message)
    }
  }
  if(side.length&&!standalone.length)throw Error('SHP 부속 파일은 .shp와 함께 선택하세요.')
  if(!result.length)throw Error('검사할 면 레이어를 선택하세요.')
  return result
}
