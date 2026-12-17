import {expect,test} from '@playwright/test'
import {inRegion,provinces,regionQuery} from '../src/features/map/placeRegion'

const seoul='서울특별시',gyeonggi='경기도',gwangju='광주광역시',sejong='세종특별자치시'

test('17개 시·도 공식 이름과 짧은 표기를 구분하고 지역 미지정 시 원래 검색을 유지한다',()=>{
  expect(new Set(provinces).size).toBe(17)
  for(const name of provinces){
    expect(regionQuery('중앙도서관',name,'')).toBe(name+' 중앙도서관')
    expect(inRegion({road:name+' 새봄로 10'},name,'')).toBe(true)
  }
  for(const [short,name] of [['서울시',seoul],['경기',gyeonggi],['세종시',sejong],['강원도','강원특별자치도'],
    ['전라북도','전북특별자치도'],['전북','전북특별자치도'],['경남','경상남도'],['제주도','제주특별자치도']]){
    expect(regionQuery(short+' 시청역',name,'')).toBe(name+' 시청역')
    expect(inRegion({parcel:short+' 새봄동 1'},name,'')).toBe(true)
  }
  expect(regionQuery('서울  시청역','','')).toBe('서울  시청역')
  expect(inRegion({},'','')).toBe(true)
})

test('원래 입력한 시·도와 시군구를 덧붙이지 않고 필요한 행정구역만 채운다',()=>{
  expect(regionQuery('서울 중구 시청역',seoul,'중구')).toBe('서울특별시 중구 시청역')
  expect(regionQuery('중구 시청역',seoul,'')).toBe('서울특별시 중구 시청역')
  expect(regionQuery('서울시청',seoul,'중구')).toBe('서울특별시 중구 서울시청')
  expect(regionQuery('시청역','','  중구  ')).toBe('중구 시청역')
  expect(regionQuery('경기 수원시 시청역',gyeonggi,'수원시   영통구')).toBe('경기도 수원시 영통구 시청역')
  expect(regionQuery('영통구 중앙공원',gyeonggi,'수원시 영통구')).toBe('경기도 수원시 영통구 중앙공원')
  expect(regionQuery('경기도 수원시 영통구 시청역','','영통구')).toBe('경기도 수원시 영통구 시청역')
  expect(regionQuery('중구로 1',seoul,'중구')).toBe('서울특별시 중구 중구로 1')
})

test('경기 광주시와 광주광역시, 제주시와 제주도, 세종시를 구분한다',()=>{
  expect(regionQuery('광주시 중앙공원',gyeonggi,'광주시')).toBe('경기도 광주시 중앙공원')
  expect(regionQuery('광주 동구 시청역',gwangju,'동구')).toBe('광주광역시 동구 시청역')
  expect(regionQuery('제주시 중앙시장','제주특별자치도','제주시')).toBe('제주특별자치도 제주시 중앙시장')
  expect(regionQuery('세종시 중앙공원',sejong,'')).toBe('세종특별자치시 중앙공원')
  const metro={road:'광주광역시 동구 가온로 1'},city={parcel:'경기 광주시 가온동 3'}
  expect(inRegion(city,gyeonggi,'광주시')).toBe(true)
  expect(inRegion(city,gwangju,'')).toBe(false)
  expect(inRegion(metro,'','광주시')).toBe(false)
  expect(inRegion({road:'세종 조치원읍 새봄길 2'},sejong,'')).toBe(true)
})

test('주소 첫머리의 행정구역 단위로만 판별하고 주소가 없거나 잘못되면 제외한다',()=>{
  const row={parcel:'경기도 수원시 영통구 새봄동 1'}
  for(const name of ['수원시','영통구','수원시 영통구'])expect(inRegion(row,'',name)).toBe(true)
  expect(inRegion(row,gyeonggi,'수원시 팔달구')).toBe(false)
  expect(inRegion({road:'서울시   중구   새봄로 23'},seoul,'중구')).toBe(true)
  expect(inRegion({parcel:'부산 중구 새봄동 1'},'','중구')).toBe(true)
  for(const bad of [{},{road:' '},{road:'서울 중구로 11'},{parcel:'서울 강남구 중구 3'},
    {road:'서울 중구\n가상로 3'}, {road:'중구역 출구 서울 중구 1'}, {road:'부산 중구 가온로 2'}]){
    expect(inRegion(bad,seoul,'중구')).toBe(false)
  }
})

test('광주 약칭은 경기도가 함께 적힌 경우만 광주시로 보고 상충하는 주소는 제외한다',()=>{
  expect(regionQuery('경기 광주 중앙시장',gyeonggi,'광주시')).toBe('경기도 광주시 중앙시장')
  expect(inRegion({road:'경기 광주 새봄로 5'},gyeonggi,'광주시')).toBe(true)
  expect(inRegion({road:'서울특별시'},seoul,'')).toBe(false)
  expect(inRegion({road:'서울  중구 새봄로 3',parcel:'부산 중구 가온동 2'},seoul,'중구')).toBe(false)
  expect(inRegion({road:'서울 부산 중구 남포동 1'},seoul,'')).toBe(false)
  expect(()=>regionQuery('서울 부산 중구 시청역',seoul,'중구')).toThrow()
})

test('지역 충돌, 잘못된 시군구와 오염된 검색어는 요청을 만들기 전에 거부한다',()=>{
  for(const [query,province,district] of [
    ['인천 중구 중앙시장',seoul,'중구'],['서울 강남구 중앙시장',seoul,'중구'],
    ['수원시 팔달구 중앙공원',gyeonggi,'수원시 영통구'],['광주광역시 시청',gyeonggi,'광주시'],
    ['광주시 시청',gwangju,''],['중앙공원',sejong,'중구'],['중앙역','서울','중구'],
    ['중앙역',seoul,'중구로'],['중앙역',seoul,'구'],['중앙역','','수원시 팔달구 영통구'],
    ['중앙역',seoul,'중구 중구'],['중앙역',seoul,'중구\n'],['중앙역',seoul,'중구\u202e'],
    ['중앙역',seoul,'중구&key=값'],['중앙역','','123시'],['중앙역','','시'.repeat(100)],
    ['\n중앙역',seoul,''],['<장소>',seoul,''],[' ',seoul,'']
  ])expect(()=>regionQuery(query,province,district),query+' '+province+' '+district).toThrow()
})
