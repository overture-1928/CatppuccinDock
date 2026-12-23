import { useState } from "react";
import { Servers, remote } from "../../dock/center/Bridge";
import { write } from "../../dock/center/useHub";
import { download, Choice } from "../../apps/collections/Records";

export function groups(h) {
  return h.page.tabs.flatMap((t) => t.categories.map((g) => [g.id, t.name + " / " + g.name]));
}
export function Review({ h, source, children }) {
  const [plan, set] = useState(null),
    [done, finish] = useState(false);
  const current = plan?.source === source && plan;
  async function review(digest = "") {
    if (
      (await h.perform(
        async () => {
          const data = await write("wave/manifest", { source, digest });
          set({ ...data, source });
        },
        digest ? "적용했습니다." : "변경 내용을 확인하세요.",
      )) &&
      digest
    )
      finish(true);
  }
  return done ? (
    <button onClick={() => location.reload()}>적용한 독 다시 열기</button>
  ) : (
    <>
      <button disabled={!source || h.busy} onClick={() => review()}>
        변경 검토
      </button>
      {current && (
        <div className="wa-list">
          {current.diff.map((m, i) => (
            <small key={i}>{m}</small>
          ))}
          {current.diff.length ? (
            <>
              {children}
              <button disabled={h.busy} onClick={() => review(current.digest)}>
                검토한 변경 적용 · {current.diff.length}건
              </button>
            </>
          ) : (
            <small>적용할 변경이 없습니다.</small>
          )}
        </div>
      )}
    </>
  );
}
export default function GitPlan({ h }) {
  const options = groups(h);
  const [file, choose] = useState("dock.yaml"),
    [sha, set] = useState(""),
    [category, pick] = useState(options[0]?.[0] || "");
  const [source, edit] = useState("");
  function load(text, rev = "") {
    edit(text);
    set(rev);
  }
  function example() {
    load(
      "bookmarks:\n  - category: " +
        category +
        "\n    name: 문서\n    url: https://example.org/\nwidgets: []\nservices: []",
    );
  }
  return (
    <div className="wa-stack">
      <small>
        저장소 루트의 YAML이나 로컬 파일을 선택하세요. 주소가 같은 북마크는 건너뛰고 위젯은 제목으로
        구분합니다. 서비스는 기존 연결의 이름과 활성 상태만 변경합니다. 인증 정보는 제외하세요.
      </small>
      <Servers kinds={["github"]}>
        {(s) => (
          <div className="wf-row">
            <input aria-label="저장소 파일" value={file} onChange={(e) => choose(e.target.value)} />
            <button
              onClick={() =>
                h.perform(async () => {
                  const r = await remote(s.id, "inspect", { item: file });
                  load(r.source, r.sha);
                }, "불러왔습니다.")
              }
            >
              GitHub 기본 브랜치에서 읽기
            </button>
          </div>
        )}
      </Servers>
      {sha && <small>파일 SHA · {sha}</small>}
      <input
        aria-label="YAML 파일"
        type="file"
        accept=".yaml,.yml"
        onChange={(e) => {
          const f = e.target.files[0];
          if (f)
            h.perform(async () => {
              if (f.size > 128000) throw Error("128KB 이하 파일을 선택하세요.");
              load(await f.text());
            }, "");
        }}
      />
      <Choice name="예시 카테고리" empty="" value={category} onChange={pick} list={options} />
      <div className="wf-row">
        <button onClick={example}>예시 작성</button>
        <button
          onClick={() =>
            load(
              JSON.stringify(
                { services: h.services.map(({ id, name }) => ({ id, name, enabled: true })) },
                null,
                2,
              ),
            )
          }
        >
          활성 연결 구성
        </button>
        <button disabled={!source} onClick={() => download("dock.yaml", source)}>
          YAML 저장
        </button>
      </div>
      <textarea
        aria-label="독 YAML"
        rows={10}
        value={source}
        maxLength={128000}
        onChange={(e) => load(e.target.value)}
      />
      <Review h={h} source={source} />
    </div>
  );
}
