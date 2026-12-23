export default function Refresh({value=0,onChange,mixed=false}){
  return <select value={value} onChange={e=>onChange(e.target.value===""?"":+e.target.value)}>
    {mixed&&<option value="">유지</option>}
    {[0,15,30,60,300,900,3600].map(s=><option key={s} value={s}>{s?s>=60?s/60+"분":s+"초":"기본"}</option>)}
  </select>
}
