import {calculateSite} from './calculate'
self.onmessage=e=>{
  try{self.postMessage({result:calculateSite(e.data.site,e.data.settings)})}
  catch(error){self.postMessage({error:error instanceof Error?error.message:'계산 입력을 확인하세요.'})}
}
