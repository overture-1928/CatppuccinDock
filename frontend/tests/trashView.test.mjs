import test from "node:test";
import assert from "node:assert/strict";
import {trashView, soon} from "../src/features/settings/components/trashView.js";

const now=1700000000;
const items=Array.from({length:27},(_,i)=>({
  id:i+1,label:i===0?"업무 도서관":"자료 "+(i+1),
  kind:["bookmark","order","category","tab"][i%4],expires_at:now+(27-i)*86400,
}));
const initial={items,index:0,selected:[],query:"",kind:"",sort:"",reviewing:false,expiring:false};
const view=state=>trashView({...initial,...state},now);

test("trash pagination caps stale indices, previews the ordered page and never reorders the source",()=>{
  const v=view({index:5,sort:"expiry"});
  assert.equal(v.page,2);
  assert.equal(v.total,3);
  assert.deepEqual(v.visible.map(r=>r.id),[3,2,1]);
  assert.deepEqual(v.preview(2),{start:24,count:27,labels:["자료 3","자료 2","업무 도서관"]});
  assert.equal(items[0].id,1);
  assert.equal(view({query:"unmatched",index:1}).page,0);
  assert.equal(view({sort:"name",query:"자료"}).visible[1].label,"자료 3");
});

test("restore review always shows every selected parent before its children, even across filters",()=>{
  const state={selected:[1,2,3,4,5,98],query:"ㅇㅁ ㄷㅅㄱ",sort:"name"};
  const v=view(state);
  assert.equal(v.outside,3);
  assert.equal(v.all,true);
  assert.deepEqual([...v.eligible],[1]);
  assert.deepEqual(view({...state,reviewing:true}).visible.map(r=>r.id),[4,3,1,5]);
  assert.equal(view({reviewing:true,selected:[2,98]}).review,false);
});

test("seven-day cutoff includes the boundary, with kind and query applied together",()=>{
  assert.equal(soon(items[20],now),true);
  assert.equal(soon(items[19],now),false);
  assert.equal(view({expiring:true}).results.length,7);
  const v=view({expiring:true,kind:"bookmark",query:"자료 2"});
  assert.deepEqual(v.results.map(r=>r.id),[21,25]);
});
