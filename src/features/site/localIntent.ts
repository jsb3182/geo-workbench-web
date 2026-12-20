import {requestLocal} from '../../api/local'
import {allowsModel,tabs} from './ask'

export const available=typeof location!=='undefined'&&location.origin==='http://127.0.0.1:5179'

// 개발 화면에서 명시적으로 켠 경우에만 사용한다. 서버가 돌려준 문장을 화면에 삽입하지 않는다.
export async function localIntent(question:string,signal=new AbortController().signal){
  if(!available||!allowsModel(question))throw Error('숫자·개인정보 없이 분석 목적만 입력하세요.')
  let data:unknown
  try{
    const response=await requestLocal({path:'/site-intent',body:{question},signal})
    if(!response.ok)throw Error()
    data=await response.json()
  }catch{
    throw Error('내 PC 부지 AI 연결을 확인하세요. 기본 분석은 계속 사용할 수 있습니다.')
  }
  if(!data||typeof data!=='object'||Object.keys(data).length!==1||!('intent' in data)||
      typeof data.intent!=='string'||!/^[ABCDEFX]$/.test(data.intent))throw Error('부지 AI 응답 오류입니다.')
  return tabs['ABCDEF'.indexOf(data.intent)]??'거절'
}
