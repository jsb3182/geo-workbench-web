import {setTimeout as sleep} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'

// 업로드 직후 목록 반영이 늦을 수 있다. 권한이나 파일 식별자가 다르면 게시하지 않는다.
export async function waitForBundle({run,attempt,artifact,token},get=fetch,delay=2000){
  if(!token||![run,attempt,artifact].every(id=>/^[1-9]\d*$/.test(id)))throw Error('게시 파일 식별자 또는 조회 권한 누락')
  const name='github-pages-'+attempt
  const url='https://api.github.com/repos/jsb3182/geo-workbench-web/actions/runs/'+run+'/artifacts?name='+name
  for(let i=0;i<6;i++){
    if(i)await sleep(delay)
    const response=await get(url,{
      headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json'},
      redirect:'error',signal:AbortSignal.timeout(8000)
    }).catch(()=>null)
    if(!response||response.status>=500||response.status===408)continue
    if(!response.ok)throw Error('게시 파일 조회 응답 '+response.status)
    const {artifacts}=await response.json()
    if(!artifacts.length)continue
    const [file]=artifacts
    if(artifacts.length!==1||file.name!==name||String(file.id)!==artifact||
      String(file.workflow_run?.id)!==run||file.expired!==false||!(file.size_in_bytes>0))
      throw Error('게시 파일 불일치 · 실행 번호, 이름, 파일 수, 만료 상태를 확인하세요.')
    return
  }
  throw Error('게시 파일 확인 시간 초과 · 작업 요약의 실행 번호와 업로드 단계를 확인하세요.')
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  await waitForBundle({run:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,
    artifact:process.env.ARTIFACT_ID,token:process.env.GH_TOKEN})
}
