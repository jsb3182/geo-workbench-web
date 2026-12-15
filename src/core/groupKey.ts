import type {Attributes} from '../features/snap/snap'

export type GroupKey=string|number|boolean|null
export function groupKey(values:Attributes,field:string):GroupKey{
  const key=Object.hasOwn(values,field)?values[field]:null
  if(key==null||typeof key==='boolean')return key
  if(typeof key==='string'&&!key.includes('\0'))return key.trim()?key:null
  if(typeof key==='number'&&Number.isFinite(key)&&(!Number.isInteger(key)||Number.isSafeInteger(key)))return key
  throw Error('기준 열에 지원하지 않는 값이 있습니다. 숫자·문자·논리값 열을 선택하세요.')
}
