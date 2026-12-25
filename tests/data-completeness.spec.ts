import {test,expect} from '@playwright/test'
import {readDataPages} from '../src/api/vworld'

const row=(id:number)=>({id,type:'Feature',geometry:{type:'Polygon',coordinates:[]}})
const page=(total:unknown,...ids:number[])=>({record:{total},result:{featureCollection:{features:ids.map(row)}}})
function read(pages:unknown[],limit=1000){
  return readDataPages(async n=>pages[n-1],limit)
}

test('정상 공백과 단건, 여러 페이지, 요청 상한은 구분한다',async()=>{
  expect(await read([null])).toEqual([])
  expect(await read([page(0)])).toEqual([])
  expect(await read([page('1',1)])).toEqual([row(1)])
  expect(await read([page(2,1),page(2,2)])).toEqual([row(1),row(2)])
  expect(await read([page(3,1,2)],2)).toHaveLength(2)
})
test('합계와 목록이 다르거나 응답이 끊기면 미일치나 부분 성공으로 반환하지 않는다',async()=>{
  for(const pages of [[page(2)],[page(2,1),page(2)],[page(2,1),null],[page(2,1),page(1,2)],
    [page(1,1,2)],[page('오류',1)],[page(0,1)],[page(2,1),page(2,1)],
    [page(2,1),{...page(2,2),page:{current:'1'}}],[{record:{total:1}}],[page(undefined,1)]])
    await expect(read(pages)).rejects.toThrow(/응답/)
})
