import test from "node:test";
import assert from "node:assert/strict";
import { orderPins, readPins, savedApps } from "../src/features/apps/directory.js";

const [a,b,c,d]=["wiki","kanban","data","music"].map(id=>({id}));
const catalog=[a,b,c,d];

test("app pins preserve order while dropping duplicates and unknown apps",()=>{
  assert.deepEqual(readPins(catalog,["missing","music","wiki","music","unknown"]),[d,a]);
});

test("reordering a filtered selection preserves the positions of other apps",()=>{
  assert.deepEqual(orderPins(catalog,["data","wiki"]),[c,b,a,d]);
  assert.equal(orderPins(catalog,["wiki","wiki"]),catalog);
  assert.equal(orderPins(catalog,["missing","wiki"]),catalog);
  assert.deepEqual(catalog,[a,b,c,d]);
});

test("apps with records sort by most recent update without including empty or retired apps",()=>{
  const index={wiki:{updated:10,count:3},kanban:{updated:20,count:2},music:{updated:30,count:0},retired:{updated:40,count:9}};
  assert.deepEqual(savedApps(catalog,index),[b,a]);
  assert.deepEqual(savedApps(catalog,{}),[]);
});
