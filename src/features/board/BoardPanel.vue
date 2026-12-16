<script setup lang="ts">
import {computed,onBeforeUnmount,onMounted,nextTick,ref} from 'vue'
import {ArrowLeft,ArrowUpRight,ChevronRight,Search,X} from 'lucide-vue-next'
import {boardLink,readBoard,writeLink,type Post} from '../../api/board'

const emit=defineEmits<{close:[]}>()
const notices=[
  {title:'필지 이력에서 회차별 변화 건수 확인하기',body:'필지 이력에서 비교할 항목을 선택하고 엑셀 미리보기를 여세요. 변화 건수 옆 화살표를 누르면 해당 회차의 지속·재발·신규·해결·확인 필요 건수와 합계가 표시됩니다.\n\n다른 회차의 숫자를 눌러 비교하거나 같은 숫자를 다시 눌러 상세 표를 접을 수 있습니다. 선택을 바꾸면 미리보기와 저장할 엑셀에 함께 반영됩니다.'},
  {title:'교통 지도를 볼 때 자료 시각을 확인하세요',body:'지도와 챗봇은 수집 후 검증된 교통 자료를 표시합니다. 화면에 표시한 시각은 한국 시간입니다.\n\n수집이 지연되면 이전 자료가 표시될 수 있습니다. 실시간 통행 상황이나 예상 도착 시간으로 해석하지 마세요.'},
  {title:'질문과 제안을 안전하게 남기는 방법',body:'GitHub 글쓰기를 누르고 로그인한 뒤 사용한 메뉴, 예상한 결과, 실제로 보인 내용을 적어 주세요. 공개된 글은 이 게시판에도 표시될 수 있습니다.\n\n인증키와 연락처, 실제 주소·좌표, 원본 파일은 올리지 마세요. 작업실의 예제로 같은 상황을 설명하면 문제를 확인하기 쉽습니다.'}
].map((item,i)=>({...item,number:-1-i,updated:'2026-12-16',state:'closed' as const,comments:0}))

const dialog=ref<HTMLDialogElement>(),heading=ref<HTMLElement>()
const posts=ref<Post[]|null>(),current=ref<Post>(),query=ref('')
const filters=['전체','공지사항','질문·제안'] as const
const filter=ref<typeof filters[number]>('전체')
const rows=computed(()=>{
  const term=query.value.trim().toLocaleLowerCase()
  const items=[...(filter.value==='질문·제안'?[]:notices),...(filter.value==='공지사항'?[]:posts.value??[])]
  return items.filter(item=>(item.title+' '+item.body).toLocaleLowerCase().includes(term))
})
const controller=new AbortController()
onMounted(async()=>{
  dialog.value?.showModal()
  posts.value=await readBoard(controller.signal).catch(()=>null)
})
onBeforeUnmount(()=>controller.abort())

function dismiss(){
  // 브라우저의 비동기 close 이벤트를 기다리지 않고 주소와 포커스도 함께 복구한다.
  dialog.value?.close()
  emit('close')
}

async function select(item?:Post){
  const previous=current.value
  current.value=item
  await nextTick()
  if(item)heading.value?.focus()
  else dialog.value?.querySelector<HTMLButtonElement>('[data-post="'+previous?.number+'"]')?.focus()
}
</script>

<template>
<dialog ref="dialog" aria-labelledby="board-title" @cancel.prevent="dismiss">
  <div class="board-head">
    <h2 id="board-title" tabindex="-1" autofocus>게시판</h2>
    <a class="write" :href="writeLink" target="_blank" rel="noopener noreferrer">GitHub 글쓰기<ArrowUpRight aria-hidden="true"/></a>
    <button class="close" aria-label="게시판 닫기" @click="dismiss"><X/></button>
  </div>
  <div class="content">
    <template v-if="current">
      <button class="back" @click="select()"><ArrowLeft aria-hidden="true"/>목록으로</button>
      <h3 ref="heading" tabindex="-1">{{current.title}}</h3>
      <div class="meta">{{current.number<0?'공지사항':'질문·제안 #'+current.number}} · {{current.updated}}</div>
      <p class="body">{{current.body||'본문이 없습니다.'}}</p>
      <a v-if="current.number>0" :href="boardLink+'/'+current.number" target="_blank" rel="noopener noreferrer">GitHub에서 원문과 댓글 {{current.comments}}개 보기<ArrowUpRight aria-hidden="true"/></a>
    </template>
    <template v-else>
      <div class="tools">
        <div class="filters" role="group" aria-label="게시글 구분">
          <button v-for="name in filters" :key="name" :aria-pressed="filter===name" @click="filter=name">{{name}}</button>
        </div>
        <label><Search aria-hidden="true"/><input v-model="query" type="search" maxlength="100" aria-label="제목·내용 검색" placeholder="제목·내용 검색"></label>
      </div>
      <div class="posts">
        <button v-for="post in rows" :key="post.number" :data-post="post.number" @click="select(post)">
          <span :class="{official:post.number<0}">{{post.number<0?'공지사항':'질문·제안'}}</span>
          <strong>{{post.title}}</strong>
          <time :datetime="post.updated">{{post.updated.replaceAll('-','.')}}</time>
          <ChevronRight aria-hidden="true"/>
        </button>
      </div>
      <p v-if="!rows.length&&query.trim()" class="empty">검색 결과가 없습니다. <button @click="query=''">검색 초기화</button></p>
      <p v-else-if="!rows.length&&posts?.length===0" class="empty">아직 등록된 질문이나 제안이 없습니다.</p>
      <div v-if="filter!=='공지사항'" class="feed" role="status">
        <span v-if="posts===undefined">질문·제안을 불러오는 중입니다.</span>
        <span v-else-if="posts===null">질문·제안은 GitHub에서 확인하세요.</span>
        <span v-else>최근 질문·제안 {{posts.length}}건</span>
        <a :href="boardLink" target="_blank" rel="noopener noreferrer">GitHub 전체 글<ArrowUpRight aria-hidden="true"/></a>
      </div>
    </template>
  </div>
  <div class="safety">질문·제안은 GitHub에 공개됩니다. 주소·좌표·인증키와 원본 파일은 올리지 마세요.</div>
</dialog>
</template>

<style scoped src="../../design/components/board/BoardPanel.css"></style>
