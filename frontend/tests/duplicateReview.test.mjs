import test from "node:test";
import assert from "node:assert/strict";
import {chooseCopies, duplicateExtras, preferLocation, selectionLimit, updateSelection} from "../src/features/bookmarks/collections.js";

test("duplicate suggestions prefer frequent, then recent use and keep all protected rows", () => {
  const ranked = {bookmarks:[
    {id:"a",visits:4,last_visit:200},
    {id:"b",visits:5,last_visit:80},
    {id:"c",visits:5,last_visit:100},
  ]};
  assert.deepEqual(duplicateExtras([ranked]), ["b","a"]);
  const protectedRows = ["favorite","managed","saved","alias","tags","note","workspace","bound"]
    .map((name,i)=>({id:String(i),protected_by:[name]}));
  assert.deepEqual(duplicateExtras([{bookmarks:[...protectedRows,{id:"new",visits:52}]}]),["new"]);
  assert.deepEqual(ranked.bookmarks.map(row=>row.id),["a","b","c"]);
});

test("selecting a different keeper cannot remove protected links or affect a hidden group",()=>{
  const rows = [{id:"a"},{id:"b"},{id:"c",protected_by:["tags"]}];
  const group = {bookmarks:rows};
  const original = new Set(["a","b","unrelated"]);
  assert.deepEqual(chooseCopies(original,group,"a").ids,["unrelated","b"]);
  assert.deepEqual(chooseCopies(original,group,"skip").ids,["unrelated"]);
  assert.deepEqual(chooseCopies(original,group,"suggest").ids,["unrelated","a","b"]);
  assert.deepEqual([...original],["a","b","unrelated"]);
});

test("category preference leaves every selected location and untouched address alone",()=>{
  const groups = [
    {bookmarks:[{id:"a",category_id:"one"},{id:"b",category_id:"one"},{id:"c",category_id:"two"},{id:"d",favorite:true}]},
    {bookmarks:[{id:"e",category_id:"two"},{id:"f",category_id:"two"}]},
  ];
  assert.deepEqual(preferLocation(new Set(["a","e","hidden"]),groups,"one").ids,["e","hidden","c"]);
});

test("selection limit reports only new rows that did not fit",()=>{
  const rows=Array.from({length:selectionLimit-1},(_,i)=>String(i));
  const result=updateSelection(rows,["first","first","1","extra"],true);
  assert.equal(result.skipped,1);
  assert.deepEqual(result.ids,[...rows,"first"]);
  assert.deepEqual(updateSelection(result.ids,["first","extra"],false).ids,rows);
});
