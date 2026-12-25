import {computed,ref} from 'vue'
import {xy,type XY} from '../core/geo'

// 주소·장소·데이터·WFS 요청을 합산한다. 이 탭의 일괄 조회에 적용할 잔량이다.
export const publicBatchLimit=20
export const publicUsage=ref({address:0,search:0,data:0,wfs:0})
export const publicQueries=computed(()=>Object.values(publicUsage.value).reduce((sum,n)=>sum+n,0))
export const publicRemaining=computed(()=>Math.max(0,publicBatchLimit-publicQueries.value))
let publicKey=''
export const validKey=(s:string)=>/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(s)
export const publicHost=()=>window.location.origin==='https://geo-workbench-33r.pages.dev'
export async function publicMapKey(current=()=>true){
  if(!publicHost())return ''
  try{
    const response=await fetch('/map-config',{cache:'no-store',credentials:'omit',referrerPolicy:'origin',
      headers:{'X-Map-Client':'geo-workbench'},signal:AbortSignal.timeout(5000)})
    if(!response.ok)return ''
    const {key}=await response.json()
    if(!current())return ''
    publicKey=typeof key==='string'&&validKey(key)?key:''
    return publicKey
  }catch{return ''}
}

// 개별 주소가 틀린 경우와 다음 행까지 중단해야 하는 서비스 장애를 구분한다.
export class VWorldPause extends Error {}
function serviceError(raw:unknown){
  const code=typeof raw==='string'||typeof raw==='number'?String(raw).toUpperCase():''
  switch(code){
    case '21':case '22':case '23':case 'INVALID_KEY':case 'INCORRECT_KEY':case 'UNAVAILABLE_KEY':
      return '브이월드 인증키와 허용 도메인을 확인하세요. 열쇠 버튼에서 키를 변경할 수 있습니다.'
    case '24':case 'OVER_REQUEST_LIMIT':
      return '브이월드 서비스 이용 한도에 도달했습니다. 키의 이용량을 확인하거나 다른 개인 키를 적용하세요.'
    case '31':case '32':case 'SYSTEM_ERROR':case 'UNKNOWN_ERROR':
      return '브이월드 서비스 오류입니다. 잠시 후 다시 시도하세요.'
  }
}

// 외부 스크립트는 동일 출처 권한이 없는 임시 프레임에서만 실행한다.
function query(path:'address'|'search'|'data'|'wfs',key:string,args:Record<string,string>,signal?:AbortSignal){
  const cancelled=()=>new DOMException('브이월드 조회를 취소했습니다.','AbortError')
  if(signal?.aborted)throw cancelled()
  if(!key)throw Error('브이월드 인증키를 설정하세요.')
  if(key===publicKey)publicUsage.value[path]++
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
    function finish(message?:string){
      clearTimeout(timer)
      window.removeEventListener('message',receive)
      signal?.removeEventListener('abort',abort)
      frame.remove()
      if(message)reject(Error(message))
    }
    function pause(message:string){finish();reject(new VWorldPause(message))}
    function abort(){finish();reject(cancelled())}
    function receive(event:MessageEvent){
      if(event.source!==frame.contentWindow||event.origin!=='null')return
      const r=event.data?.response
      if(path==='wfs'&&!r){finish();resolve(event.data);return}
      if(!r){pause('브이월드 응답을 받지 못했습니다. 연결 상태를 확인한 뒤 다시 시도하세요.');return}
      if(r.status==='NOT_FOUND'){finish();resolve(null);return}
      if(r.status!=='OK'){
        const issue=serviceError(r.error?.code)
        if(issue){pause(issue);return}
        if(path==='data'&&r.error?.code==='INVALID_RANGE'){
          finish('조회 범위가 너무 넓습니다. 지도를 더 확대하거나 지적도·주제도에서 경계를 확인하세요.')
          return
        }
        finish('브이월드 요청이 거절되었습니다. 인증 범위와 검색 조건을 확인하세요.')
        return
      }
      finish()
      resolve(r)
    }
    // 운영 도메인의 콜백만 CSP 해시로 허용한다. 변경 시 public/_headers와 함께 검사한다.
    frame.srcdoc='<meta name="referrer" content="origin"><script>function onResult(data){parent.postMessage(data,"'+window.location.origin+'")}window.addEventListener("error",()=>onResult(null),true)<\/script>'+
      '<script src="https://api.vworld.kr/req/'+path+'?'+params.toString().replaceAll('&','&amp;')+'"><\/script>'
    const timer=setTimeout(()=>pause('브이월드 응답이 지연되고 있습니다. 잠시 후 다시 시도하세요.'),12000)
    window.addEventListener('message',receive)
    signal?.addEventListener('abort',abort)
    try{document.body.append(frame)}catch{pause('브이월드 요청을 시작할 수 없습니다.')}
  })
}

