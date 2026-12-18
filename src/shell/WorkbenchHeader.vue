<script setup lang="ts">
import {ref,onMounted,onBeforeUnmount} from 'vue'
import BoardPanel from '../features/board/BoardPanel.vue'
import {MessagesSquare,Layers3,PanelsTopLeft,ScanLine,KeyRound,ChevronRight,PanelRight,MapPinned,BookOpen} from 'lucide-vue-next'
const emit=defineEmits<{preset:[],snap:[],brief:[],settings:[],panel:[]}>()
const board=ref(false),trigger=ref<HTMLButtonElement>()
function followHash(){board.value=location.hash==='#board'}
function closeBoard(){
  board.value=false
  if(location.hash==='#board')history.replaceState(history.state,'',location.pathname+location.search)
  trigger.value?.focus()
}
onMounted(()=>{
  followHash()
  window.addEventListener('hashchange',followHash)
})
onBeforeUnmount(()=>window.removeEventListener('hashchange',followHash))
</script>

<template>
<header>
  <strong class="brand"><Layers3/>geo-workbench</strong>
  <nav aria-label="예제">
    <button @click="emit('preset')"><PanelsTopLeft/>필지 추출 예제</button>
    <button @click="emit('snap')"><ScanLine/>경계 검수 예제</button>
    <button @click="emit('brief')"><MapPinned/>위치 브리핑 예제</button>
  </nav>
  <div class="spacer"></div>
  <button ref="trigger" class="help-button" aria-label="게시판" title="게시판" aria-haspopup="dialog" @click="board=true"><MessagesSquare/><span>게시판</span></button>
  <button class="help-button" popovertarget="guides" aria-label="GIS 사용법" title="GIS 사용법"><BookOpen/><span>GIS 사용법</span></button>
  <nav id="guides" popover="auto" aria-label="GIS 사용법">
    <strong>GIS 사용법</strong>
    <small>작업을 유지하고 새 탭에서 엽니다.</small>
    <a href="./guides/chat/" target="_blank" rel="noopener">AI 챗봇<ChevronRight aria-hidden="true"/></a>
    <a href="./guides/excel-geocoding/" target="_blank" rel="noopener">엑셀 주소 변환<ChevronRight aria-hidden="true"/></a>
    <a href="./guides/distance-review/" target="_blank" rel="noopener">거리표 검수<ChevronRight aria-hidden="true"/></a>
    <a href="./guides/creator/" target="_blank" rel="noopener">제작자 소개<ChevronRight aria-hidden="true"/></a>
    <a href="./guides/about/" target="_blank" rel="noopener">제작자와 출처<ChevronRight aria-hidden="true"/></a>
    <a href="./guides/geocoding/" target="_blank" rel="noopener">주소 지오코딩<ChevronRight aria-hidden="true"/></a>
    <a href="./guides/coordinates/" target="_blank" rel="noopener">좌표 변환<ChevronRight aria-hidden="true"/></a>
    <a href="./guides/gis-data/" target="_blank" rel="noopener">GIS 데이터 추출<ChevronRight aria-hidden="true"/></a>
    <a href="./guides/spatial-analysis/" target="_blank" rel="noopener">공간분석<ChevronRight aria-hidden="true"/></a>
  </nav>
  <button class="key" title="브이월드 키 설정" aria-label="브이월드 키 설정" @click="emit('settings')"><KeyRound/></button>
  <button class="brief" aria-label="AI 브리핑 / 공간분석 챗봇" @click="emit('panel')"><PanelRight/>AI 브리핑<span class="route-title"> / 공간분석 챗봇</span></button>
</header>
<BoardPanel v-if="board" @close="closeBoard"/>
</template>
