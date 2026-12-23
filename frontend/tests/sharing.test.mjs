import assert from "node:assert/strict";
import test from "node:test";
import {audience, selectionDiff, toggleResults, remainingSelection} from "../src/features/settings/components/sharing.js";

const users=[
  {id:9,username:"owner",role:"admin",active:true},
  {id:3,username:"dev",role:"member",active:true},
  {id:4,username:"inactive",role:"member",active:false},
  {id:5,username:"support",role:"member",active:true},
  {id:6,username:"reader",role:"member",active:true}
];
const groups=[
  {id:"project",name:"프로젝트",user_ids:[3,4,5]},
  {id:"team",name:"팀",user_ids:[3,9]}
];
const restricted={published:true, access_mode:"restricted", user_ids:[3,4], group_ids:["project","team"]};
const ids=rows=>rows.map(row=>row.id);

test("sharing preview counts each active recipient once and tracks all reasons",()=>{
  const visible=audience(restricted,users,groups);
  assert.deepEqual(ids(visible),[9,3,5]);
  assert.deepEqual(visible[1].via,["프로젝트","팀"]);
  assert.equal(visible[1].direct,true);
  assert.equal(visible[2].direct,false);
  assert.equal(visible[0].admin,true);
});
test("unpublished, unrestricted and empty-grant links match the different audience rules",()=>{
  assert.deepEqual(audience({...restricted,published:false},users,groups),[]);
  assert.deepEqual(ids(audience({published:true},users,groups)),[9,3,5,6]);
  const empty={published:true,access_mode:"restricted",group_ids:["missing"],user_ids:[]};
  assert.deepEqual(ids(audience(empty,users,groups)),[9]);
  const next=audience({...restricted,user_ids:[6],group_ids:["team"]},users,groups);
  assert.deepEqual(selectionDiff([9,3,5],ids(next)),{added:[6],removed:[5]});
});
test("bulk picks keep selection order and hidden items while skipping existing bookmarks",()=>{
  const links=[{id:"one"},{id:"two",added:true},{id:"three"}];
  const initial=["outside","three"];
  const selected=toggleResults(initial,links);
  assert.deepEqual(selected,["outside","three","one"]);
  assert.deepEqual(toggleResults(selected,links),["outside"]);
  assert.deepEqual(initial,["outside","three"]);
  assert.deepEqual(remainingSelection(selected,[{id:"three",added:true},{id:"one"}]),["one"]);
});
