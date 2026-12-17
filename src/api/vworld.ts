import {computed,ref} from 'vue'
import {xy,type XY} from '../core/geo'

// 주소·장소·데이터·WFS 요청을 합산한다. 이 탭의 일괄 조회에 적용할 잔량이다.
export const publicBatchLimit=20
export const publicQueries=ref(0)
export const publicRemaining=computed(()=>Math.max(0,publicBatchLimit-publicQueries.value))
let publicKey=''
export const validKey=(s:string)=>/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(s)
export async function publicMapKey(){
  if(window.location.origin!=='https://geo-workbench-33r.pages.dev')return ''
  try{
    const response=await fetch('/map-config',{cache:'no-store',credentials:'omit',referrerPolicy:'origin',
      headers:{'X-Map-Client':'geo-workbench'},signal:AbortSignal.timeout(5000)})
    if(!response.ok)return ''
    const {key}=await response.json()
    publicKey=typeof key==='string'&&validKey(key)?key:''
    return publicKey
  }catch{return ''}
}

// 외부 스크립트는 동일 출처 권한이 없는 임시 프레임에서만 실행한다.
function query(path:'address'|'search'|'data'|'wfs',key:string,args:Record<string,string>){
  if(!key)throw Error('브이월드 인증키를 설정하세요.')
  if(key===publicKey)publicQueries.value++
  const domain=window.location.hostname
  const params=path==='wfs'
    ?new URLSearchParams({service:'WFS',version:'1.1.0',key,domain,...args})
    :new URLSearchParams({service:path,version:'2.0',crs:'EPSG:4326',format:'json',key,domain,callback:'onResult',...args})
  return new Promise<any>((resolve,reject)=>{
    const frame=document.createElement('iframe')
    frame.hidden=true
    frame.sandbox.add('allow-scripts')
    frame.allow="geolocation 'none'"
    frame.referrerPolicy='origin'
    const timer=setTimeout(()=>finish('브이월드 응답이 지연되고 있습니다. 잠시 후 다시 시도하세요.'),12000)
    function finish(message?:string){
      clearTimeout(timer)
      window.removeEventListener('message',receive)
      frame.remove()
      if(message)reject(Error(message))
    }
    function receive(event:MessageEvent){
      if(event.source!==frame.contentWindow||event.origin!=='null')return
      if(path==='wfs'){finish();resolve(event.data);return}
      const r=event.data?.response
      if(!r){finish('브이월드 응답을 읽지 못했습니다.');return}
      if(r.status==='NOT_FOUND'){finish();resolve(null);return}
      if(r.status!=='OK'){
        const code=String(r.error?.code||'').replace(/[^a-z0-9_]/gi,'').slice(0,32)
        finish('브이월드 요청이 거절되었습니다. 인증 범위와 검색 조건을 확인하세요.'+(code?' ('+code+')':''))
        return
      }
      finish()
      resolve(r)
    }
    window.addEventListener('message',receive)
    // 운영 도메인의 콜백만 CSP 해시로 허용한다. 변경 시 public/_headers와 함께 검사한다.
    frame.srcdoc='<meta name="referrer" content="origin"><script>function onResult(data){parent.postMessage(data,"'+window.location.origin+'")}window.addEventListener("error",()=>onResult(null),true)<\/script>'+
      '<script src="https://api.vworld.kr/req/'+path+'?'+params.toString().replaceAll('&','&amp;')+'"><\/script>'
    document.body.append(frame)
  })
}

