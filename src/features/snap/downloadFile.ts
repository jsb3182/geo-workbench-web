export function downloadFile(bytes:Uint8Array,filename:string){
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([new Uint8Array(bytes)]))
  link.download=filename
  link.click()
  window.setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
