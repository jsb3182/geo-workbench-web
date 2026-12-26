import {test,expect} from '@playwright/test'
import proj4 from 'proj4'
import {xy,shape} from '../src/core/geo'
import type {Geometry} from 'geojson'

test('자주 쓰는 좌표계의 반복 변환은 개별 변환과 같고 원본·높이·다른 좌표계를 보존한다',()=>{
  const points=Array.from({length:1200},(_,i)=>[125.2+i%180/30,33.1+i%300/50,i-30])
  const original=structuredClone(points)
  const expected=points.map(p=>proj4('EPSG:4326','EPSG:5186',p))
  const result=points.map(p=>xy(p,4326,5186))
  expect(result).toEqual(expected)
  expect(result.map(p=>xy(p))).toEqual(expected.map(p=>proj4('EPSG:5186','EPSG:4326',p)))
  const geometry:Geometry={type:'GeometryCollection',geometries:[{type:'LineString',coordinates:points}]}
  expect(shape(geometry,4326,5186)).toEqual({type:'GeometryCollection',geometries:[{type:'LineString',coordinates:expected}]})
  expect(points).toEqual(original)
  expect(xy(points[0],4326,3857)).toEqual(proj4('EPSG:4326','EPSG:3857',points[0]))
  expect(()=>xy([NaN,37],4326,5186)).toThrow()
})
