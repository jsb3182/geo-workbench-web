// 첫 이름은 선택 목록과 검색어에 쓰고, 나머지는 주소의 약칭과 이전 명칭으로만 읽는다.
// ‘광주시’와 ‘제주시’는 각각 경기도와 제주특별자치도의 시이므로 시·도 약칭에 넣지 않는다.
const names=[
  ['서울특별시','서울','서울시'],['부산광역시','부산','부산시'],['대구광역시','대구','대구시'],
  ['인천광역시','인천','인천시'],['광주광역시','광주'],['대전광역시','대전','대전시'],
  ['울산광역시','울산','울산시'],['세종특별자치시','세종','세종시'],['경기도','경기'],
  ['강원특별자치도','강원','강원도'],['충청북도','충북'],['충청남도','충남'],
  ['전북특별자치도','전북','전라북도'],['전라남도','전남'],['경상북도','경북'],
  ['경상남도','경남'],['제주특별자치도','제주','제주도']
]
export const provinces:string[]=names.map(group=>group[0])
const aliases=new Map(names.flatMap(group=>group.map(name=>[name,group[0]] as const)))
const unsafe=/[\p{Cc}\p{Cf}\p{Cs}<>\u2028\u2029]/u
const conflict='검색어와 선택한 지역이 다릅니다. 시·도와 시군구를 확인한 뒤 다시 검색하세요.'

function parts(value:string){
  const words=value.trim().split(/\s+/)
  const province=aliases.get(words[0])??''
  if(province){
    words.shift()
    if(province==='경기도'&&words[0]==='광주')words[0]='광주시'
    if(aliases.get(words[0])===province)words.shift()
  }
  const ambiguous=aliases.has(words[0])
  // 도로명이나 건물명 중간에 있는 ‘중구’는 행정구역이 아니다.
  const city=/^[가-힣]{1,9}시$/.test(words[0])?words.shift()!:''
  const local=/^[가-힣]{1,9}[군구]$/.test(words[0])?words.shift()!:''
  return {province,city,local,ambiguous,rest:words.join(' ')}
}

function possible(province:string,city:string,local:string){
  if(city&&local.endsWith('군'))return false
  if(!province)return true
  if(province==='세종특별자치시')return !city&&!local
  if(city&&province.endsWith('시'))return false
  if(city==='광주시'&&province!=='경기도')return false
  if(city==='제주시'&&province!=='제주특별자치도')return false
  return true
}

function selection(province:string,district:string){
  if(province&&!provinces.includes(province)||unsafe.test(district)||district.length>40)return
  const area=parts(district)
  if(area.province||area.rest||!possible(province,area.city,area.local))return
  return area
}

export function regionQuery(query:string,province:string,district:string):string{
  if(!query.trim()||unsafe.test(query))throw Error('검색할 장소명을 확인하세요.')
  const filter=selection(province,district)
  if(!filter)throw Error('지역을 확인하세요. 시군구는 “중구” 또는 “수원시 영통구”처럼 입력하세요.')
  if(!province&&!filter.city&&!filter.local)return query
  const original=parts(query)
  function merge(before:string,selected:string){
    if(before&&selected&&before!==selected)throw Error(conflict)
    return selected||before
  }
  const region=merge(original.province,province)
  const city=merge(original.city,filter.city)
  const local=merge(original.local,filter.local)
  if(original.ambiguous||!possible(region,city,local))throw Error(conflict)
  return [region,city,local,original.rest].filter(Boolean).join(' ')
}

export function inRegion(row:{road?:string,parcel?:string},province:string,district:string):boolean{
  const filter=selection(province,district)
  if(!filter)return false
  if(!province&&!filter.city&&!filter.local)return true
  // 두 주소의 서로 다른 부분을 이어 붙여 존재하지 않는 지역을 만들지 않는다.
  const addresses=[row.road,row.parcel].filter((value):value is string=>typeof value==='string'&&!!value.trim())
  return addresses.length>0&&addresses.every(address=>{
    if(unsafe.test(address))return false
    const actual=parts(address)
    if(actual.ambiguous||!actual.rest&&!(actual.province&&(actual.city||actual.local)))return false
    return possible(actual.province,actual.city,actual.local)&&
      (!province||province===actual.province)&&(!filter.city||filter.city===actual.city)&&(!filter.local||filter.local===actual.local)
  })
}
