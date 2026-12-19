export const url=import.meta.env.VITE_API_URL||'/api'
export async function request(path:string,data?:unknown,key='',signal?:AbortSignal){
  if(import.meta.env.VITE_DEMO==='true')return (await import('./demo')).demoApi(path,data)
  if(url!=='/api' && import.meta.env.VITE_API_COUNTRY!=='KR') throw Error('국내 API 서버 설정을 확인하세요.')
  const file=data instanceof FormData
  const res=await fetch(url+path,{signal,method:data===undefined?'GET':'POST',headers:{
    ...(!file&&data!==undefined?{'Content-Type':'application/json'}:{}),...(key?{'X-VWorld-Key':key}:{})
  },body:file?data:JSON.stringify(data)})
  if(!res.ok){
    if(res.status===429)throw Error('체험 한도에 도달했습니다. 본인 브이월드 키를 입력하세요.')
    const msg=await res.json().catch(()=>({}))
    throw Error(msg.message||'연결 또는 입력값을 확인하세요. HTTP '+res.status)
  }
  return path==='/export'?res.blob():res.json()
}
