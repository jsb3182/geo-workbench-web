import type {Feature} from 'geojson'
import type {Map as GLMap,GeoJSONSource,ExpressionSpecification} from 'maplibre-gl'
import {collection} from '../../core/geo'
import type {Layer,OverlayMode} from './snap'
import type {SavedGroups} from '../review/savedGroups'
import type {GroupSession} from '../review/useGroupReview'

type GroupOutline={ids:number[],color:string}
export type Sheet={index:number,color:string,palette?:string[],saved?:{stats:SavedGroups,hidden:number[],book?:File,review?:GroupSession},shown:boolean,transparency:number,rows:Feature[],pickable?:boolean,selected?:number[],outlines?:GroupOutline[]}
export type AnalysisSheet=Sheet&{mode:OverlayMode,title:string,area:number,layer:Layer,parcelFocus?:{index:number,ids:number[],outlines?:GroupOutline[]}}
const palette=['#145bcc','#b2500d','#047567','#a32356','#287b26','#78532c','#24637a','#96352e']
export function makeSheet(index:number,rows:Feature[],existing:Sheet[]):Sheet{
  const color=palette.find(c=>!existing.some(v=>v.color===c))!
  return {index,rows,color,shown:true,transparency:20}
}

// 필터링 후에도 피처의 원래 번호를 유지해 속성표와 지도 선택을 연결한다.
export function visibleRows(sheet:Sheet){
  const {saved,rows}=sheet
  if(!saved?.hidden.length)return rows
  const hidden=new Set(saved.hidden)
  return rows.filter((_,i)=>!hidden.has(saved.stats.records[i].no))
}

// 순서는 렌더링에만 적용한다. 소스 이름과 피처 번호는 파일의 속성을 사용하지 않는다.
export function layerPainter(map:GLMap){
  const prior=new Map<number,Feature[]>()
  return (stack:Sheet[])=>{
    if(!map.getLayer('fill'))return
    if(!stack.length&&!prior.size)return
    if(map.getLayer('sheet-selection'))map.removeLayer('sheet-selection')
    const hidden=stack.filter(s=>!s.shown||s.transparency===100).map(s=>s.index)
    const filter=['!in','sheet',...hidden] as const
    map.setFilter('lines',hidden.length?[...filter]:null)
    map.setFilter('fill',hidden.length?['all',['==','$type','Polygon'],[...filter]]:['==','$type','Polygon'])
    // 입력과 분석 결과 모두 이전에 그린 번호를 기준으로 정리한다.
    for(const i of prior.keys()){
      if(stack.some(s=>s.index===i&&s.rows.length))continue
      const id='sheet-'+i
      prior.delete(i)
      if(!map.getSource(id))continue
      map.removeLayer(id+'-line')
      map.removeLayer(id)
      map.removeSource(id)
    }
    for(const {index,rows,color,palette,saved,shown,transparency} of [...stack].reverse()){
      if(!rows.length)continue
      const id='sheet-'+index,line=id+'-line'
      const source=map.getSource(id) as GeoJSONSource|undefined
      if(!source){
        map.addSource(id,{type:'geojson',data:collection(rows),tolerance:0,maxzoom:21})
        map.addLayer({id,type:'fill',source:id},'fill')
        map.addLayer({id:line,type:'line',source:id,paint:{'line-width':2}},'fill')
      }else if(prior.get(index)!==rows)source.setData(collection(rows))
      prior.set(index,rows)
      for(const layer of [id,line]){
        map.setLayoutProperty(layer,'visibility',shown?'visible':'none')
        map.moveLayer(layer,'fill')
      }
      const opacity=1-transparency/100
      const paint:string|ExpressionSpecification=palette?['to-color',['at',['to-number',['id']],['literal',palette]]]:color
      map.setPaintProperty(id,'fill-color',paint)
      map.setPaintProperty(id,'fill-opacity',opacity*.4)
      map.setPaintProperty(line,'line-color',paint)
      map.setPaintProperty(line,'line-width',saved?3:2)
      map.setPaintProperty(line,'line-opacity',opacity)
    }
    const active=stack.find(s=>s.rows.length&&s.shown&&s.transparency<100&&s.selected?.length)
    if(!active)return
    const colors=active.outlines?.flatMap(g=>[g.ids,g.color])
    const lineColor=colors?.length?['match',['id'],...colors,'#ffb114'] as ExpressionSpecification:'#ffb114'
    map.addLayer({id:'sheet-selection',source:'sheet-'+active.index,type:'line',
      filter:['in','$id',...active.selected!],paint:{'line-color':lineColor,'line-width':5}})
  }
}
