import {ref,shallowRef} from 'vue'
import {deviceAnswer} from './deviceDialogue'
import type {Answer,Context} from './chatPlan'
import type {openEngine} from './deviceEngine'

export function useDeviceChat(){
  const engine=shallowRef<Awaited<ReturnType<typeof openEngine>>>()
  const offer=ref(false),state=ref(''),percent=ref(0)
  const loading=shallowRef<AbortController>()
  function close(){
    loading.value?.abort()
    loading.value=undefined
    offer.value=false
    state.value=''
    percent.value=0
    const previous=engine.value
    engine.value=undefined
    void previous?.close().catch(()=>{})
  }
  async function start(){
    if(loading.value||engine.value)return
    const request=new AbortController()
    loading.value=request
    offer.value=false
    percent.value=0
    state.value='실행 환경을 확인합니다.'
    const timeout=setTimeout(()=>request.abort(),360000)
    try{
      if(typeof WebAssembly==='undefined'||!window.isSecureContext||!crypto.subtle)throw Error()
      const {openEngine}=await import('./deviceEngine')
      request.signal.throwIfAborted()
      const model=await openEngine((done,total)=>{
        if(loading.value!==request)return
        const n=Math.floor(100*done/total)
        percent.value=n
        state.value=n<100?'모델을 받는 중입니다. '+n+'%':'모델을 확인하고 시작합니다.'
      },request.signal)
      if(loading.value!==request||request.signal.aborted){await model.close();return}
      engine.value=model
      state.value=''
    }catch{
      if(loading.value===request)state.value='기기 AI를 시작하지 못했습니다. 기본 분석은 계속 사용할 수 있습니다.'
    }finally{
      clearTimeout(timeout)
      if(loading.value===request)loading.value=undefined
    }
  }

  async function assist(input:string,context:Context,turns:{query:string,text:string}[],signal:AbortSignal){
    const model=engine.value
    if(!model)return
    try{
      const limit=AbortSignal.timeout(75000)
      return await deviceAnswer(input,context,turns,AbortSignal.any([signal,limit]),model.complete)
    }catch{
      if(signal.aborted||engine.value!==model)return
      close()
      state.value='기기 AI가 중단되었습니다. 기본 분석으로 계속합니다.'
    }
  }
  return {engine,offer,state,percent,loading,close,start,assist}
}

// 정확히 해석한 분석과 기기 위치 승인은 기존 흐름을 유지한다.
// 상호 후보로 남은 긴 문장과 해석하지 못한 질문만 선택형 모델에 맡긴다.
export function mayNeedModel(input:string,answer?:Answer){
  if(!answer)return true
  if(!('plan' in answer)||!answer.assembled||!('tool' in answer.plan)||answer.plan.tool!=='place'||answer.plan.near)return false
  return /[?？]|싶|좀|근처|에서|어떻|궁금|설명|아까|이전|기억|뭐|뭘|뭔|알려|그곳|도와|추천|할까|줘|해봐|주세요|겠어|나요|있어|어디|이유|예시|왜|대화|안녕|불러|말해|좋아|하는|사는|했지|였지|이라고/.test(input)||input.split(/\s+/).length>3
}
