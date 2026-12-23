import { SortableList } from "../../../shared/core/forms";
import { GripVertical } from "lucide-react";
import ThemeSelect from "../../../shared/ui/ThemeSelect";
import { metricLabels, sectionLabels, columnLabels } from "../proxmox.js";
export default function ProxmoxLayoutEditor(input) {
  const props = {
    bookmarks: [],
    ...input,
  };
  function reorder(_kind, _parent, ids) {
    const byId = new Map(props.value.sections.map((section) => [section.id, section]));
    props.value.sections = ids.map((id) => byId.get(id));
  }
  function move(id, offset) {
    const ids = props.value.sections.map((section) => section.id),
      index = ids.indexOf(id),
      next = index + offset;
    if (next < 0 || next >= ids.length) return;
    [ids[index], ids[next]] = [ids[next], ids[index]];
    reorder("", "", ids);
  }
  return (
    <>
      <fieldset disabled={props.disabled} className="pve-fieldset">
        <legend>북마크 오른쪽 요약 정보</legend>
        <div className="pve-checks">
          {Object.entries(metricLabels).map(([key, label]) => (
            <label key={key}>
              <input
                checked={props.value.metrics.includes(key)}
                type="checkbox"
                disabled={!props.value.metrics.includes(key) && props.value.metrics.length >= 3}
                onChange={(event) => {
                  props.value.metrics = event.currentTarget.checked
                    ? [...props.value.metrics, key]
                    : props.value.metrics.filter((entry) => entry !== key);
                }}
              />
              {label}
            </label>
          ))}
        </div>
        <p className="settings-description">최대 3개를 표시합니다. 모두 해제하면 상세 보기 버튼만 표시합니다.</p>
      </fieldset>
      {props.showBindings ? (
        <fieldset disabled={props.disabled} className="pve-fieldset">
          <legend>연결할 내 북마크</legend>
          <div className="pve-bookmark-choices">
            {props.bookmarks.map((bookmark) => (
              <label key={bookmark.id}>
                <input
                  checked={props.value.bookmark_ids.includes(bookmark.id)}
                  type="checkbox"
                  onChange={(event) => {
                    props.value.bookmark_ids = event.currentTarget.checked
                      ? [...props.value.bookmark_ids, bookmark.id]
                      : props.value.bookmark_ids.filter((entry) => entry !== bookmark.id);
                  }}
                />
                {bookmark.name}
                <small>{bookmark.category}</small>
              </label>
            ))}
            {!props.bookmarks.length ? (
              <p className="settings-description">내 북마크에서 링크를 추가한 뒤 연결할 수 있습니다.</p>
            ) : null}
          </div>
        </fieldset>
      ) : null}
      <fieldset disabled={props.disabled} className="pve-fieldset">
        <legend>상세 패널 구성</legend>
        <p className="settings-description">
          손잡이를 드래그하거나 위아래 방향키로 이동합니다. 항목 표시와 너비도 바꿀 수 있습니다.
        </p>
        <SortableList
          order={{
            kind: "pve-sections",
            disabled: props.disabled,
          }}
          onReorder={reorder}
          className="pve-layout-list"
        >
          {props.value.sections.map((section) => (
            <div key={section.id} data-sort-id={section.id} className="pve-layout-row">
              <button
                type="button"
                aria-label={`${sectionLabels[section.id]} 순서 변경 · 위아래 방향키`}
                className="reorder-handle icon-button"
                onKeyDown={(event) => {
                  if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                  event.preventDefault();
                  event.stopPropagation();
                  move(section.id, event.key === "ArrowUp" ? -1 : 1);
                }}
              >
                <GripVertical size={16} />
              </button>
              <label>
                <input
                  checked={!!section.visible}
                  type="checkbox"
                  onChange={(event) => {
                    section.visible = event.currentTarget.checked;
                  }}
                />
                {sectionLabels[section.id]}
              </label>
              <ThemeSelect
                value={section.width}
                onValueChange={(next) => {
                  section.width = next;
                }}
                label={`${sectionLabels[section.id]} 너비`}
                disabled={props.disabled}
                options={[
                  {
                    value: "full",
                    label: "전체 너비",
                  },
                  {
                    value: "half",
                    label: "절반 너비",
                  },
                ]}
              />
            </div>
          ))}
        </SortableList>
      </fieldset>
      <fieldset disabled={props.disabled} className="pve-fieldset">
        <legend>VM·컨테이너 목록 열</legend>
        <div className="pve-checks">
          {Object.entries(columnLabels).map(([key, label]) => (
            <label key={key}>
              <input
                checked={props.value.columns.includes(key)}
                type="checkbox"
                onChange={(event) => {
                  props.value.columns = event.currentTarget.checked
                    ? [...props.value.columns, key]
                    : props.value.columns.filter((entry) => entry !== key);
                }}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
    </>
  );
}
