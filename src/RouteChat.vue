<script setup lang="ts">
import {nextTick,onBeforeUnmount,ref,shallowRef,watch} from 'vue'
import {Route,ArrowDown,FolderOpen} from 'lucide-vue-next'
import {checkQuestion,parseRequest,verifyIntent,roadNetwork,type Result,type Network} from './routing'

const sample='솔빛역에서 한강공원까지 최단거리 알려줘'
const question=ref(sample),local=ref(false),demo=ref(true)
const busy=ref(''),error=ref(''),last=ref('')
const info=ref<ReturnType<Network['info']>>(roadNetwork().info())
const answer=shallowRef<Result>()
const fileInput=ref<HTMLInputElement>()
const responseArea=ref<HTMLElement>()
watch([answer,error],async()=>{
  if(!answer.value&&!error.value)return
  await nextTick()
  responseArea.value?.scrollIntoView({block:'start'})
})
let worker:Worker|undefined
let controller:AbortController|undefined
const fmt=(v:number)=>v.toLocaleString('ko-KR',{maximumFractionDigits:3})

function clear(){
  answer.value=undefined
  error.value=''
  last.value=''
}
function reset(){
  controller?.abort()
  worker?.terminate()
  worker=undefined
  clear()
  busy.value=''
  demo.value=true
  info.value=roadNetwork().info()
  question.value=sample
}
onBeforeUnmount(reset)

function engine(){
  if(worker)return worker
  const next=new Worker(new URL('./route.worker.ts',import.meta.url),{type:'module'})
  next.onmessage=({data})=>{
    if(worker!==next)return
    if(data.error)error.value=data.error
    if(data.info){
      demo.value=false
      info.value=data.info
      question.value=data.info.example
    }
    answer.value=data.result
    busy.value=''
  }
  next.onerror=()=>{
    if(worker!==next)return
    reset()
    error.value='분석을 중단했습니다. 더 작은 도로망을 선택하세요.'
  }
  worker=next
  return next
}

function read(){
  const input=fileInput.value!
  const files=Array.from(input.files||[])
  if(!files.length||busy.value)return
  input.value=''
  clear()
  busy.value='도로망 읽는 중'
  engine().postMessage({files})
}

async function openNational(){
  clear()
  busy.value='전국망 받는 중'
  const request=new AbortController()
  controller=request
  try{
    const response=await fetch('http://127.0.0.1:18762/road-network',{
      method:'POST',body:'{}',headers:{'Content-Type':'application/json'},credentials:'omit',
      referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.any([request.signal,AbortSignal.timeout(240000)])
    })
    if(!response.ok)throw Error()
    const file=new File([await response.blob()],'MOCT.zip')
    if(request.signal.aborted)return
    busy.value='전국망 읽는 중'
    engine().postMessage({files:[file]})
  }catch{
    if(!request.signal.aborted){
      error.value='전국망 연결에 실패했습니다. 로컬 모델 실행 상태를 확인하거나 자료실 ZIP을 직접 선택하세요.'
      busy.value=''
    }
  }
}

