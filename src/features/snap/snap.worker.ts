import {readProject,mismatched,invalid} from './snapProject'
import {restoreGroups} from '../review/savedGroups'
import {reviewPackage} from './snapArchive'
import {comparisonWorkbook,parcelWorkbook} from '../analysis/bandSelection'
import {bandWorkbook} from '../analysis/bandWorkbook'
import {impactWorkbook} from '../analysis/impactWorkbook'
import {exportFile} from './snapReport'
import {readLayers} from './snapFiles'
import {inspect} from './snapEngine'
import {comparisonLayer,distanceBands,intersectLayers,partitionLayers,dissolveLayer,bufferLayer,impactedParcels,type Output} from '../analysis/layerIntersection'
import {webBudget,type Task,type Layer} from './snap'
import proj4 from 'proj4'

// 외부 파일의 좌표 변환은 시간 제한이 있는 작업자 안에서 수행한다.
function display(layer:Layer){
  try{
    const crs=layer.crs==='wkt'?layer.wkt:'EPSG:'+layer.crs
    if(!crs||!layer.crs)return []
    const converter=proj4(crs,'EPSG:4326')
    const point=(p:number[])=>{
      const [x,y]=converter.forward(p.slice(0,2))
      if(!Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x)>180||Math.abs(y)>90)throw Error()
      return [x,y]
    }
    return layer.faces.map((g,id)=>{
      const geometry=g.type==='Polygon'?{type:g.type,coordinates:g.coordinates.map(r=>r.map(point))}:
        {type:g.type,coordinates:g.coordinates.map(poly=>poly.map(r=>r.map(point)))}
      return {type:'Feature',id,geometry,properties:{}}
    })
  }catch{return []}
}


function mapped(output:Output){
  const map=display(output.layer)
  if(map.length!==output.layer.faces.length)throw Error('좌표계를 확인하세요. 결과를 지도에 표시할 수 없습니다.')
  return {...output,map}
}

let result:ReturnType<typeof inspect>|undefined
type ProjectTask={action:'project',file:File,layers:Layer[]}
self.onmessage=async({data:t}:MessageEvent<Task|ProjectTask>)=>{
  if(t.action==='project'){
    try{
      const project=await readProject(t.file,t.layers)
      const maps=project.sheets.map(s=>{
        const layer={...t.layers.find(l=>l.projectId===s.id)!,crs:s.crs}
        const rows=display(layer)
        if(rows.length!==s.count)throw Error()
        const stats=s.hidden===null?undefined:restoreGroups(layer)
        if(s.hidden?.some(no=>!stats?.groups.some(g=>g.no===no)))throw Error()
        return {rows,stats}
      })
      self.postMessage({project,maps})
    }catch(e){self.postMessage({error:e instanceof Error&&e.message===mismatched?mismatched:invalid})}
    return
  }
  try{
    if(t.action==='read'){
      const books=t.files.filter(f=>/\.xlsx$/i.test(f.name))
      const files=t.files.filter(f=>!/\.xlsx$/i.test(f.name))
      if(books.length&&(books.length!==1||files.length!==1||!/\.gpkg$/i.test(files[0].name)))
        throw Error('비교 엑셀은 그룹 GeoPackage 한 개와 함께 선택하세요.')
      const layers=await readLayers(files,t.remaining,t.available,t.used)
      const saved=layers.map(layer=>{
        if(!layer.groupPackage)return
        try{return restoreGroups(layer)}
        catch(e){layer.warning='그룹 통계 복원 중단 · '+(e instanceof Error?e.message:'저장 파일을 확인하세요.')}
      })
      if(books.length&&saved.filter(Boolean).length!==1){
        layers[0].warning=layers[0].warning||'대조할 그룹 레이어가 하나인 GeoPackage를 선택하세요.'
        books.length=0
      }
      self.postMessage({layers,maps:layers.map(display),saved,book:books[0]})
    }else if(t.action==='bands'){
      const {bands,stats}=distanceBands(t.a,t.b,t.edges)
      self.postMessage({bands:mapped(bands),stats})
    }else if(t.action==='impacts'){
      const {covered,partial,checked,overlap}=impactedParcels(t.target,t.region)
      self.postMessage({covered:mapped(covered),partial:mapped(partial),checked,overlap})
    }else if(t.action==='buffer'){
      const {buffer,ring,sourceArea}=bufferLayer(t.a,t.distance,t.merge)
      self.postMessage({buffer:mapped(buffer),ring:mapped(ring),sourceArea})
    }else if(t.action==='dissolve'){
      self.postMessage({dissolve:mapped(dissolveLayer(t.a,t.field))})
    }else if(t.action==='overlay'){
      if(t.split){
        const {inside,outside,checked,inputArea}=partitionLayers(t.a,t.b)
        self.postMessage({clip:mapped(inside),difference:mapped(outside),checked,inputArea})
      }else self.postMessage({intersection:mapped(intersectLayers(t.a,t.b))})
    }else if(t.action==='display'){
      self.postMessage({maps:[display(t.layer)],slot:t.index})
    }else if(t.action==='groupPackage'){
      const bytes=await reviewPackage([comparisonLayer(t)])
      self.postMessage({bytes,format:'gpkg',reportType:t.clip?'groupClip':'groupFull'},{transfer:bytes.buffer instanceof ArrayBuffer?[bytes.buffer]:[]})
    }else if(t.action==='comparisonExcel'){
      self.postMessage({bytes:comparisonWorkbook(t.pick),format:'xlsx',reportType:t.action})
    }else if(t.action==='parcelExport'){
      const bytes=t.format==='xlsx'?parcelWorkbook(t.pick):await reviewPackage([t.layer])
      self.postMessage({bytes,format:t.format,reportType:t.action})
    }else if(t.action==='impactExcel'||t.action==='bandExcel'){
      const bytes=t.action==='impactExcel'?impactWorkbook(t.rows,t.filter,t.merge):bandWorkbook(t.stats,t.grouping)
      self.postMessage({bytes,format:'xlsx',reportType:t.action})
    }else if(t.action==='export'){
      const bytes=t.format==='gpkg'?await reviewPackage(t.layers):
        exportFile(t.format,t.layers,t.log)
      self.postMessage({bytes,format:t.format,selection:t.selection,overlayMode:t.overlayMode})
    }else if(t.action==='inspect'){
      result=inspect(t.layers,t.scope,t.sync,(done,total)=>self.postMessage({done,total}),t.local?Infinity:webBudget.pairs,t.tolerance,t.anchor)
      self.postMessage({report:result.report})
    }else if(!result)throw Error('다시 검사하세요.')
    else if(t.action==='apply')self.postMessage({edits:result.edits(t.index)})
    else self.postMessage({preview:result.preview(t.index),index:t.index})
  }catch(e){
    self.postMessage({error:e instanceof Error&&/[가-힣]/.test(e.message)?e.message:'경계 계산에 실패했습니다. 파일과 좌표계를 확인하세요.'})
  }
}