function positionOf(row:any,message='검색 결과의 좌표를 확인할 수 없습니다.'){
  const coordinate=(v:unknown)=>typeof v==='number'?v:typeof v==='string'&&/^\d{1,3}(?:\.\d+)?$/.test(v)?Number(v):NaN
  const lon=coordinate(row?.point?.x),lat=coordinate(row?.point?.y)
  if(!(lon>=124&&lon<=132.5&&lat>=32&&lat<=40))throw Error(message)
  return [lon,lat] as XY
}
function locationInfo([lon,lat]:XY,address:string){
  const [x,y]=xy([lon,lat],4326,5186)
  return {address,lon,lat,x,y,source:'국토교통부 브이월드'}
}
export class AddressNotFound extends Error {}
export async function addressLookup(key:string,type:string,input:string,position?:XY,signal?:AbortSignal){
  const r=await query('address',key,position?{type:'BOTH',request:'getaddress',point:position.join(',')}:
    {type,request:'getcoord',address:input,refine:'true'},signal)
  const row=position?r?.result?.[0]:r?.result
  if(!row)throw new AddressNotFound('주소를 찾지 못했습니다. 주소 유형과 검색 위치를 확인하세요.')
  const s=(position?row:r.refined)?.structure||{}
  const code=String(s.level4LC||'')
  const legalCode=/^\d{10}(?:\d{9})?$/.test(code)?code.slice(0,10):undefined
  const find=(kind:string)=>r.result.find((v:any)=>v.type?.toUpperCase()===kind)?.text
  return {...locationInfo(position??positionOf(row),position?row.text:r.refined?.text||input),
    legalCode,pnu:code.length===19&&legalCode?code:undefined,adminCode:s.level4AC,road:position?find('ROAD'):undefined,parcel:position?find('PARCEL'):undefined}
}

const pageSize=10
const nearbyLimit=1000
export const nearbyTerms=['카페','편의점','약국','병원','주차장','공원','도서관','학교','지하철역','버스정류장',
  '주유소','은행','화장실','음식점','호텔','경찰서','소방서','대피소','마트','어린이집'] as const
const allowedNearby=new Set<string>(nearbyTerms)
const noPlace='장소를 찾지 못했습니다. 지역명과 장소명을 함께 입력하세요.'
const invalidPlace='장소 검색 응답을 확인할 수 없습니다.'
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)
function placeText(value:unknown){
  if(value==null)return
  if(typeof value!=='string'||value.length>300||/[\p{Cc}\p{Cf}\p{Cs}<>\u2028\u2029]/u.test(value))throw Error(invalidPlace)
  return value.trim()||undefined
}
export function placeResults(response:unknown,input:string){
  const rows=response===null?[]:record(response)&&record(response.result)?response.result.items:undefined
  if(!Array.isArray(rows))throw Error(invalidPlace)
  return validatedPlaces(rows.slice(0,pageSize),input)
}
function validatedPlaces(rows:unknown[],input:string){
  if(!rows.length)throw Error(noPlace)
  const normalize=(s:string)=>s.replace(/\s+/g,'').toLowerCase()
  const wanted=normalize(input),seen=new Set<string>()
  // 손상된 항목을 걸러 나머지 한 곳을 유일한 후보로 오인하지 않도록 목록 전체를 검증한다.
  const results=Array.from(rows,row=>{
    if(!record(row))throw Error(invalidPlace)
    const title=placeText(row.title),address=row.address
    if(!title||address!=null&&!record(address))throw Error(invalidPlace)
    return {...locationInfo(positionOf(row,invalidPlace),title),road:placeText(address?.road),parcel:placeText(address?.parcel)}
  }).filter(row=>{
    const id=JSON.stringify([normalize(row.address),row.lon,row.lat])
    if(seen.has(id))return false
    seen.add(id)
    return true
  })
  const exact=(name:string)=>Number(normalize(name)===wanted)
  return results.sort((a,b)=>exact(b.address)-exact(a.address))
}
export type PlaceResult=ReturnType<typeof placeResults>[number]
export type PlacePage={rows:PlaceResult[],page:number,pages:number,total?:number}

