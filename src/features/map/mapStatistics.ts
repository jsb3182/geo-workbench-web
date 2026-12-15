import type {Map,GeoJSONSource} from 'maplibre-gl'
import type {Feature} from 'geojson'
import {collection} from '../../core/geo'

export function drawStatistics(map:Map,rows:Feature[]){
  const data=collection(rows),source=map.getSource('statistics') as GeoJSONSource|undefined
  if(source){source.setData(data);return}
  if(!rows.length||!map.getLayer('fill'))return
  map.addSource('statistics',{type:'geojson',data})
  map.addLayer({id:'stat-grid',source:'statistics',type:'fill',filter:['==','role','cell'],paint:{
    'fill-color':['get','color'],'fill-opacity':['get','alpha'],'fill-outline-color':'#ffffff'
  }},'fill')
  map.addLayer({id:'stat-polygon',source:'statistics',type:'fill',filter:['==','role','shape'],paint:{
    'fill-color':['get','color'],'fill-opacity':['get','alpha']
  }},'fill')
  map.addLayer({id:'stat-edge',source:'statistics',type:'line',filter:['==','role','shape'],paint:{
    'line-color':['get','color'],'line-width':1.6
  }},'lines')
  map.addLayer({id:'stat-ring',source:'statistics',type:'line',filter:['==','role','radius'],paint:{
    'line-color':'#1257c7','line-width':2.5,'line-dasharray':[3,2]
  }})
  map.addLayer({id:'stat-points',source:'statistics',type:'circle',filter:['==','role','pin'],paint:{
    'circle-radius':['case',['get','focus'],9,5.5],'circle-color':['get','color'],
    'circle-stroke-color':'#ffffff','circle-stroke-width':['case',['get','focus'],3,1.6]
  }})
}
