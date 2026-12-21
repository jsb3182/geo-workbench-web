// 설치판에서 실행 중인 분석 서비스에는 지정된 기능만 요청한다.
type LocalRequest=
  | {path:'/road-context',body:{topic:'flow'|'ice'|'fog',center?:readonly number[]}}
  | {path:'/road-network'|'/ktdb-info',signal:AbortSignal}
  | {path:'/ktdb-route'|'/route-intent'|'/spatial-intent'|'/site-intent',body:{question:string},signal:AbortSignal}

const deadlines={
  '/road-network':240000,
  '/ktdb-info':8000,
  '/road-context':14000,
  '/ktdb-route':30000,
  '/route-intent':30000,
  '/spatial-intent':30000,
  '/site-intent':12000
}

export function requestLocal(task:LocalRequest,http:typeof fetch=fetch){
  if(!Object.hasOwn(deadlines,task.path))throw Error('지원하지 않는 작업')
  const timeout=AbortSignal.timeout(deadlines[task.path])
  return http('http://127.0.0.1:18762'+task.path,{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify('body' in task?task.body:{}),
    credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store',
    signal:'signal' in task?AbortSignal.any([task.signal,timeout]):timeout
  })
}