function count(value:unknown){
  if(typeof value==='string'&&/^\d{1,16}$/.test(value))value=Number(value)
  if(typeof value!=='number'||!Number.isSafeInteger(value)||value<0)throw Error(invalidPlace)
  return value
}
export function readPlacePage(response:unknown,input:string,page:number):PlacePage{
  return parsePlacePage(response,input,page,pageSize)
}
function parsePlacePage(response:unknown,input:string,page:number,limit:typeof pageSize|typeof nearbyLimit):PlacePage{
  function empty():PlacePage{
    if(limit===pageSize)throw Error(noPlace)
    return {rows:[],page,pages:0,total:0}
  }
  if(response===null&&page===1)return empty()
  if(!record(response)||!record(response.result)||!Array.isArray(response.result.items))throw Error(invalidPlace)
  const size=response.result.items.length
  if(size>limit)throw Error(invalidPlace)
  // 페이지 정보 없는 단건 응답은 일반 장소 검색에서만 허용한다.
  if(limit===pageSize&&page===1&&!Object.hasOwn(response,'page')&&!Object.hasOwn(response,'record'))
    return {rows:placeResults(response,input),page,pages:1}
  if(!record(response.page)||!record(response.record))throw Error(invalidPlace)
  const pages=count(response.page.total),total=count(response.record.total)
  if(count(response.page.current)!==page||count(response.page.size)!==limit||pages!==Math.ceil(total/limit))
    throw Error(invalidPlace)
  if(!total&&!size&&page===1)return empty()
  // 제공 기관의 페이지 건수는 같은 지점을 합치기 전의 원본 행 수로 대조한다.
  if(page<1||page>pages||size!==Math.min(limit,total-(page-1)*limit))throw Error(invalidPlace)
  return {rows:validatedPlaces(response.result.items,input),page,pages,total}
}
export async function placePage(key:string,input:string,page:number,signal?:AbortSignal):Promise<PlacePage>{
  if(!Number.isSafeInteger(page)||page<1||page>Math.ceil(Number.MAX_SAFE_INTEGER/pageSize))
    throw Error('검색할 페이지 번호를 확인하세요.')
  // 장소명 입력란에 붙여 넣은 좌표·연락처·인증키 형식은 외부로 보내지 않는다.
  if(/[<>{}@]|\d+\.\d+/.test(input)||/\d{7,}|[a-f\d]{32}/i.test(input.replace(/[\s()-]/g,'')))
    throw Error('장소명만 입력하세요. 좌표·연락처·인증키는 제외하세요.')
  const response=await query('search',key,{request:'search',type:'place',query:input,size:String(pageSize),page:String(page)},signal)
  return readPlacePage(response,input,page)
}
export async function nearbyPlaces(key:string,term:string,bounds:[number,number,number,number],signal?:AbortSignal):Promise<{rows:PlaceResult[],total:number}>{
  if(!allowedNearby.has(term))throw Error('주변에서 조회할 시설 종류를 확인하세요.')
  const invalidBounds='주변 시설 조회 범위를 확인하세요.'
  if(!Array.isArray(bounds)||bounds.length!==4)throw Error(invalidBounds)
  const [west,south,east,north]=bounds
  const box=[west,south,east,north]
  // 국내 최대 반경 5km를 감싸는 검색 상자만 허용한다. 실제 원 안의 판정은 거리 계산 후 처리한다.
  if(!box.every(Number.isFinite)||west<124||east>132.5||south<32||north>40||
    west>=east||south>=north||east-west>0.13||north-south>0.1)throw Error(invalidBounds)
  const response=await query('search',key,{request:'search',type:'place',query:term,bbox:box.join(','),
    size:String(nearbyLimit),page:'1'},signal)
  const {rows,total}=parsePlacePage(response,term,1,nearbyLimit)
  if(total===undefined)throw Error(invalidPlace)
  return {rows,total}
}
export async function placeLookup(key:string,input:string,signal?:AbortSignal){
  return (await placePage(key,input,1,signal)).rows
}