function positionOf(row:any){
  const lon=Number(row?.point?.x),lat=Number(row?.point?.y)
  if(!(lon>=124&&lon<=132.5&&lat>=32&&lat<=40))throw Error('검색 결과의 좌표를 확인할 수 없습니다.')
  return [lon,lat] as XY
}
function locationInfo([lon,lat]:XY,address:string){
  const [x,y]=xy([lon,lat],4326,5186)
  return {address,lon,lat,x,y,source:'국토교통부 브이월드'}
}
export class AddressNotFound extends Error {}
export async function addressLookup(key:string,type:string,input:string,position?:XY){
  const r=await query('address',key,position?{type:'BOTH',request:'getaddress',point:position.join(',')}:
    {type,request:'getcoord',address:input,refine:'true'})
  const row=position?r?.result?.[0]:r?.result
  if(!row)throw new AddressNotFound('주소를 찾지 못했습니다. 주소 유형과 검색 위치를 확인하세요.')
  const s=(position?row:r.refined)?.structure||{}
  const code=String(s.level4LC||'')
  const legalCode=/^\d{10}(?:\d{9})?$/.test(code)?code.slice(0,10):undefined
  const find=(kind:string)=>r.result.find((v:any)=>v.type?.toUpperCase()===kind)?.text
  return {...locationInfo(position??positionOf(row),position?row.text:r.refined?.text||input),
    legalCode,pnu:code.length===19&&legalCode?code:undefined,adminCode:s.level4AC,road:position?find('ROAD'):undefined,parcel:position?find('PARCEL'):undefined}
}
export async function placeLookup(key:string,input:string){
  const r=await query('search',key,{request:'search',type:'place',query:input,size:'10',page:'1'})
  const rows:any[]=r?.result?.items||[]
  if(!rows.length)throw Error('장소를 찾지 못했습니다. 지역명과 장소명을 함께 입력하세요.')
  const normalize=(s:string)=>s.replace(/\s+/g,'').toLowerCase()
  const exact=(row:any)=>Number(normalize(row.title||'')===normalize(input))
  rows.sort((a,b)=>exact(b)-exact(a))
  return rows.map(row=>({...locationInfo(positionOf(row),row.title),road:row.address?.road,parcel:row.address?.parcel}))
}
function checkPolygon(f:import('geojson').Feature){
  if(!['Polygon','MultiPolygon'].includes(f?.geometry?.type))throw Error('조회한 레이어의 면 도형을 읽을 수 없습니다.')
}

export async function buildingWfs(key:string,box:string){
  // 브이월드 WFS 1.1.0의 EPSG:4326 경계는 위도부터, GeoJSON 결과는 경도부터 읽는다.
  const [west,south,east,north]=box.slice(4,-1).split(',')
  const data=await query('wfs',key,{request:'GetFeature',typename:'lt_c_bldginfo',srsname:'EPSG:4326',
    bbox:[south,west,north,east].join(','),output:'text/javascript',format_options:'callback:onResult',maxfeatures:'1000'})
  if(data?.type!=='FeatureCollection'||!Array.isArray(data.features))throw Error('통합건물 응답을 확인할 수 없습니다.')
  const features:import('geojson').Feature[]=data.features
  const limited=features.length>=1000||[data.totalFeatures,data.numberMatched,data.numberReturned].some(n=>Number(n)>features.length)
  if(!limited)features.forEach(checkPolygon)
  return {features,limited}
}

export async function dataLookup(key:string,layer:string,filter:Record<string,string>,limit=1000,beforePage?:()=>void){
  const features:import('geojson').Feature[]=[]
  for(let page=1;features.length<limit;page++){
    beforePage?.()
    const r=await query('data',key,{request:'GetFeature',data:layer,size:String(limit),page:String(page),geometry:'true',attribute:'true',...filter})
    const rows=r?.result?.featureCollection?.features
    if(!r||!rows?.length)break
    for(const f of rows){
      checkPolygon(f)
      features.push(f)
      if(features.length===limit)break
    }
    if(features.length>=Number(r.record?.total||features.length))break
  }
  return features
}

export function polygonFilter(g:import('geojson').Geometry){
  if(g.type!=='Polygon'&&g.type!=='MultiPolygon')throw Error('조회 범위에 면을 선택하세요.')
  const polygon=(rings:number[][][])=>'('+rings.map(r=>'('+r.map(([x,y])=>x.toFixed(7)+' '+y.toFixed(7)).join(',')+')').join(',')+')'
  const wkt=g.type==='Polygon'?'POLYGON'+polygon(g.coordinates):'MULTIPOLYGON('+g.coordinates.map(polygon).join(',')+')'
  if(encodeURIComponent(wkt).length>7200)throw Error('선택한 경계가 복잡합니다. 지도 영역을 좁혀서 조회하세요.')
  return wkt
}
