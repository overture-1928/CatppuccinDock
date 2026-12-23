import {useState} from "react";
import {ownedKeys} from "../editor/recovery";
import {ask} from "../../../shared/core/confirm";
import {useCenter} from "../center/useHub";

export default function DeviceData(){
  const {owner}=useCenter();
  const [rows,set]=useState([]),[error,fail]=useState("");
  function refresh(){
    try{set(ownedKeys(owner,localStorage))}catch{fail("브라우저 저장소에 접근할 수 없습니다.")}
  }
  async function clear(r){
    if(!await ask("이 기기에서 "+r.name+" 데이터를 삭제할까요?"))return;
    try{localStorage.removeItem(r.key);refresh()}catch{fail("삭제할 수 없습니다.")}
  }
  return <details className="dx-group" onToggle={e=>{if(e.currentTarget.open)refresh()}}>
    <summary>이 계정의 브라우저 저장 공간</summary>
    <small>관리 가능한 데이터 약 {(rows.reduce((n,r)=>n+r.size,0)/1024).toFixed(1)} KB · 열려 있는 기능은 새로고침 후 반영됩니다.</small>
    {rows.map(r=><div key={r.key} className="ds-line"><span>{r.name} {r.key.split(owner+":")[1]}</span><small>{(r.size/1024).toFixed(1)} KB</small>
      <button onClick={()=>clear(r)}>삭제</button></div>)}
    {error&&<small role="alert">{error}</small>}
  </details>
}