function checkPolygon(f:import('geojson').Feature){
  if(!['Polygon','MultiPolygon'].includes(f?.geometry?.type))throw new IncompleteData()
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

// 지번 하나에 해당하는 경계가 유일한지 확인한다. 불완전한 응답은 '경계 없음'과 구분한다.
export async function lookupParcel(key:string,id:string,signal:AbortSignal):Promise<import('geojson').Feature|null>{
  if(!/^\d{10}[12]\d{8}$/.test(id))throw Error('19자리 필지 번호를 확인하세요.')
  const response=await query('data',key,{request:'GetFeature',data:'LP_PA_CBND_BUBUN',
    attrFilter:'pnu:=:'+id,size:'2',page:'1',geometry:'true',attribute:'true'},signal)
  if(response===null)return null
  const rows=response.result?.featureCollection?.features
  const total=response.record?.total
  if(!Array.isArray(rows)||total!==undefined&&!/^\d+$/.test(String(total)))
    throw Error('필지 응답을 확인할 수 없습니다.')
  if(rows.length>1||Number(total)>1)throw Error('한 지번에 여러 경계가 있습니다. 지번을 확인하세요.')
  if(total!==undefined&&Number(total)!==rows.length||!rows.length&&total===undefined||rows.length&&!rows[0])
    throw Error('필지 경계 응답이 완전하지 않습니다.')
  return rows.length?rows[0]:null
}

export class IncompleteData extends Error {
  constructor(){super('조회 응답이 불완전합니다. 범위를 확인한 뒤 다시 조회하세요.')}
}

// 전체 건수와 실제로 받은 행 수가 맞아야 조회 결과로 사용한다.
export async function readDataPages(fetchPage:(n:number)=>Promise<unknown>,limit:number,preview?:'school'|(()=>void)){
  const rows:import('geojson').Feature[]=[]
  const seen=new Set<string>()
  let expected:number|undefined
  const number=(value:unknown)=>{
    try{return count(value)}catch{throw new IncompleteData()}
  }
  if(!Number.isSafeInteger(limit)||limit<1||limit>1000)throw new IncompleteData()
  for(let page=1;;page++){
    const data=await fetchPage(page)
    if(page===1&&data===null)return rows
    if(!record(data)||!record(data.result)||!record(data.result.featureCollection))throw new IncompleteData()
    const items=data.result.featureCollection.features
    if(!Array.isArray(items)||items.length>limit)throw new IncompleteData()
    // 학교 안내와 거리 장면만 페이지 정보 자체가 없는 이전 단건 응답을 받을 수 있다.
    // 상한 도달·잘린 후속 페이지·합계 모순은 표시 전용 응답으로 바꾸지 않는다.
    const fc=data.result.featureCollection
    const uncounted=page===1&&data.record===undefined&&data.page===undefined&&
      fc.totalFeatures===undefined&&fc.numberMatched===undefined&&fc.numberReturned===undefined
    const display=uncounted&&(preview==='school'&&items.length===1||typeof preview==='function')
    if(display&&typeof preview==='function')preview()
    const total=display?items.length:number(record(data.record)?data.record.total:undefined)
    if(expected!==undefined&&expected!==total||rows.length+items.length>total||!items.length&&total>0)
      throw new IncompleteData()
    if(data.page!==undefined&&(!record(data.page)||number(data.page.current)!==page))throw new IncompleteData()
    expected=total
    for(const item of items){
      checkPolygon(item)
      const id=item.id==null?JSON.stringify([item.geometry,item.properties]):'id:'+item.id
      if(seen.has(id))throw new IncompleteData()
      seen.add(id)
      rows.push(item)
      if(rows.length===limit)return rows
    }
    if(rows.length===total)return rows
  }
}

export async function dataLookup(key:string,layer:string,filter:Record<string,string>,limit=1000,beforePage?:()=>void,onPreview?:()=>void){
  return readDataPages(async page=>{
    beforePage?.()
    return query('data',key,{request:'GetFeature',data:layer,size:String(limit),page:String(page),geometry:'true',attribute:'true',...filter})
  },limit,layer==='LT_C_DESCH'&&filter.geomFilter?.startsWith('POINT(')?'school':
    layer==='LT_C_BLDGINFO'||layer==='LT_C_SPBD'?onPreview:undefined)
}

export function polygonFilter(g:import('geojson').Geometry){
  if(g.type!=='Polygon'&&g.type!=='MultiPolygon')throw Error('조회 범위에 면을 선택하세요.')
  const polygon=(rings:number[][][])=>'('+rings.map(r=>'('+r.map(([x,y])=>x.toFixed(7)+' '+y.toFixed(7)).join(',')+')').join(',')+')'
  const wkt=g.type==='Polygon'?'POLYGON'+polygon(g.coordinates):'MULTIPOLYGON('+g.coordinates.map(polygon).join(',')+')'
  if(encodeURIComponent(wkt).length>7200)throw Error('선택한 경계가 복잡합니다. 지도 영역을 좁혀서 조회하세요.')
  return wkt
}
