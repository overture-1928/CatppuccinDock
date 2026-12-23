import test from "node:test";
import assert from "node:assert/strict";
import {calendarChoices} from "../src/features/calendar/launchCalendar.js";

const monthly={id:"rent",title:"정산 회의",day:"2020-01-31",repeat:"매월",time:"12:30",place:"본관",
  exceptions:{"2024-02-29":null,"2024-03-31":{title:"결산 점검",time:"09:10",place:"별관"}}};
test("launch calendar resolves leap days, skips cancellations, searches changed instances",()=>{
  const find=q=>calendarChoices([monthly],"2024-02-01",q);
  assert.equal(find("ㅈㅅ ㅎㅇ")[0].date,"2024-04-30");
  assert.deepEqual(find("ㄱㅅ 별관"),[{id:"rent",title:"결산 점검",time:"09:10",place:"별관",date:"2024-03-31",changed:true,past:false}]);
  assert.deepEqual(find("2024-02-29"),[]);
  assert.deepEqual(find("2024-02-31"),[]);
  assert.deepEqual(find("2024-03-31 본관"),[]);
  assert.equal(find("2023-02-28")[0].past,true);
  assert.equal(find("2025-02-28 회의")[0].date,"2025-02-28");
});
test("launch calendar chooses one weekly instance per series and sorts upcoming before history",()=>{
  const series={...monthly,repeat:"매주",day:"2016-04-04",exceptions:{"2024-04-01":null}};
  const records=[{...monthly,id:"past",repeat:"한 번"},series,{...monthly,id:"now",day:"2024-03-31",repeat:"한 번",exceptions:{}}];
  assert.deepEqual(calendarChoices(records,"2024-03-31","").map(x=>x.date),["2024-03-31","2024-04-08","2020-01-31"]);
  assert.equal(calendarChoices(records,"2024-04-08","")[0].id,series.id);
});