async function run(){
  if(busy.value)return
  clear()
  const text=question.value.trim()
  try{
    checkQuestion(text)
    let trip
    if(local.value){
      busy.value='이 PC에서 질문 해석 중'
      controller=new AbortController()
      const response=await fetch('http://127.0.0.1:18762/route-intent',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question:text}),
        credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',
        signal:AbortSignal.any([controller.signal,AbortSignal.timeout(30000)])
      })
      if(!response.ok)throw Error(response.status===422?'모델이 두 지점을 구분하지 못했습니다. 출발지와 도착지를 확인하세요.':'로컬 모델이 요청을 처리하지 못했습니다. 잠시 후 다시 시도하세요.')
      trip=verifyIntent(text,await response.json())
    }else trip=parseRequest(text)
    last.value=text
    busy.value='최단거리 계산 중'
    engine().postMessage({trip})
  }catch(e){
    if(e instanceof DOMException&&e.name==='AbortError')return
    busy.value=''
    error.value=e instanceof TypeError||e instanceof DOMException?'이 PC의 모델 연결을 확인하거나 기본 입력으로 바꿔 주세요.':(e as Error).message
  }
}
</script>
<template>
  <section class="routes" aria-label="최단거리 분석">
    <div class="network">
      <div class="row"><strong>{{info.label}}</strong><button v-if="!demo" @click="reset" :disabled="!!busy">예제로 복귀</button></div>
      <p>노드 {{fmt(info.nodes)}}개 / 방향별 링크 {{fmt(info.links)}}개<span v-if="info.skipped"> / {{fmt(info.skipped)}}개 제외</span></p>
      <input ref="fileInput" type="file" multiple hidden accept=".csv,.dbf,.zip,.211,.in,.txt" aria-label="도로망 파일" @change="read">
      <button class="browse" :disabled="!!busy" @click="fileInput?.click()"><FolderOpen/>도로망 불러오기</button>
      <details>
        <summary>KTDB · 표준노드링크 파일 안내</summary>
        <p>KTDB 도로망은 전체 EMME 파일(.211, .in, .txt) 또는 노드와 링크 CSV 두 개를 선택하세요. 노드 번호는 NODE, 링크는 I, J, Length(km) 열을 사용합니다.</p>
        <p>표준노드링크는 전국 압축 파일 또는 노드와 링크의 속성 파일(.dbf)을 선택하세요. 아래 열을 갖춘 CSV도 지원합니다.</p><p><code>NODE_ID, NODE_NAME</code><br><code>F_NODE, T_NODE, LENGTH(m)</code></p>
        <p>파일은 브라우저 안에서만 읽습니다. 전국망은 메모리 여유가 있는 PC에서 열어 주세요.</p>
        <a href="https://ktdb.go.kr/www/contents.do?key=202" target="_blank" rel="noopener noreferrer">KTDB 자료 신청</a> ·
        <a href="https://www.its.go.kr/nodelink/nodelinkRef" target="_blank" rel="noopener noreferrer">표준노드링크 자료실</a>
      </details>
    </div>
    <label>질문 해석 방식
      <select v-model="local" :disabled="!!busy" @change="clear">
        <option :value="false">기본 입력 (브라우저)</option>
        <option :value="true">한국어 LLM (이 PC의 Qwen)</option>
      </select>
    </label>
    <p v-if="local" class="guide">이 PC에서 <a href="https://github.com/jsb3182/geo-workbench-ai/blob/main/TRAINING.md#route-chat" target="_blank" rel="noopener noreferrer">로컬 모델</a>을 실행하세요. 질문만 127.0.0.1로 보냅니다. 좌표와 개인정보는 입력하지 마세요.</p>
    <button v-if="local" class="browse national" :disabled="!!busy" @click="openNational">전국 표준노드링크 받기 (248 MB)</button>
    <p v-if="local" class="guide">국가교통정보센터 2026.12.01 자료입니다. 이 PC에서 메모리로만 읽습니다.</p>
    <form @submit.prevent="run">
      <label>경로 질문
        <textarea v-model="question" rows="2" :disabled="!!busy" maxlength="160" placeholder="출발 노드명에서 도착 노드명까지" @input="clear" @keydown.enter.exact.prevent="run" />
      </label>
      <button class="primary" :disabled="!question.trim()||!!busy"><Route/>{{busy||'최단거리 분석'}}</button>
    </form>
    <button v-if="busy" @click="reset">중단하고 예제로 복귀</button>
    <div ref="responseArea" aria-live="polite">
      <p role="alert" v-if="error">{{error}}</p>
      <section v-if="answer" class="trip">
        <p class="guide">{{last}}</p>
        <small>{{demo?'가상 예제':'내 도로망'}} / {{local?'로컬 LLM':'기본 입력'}} / {{fmt(answer.steps.length)}}개 링크</small>
        <strong class="distance">{{fmt(answer.meters)}} m</strong>
        <b>{{answer.start.name}} <small>{{answer.start.id}}</small></b>
        <ol>
          <li v-for="(s,i) in answer.steps.slice(0,100)" :key="i">
            <small><ArrowDown aria-hidden="true"/> {{s.id}} · {{fmt(s.meters)}} m</small>
            <b>{{s.name}} <small>{{s.to}}</small></b>
          </li>
        </ol>
        <p v-if="answer.steps.length>100">이후 {{fmt(answer.steps.length-100)}}개 링크를 거쳐 {{answer.end.name}} 도착</p>
      </section>
    </div>
    <p class="guide">방향별 링크 길이를 합산합니다. 회전·차종 제한과 실시간 교통은 반영하지 않아 실제 주행 경로와 다를 수 있습니다.</p>
  </section>
</template>
<style scoped>
.routes {margin-top:16px}
.network {padding:16px;background:var(--surface);margin-bottom:16px;border:1px solid var(--edge);border-radius:6px}
.network p,.guide {font-size:13px;margin:8px 0 12px}
.network button {min-height:40px}
.network .row button {flex:none;font-size:13px}
.browse {width:100%}
details {margin-top:12px;padding:12px 0 0;font-size:13px}
a {color:var(--action)}
.primary {height:44px}
.trip {border-top:1px solid var(--edge);padding:12px 0;margin:16px 0}
.trip small {color:var(--secondary);font-weight:450;font-size:13px}
.distance {display:block;color:var(--action);font:600 24px var(--number);margin:4px 0 16px}
ol {list-style:none;margin:0;padding:0;max-height:300px;overflow:auto}
li>small {display:flex;align-items:center;gap:8px;margin:8px 0}
li svg {color:var(--action);width:16px}
[role=alert] {color:var(--ink);border-left:3px solid var(--error);padding-left:8px}
.national {min-height:44px;white-space:normal}
code {font:13px var(--number)}
</style>
