declare module 'shpjs' {
  export function parseShp(bytes:Uint8Array):(import('geojson').Geometry|null)[]
}
