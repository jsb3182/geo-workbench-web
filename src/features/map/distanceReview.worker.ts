import {distanceFileLimit} from '../table/tableIO'
import {readDistanceBook} from './distanceReader'

self.onmessage=async({data:file}:MessageEvent<File>)=>{
  try{
    if(!/\.xlsx$/i.test(file.name))throw Error('거리 비교표에서 저장한 XLSX 파일을 선택하세요.')
    if(file.size>distanceFileLimit)throw Error('거리표 파일은 1MB까지 열 수 있습니다.')
    const report=await readDistanceBook(new Uint8Array(await file.arrayBuffer()))
    self.postMessage({report})
  }catch(error){
    const message=error instanceof Error?error.message:''
    self.postMessage({error:/^[가-힣]/.test(message)&&message.length<120?message:'엑셀 파일을 열지 못했습니다. 저장한 거리표인지 확인하세요.'})
  }
}
