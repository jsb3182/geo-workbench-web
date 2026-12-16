export type Post={id:number,title:string,body:string,updated:string,kind:'notice'|'post',mine:boolean,version:number}
export type Feed={items:Post[],admin:boolean}
type Draft=Pick<Post,'title'|'body'|'kind'>&Partial<Pick<Post,'id'|'version'>>

const active=()=>['https://geo-workbench-33r.pages.dev','http://127.0.0.1:5342','http://127.0.0.1:5194','http://127.0.0.1:5179'].includes(location.origin)
const positive=(n:unknown)=>Number.isSafeInteger(n)&&Number(n)>0
const text=(s:unknown,max:number)=>typeof s==='string'&&s.trim().length>0&&s.length<=max

function valid(post:Post){
  return post&&positive(post.id)&&positive(post.version)&&text(post.title,100)&&text(post.body,2000)&&
    ['post','notice'].includes(post.kind)&&typeof post.mine==='boolean'&&/^\d{4}-\d{2}-\d{2}$/.test(post.updated)
}

function request(signal:AbortSignal,data?:Draft){
  return fetch('/board-feed',{method:data?'POST':'GET',credentials:'same-origin',mode:'same-origin',cache:'no-store',
    headers:{'X-Map-Client':'geo-workbench',...(data?{'Content-Type':'application/json'}:{})},
    referrerPolicy:'origin',redirect:'error',body:data?JSON.stringify(data):undefined,
    signal:AbortSignal.any([signal,AbortSignal.timeout(12000)])})
}

export async function readBoard(signal:AbortSignal):Promise<Feed|null|'readonly'>{
  if(!active())return 'readonly'
  try{
    // 여러 탭이 처음 열릴 때 새 작성자 쿠키를 서로 덮어쓰지 않도록 순차로 요청한다.
    const response=navigator.locks?await navigator.locks.request('gw-board-read',{signal},()=>request(signal)):await request(signal)
    if(!response.ok||!response.headers.get('content-type')?.startsWith('application/json'))return null
    const data=await response.json()
    if(data?.readonly===true)return 'readonly'
    if(typeof data?.admin!=='boolean'||!Array.isArray(data.items)||data.items.length>50||
      !data.items.every(valid)||new Set(data.items.map((p:Post)=>p.id)).size!==data.items.length)return null
    return data
  }catch{return null}
}

export async function savePost(data:Draft,signal:AbortSignal):Promise<Post>{
  const error='저장 여부를 확인하지 못했습니다. 다시 등록하기 전에 목록을 확인해 주세요.'
  if(!active())throw Error('운영 사이트에서만 글을 작성할 수 있습니다.')
  if(!text(data.title,100)||!text(data.body,2000))throw Error('제목과 본문의 길이를 확인해 주세요.')
  const {id,version,title,body,kind}=data
  if(/[\u0000-\u001f\u007f]/.test(title)||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(body))
    throw Error('제어 문자를 제거하고 다시 시도해 주세요.')
  const response=await request(signal,{id,version,title:title.trim(),body:body.trim(),kind}).catch(()=>null)
  if(response?.status===400)throw Error('제목과 본문에 사용할 수 없는 문자가 있는지 확인해 주세요.')
  if(response?.status===409)throw Error('이미 수정된 글입니다. 입력한 내용을 복사한 뒤 목록을 다시 열어 주세요.')
  if(response?.status===429)throw Error('중복 게시 또는 작성 한도에 걸렸습니다. 목록을 확인하고 나중에 다시 시도해 주세요.')
  if(response?.status===403)throw Error('작성 권한을 확인할 수 없습니다. 게시판을 다시 열어 주세요.')
  if(!response?.ok||!response.headers.get('content-type')?.startsWith('application/json'))throw Error(error)
  const result=await response.json().catch(()=>null)
  if(!valid(result)||result.kind!==kind||id!==undefined&&result.id!==id)throw Error(error)
  return result
}
