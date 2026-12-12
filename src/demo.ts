import type {Feature} from 'geojson'
import {geoPackage} from './gpkgExport'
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
// 입력 열이 계산 결과와 겹치면 원본 값에 별도 이름을 붙여 보존한다.
function merge(row:Record<string,unknown>,generated:Record<string,unknown>){
  const merged={...row,...generated}
  for(const key of Object.keys(generated)){
    if(!Object.hasOwn(row,key))continue
    let saved=key+'_원본'
    for(let n=2;Object.hasOwn(merged,saved);n++)saved=key+'_원본_'+n
    merged[saved]=row[key]
  }
  return merged
}

async function exportData(features:Feature[],format:string,epsg:number){
  if(format==='csv'){
    const rows=features.map(f=>merge(f.properties||{},{geometry:JSON.stringify(shape(f.geometry,4326,epsg))}))
    const columns=Array.from(new Set(rows.flatMap(row=>Object.keys(row))))
    return new Blob(['\ufeff',Papa.unparse(rows,{columns,escapeFormulae:true})])
  }
  const SQL=await init({locateFile:()=>wasm})
  return new Blob([new Uint8Array(geoPackage(SQL,features,epsg))],{type:'application/geopackage+sqlite3'})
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
      if(file.name.toLowerCase().endsWith('.xlsx')){
        const {readSheet}=await import('read-excel-file/browser')
        const [head,...items]=await readSheet(file)
        const keys=head?.map(v=>String(v??'').trim())
        if(!keys?.length||keys.some(key=>!key)||new Set(keys).size!==keys.length)throw Error('첫 행에 중복되지 않는 열 이름을 입력하세요.')
        if(!items.length)throw Error('변환할 주소 행이 없습니다.')
        return items.map(row=>Object.fromEntries(keys.map((key,i)=>[key,row[i]])))
      }
      const csv=Papa.parse(await file.text(),{header:true,skipEmptyLines:'greedy'})
      if(csv.errors.some(e=>e.code!=='UndetectableDelimiter')||csv.meta.fields?.some(key=>!key.trim()))throw Error('주소 파일의 열 이름과 행별 열 개수를 확인하세요.')
      if(!csv.data.length)throw Error('변환할 주소 행이 없습니다.')
      return csv.data
    }
    case '/batch':return d.rows.map((r:any)=>{
      try{
        const loc=locate(String(r[d.column]))
        return feature({type:'Point',coordinates:[loc.lon,loc.lat]},merge(r,loc))
      }catch{return {properties:{...r,error:'예제에 없는 주소'}}}
    })
    case '/brief':return {evidence:d,tool:'브라우저 좌표 계산',text:'선택 지점은 경도 '+d.lon.toFixed(6)+', 위도 '+d.lat.toFixed(6)+'입니다. 공개 예제에는 실제 토지 이용 정보가 없습니다.'}
    case '/reviews':case '/feedback':throw Error('공개 예제에서는 기록을 전송하지 않습니다.')
    default:throw Error('실제 데이터 조회는 국내 API 또는 데스크톱을 이용하세요.')
  }
}
