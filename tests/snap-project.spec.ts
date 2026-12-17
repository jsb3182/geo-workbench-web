import {test,expect} from '@playwright/test'
import {packProject,readProject,checkProject,type Project} from '../src/features/snap/snapProject'
import type {Layer} from '../src/features/snap/snap'

const source:Layer={projectId:'a'.repeat(64),name:'작업.geojson',faces:[{type:'Polygon',coordinates:[]}],source:{size:400},crs:'5186'}
function sample():Project{
  return {version:1,scope:'all',cm:5,sync:false,anchor:-1,sheets:[{
    id:source.projectId!,index:0,count:1,crs:'5186',color:'#145bcc',shown:true,transparency:25,selected:[0],hidden:null,review:null
  }]}
}
test('프로젝트 형식·검사 옵션·범위 밖 선택·좌표계와 중복 지문을 검증한다',()=>{
  const data=sample()
  expect(checkProject(data,[source])).toEqual(data)
  for(const patch of [{version:2},{cm:0},{cm:'3'},{cm:51},{scope:'between'},{sync:1},{anchor:1},{sheets:[]},{url:'unsafe'}])
    expect(()=>checkProject({...data,...patch},[source])).toThrow()
  for(const patch of [{id:'b'.repeat(64)},{index:-1},{count:2},{crs:'wkt'},{crs:'proj'},{shown:0},
    {transparency:101},{color:'red'},{selected:[1]},{selected:[0,0]},{selected:[-1]},{hidden:[1]},{review:{}},{extra:true}])
    expect(()=>checkProject({...data,sheets:[{...data.sheets[0],...patch}]},[source])).toThrow()
  expect(()=>checkProject({...data,sheets:[data.sheets[0],{...data.sheets[0],index:1,color:'#047567'}]},[source,source])).toThrow()
  expect(()=>checkProject(data,[{...source,projectId:undefined}])).toThrow()
})
test('저장한 프로젝트만 읽고 손상·크기 초과·잘못된 문자 인코딩은 거절한다',async()=>{
  const data=sample()
  const bytes=await packProject(data)
  const file=(buf:BlobPart)=>new File([buf],'검수.gwp.json')
  expect(await readProject(file(bytes),[source])).toEqual(data)
  await expect(readProject(file(new TextDecoder().decode(bytes).replace('5186','4326')),[source])).rejects.toThrow()
  await expect(readProject(file(new Uint8Array([255,0])),[source])).rejects.toThrow()
  await expect(readProject(file(new Uint8Array(20*1024*1024+1)),[source])).rejects.toThrow()
})
