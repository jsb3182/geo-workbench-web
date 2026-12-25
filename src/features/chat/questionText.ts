// 위치와 통계 질의의 끝 부호만 정리한다. 가운데의 소수점·부정어·복합 조건은 보존한다.
export function compactQuestion(query:string){
  return query.replace(/\s/g,'').replace(/[?？!！。.…~]+$/,'')
}
