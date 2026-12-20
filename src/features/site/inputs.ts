import type {Feature} from 'geojson'
import type {InjectionKey} from 'vue'

export type Inputs={
  layers:()=>{name:string,features:Feature[]}[]
  routes:()=>Feature[]
  model:()=>((text:string)=>Promise<string>)|undefined
  enable:()=>Promise<void>
  close:()=>void
  status:()=>string
  traffic:()=>string|undefined
}
export const siteInputs:InjectionKey<Inputs>=Symbol('부지 입력')
