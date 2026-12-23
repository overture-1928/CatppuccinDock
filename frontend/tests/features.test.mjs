import test from 'node:test';
import assert from 'node:assert/strict';
import { dayAt, daysUntil, taskList, dueLabel, taskCalendar } from '../src/shared/lib/planner.js';
import { linksFromText, bookmarkFile, markdownLinks, duplicateExtras, csv } from '../src/features/bookmarks/collections.js';
import { monitorRows, monitorCsv, checkStats } from '../src/features/settings/monitorReport.js';
import { textMatcher } from "../src/shared/lib/textMatcher.js";

test('calendar dates are relative to the selected zone across midnight and DST', () => {
  const now = new Date('2026-03-08T16:12:00Z');
  assert.equal(dayAt(now,'Asia/Seoul'),'2026-03-09');
  assert.equal(dayAt(now,'America/New_York'),'2026-03-08');
  assert.equal(daysUntil('2026-03-09','2026-03-08'),1);
  assert.equal(dueLabel('2028-02-28','2028-03-01'),'2일 지남');
  assert.equal(dueLabel('2027-01-01','2026-12-31'),'내일');
});

test('task filters keep overdue items and put completed items last', () => {
  const tasks = [ {id:1,done:true,important:true}, {id:2,done:false,due:'2026-01-01'},
    {id:3,done:false,due:'2026-02-01',important:true}, {id:4,done:false} ];
  const list = filter=>taskList(tasks,'2026-01-31',filter).map(t=>t.id);
  assert.deepEqual(list('due'),[2]);
  assert.deepEqual(list('important'),[3]);
  assert.deepEqual(list('all'),[3,2,4,1]);
  assert.deepEqual(list('done'),[1]);
  assert.equal(tasks[0].id,1);
});

test('calendar export is a single all-day event with escaped UTF-8 lines', () => {
  const task = {id:'abc', due:'2028-02-29', name:'A, B; C\\D\r\nBEGIN:EVENT 한글'+ '🌍'.repeat(80),important:true};
  const data = taskCalendar([task, {...task,done:true},{...task,due:null}],new Date('2026-01-02T01:02:03Z'));
  assert.ok(data.split('\r\n').every(line=>Buffer.byteLength(line)<=75));
  assert.equal(data.match(/BEGIN:VEVENT/g).length,1);
  assert.ok(data.includes('DTSTAMP:20260102T010203Z\r\nDTSTART;VALUE=DATE:20280229'));
  assert.ok(data.replaceAll('\r\n ','').includes('SUMMARY:A\\, B\\; C\\\\D\\nBEGIN:EVENT 한글'+'🌍'.repeat(80)));
  assert.ok(data.endsWith('END:VCALENDAR\r\n'));
});

test('search combines initials, decomposed Hangul, partial words and case', () => {
  assert.ok(textMatcher('ㅅㅂㄱㄹ DEV')('dev  서버 관리'));
  assert.ok(textMatcher('서버'.normalize('NFD'))('서버'));
  assert.ok(!textMatcher('ㅅㅂㄱㄹ DEV')('서버 관리'));
  assert.ok(textMatcher('ㄲㅊ')('까치'));
});

test('pasted links validate every line and export escaped names grouped by folder', () => {
  const links = linksFromText('\nhttps://example.test/?a=1&b=2 [문서] <script>\r\nhttp://sample.test:8123\n');
  assert.equal(links[1].name,'sample.test');
  assert.equal(bookmarkFile(links).match(/<H3>/g).length,1);
  assert.match(bookmarkFile(links),/a=1&amp;b=2">\[문서\] &lt;script&gt;/);
  assert.ok(markdownLinks(links).startsWith('- [\\[문서\\] \\<script\\>](<https://example.test/?a=1&b=2>)'));
  for (const value of ['javascript:alert(1)','//foo','https://name:pass@test/']) {
    assert.throws(()=>linksFromText('https://ok.test/\n'+value), /2번째/);
  }
  assert.throws(()=>linksFromText('https://ok.test/\n'.repeat(501)), /500/);
});

test('duplicates keep favorites, managed links and the last copy in each group',()=>{
  const links = [{id:'a'}, {id:'b',favorite:true}, {id:'c',managed:true}, {id:'d'}, {id:'e'}];
  const groups = [{bookmarks:links.slice(0,3)}, {bookmarks:links.slice(3)}];
  assert.deepEqual(duplicateExtras(groups,links),['a','e']);
});

test('monitor success rate and nearest rank p95 correspond to observed samples',()=>{
  const history = Array.from({length:20},(_,i)=>({ms:i+1,state:i?'up':'down'}));
  assert.equal(checkStats([]),null);
  assert.deepEqual(checkStats(history),{success:95,mean:11,p95:19,failures:1});
  assert.equal(history.at(-1).ms,20);
});

test('monitor filters separate disabled checks and preserve the visible order in CSV', ()=>{
  const items = [
    {name:'서비스',state:'down',http_status:502,enabled:true,history:[{ms:110,state:'down'}]},
    {name:'@paused',state:'down',enabled:false}, {name:'aaa',state:'up',enabled:true,history:[{ms:140,state:'up'}]},
  ];
  const rows = monitorRows(items,{filter:'down',query:'ㅅㅂㅅ 502',sort:'state'});
  assert.deepEqual(rows,[items[0]]);
  assert.doesNotMatch(monitorCsv(rows),/paused/);
  assert.equal(monitorRows(items,{filter:'all',query:'',sort:'slow'})[0].name,'aaa');
  assert.equal(csv([[' =SUM(1,2)','"x"','\t@hello']]),'\uFEFF"\' =SUM(1,2)","""x""","\'\t@hello"');
});
