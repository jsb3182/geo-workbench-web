import {expect,type Page} from '@playwright/test'
import {button,fixture} from './placeFixture'

export async function setup(page:Page,chat=false){
  const queries:string[]=[]
  const ui=await fixture(page,chat,(query,current)=>{
    queries.push(query+' '+current)
    const start=(current-1)*10,total=query==='단일역'?1:12
    const items=Array.from({length:Math.min(10,total-start)},(_,i)=>{
      const n=start+i+1
      const name=query.replace('서울특별시 ','')
      const id=name==='새봄역'?n+20:n
      return {title:name+' '+n+'번',point:{x:127+id/100,y:36+id/100},
        address:{road:'서울특별시 중구 가온로 '+id}}
    })
    return {status:'OK',page:{current,size:10,total:Math.ceil(total/10)},record:{total},result:{items}}
  })
  const {dialog}=ui
  const action=(name:string)=>dialog.getByRole('button',{name,exact:true})
  const open=async(name='중앙역',force=false)=>{
    await page.getByLabel('장소명').check()
    await page.getByRole('textbox',{name:'장소',exact:true}).fill(name)
    await button(page,force?'장소 비교':'장소 검색').click()
  }
  const next=action('다음 페이지')
  const add=(n:number)=>action(n+'번 관심 장소 담기').click()
  const saved=dialog.getByRole('button',{name:/^관심 장소 비교/})
  const trip=action('두 지점 분석')
  const entries=dialog.getByRole('list',{name:'관심 장소'}).getByRole('listitem')
  const endpoint=(i:number,label:string)=>entries.nth(i-1).getByRole('button',{name:label,exact:true})
  async function collect(){
    await add(1)
    await next.click()
    await expect(dialog).toContainText('가온로 11')
    await add(2)
    await saved.click()
  }
  const review=page.getByRole('region',{name:'공간분석 조건 확인'})
  return {...ui,action,open,queries,next,add,saved,trip,entries,endpoint,collect,review}
}
