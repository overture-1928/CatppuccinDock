import test from "node:test";
import assert from "node:assert/strict";
import { favoriteRows, reorderFavorites, stepFavorite } from "../src/features/bookmarks/favoriteShelf.js";

const data = ["a","b","c","d","e"].map((id,i)=>({id, favorite:id!=="d", tabId:i%2?"dev":"home"}));
const ids = rows => rows.map(row=>row.id);

test("favorite order is a separate view and cannot revive removed, duplicate or hidden links",()=>{
  const order=["b","x","d","e","b"];
  assert.deepEqual(ids(favoriteRows(data,order)),["b","e","a","c"]);
  assert.deepEqual(ids(favoriteRows(data,order,"home")),["e","a","c"]);
  assert.deepEqual(ids(favoriteRows(data,order,"dev")),["b"]);
  assert.deepEqual(ids(favoriteRows(data)),["a","b","c","e"]);
  assert.deepEqual(ids(data),["a","b","c","d","e"]);
});

test("reordering a partial view changes only those slots and ignores invalid drag data",()=>{
  const rows=favoriteRows(data);
  assert.deepEqual(reorderFavorites(rows,["e","a"]),["e","b","c","a"]);
  assert.deepEqual(reorderFavorites(rows,["c","a","e"]),["c","b","a","e"]);
  assert.equal(reorderFavorites(rows,["a","a"]),null);
  assert.equal(reorderFavorites(rows,["a","d"]),null);
});

test("move a favorite to an edge or adjacent position without mutating the draft",()=>{
  const order=["a","b","c","e"];
  assert.deepEqual(stepFavorite(order,2,"Home"),["c","a","b","e"]);
  assert.deepEqual(stepFavorite(order,1,"End"),["a","c","e","b"]);
  assert.deepEqual(stepFavorite(order,0,"ArrowDown"),["b","a","c","e"]);
  assert.deepEqual(stepFavorite(order,3,"ArrowUp"),["a","b","e","c"]);
  assert.equal(stepFavorite(order,0,"ArrowUp"),null);
  assert.equal(stepFavorite(order,3,"End"),null);
  assert.deepEqual(order,["a","b","c","e"]);
});
