import {validDistance} from '../snap/snap'

export type Band={from:number,to:number,count:number,overlap:number,area:number}
export type ParcelHits={row:number,area:number,hits:number[]}
export type BandStats={bands:Band[],rows:ParcelHits[],checked:number,sources:number,overlap:number,multiple:number}
export const bandColors=['#00645b','#1761af','#ab4909','#992567','#52598f']
export const bandLabel=({from,to}:Band)=>from+'~'+to+' m'

export function validDistances(distances:number[]){
  return distances.length>=2&&distances.length<=bandColors.length&&
    distances.every((d,i)=>validDistance(d)&&(!i||d>distances[i-1]))
}
export function parseDistances(value:string){
  const parts=value.split(',').map(v=>v.trim())
  if(!parts.every(s=>/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)))return
  const distances=parts.map(Number)
  if(validDistances(distances))return distances
}
