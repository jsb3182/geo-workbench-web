import {fileLimit,readTable} from './tableIO'
import {csv,excel} from './tableReport'

type Job={file:File}|{rows:string[][],format:'csv'|'xlsx'}
self.onmessage=async({data}:MessageEvent<Job>)=>{
  try{
    if('file' in data){
      if(data.file.size>fileLimit)throw Error('파일 용량을 20MB 이내로 줄여 주세요.')
      self.postMessage({sheet:await readTable(data.file.name,new Uint8Array(await data.file.arrayBuffer()))})
    }else{
      const bytes=data.format==='csv'?csv(data.rows):excel(data.rows)
      self.postMessage({bytes})
    }
  }catch(error){
    self.postMessage({error:error instanceof Error&&/[가-힣]/.test(error.message)?error.message:'표를 처리하지 못했습니다. 파일 형식과 셀 값을 확인하세요.'})
  }
}
