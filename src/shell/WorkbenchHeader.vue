<script setup lang="ts">
import {Layers3,PanelsTopLeft,ScanLine,KeyRound,ChevronRight,PanelRight,MapPinned,BookOpen} from 'lucide-vue-next'
const emit=defineEmits<{preset:[],snap:[],brief:[],settings:[],panel:[]}>()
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
  <button class="help-button" popovertarget="guides" aria-label="GIS 사용법" title="GIS 사용법"><BookOpen/><span>GIS 사용법</span></button>
  <nav id="guides" popover="auto" aria-label="GIS 사용법">
    <strong>GIS 사용법</strong>
    <small>작업을 유지하고 새 탭에서 엽니다.</small>
    <a href="./guides/chat/" target="_blank" rel="noopener">AI 챗봇<ChevronRight aria-hidden="true"/></a>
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
</template>
