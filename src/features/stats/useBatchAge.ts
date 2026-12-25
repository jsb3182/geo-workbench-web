import {ref,onMounted,onUnmounted} from 'vue'
import {batchDelay} from '../../api/snapshot'

// 열린 화면에서 시간이 지나도 표시를 갱신한다. 외부 요청은 하지 않는다.
export function useBatchAge(){
  const now=ref(Date.now())
  let timer:number
  onMounted(()=>{timer=window.setInterval(()=>{now.value=Date.now()},60000)})
  onUnmounted(()=>window.clearInterval(timer))
  return (at:number,kind:Parameters<typeof batchDelay>[1])=>batchDelay(at,kind,Math.max(now.value,Date.now()))
}
