export const transient=e=>!e?.name?.includes("Abort")&&(e instanceof TypeError||[408,500,502,503,504].includes(e?.status));
export async function retrySave(write,sleep=ms=>new Promise(done=>setTimeout(done,ms))){
  for(let i=0;;i++){
    try{return await write()}
    catch(error){
      if(!transient(error)||i===2)throw error;
      await sleep(400*3**i);
    }
  }
}
const groups={
  "canvas":"배치 기록","archive":"녹화 보관함","recording":"최근 녹화","temporary":"임시 재생 복구",
  "listen-log":"곡별 감상 기록","monthly":"감상 시간","length":"재생 시간 캐시",
  "music:queue":"음악 대기열","music:liked":"좋아요한 곡","music:recent":"최근 재생","music:added":"음악 추가 시각",
  "continue":"이어 듣기","topic":"추천 검색어","rail-hidden":"오른쪽 표시 설정","view-draft":"위젯 설정 초안"
};
export function ownedKeys(owner,storage){
  const rows=[];
  if(!owner)return rows;
  for(const [id,name] of Object.entries(groups)){
    const prefix="dock:"+id+":"+owner;
    for(let i=0;i<storage.length;i++){
      const key=storage.key(i);
      if(key!==prefix&&!(["canvas","rail-hidden","view-draft"].includes(id)&&key.startsWith(prefix+":")))continue;
      rows.push({key,name,size:2*(storage.getItem(key)||"").length});
    }
  }
  return rows;
}
