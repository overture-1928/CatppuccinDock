import {test} from "node:test";
import assert from "node:assert/strict";
import {arrangeTiles,conflicts,editGrid,initialGrid,recoverGrid} from "../src/features/widgets/layout/gridEditor.js";

const tile=(i,x=0,y=0,opts={})=>({i,x,y,w:6,h:3,...opts});
test("collision repair preserves selection and uninvolved cards, respects locks and free layers",()=>{
  const rows=[tile("a"),tile("b"),tile("c",6),tile("locked",0,3,{locked:true}),tile("float",0,0,{layer:true})];
  assert.deepEqual([...conflicts(rows)].sort(),["a","b"]);
  const fixed=arrangeTiles(rows,false,"b");
  assert.deepEqual(fixed.slice(1),rows.slice(1));
  assert.equal(conflicts(fixed).size,0);
  assert.deepEqual(fixed[0],tile("a",6,3));
  const packed=arrangeTiles([tile("a",6,18),...rows.slice(3)],true);
  assert.deepEqual(packed[0],tile("a",6,0));
  assert.deepEqual(packed.slice(1),rows.slice(3));
});
test("history drops future on new changes, ignores no-op and clamps to integer grid",()=>{
  const start=initialGrid([tile("a")]);
  const move=x=>({type:"move",id:"a",patch:{x}});
  const next=editGrid(start,move(1.7));
  assert.equal(next.present[0].x,2);
  assert.equal(editGrid(next,move(2)),next);
  const back=editGrid(next,{type:"undo"});
  assert.deepEqual(editGrid(back,{type:"redo"}),next);
  assert.deepEqual(editGrid(back,move(1)).future,[]);
  let state=start;
  for(let i=0;i<50;i++)state=editGrid(state,move(i%2));
  assert.equal(state.past.length,30);
});
test("only restore compatible drafts with current widgets, valid coordinates and original locked tiles",()=>{
  const tiles=[tile("a"),tile("b",6,0,{locked:true})];
  const layout={revision:5,base_revision:2,tiles};
  const get=(edited,overrides={})=>recoverGrid(JSON.stringify({revision:5,base:2,tiles:edited,...overrides}),layout,new Set(["a","b"]));
  assert.deepEqual(get(tiles.slice(1)),tiles.slice(1));
  for(const rows of [tiles,[],[tile("a")],[tile("c"),tiles[1]],[tile("a",7),tiles[1]],[...tiles,tiles[1]]])assert.equal(get(rows),null);
  assert.equal(get(tiles.slice(1),{base:3}),null);
  assert.equal(get(tiles.slice(1),{revision:6}),null);
});
