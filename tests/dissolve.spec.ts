import {test,expect} from '@playwright/test'
import {dissolveLayer} from '../src/features/analysis/layerIntersection'
import type {Attributes,Layer,Surface} from '../src/features/snap/snap'

const ring=(x:number,w=10,y=0,h=10)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]].map(([x,y])=>[200000+x,600000+y])
const box=(x:number):Surface=>({type:'Polygon',coordinates:[ring(x)]})
function make(values:Attributes[],faces=values.map((_,i)=>box(i*5))):Layer{
  return {name:'필지',crs:'5186',xyOnly:true,source:{size:0},faces,rows:[
    {values:{지목:'도형 없음'}},...values.map((v,face)=>({face,values:{개인:'비공개',...v}}))]}
}
const layer=make([{지목:'대'},{지목:'대'},{지목:'전'},{지목:'대'}],[box(0),box(5),box(10),box(40)])

test('동일 그룹의 중복만 빼고 떨어진 면은 다중 면으로 보존한다',()=>{
  const out=dissolveLayer({layer},'지목')
  expect(out.area).toBe(350)
  expect(out.layer.rows.map(r=>r.values)).toEqual([
    {group_key:'대',key_type:'string',n_source:3,source_m2:300,area_m2:250,overlap_m2:50},
    {group_key:'전',key_type:'string',n_source:1,source_m2:100,area_m2:100,overlap_m2:0}
  ])
  expect(out.layer.faces[0].coordinates).toHaveLength(2)
  expect(JSON.stringify(out)).not.toContain('비공개')
  const all=dissolveLayer({layer},null)
  expect(all.layer.rows[0].values).toEqual({group_key:null,key_type:'all',n_source:4,source_m2:400,area_m2:300,overlap_m2:100})
})
test('원본 행 기준으로 선택을 적용하고 접한 경계를 없애며 구멍을 유지한다',()=>{
  const donut:Surface={type:'Polygon',coordinates:[ring(0),ring(2,4,2,4).reverse()]}
  const layer=make([{지목:'숲'},{지목:'논'},{지목:'숲'}],[donut,box(4),box(10)])
  const out=dissolveLayer({layer,ids:[2,0]},'지목')
  expect(out.area).toBe(184)
  expect(out.layer.faces[0].coordinates).toHaveLength(1)
  expect(out.layer.faces[0].coordinates[0]).toHaveLength(2)
  expect(out.layer.rows[0].values.n_source).toBe(2)
  expect(dissolveLayer({layer,ids:[2,1]},'지목').layer.rows.map(r=>r.values.group_key)).toEqual(['논','숲'])
})
test('빈 값만 함께 묶고 숫자와 문자, 논리값과 예약 이름을 구별한다',()=>{
  const mixed=make([{},...['',null,'  ',1,'1',true,'true','__proto__','constructor',' 대','대'].map(k=>({k}))])
  const out=dissolveLayer({layer:mixed},'k')
  expect(out.layer.rows.map(({values:v})=>[v.group_key,v.key_type,v.n_source])).toEqual([
    [null,'empty',4],['1','number',1],['1','string',1],['true','boolean',1],['true','string',1],
    ['__proto__','string',1],['constructor','string',1],[' 대','string',1],['대','string',1]])
  expect(()=>dissolveLayer({layer:mixed},'toString')).toThrow(/기준 열/)
})
test('속성이 없는 면도 한 그룹으로 합치고, 중복 3겹은 초과 면적을 두 번 뺀다',()=>{
  const bare={...layer,faces:[box(0),box(0),box(0)],rows:undefined}
  expect(dissolveLayer({layer:bare},null).layer.rows[0].values.overlap_m2).toBe(200)
  expect(()=>dissolveLayer({layer:bare},'지목')).toThrow(/기준 열/)
})
test('잘못된 선택, 지원하지 않는 값, 부정확한 정수와 결과 한도를 거부한다',()=>{
  for(const ids of [[],[0,0],[9]])expect(()=>dissolveLayer({layer,ids},null)).toThrow(/선택/)
  for(const k of [new Uint8Array(1),NaN,Number.MAX_SAFE_INTEGER+1,'가\0나',{} as never])
    expect(()=>dissolveLayer({layer:make([{k}])},'k')).toThrow(/기준 열/)
  expect(()=>dissolveLayer({layer:{...layer,xyOnly:false}},null)).toThrow(/2차원/)
  const n=dissolveLayer({layer},'지목').layer.vertices
  expect(dissolveLayer({layer},'지목',{features:2,vertices:n}).layer.rows).toHaveLength(2)
  expect(()=>dissolveLayer({layer},'지목',{features:1})).toThrow(/한도/)
  expect(()=>dissolveLayer({layer},'지목',{vertices:n-1})).toThrow(/한도/)
})
