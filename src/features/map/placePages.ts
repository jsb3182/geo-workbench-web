import {computed,onBeforeUnmount,ref,shallowRef,watch} from 'vue'
import {placePage,type PlacePage} from '../../api/vworld'
import {inRegion,regionQuery} from './placeRegion'

export function usePlacePages(first:PlacePage,query:string,token:string){
  const keyword=ref(query),province=ref(''),district=ref(''),error=ref('')
  const current=shallowRef({...first,keyword:query,province:'',district:''})
  const dirty=computed(()=>keyword.value.trim()!==current.value.keyword||province.value!==current.value.province||district.value.trim()!==current.value.district)
  const pending=shallowRef<AbortController>()
  const busy=computed(()=>!!pending.value)
  // 원래 첫 페이지와 최근 조회만 이 선택창 안에서 재사용한다. 주소 판정은 매번 새로 한다.
  const cache=new Map<string,PlacePage>()
  watch([keyword,province,district],()=>{error.value=''})
  function stop(){
    pending.value?.abort()
    pending.value=undefined
  }
  onBeforeUnmount(stop)

  async function open(page:number){
    if(busy.value)return
    error.value=''
    const name=keyword.value.trim(),area=province.value,local=district.value.trim()
    const request=new AbortController()
    pending.value=request
    try{
      if(name!==query&&name.length>60)
        throw Error('국내 장소명을 60자 이내로 입력하세요.')
      const term=regionQuery(name,area,local)
      const id=JSON.stringify([term,page])
      const saved=page===1&&term===query?first:cache.get(id)
      const data=saved??await placePage(token,term,page,request.signal)
      if(request.signal.aborted)return
      if(!dirty.value&&current.value.total!==data.total)
        throw Error('검색 건수가 바뀌었습니다. 창을 닫고 다시 검색하세요.')
      if(!saved){
        if(cache.size>=24)cache.delete(cache.keys().next().value!)
        cache.set(id,data)
      }
      const rows=data.rows.filter(row=>inRegion(row,area,local))
      current.value={...data,rows,keyword:name,province:area,district:local}
    }catch(e){
      if(!request.signal.aborted)error.value=e instanceof Error?e.message:'장소를 불러오지 못했습니다.'
    }finally{
      if(pending.value===request)pending.value=undefined
    }
  }
  function reset(){
    stop()
    keyword.value=query
    province.value=district.value=error.value=''
    current.value={...first,keyword:query,province:'',district:''}
  }
  return {keyword,province,district,current,dirty,busy,error,open,stop,reset}
}
