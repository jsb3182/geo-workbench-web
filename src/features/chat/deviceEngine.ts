import {Wllama} from '@wllama/wllama'
import wasm from '@wllama/wllama/esm/wasm/wllama.wasm?url'
import compat from '@wllama/wllama-compat/wasm/wllama.wasm?url'
import {downloadModel} from './deviceWeights'

type Options={maxTokens:number,grammar?:string}
const silent=()=>{}

export async function openEngine(progress:(done:number,total:number)=>void,signal:AbortSignal){
  const model=await downloadModel(progress,signal)
  signal.throwIfAborted()
  const engine=new Wllama({default:wasm},{
    suppressNativeLog:true,logger:{debug:silent,log:silent,warn:silent,error:silent}
  })
  let closing:Promise<void>|undefined
  const close=()=>closing??=engine.exit()
  // 워커를 만들기 전 비동기 초기화 중에 중단될 수 있다. 완료 후에도 종료를 다시 확인한다.
  const abortLoad=()=>{void engine.exit().catch(()=>{})}
  signal.addEventListener('abort',abortLoad,{once:true})
  try{
    // 호환 빌드도 같은 사이트에 포함해 구형 브라우저의 외부 다운로드를 방지한다.
    engine.setCompat({wasm:compat})
    await engine.loadModel([model],{n_ctx:1536,n_batch:256,n_threads:1,n_gpu_layers:0,rpc_workers:0})
    signal.throwIfAborted()
  }catch{
    await close().catch(()=>{})
    signal.throwIfAborted()
    throw Error('이 기기에서 언어 모델을 시작하지 못했습니다.')
  }finally{
    signal.removeEventListener('abort',abortLoad)
  }

  async function complete(prompt:string,signal:AbortSignal,{maxTokens,grammar}:Options){
    signal.throwIfAborted()
    if(closing)throw Error('언어 모델이 종료됐습니다.')
    try{
      const result=await engine.createCompletion({
        prompt,max_tokens:maxTokens,seed:3,temperature:0,abortSignal:signal,
        ...(grammar===undefined?{}:{grammar})
      })
      signal.throwIfAborted()
      if(closing)throw new DOMException('언어 모델이 종료됐습니다.','AbortError')
      return result.choices[0].text
    }catch{
      signal.throwIfAborted()
      if(closing)throw new DOMException('언어 모델이 종료됐습니다.','AbortError')
      throw Error('이 기기에서 답변을 만들지 못했습니다.')
    }
  }
  return {complete,close}
}
