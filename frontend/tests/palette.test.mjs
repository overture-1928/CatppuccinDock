import test from "node:test";
import assert from "node:assert/strict";
import { hexColor, inkFor, paletteFor, readability, resolvedColors, styleColors } from "../src/shared/core/palette.js";

test("palettes retain legacy values until a mode explicitly opts out",()=>{
  const settings={colors:{accent:"#123456"},theme_colors:{latte:{}}};
  assert.deepEqual(paletteFor(settings,"latte"),{});
  assert.deepEqual(paletteFor(settings,"mocha"),settings.colors);
  assert.deepEqual(paletteFor({},"latte"),{});
});

test("hex entry supports short and pasted values without accepting CSS or alpha",()=>{
  assert.equal(hexColor(" F0a "), "#ff00aa");
  assert.equal(hexColor("#AaBbcC"), "#aabbcc");
  for(const v of ["","AB","rough","#abcd","ab cd eg","#ffffffff","##f00","rgb(0 0 0)"])
    assert.equal(hexColor(v),null);
});

test("minified and source CSS provide identical native swatches, including translucent borders",()=>{
  const defaults={surface:"#fff",border:"#4c4f6921",base:"#eff1f5",mauve:"#8839ef",text:"#4c4f69"};
  const palette=resolvedColors(defaults,{});
  assert.deepEqual(palette,resolvedColors({...defaults,border:"rgba(76, 79, 105, 0.13)"},{}));
  assert.equal(palette.accent,defaults.mauve);
  assert.equal(palette.surface,"#ffffff");
  assert.equal(palette.border,"#e8e8ec");
  assert.ok(readability(palette).every(row=>row.score>=4.5));
  assert.equal(resolvedColors(defaults,{mauve:"#211234"}).accent,"#211234");
  assert.equal(resolvedColors(defaults,{border:"#987654"}).border,"#987654");
});

test("contrast fixes apply to the weaker of both surfaces and keep user overrides separate",()=>{
  const palette={text:"#292938",accent:"#262636",base:"#11111b",surface:"#1e1e2e"};
  const scores=readability(palette);
  assert.ok(scores.every(row=>row.score<4.5 && row.suggestion));
  const corrected={...palette,...Object.fromEntries(scores.map(r=>[r.key,r.suggestion]))};
  assert.ok(readability(corrected).every(row=>row.score>=4.5));
  assert.deepEqual(styleColors({}),{});
  assert.equal(styleColors({mauve:"#ffee99"})["on-accent"],"#000000");
  assert.equal(inkFor("#321021"),"#ffffff");
  assert.equal(palette.text,"#292938");
});
