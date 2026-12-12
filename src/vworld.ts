import {xy,type XY} from './geo'

export const validKey=(s:string)=>/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(s)
export async function publicMapKey(){
  if(window.location.origin!=='https://geo-workbench-33r.pages.dev')return ''
  try{
    const response=await fetch('/map-config',{cache:'no-store',credentials:'omit',referrerPolicy:'origin',
      headers:{'X-Map-Client':'geo-workbench'},signal:AbortSignal.timeout(5000)})
    if(!response.ok)return ''
    const {key}=await response.json()
    return typeof key==='string'&&validKey(key)?key:''
  }catch{return ''}
}

// 주소 API의 JSONP 응답을 별도 출처의 샌드박스 안에서만 실행한다.
export function addressLookup(key:string,type:string,input:string,position?:XY){
  const params=new URLSearchParams({service:'address',version:'2.0',crs:'EPSG:4326',format:'json',key,
    domain:window.location.hostname,callback:'onAddress',type:position?'BOTH':type,
    ...(position?{request:'getaddress',point:position.join(',')}:{request:'getcoord',address:input})})
  return new Promise<any>((resolve,reject)=>{
    const frame=document.createElement('iframe')
    frame.hidden=true
    frame.sandbox.add('allow-scripts')
    frame.referrerPolicy='origin'
    const timer=setTimeout(()=>finish('브이월드 주소 응답이 지연되고 있습니다.'),9000)
    function finish(message?:string){
      clearTimeout(timer)
      window.removeEventListener('message',receive)
      frame.remove()
      if(message)reject(Error(message))
    }
    function receive(event:MessageEvent){
      if(event.source!==frame.contentWindow||event.origin!=='null')return
      const r=event.data?.response
      const row=position?r?.result?.[0]:r?.result
      if(r?.status!=='OK'||!row){finish('주소를 찾지 못했습니다. 주소 유형과 검색 위치를 확인하세요.');return}
      const [lon,lat]=position??[Number(row.point?.x),Number(row.point?.y)]
      if(!(lon>=124&&lon<=132.5&&lat>=32&&lat<=40)){finish('주소의 좌표를 확인할 수 없습니다.');return}
      const [x,y]=xy([lon,lat],4326,5186)
      finish()
      resolve({address:position?row.text:r.refined?.text||input,lon,lat,x,y,source:'국토교통부 브이월드'})
    }
    window.addEventListener('message',receive)
    frame.srcdoc='<meta name="referrer" content="origin"><script>function onAddress(data){parent.postMessage(data,"'+window.location.origin+'")}<\/script>'+
      '<script src="https://api.vworld.kr/req/address?'+params.toString().replaceAll('&','&amp;')+'"><\/script>'
    document.body.append(frame)
  })
}
