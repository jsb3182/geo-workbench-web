import {distanceFileLimit} from '../table/tableIO'
import {readComparison} from './distanceReader'
import {readChanges} from './changeReader'
import {distanceSheet} from './distanceSheet'
import {crossCheckDistances} from './distanceCross'

function validate(file:File,prefix=''){
  if(!(file instanceof File)||!/\.xlsx$/i.test(file.name))throw Error(prefix+'거리표 또는 변화표 XLSX 파일을 선택하세요.')
  if(file.size>distanceFileLimit)throw Error(prefix+'거리표 파일은 1MB까지 열 수 있습니다.')
}
const bytes=async(file:File)=>new Uint8Array(await file.arrayBuffer())

self.onmessage=async({data:file}:MessageEvent<File|File[]>)=>{
  try{
    if(Array.isArray(file)){
      const roles=['이전 거리표','현재 거리표','변화표']
      if(file.length!==roles.length)throw Error('파일 세 개를 모두 선택하세요.')
      roles.forEach((role,i)=>validate(file[i],role+' · '))
      const report=await crossCheckDistances(await bytes(file[0]),await bytes(file[1]),await bytes(file[2]))
      self.postMessage({report})
      return
    }
    validate(file)
    const sheet=await distanceSheet(await bytes(file),true)
    const report=sheet.changes?readChanges(sheet):readComparison(sheet)
    self.postMessage({report})
  }catch(error){
    const message=error instanceof Error?error.message:''
    self.postMessage({error:/^[가-힣]/.test(message)&&message.length<120?message:'엑셀 파일을 열지 못했습니다. 저장한 거리표인지 확인하세요.'})
  }
}
