import {expect,test} from '@playwright/test'
import type {FeatureCollection} from 'geojson'
import type {Map,LineLayerSpecification,LngLatBounds} from 'maplibre-gl'
import type {XY} from '../src/core/geo'
import {distanceOverlay} from '../src/features/map/distanceOverlay'

// 실제 지도·타일 없이 초기화 순서, 그리기와 화면 범위만 기록한다.
function fixture(loaded=true){
  let data:FeatureCollection|undefined
  const layers:LineLayerSpecification[]=[]
  const fits:{bounds:number[][],options:object}[]=[]
  const waiting:(()=>void)[]=[]
  const map={
    getStyle:()=>loaded?{}:undefined,
    once(event:string,fn:()=>void){
      expect(event).toBe('style.load')
      waiting.push(fn)
    },
    getSource:()=>data&&{setData:(next:FeatureCollection)=>{data=next}},
    addSource(id:string,source:{data:FeatureCollection}){
      expect(loaded).toBe(true)
      expect(id).toBe('place-distance')
      expect(data).toBeUndefined()
      data=source.data
    },
    addLayer:(layer:LineLayerSpecification)=>layers.push(layer),
    fitBounds:(box:LngLatBounds,options:object)=>fits.push({bounds:box.toArray(),options})
  }
  const load=()=>{loaded=true;waiting.splice(0).forEach(fn=>fn())}
  const features=()=>data?.features??[]
  return {...distanceOverlay(map as unknown as Map),load,layers,features,fits}
}
const a:XY=[127,37],b:XY=[128,38]
const detour:XY[]=[[127.1,37.1],[126.5,38.5],[127.9,37.9]]

test('거리 미리보기는 두 지점과 우회 경로 전체를 담고 도로 접속 구간을 임의로 잇지 않는다',()=>{
  const {show,features,layers,fits}=fixture()
  show(a,b,detour)
  expect(fits).toEqual([{bounds:[[126.5,37],[128,38.5]],options:{padding:32,maxZoom:16,duration:0}}])
  expect(layers.map(l=>l.filter)).toEqual([['==','role','route'],['==','role','line']])
  expect(layers[0].paint?.['line-color']).toBe('#007548')
  expect(layers[0].paint?.['line-dasharray']).toBeUndefined()
  expect(layers[1].paint?.['line-color']).toBe('#0b50d0')
  expect(layers[1].paint?.['line-dasharray']).toHaveLength(2)
  expect(features()).toContainEqual({type:'Feature',properties:{role:'route'},geometry:{type:'LineString',coordinates:detour}})
  expect(features()).toContainEqual({type:'Feature',properties:{role:'line'},geometry:{type:'LineString',coordinates:[a,b]}})
})

test('유효한 도로가 없으면 직선만 남고 같은 지점이나 선택 해제 시 기존 경로가 사라진다',()=>{
  const {show,clear,features,layers,fits}=fixture()
  show(a,b,detour)
  for(const missing of [undefined,[],[a],[a,a],[a,[NaN,38] as XY,b]]){
    show(b,a,missing)
    expect(features()).toEqual([{type:'Feature',properties:{role:'line'},geometry:{type:'LineString',coordinates:[b,a]}}])
    expect(fits.at(-1)?.bounds).toEqual([a,b])
  }
  show(a,[...a],detour)
  expect(features()).toEqual([])
  show(a,b,detour)
  clear()
  expect(features()).toEqual([])
  expect(layers).toHaveLength(2)
})

test('지도가 준비되면 마지막으로 선택한 행만 표시하고 취소된 경로는 복구하지 않는다',()=>{
  const pending=fixture(false)
  pending.show(a,b,detour)
  pending.show(b,a)
  expect(pending.fits).toHaveLength(0)
  pending.load()
  expect(pending.fits).toHaveLength(1)
  expect(pending.features().map(f=>f.geometry)).toEqual([{type:'LineString',coordinates:[b,a]}])
  const canceled=fixture(false)
  canceled.show(a,b,detour)
  canceled.clear()
  canceled.load()
  expect(canceled.features()).toEqual([])
  expect(canceled.fits).toHaveLength(0)
})
