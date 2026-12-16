<script setup lang="ts">
import {computed,onBeforeUnmount,onMounted,nextTick,ref} from 'vue'
import {ArrowLeft,ChevronRight,PenLine,Search,X} from 'lucide-vue-next'
import {readBoard,savePost,type Feed,type Post} from '../../api/board'

const emit=defineEmits<{close:[]}>()
// 게시판을 읽지 못했을 때만 표시하는 작업실 안내다.
const notices:Post[]=[
  {title:'필지 이력에서 회차별 변화 건수 확인하기',body:'필지 이력에서 비교할 항목을 선택하고 엑셀 미리보기를 여세요. 변화 건수 옆 화살표를 누르면 해당 회차의 지속·재발·신규·해결·확인 필요 건수와 합계가 표시됩니다.\n\n다른 회차의 숫자를 눌러 비교하거나 같은 숫자를 다시 눌러 상세 표를 접을 수 있습니다. 선택을 바꾸면 미리보기와 저장할 엑셀에 함께 반영됩니다.'},
  {title:'교통 지도를 볼 때 자료 시각을 확인하세요',body:'지도와 챗봇은 수집 후 검증된 교통 자료를 표시합니다. 화면에 표시한 시각은 한국 시간입니다.\n\n수집이 지연되면 이전 자료가 표시될 수 있습니다. 실시간 통행 상황이나 예상 도착 시간으로 해석하지 마세요.'},
].map((item,i)=>({...item,id:-1-i,updated:'2026-12-16',kind:'notice' as const,mine:false,version:0}))

const dialog=ref<HTMLDialogElement>(),heading=ref<HTMLElement>(),action=ref<HTMLButtonElement>()
const titleInput=ref<HTMLInputElement>()
const feed=ref<Feed|null>(),current=ref<Post>(),query=ref('')
const draft=ref<{title:string,body:string,notice:boolean}>()
const saving=ref(false),error=ref(''),readOnly=ref(false)
const filters=['전체','공지사항','질문·제안'] as const
const filter=ref<typeof filters[number]>('전체')
const rows=computed(()=>{
  const term=query.value.trim().toLocaleLowerCase()
  const items=feed.value===null?notices:feed.value?.items??[]
  return items.filter(item=>{
    if(filter.value!=='전체'&&(filter.value==='공지사항')!==(item.kind==='notice'))return false
    return (item.title+' '+item.body).toLocaleLowerCase().includes(term)
  })
})
const canEdit=computed(()=>feed.value&&current.value&&
  (current.value.kind==='notice'?feed.value.admin:current.value.mine))
const ready=computed(()=>!saving.value&&!!draft.value?.title.trim()&&!!draft.value.body.trim())
const controller=new AbortController()

async function load(){
  feed.value=undefined
  const response=await readBoard(controller.signal).catch(()=>null)
  readOnly.value=response==='readonly'
  feed.value=response==='readonly'?null:response
}
onMounted(()=>{
  dialog.value?.showModal()
  void load()
})
onBeforeUnmount(()=>controller.abort())

function dismiss(){
  if(saving.value)return
  // 브라우저의 비동기 close 이벤트를 기다리지 않고 주소와 포커스도 함께 복구한다.
  dialog.value?.close()
  emit('close')
}

async function select(item?:Post){
  const previous=current.value
  current.value=item
  await nextTick()
  if(item)heading.value?.focus()
  else dialog.value?.querySelector<HTMLButtonElement>('[data-post="'+previous?.id+'"]')?.focus()
}

async function compose(){
  const item=current.value
  if(!feed.value||(item&&!canEdit.value))return
  error.value=''
  draft.value={title:item?.title??'',body:item?.body??'',notice:item?.kind==='notice'}
  await nextTick()
  titleInput.value?.focus()
}

async function cancel(){
  draft.value=undefined
  await nextTick()
  action.value?.focus()
}

async function submit(){
  const item=current.value,data=draft.value,board=feed.value
  if(!ready.value||!data||!board||(item&&!canEdit.value)||(data.notice&&!board.admin))return
  saving.value=true
  error.value=''
  try{
    const result=await savePost({
      title:data.title.trim(),body:data.body.trim(),kind:data.notice?'notice':'post',
      ...(item&&{id:item.id,version:item.version})
    },controller.signal)
    if(controller.signal.aborted)return
    // 수정은 원래 등록 순서를 지키고 신규 글에만 해당 분류의 맨 앞 칸을 배정한다.
    const ordered=item?board.items.map(p=>p.id===result.id?result:p):[result,...board.items]
    board.items=[...ordered.filter(p=>p.kind==='notice').slice(0,5),...ordered.filter(p=>p.kind==='post').slice(0,45)]
    if(!rows.value.some(p=>p.id===result.id)){
      filter.value='전체'
      query.value=''
    }
    draft.value=undefined
    await select(result)
  }catch(reason){
    error.value=reason instanceof Error?reason.message:'저장하지 못했습니다. 입력한 내용을 확인한 후 다시 시도하세요.'
  }finally{
    saving.value=false
  }
}
</script>

