import test from 'node:test';
import assert from 'node:assert/strict';
import { findBookmarks, isUrl, parseQuery, suggestionProvider, webUrl } from '../src/features/search/search.js';
const tabs = [{ name:'Home', categories:[{ name:'Tools', links:[{id:'1',name:'Docker docs',url:'https://docs.docker.com'}, {id:'2',name:'My NAS',url:'http://192.168.1.8:5000'}] }] },{name:'Work',categories:[{name:'Servers',links:[{id:'3',name:'Docker',url:'https://work.example.test'},{id:'4',name:'서버 관리',url:'http://server.local'}]}]}];
const engines={g:['https://www.google.com/search?q=','Google'],d:['https://duckduckgo.com/?q=','DuckDuckGo']};
test('name match spans tabs and exact names rank first',()=>assert.deepEqual(findBookmarks(tabs,'DOCKER').map(item=>item.id),['3','1']));
test('URL, private IP, tab/category context and all query terms are searchable',()=>{
 assert.equal(findBookmarks(tabs,'192.168.1.8')[0].id,'2');
 assert.equal(findBookmarks(tabs,'work docker')[0].id,'3');
 assert.equal(findBookmarks(tabs,'서버')[0].id,'4');
 assert.equal(findBookmarks(tabs,'does not exist').length,0);
});
test('engine shortcuts preserve input and encode web search values',()=>{
 assert.deepEqual(parseQuery(' !g docker compose ',engines,'d'),{query:'docker compose',engine:'g',explicit:true});
 assert.deepEqual(parseQuery('!unknown value',engines,'d'),{query:'!unknown value',engine:'d',explicit:false});
 assert.equal(webUrl(engines,'g','가나다 & x'),'https://www.google.com/search?q=%EA%B0%80%EB%82%98%EB%8B%A4%20%26%20x');
});
test('direct address handling only recognizes supported URL shapes',()=>{
 for(const value of ['https://nas.local','192.168.1.8:5000','localhost:8090','example.com']) assert.equal(isUrl(value),true,value);
 for(const value of ['javascript:alert(1)','docker compose','일반 검색어']) assert.equal(isUrl(value),false,value);
});

test('suggestions follow default and explicit engine, with no fallback for unsupported engines', () => {
 const providers = { ...engines, y: ['https://yandex.com/search/?text=', 'Yandex'], p: ['https://www.perplexity.ai/search/?q=', 'Perplexity'] };
 for (const selected of ['g', 'd', 'y', 'p']) {
  const normal = parseQuery('한글 검색', providers, selected);
  assert.equal(suggestionProvider(normal.engine), selected === 'p' ? null : selected);
  const shortcut = parseQuery(`!${selected} 한글 검색`, providers, 'd');
  assert.equal(shortcut.query, '한글 검색');
  assert.equal(suggestionProvider(shortcut.engine), selected === 'p' ? null : selected);
 }
 assert.equal(suggestionProvider('unknown'), null);
});

import {defaults,scopesFor,filterLinks} from '../src/features/bookmarks/bookmarkFilters.js';
test('filters disambiguate tabs of the same name and narrow domains and tags',()=>{
 const tabs=['a','b'].map(id=>({id,name:'서버',categories:[{id:'g'+id,name:'모니터링',
 links:[{id:'l'+id,name:'서비스',url:'https://'+id+'.example.test/',tags:[id]}]}]}));
 const all=findBookmarks(tabs,"ㅅㅂ");
 const f={...defaults,tab:"b"};
 const options=scopesFor(tabs,f);
 assert.deepEqual(options.domains,['b.example.test']);
 assert.deepEqual(options.tags,['b']);
 assert.deepEqual(filterLinks(all,{...f,tag:'b',category:'gb',domain:'b.example.test'}).map(v=>v.id),['lb']);
 assert.equal(filterLinks(all,{...f,category:'ga'}).length,0);
});
test('filters separate available, failed and unknown bookmarks and keep personal ordering',()=>{
 const all=findBookmarks(tabs,'');
 const context={recent:['4','2'],monitors:[{state:'auth',links:['1']}],statuses:{2:{state:'down'}},bindings:{3:['id']}};
 const ids=scope=>filterLinks(all,{...defaults,scope},context).map(v=>v.id);
 assert.deepEqual(ids('recent'),['4','2']);
 assert.deepEqual(ids('up'),['1']);
 assert.deepEqual(ids('down'),['2']);
 assert.deepEqual(ids('unknown'),['3','4']);
 assert.deepEqual(ids('linked'),['3']);
 assert.deepEqual(ids('all'),['1','2','3','4']);
});

import {noteExcerpt} from "../src/features/search/search.js";

test("notes are opt-in, scoped to matching links and never copied to result objects",()=>{
 const notes={1:"영수증 정리",2:"사내 서버 관리 / 자료",3:"  ",missing:"관리"};
 assert.equal(findBookmarks(tabs,"영수증").length,0);
 assert.deepEqual(findBookmarks(tabs,"",notes).map(l=>l.id),["1","2"]);
 const found=findBookmarks(tabs,"ㅅㅂㄱㄹ 자료",notes);
 assert.deepEqual(found.map(l=>l.id),["2"]);
 assert.equal(JSON.stringify(found).includes("사내"),false);
 assert.equal(findBookmarks(tabs,"NAS",notes).length,0);
 assert.equal(findBookmarks(tabs,"",{}).length,0);
});

test("locate matching text in long notes and Korean initials without adding HTML",()=>{
 const note="앞 문장 ".repeat(90)+"서버 관리 및 １２３ <b>문서</b>"+"끝".repeat(120);
 const found=noteExcerpt(note,"ㅅㅂㄱㄹ");
 assert.equal(found.match,"서버 관리");
 assert.equal(found.before[0],"…");
 assert.equal(found.after.at(-1),"…");
 assert.equal(noteExcerpt(note,"123").match,"123");
 assert.equal(noteExcerpt("자료", "").after,"자료");
});

test("untagged excludes tagged links, including tags with spaces",()=>{
 const list=[{id:"1"},{id:"2",tags:[]},{id:"3",tags:["홈 서버"]}];
 assert.deepEqual(filterLinks(list,{...defaults,scope:"untagged"}).map(x=>x.id),["1","2"]);
});
