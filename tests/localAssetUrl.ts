// 개발 서버의 Vue 외부 스타일은 식별자를 빼면 전역 CSS로 변한다.
// 정적 리소스는 테스트 서버로만 보내고, API 매개변수와 주소·좌표는 복사하지 않는다.
export function localAssetUrl(url:URL,base:string){
  const target=new URL(base)
  target.pathname=url.pathname
  target.search=''
  if(/^\/src\/design\/components\/[\w/-]+\.css$/.test(url.pathname)&&
      /^\?vue&type=style&index=\d+&src=([a-f0-9]+)&scoped=\1&lang\.css$/.test(url.search)){
    target.search=url.search
  }
  return target.href
}
