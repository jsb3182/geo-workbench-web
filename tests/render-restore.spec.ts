import {test,expect,type Locator} from '@playwright/test'

// 일시 정지 중에도 브라우저가 그래픽 자원을 복원하면 추가 조작 없이 같은 장면이 다시 보여야 한다.
async function restore(canvas:Locator){
  await expect(canvas).toBeVisible({timeout:30000})
  await canvas.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
  const before=await canvas.screenshot()
  await canvas.evaluate(el=>new Promise<void>((resolve,reject)=>{
    const gl=(el as HTMLCanvasElement).getContext('webgl2')
    const ext=gl?.getExtension('WEBGL_lose_context')
    if(!ext)return reject(Error('WebGL 복구 시험 확장을 사용할 수 없습니다.'))
    const limit=setTimeout(()=>reject(Error('그래픽 복구 시간 초과')),15000)
    el.addEventListener('webglcontextlost',()=>setTimeout(()=>ext.restoreContext(),120),{once:true})
    el.addEventListener('webglcontextrestored',()=>{
      clearTimeout(limit)
      requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))
    },{once:true})
    ext.loseContext()
  }))
  const after=await canvas.screenshot()
  // 전후 이미지를 같은 크기로 축소해 색상 차이를 비교한다. PNG 압축률에 의존하지 않는다.
  const difference=await canvas.evaluate(async(_,frames)=>{
    const pixels=await Promise.all(frames.map(async frame=>{
      const data=Uint8Array.from(atob(frame),s=>s.charCodeAt(0))
      const bitmap=await createImageBitmap(new Blob([data],{type:'image/png'}))
      const ctx=new OffscreenCanvas(96,64).getContext('2d')!
      ctx.drawImage(bitmap,0,0,96,64)
      bitmap.close()
      return ctx.getImageData(0,0,96,64).data
    }))
    return pixels[0].reduce((sum,v,i)=>sum+Math.abs(v-pixels[1][i]),0)/pixels[0].length
  },[before,after].map(b=>b.toString('base64')))
  expect(difference).toBeLessThan(4)
}

for(const street of [true,false]){
  test((street?'거리 상세':'침수 지도')+'에서 WebGL이 복구되면 멈춘 장면을 다시 그린다',async({page})=>{
    test.setTimeout(75000)
    await page.emulateMedia({reducedMotion:'reduce'})
    await page.setViewportSize({width:880,height:620})
    const errors:string[]=[]
    page.on('pageerror',e=>errors.push(e.name))
    if(street){
      await page.goto('./#street')
      const stage=page.getByRole('dialog',{name:'3D 거리 상세'})
      const virtual=stage.getByRole('button',{name:'가상 거리 보기'})
      const paused=stage.getByRole('button',{name:'동작 재생'})
      await expect(virtual.or(paused)).toBeVisible({timeout:30000})
      if(await virtual.isVisible())await virtual.click()
      await expect(paused).toBeVisible({timeout:30000})
      await restore(stage.locator('canvas'))
      await expect(stage.getByRole('button',{name:'동작 재생'})).toBeVisible()
    }else{
      await page.goto('./#flood')
      await page.getByRole('button',{name:'합성 지형으로 연습'}).click()
      const stage=page.getByRole('region',{name:'지형 침수 시뮬레이션'})
      const slider=stage.getByLabel('침수 경과 시간')
      await slider.fill('30')
      await expect(stage.getByTestId('wet')).not.toHaveText('0 m²')
      await restore(stage.locator('canvas'))
      await expect(slider).toHaveValue('30')
    }
    expect(errors).toEqual([])
  })
}
