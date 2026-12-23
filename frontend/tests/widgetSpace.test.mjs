import test from "node:test";
import assert from "node:assert/strict";
import {newWidgetTile} from "../src/features/widgets/widgetSpace.js";

test("first bookmark service card uses the full lane without a footer or rail shortcut",()=>{
  assert.deepEqual(newWidgetTile([]),{i:"new-widget",x:0,y:0,w:12,h:3,footer:false,side:false});
});
test("placement uses the first gap, leaving locked and overlapping cards intact",()=>{
  const tiles=Object.freeze([
    {x:0,y:0,w:6,h:4,locked:true},{x:0,y:0,w:6,h:3,layer:2},
    {x:6,y:0,w:6,h:3},{x:0,y:6,w:12,h:3},
  ].map(Object.freeze));
  assert.deepEqual(newWidgetTile(tiles),{i:"new-widget",x:6,y:3,w:6,h:3,footer:false,side:false});
  assert.equal(newWidgetTile([{x:0,y:0,w:12,h:7}]).y,7);
});
