import maplibre,{type GeoJSONSource,type Map} from 'maplibre-gl'
import {collection,feature,type XY} from '../../core/geo'

const source='place-distance'
const valid=([x,y]:XY)=>Math.abs(x)<=180&&Math.abs(y)<=85.051129
const different=(a:XY,b:XY)=>a[0]!==b[0]||a[1]!==b[1]

export function distanceOverlay(map:Map){
  let selected:{a:XY,b:XY,line?:XY[]}|undefined
  let extent:maplibre.LngLatBounds|undefined
  // 타일을 받는 중에도 스타일이 준비됐으면 그릴 수 있다. 로딩 중에는 마지막 요청만 남긴다.
  let ready=!!map.getStyle()
  if(!ready)map.once('style.load',()=>{ready=true;draw()})

  function draw(){
    if(!ready)return
    const layer=map.getSource<GeoJSONSource>(source)
    if(!selected){extent=undefined;layer?.setData(collection([]));return}
    const {a,b,line}=selected
    const bounds=new maplibre.LngLatBounds().extend(a).extend(b)
    const rows=[feature({type:'LineString',coordinates:[a,b]},{role:'line'})]
    // 도로망에 연결되지 않은 출발·도착 구간을 도로로 그리지 않는다.
    if(line&&line.length>1&&line.every(valid)&&line.some(p=>different(p,line[0]))){
      for(const p of line)bounds.extend(p)
      rows.push(feature({type:'LineString',coordinates:line},{role:'route'}))
    }
    const data=collection(rows)
    if(layer)layer.setData(data)
    else{
      map.addSource(source,{type:'geojson',data})
      map.addLayer({id:'place-route',source,type:'line',filter:['==','role','route'],paint:{
        'line-color':'#007548','line-width':5
      }})
      map.addLayer({id:'place-line',source,type:'line',filter:['==','role','line'],paint:{
        'line-color':'#0b50d0','line-width':2.5,'line-dasharray':[3,2]
      }})
    }
    extent=bounds
    refit()
  }
  function refit(){
    if(extent)map.fitBounds(extent,{padding:32,maxZoom:16,duration:0})
  }
  function show(a:XY,b:XY,line?:XY[]){
    selected=valid(a)&&valid(b)&&different(a,b)?{a,b,line}:undefined
    draw()
  }
  function clear(){selected=undefined;draw()}
  return {show,clear,refit}
}
