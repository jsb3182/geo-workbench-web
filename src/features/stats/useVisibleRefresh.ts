import {onMounted,onUnmounted,ref} from 'vue'

// 보이는 탭에서만 검사한다. 위치나 조회 조건은 보내지 않는다.
export function useVisibleRefresh(check:()=>Promise<void>){
  let timer:number,active=true,busy=false
  const failed=ref(false)
  async function refresh(){
    if(document.hidden||busy||!active)return
    busy=true
    try{await check();failed.value=false}
    catch{failed.value=true}
    finally{busy=false}
  }
  onMounted(()=>{
    timer=window.setInterval(refresh,60000)
    document.addEventListener('visibilitychange',refresh)
  })
  onUnmounted(()=>{
    active=false
    window.clearInterval(timer)
    document.removeEventListener('visibilitychange',refresh)
  })
  return failed
}

export async function mapVersions(){
  const res=await fetch('/map-layers?layer=versions',{headers:{'X-Map-Client':'geo-workbench'},referrerPolicy:'origin',
    mode:'same-origin',credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)})
  if(res.status!==200||!res.headers.get('content-type')?.startsWith('application/json'))throw Error()
  const value=await res.json()
  for(const layer of ['event','safe','camera']){
    const stamp=value?.[layer]
    if(!Array.isArray(stamp)||stamp.length!==2||!Number.isSafeInteger(stamp[0])||stamp[0]<=0||
      stamp[0]>Date.now()+300000||typeof stamp[1]!=='boolean')throw Error()
  }
  return value as Record<string,[number,boolean]>
}