<template>
<dialog ref="dialog" aria-labelledby="board-title" @cancel.prevent="dismiss">
  <div class="board-head">
    <h2 id="board-title" tabindex="-1" autofocus>게시판</h2>
    <button v-if="!draft&&(!current||canEdit)" ref="action" class="write" :disabled="!feed" @click="compose">
      <PenLine aria-hidden="true"/>{{current?'수정':'글쓰기'}}
    </button>
    <button class="close" aria-label="게시판 닫기" :disabled="saving" @click="dismiss"><X aria-hidden="true"/></button>
  </div>
  <div class="content">
    <form v-if="draft" aria-labelledby="compose-title" :aria-busy="saving" @submit.prevent="submit">
      <h3 id="compose-title">{{current?'게시글 수정':'새 글 작성'}}</h3>
      <p class="help">같은 브라우저에서만 수정할 수 있습니다. 쿠키를 지우거나 1년 뒤 만료되면 수정 권한을 복구할 수 없습니다.</p>
      <label v-if="feed?.admin&&!current" class="notice-check">
        <input v-model="draft.notice" type="checkbox" :disabled="saving">공지사항으로 등록
      </label>
      <div class="field"><label for="post-title">제목</label><span id="title-count">{{draft.title.length}} / 100자</span></div>
      <input id="post-title" ref="titleInput" v-model="draft.title" required maxlength="100"
        aria-describedby="title-count" :readonly="saving" placeholder="질문이나 제안을 한 줄로 요약해 주세요">
      <div class="field"><label for="post-body">본문</label><span id="body-count">{{draft.body.length.toLocaleString('ko-KR')}} / 2,000자</span></div>
      <textarea id="post-body" v-model="draft.body" required maxlength="2000" rows="8"
        aria-describedby="body-count" :readonly="saving" placeholder="사용한 메뉴와 궁금한 점을 적어 주세요."></textarea>
      <p v-if="error" role="alert">{{error}}</p>
      <div class="actions">
        <button type="button" :disabled="saving" @click="cancel">취소</button>
        <button type="submit" class="write" :disabled="!ready">{{saving?'저장 중':current?'수정 저장':'등록'}}</button>
      </div>
    </form>
    <template v-else-if="current">
      <button class="back" @click="select()"><ArrowLeft aria-hidden="true"/>목록으로</button>
      <h3 ref="heading" tabindex="-1">{{current.title}}</h3>
      <div class="meta">{{current.kind==='notice'?'공지사항':'질문·제안'}} · {{current.updated}}</div>
      <p class="body">{{current.body}}</p>
    </template>
    <template v-else>
      <div class="tools">
        <div class="filters" role="group" aria-label="게시글 구분">
          <button v-for="name in filters" :key="name" :aria-pressed="filter===name" @click="filter=name">{{name}}</button>
        </div>
        <label class="search"><Search aria-hidden="true"/><input v-model="query" type="search" maxlength="100" aria-label="제목·내용 검색" placeholder="제목·내용 검색"></label>
      </div>
      <div class="posts">
        <button v-for="post in rows" :key="post.id" :data-post="post.id" @click="select(post)">
          <span :class="{official:post.kind==='notice'}">{{post.kind==='notice'?'공지사항':'질문·제안'}}</span>
          <strong>{{post.title}}</strong>
          <time :datetime="post.updated">{{post.updated.replaceAll('-','.')}}</time>
          <ChevronRight aria-hidden="true"/>
        </button>
      </div>
      <p v-if="!rows.length&&query.trim()&&feed!==undefined" class="empty">검색 결과가 없습니다. <button @click="query=''">검색 초기화</button></p>
      <p v-else-if="!rows.length&&feed" class="empty">아직 등록된 글이 없습니다.</p>
      <div class="feed" role="status">
        <span v-if="feed===undefined">게시글을 불러오는 중입니다.</span>
        <template v-else-if="feed===null">
          <span v-if="readOnly">지금은 안내 공지만 볼 수 있습니다. 글쓰기는 게시판 연결 후 열립니다.</span>
          <span v-else>게시글을 불러오지 못했습니다. 안내 공지만 표시합니다.</span>
          <button @click="load">다시 불러오기</button>
        </template>
        <span v-else>최근 게시글 {{feed.items.length}}건 중 {{rows.length}}건 표시</span>
      </div>
    </template>
  </div>
  <div class="safety">누구나 읽을 수 있는 공개 게시판입니다. 주소·좌표·인증키와 원본 파일은 올리지 마세요.</div>
</dialog>
</template>

<style scoped src="../../design/components/board/BoardPanel.css"></style>
