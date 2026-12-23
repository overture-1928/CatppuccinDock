import test from "node:test";
import assert from "node:assert/strict";
import { captureDraft, decodeDrafts, insertDraft, restoreDraft } from "../src/features/apps/records/draftStore.js";
import { mentionsWiki, renameWiki } from "../src/features/workspace/research/reading.js";

const editor = {
  fields: [["title", "제목"], ["section", "분류"], ["body", "본문"]],
  editorId:"a", label:"문서 추가", pinned:true,
};
const row = { id:"w", title:"원래", section:"개인", body:"본문", versions:["이전 버전"] };
const draft = captureDraft("wiki", editor, {
  row, values:{...row,body:"수정", "old-title":"alias"},
  doc:{records:[row,{title:"다른 문서"}]},
});
test("tab drafts keep editable fields only and reject damaged, foreign or unpinned data", () => {
  const raw = JSON.stringify({owner:"someone",items:[draft,{...draft,pinned:false},null,{...draft,values:[]}]});
  assert.doesNotMatch(raw,/이전 버전|다른 문서/);
  assert.deepEqual(decodeDrafts(raw, "someone"), [draft]);
  assert.deepEqual(decodeDrafts(raw, "else"), []);
  assert.deepEqual(decodeDrafts("{", "someone"), []);
  assert.equal(restoreDraft(draft, {...editor,fields:[["title"]]}, {records:[row]}),null);
});
test("draft limits are independent for different apps and pinned copies", () => {
  const old = {...draft,editorId:"old",pinned:false};
  let items = [old, draft, {...old, editorId:"abc", app:"other"}];
  for (let n = 0; n < 3; n++) items = insertDraft(items, {...old,editorId:String(n)});
  assert.deepEqual(items.map(d=>d.editorId),["2","1","0","a","abc"]);
  items = insertDraft(items, {...draft, editorId:"b"});
  items = insertDraft(items, {...draft, editorId:"c"});
  assert.throws(() => insertDraft(items, {...draft, editorId:"d"}), /3개/);
  assert.equal(insertDraft(items, draft).length, items.length);
});
test("drafts use fresh hidden data, require deletion review and never reuse choices after another edit", () => {
  const updated = {...row, section:"회사", versions:["새 기록"]};
  const merged = restoreDraft(draft,editor,{records:[updated]}).snapshot;
  assert.equal(merged.row,updated);
  assert.equal(merged.values.section,"회사");
  assert.equal(merged.values.body,"수정");
  assert.equal(merged.values["old-title"],"alias");
  assert.equal(merged.review,null);
  assert.equal(restoreDraft(draft,editor,{records:[]}).snapshot.review.deleted,true);
  const reviewed = {...draft,check:{revision:"old",choices:{body:"mine"}}};
  const conflict = restoreDraft(reviewed,editor,{records:[{...row,body:"세 번째"}],revision:"new"}).snapshot;
  assert.equal(conflict.review.conflicts[0].theirs,"세 번째");
  assert.equal(conflict.review.choices,undefined);
});
test("wiki links with inner spaces use the same rules for backlinks, edits and history",()=>{
  const first = {...row,body:"[[ 원래 ]] / [[원래]] / [[원래 이름]]"};
  assert.equal(mentionsWiki(first.body,["원래"]),true);
  const [next]=renameWiki([first], first, {...first,title:"$&"},false);
  assert.equal(next.body,"[[$&]] / [[$&]] / [[원래 이름]]");
  assert.equal(next.versions[0],first.body);
});
