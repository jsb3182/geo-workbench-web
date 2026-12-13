import {fileLimit,readTable,reportRows} from './tableIO'
import {csv,excel} from './tableReport'

type Job={file:File}|{records:Record<string,string|number>[],format:'csv'|'xlsx'}
self.onmessage=async({data}:MessageEvent<Job>)=>{
  try{
    if('file' in data){
      if(data.file.size>fileLimit)throw Error('파일 용량을 20MB 이내로 줄여 주세요.')
      self.postMessage({sheet:await readTable(data.file.name,new Uint8Array(await data.file.arrayBuffer()))})
    }else{
      const rows=reportRows(data.records)
      const bytes=data.format==='csv'?csv(rows):excel(rows)
      self.postMessage({bytes})
    }
  }catch(error){
    self.postMessage({error:error instanceof Error&&/[가-힣]/.test(error.message)?error.message:'표를 처리하지 못했습니다. 파일 형식과 셀 값을 확인하세요.'})
  }
}
