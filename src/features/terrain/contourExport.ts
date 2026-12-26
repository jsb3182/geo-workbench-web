import {featureCollection,multiLineString} from '@turf/helpers'
import LineMerger from 'jsts/org/locationtech/jts/operation/linemerge/LineMerger.js'
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js'
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js'
import type {XY} from '../../core/geo'
import type {Contour} from './contours'
import {frame,step} from './terrain'

export type ContourJob={lines:Contour[],center:XY,built:string,interval:number}

// JSTS에서 차수가 2인 접점만 잇는다. 결측 구간과 분기점에서 선을 임의로 연결하지 않는다.
export function exportContours({lines,center,built,interval}:ContourJob){
  const {point}=frame(center),reader=new GeoJSONReader(new GeometryFactory())
  const features=lines.map(({height,segments:s})=>{
    if(s.length>80000)throw Error('한 높이에 선이 너무 많습니다.')
    const pieces:XY[][]=[]
    for(let i=0;i<s.length;i+=4)pieces.push([[s[i],s[i+1]],[s[i+2],s[i+3]]])
    const merger=new LineMerger()
    merger.add(reader.read({type:'MultiLineString',coordinates:pieces}))
    const it=merger.getMergedLineStrings().iterator(),paths:XY[][]=[]
    while(it.hasNext()){
      const path=it.next().getCoordinates().map(({x,y}: {x:number,y:number})=>point(x,y))
      paths.push(path)
    }
    return multiLineString(paths,{elevation_m:height,interval_m:interval,grid_m:step,built,
      source:'Mapzen Terrain Tiles (Skadi) · USGS SRTM, GMTED2010, NOAA ETOPO1 · https://github.com/tilezen/joerd/blob/master/docs/attribution.md',
      attribution:'produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.'})
  })
  return featureCollection(features)
}
