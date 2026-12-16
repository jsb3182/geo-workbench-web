export type Section={id:number,name:string,start:string,end:string}

export async function forecastSections():Promise<Section[]>{
  const file=await fetch('/its-sections.json',{credentials:'omit',cache:'no-cache',mode:'same-origin',
    referrerPolicy:'origin',redirect:'error',signal:AbortSignal.timeout(5000)})
  if(!file.ok)throw Error()
  const rows:Section[]=await file.json()
  const sections=rows.filter(s=>Number.isInteger(s.id)&&s.id>0&&s.start&&s.end&&s.name)
  if(!sections.length)throw Error()
  return sections
}
