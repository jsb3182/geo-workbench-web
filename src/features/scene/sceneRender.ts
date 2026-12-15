import type {Map as MapLibre,LightSpecification} from 'maplibre-gl'
import {band,depthColors,lightAt,type Flood} from './sceneTime'

export type FrameState={date:Date,minute:number,shadows:boolean}|{flood?:Flood,index:number}

// 하나의 격자 집합을 유지하고 수심 구간이 바뀐 셀만 갱신한다.
export function demoScene(map:MapLibre){
  let original:LightSpecification|undefined,water:Flood|undefined
  let colors:number[]=[]
  const id='depth-preview'
  function clear(){
    if(map.getLayer(id))map.removeLayer(id)
    if(map.getSource(id))map.removeSource(id)
    water=undefined
    colors=[]
  }
  return (frame?:FrameState)=>{
    if(!map.getLayer('buildings')){original=water=undefined;return}
    const next=frame&&'flood' in frame?frame.flood:undefined
    if(next!==water)clear()
    if(frame&&'date' in frame){
      original??=structuredClone(map.getLight())
      const sun=lightAt(frame.minute)
      map.setLight({anchor:'map',position:[1.5,sun.azimuth,sun.polar],intensity:sun.intensity,
        color:sun.day<.15?'#a3bfff':sun.day<.95?'#ffbd73':'#fff4de'})
      if(!map.getLayer('twilight'))map.addLayer({id:'twilight',type:'background',
        paint:{'background-color':'#071b3f','background-opacity':0}},'buildings')
      map.setPaintProperty('twilight','background-opacity',.78*(1-sun.day))
    }else if(original){
      map.setLight(original)
      if(map.getLayer('twilight'))map.removeLayer('twilight')
      original=undefined
    }
    if(!frame||!('index' in frame)||!next)return
    if(!water){
      water=next
      map.addSource(id,{type:'geojson',data:{type:'FeatureCollection',features:next.cells.map(({geometry},i)=>
        ({id:i,type:'Feature',geometry,properties:{}}))}})
      map.addLayer({id,type:'fill',source:id,paint:{'fill-opacity':.78,'fill-antialias':false,
        'fill-color':['coalesce',['feature-state','shade'],'rgba(0,0,0,0)']}},'buildings')
    }
    next.cells.forEach(({depths},i)=>{
      const n=band(depths[frame.index])
      if(n!==(colors[i]??-1))map.setFeatureState({source:id,id:i},{shade:depthColors[n]||'rgba(0,0,0,0)'})
      colors[i]=n
    })
  }
}

// 브이월드가 제공하는 Cesium 객체를 재사용한다. 별도 지도 서버와 3D 엔진을 호출하지 않는다.
export function globeScene(C:any,viewer:any,failed:()=>void){
  const {clock,scene}=viewer
  const initial={animate:clock.shouldAnimate,lighting:scene.globe.enableLighting,shadows:viewer.shadows}
  let water:Flood|undefined,source:any,prior:any
  let polygons:any[]=[],bands:number[]=[]
  const palette=depthColors.map(color=>C.Color.fromCssColorString(color).withAlpha(.72))
  function clear(){
    if(source)viewer.dataSources.remove(source,true)
    source=water=undefined
    polygons=[]
    bands=[]
  }
  return (frame?:FrameState)=>{
    if(frame&&'date' in frame){
      prior??=C.JulianDate.clone(clock.currentTime)
      clock.shouldAnimate=false
      clock.currentTime=C.JulianDate.fromDate(frame.date)
      scene.globe.enableLighting=true
      viewer.shadows=frame.shadows
    }else if(prior){
      clock.currentTime=prior
      clock.shouldAnimate=initial.animate
      scene.globe.enableLighting=initial.lighting
      viewer.shadows=initial.shadows
      prior=undefined
    }
    const next=frame&&'flood' in frame?frame.flood:undefined
    if(water!==next)clear()
    if(frame&&'index' in frame&&next){
      if(!source){
        water=next
        const group=new C.CustomDataSource('침수심')
        source=group
        polygons=next.cells.map(({geometry})=>group.entities.add({show:false,polygon:{
          hierarchy:C.Cartesian3.fromDegreesArray(geometry.coordinates[0].slice(0,-1).flat()),
          classificationType:C.ClassificationType.TERRAIN,material:palette[0]}}))
        Promise.resolve(viewer.dataSources.add(group)).then(()=>{
          if(viewer.isDestroyed())return
          if(group!==source)viewer.dataSources.remove(group,true)
          scene.requestRender()
        }).catch(()=>{if(group===source){clear();failed()}})
      }
      next.cells.forEach(({depths},i)=>{
        const n=band(depths[frame.index])
        if(bands[i]===n)return
        bands[i]=n
        const entity=polygons[i]
        entity.show=n>=0
        if(n>=0)entity.polygon.material=palette[n]
      })
    }
    scene.requestRender()
  }
}
