const hub='https://github.com/jsb3182/gis_search_retry_2/issues'
export const boardLink=hub
export const writeLink=hub+'/new?template=feedback.md'
export type Post={number:number,title:string,body:string,updated:string,state:'open'|'closed',comments:number}

function valid(p:Post){
  return p&&Number.isSafeInteger(p.number)&&p.number>0&&typeof p.title==='string'&&p.title.trim()&&p.title.length<=256&&
    typeof p.body==='string'&&p.body.length<=4001&&/^\d{4}-\d{2}-\d{2}$/.test(p.updated)&&
    ['open','closed'].includes(p.state)&&Number.isSafeInteger(p.comments)&&p.comments>=0
}

export async function readBoard(signal:AbortSignal){
  // 정적 예제와 설치판은 외부에서 게시물을 가져오지 않는다.
  if(!['geo-workbench-33r.pages.dev','127.0.0.1','localhost'].includes(location.hostname))return null
  const response=await fetch('/board-feed',{
    headers:{'X-Map-Client':'geo-workbench'},credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'origin',
    signal:AbortSignal.any([signal,AbortSignal.timeout(8000)])
  })
  if(response.status!==200||!response.headers.get('content-type')?.startsWith('application/json'))return null
  const data=await response.json()
  if(!Array.isArray(data.items)||data.items.length>30||!data.items.every(valid))return null
  return data.items as Post[]
}
