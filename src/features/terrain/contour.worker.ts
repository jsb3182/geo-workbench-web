import {exportContours,type ContourJob} from './contourExport'

self.onmessage=({data}:MessageEvent<ContourJob>)=>{
  try{
    const bytes=new TextEncoder().encode(JSON.stringify(exportContours(data)))
    self.postMessage(bytes,{transfer:[bytes.buffer]})
  }catch{self.postMessage(null)}
}
