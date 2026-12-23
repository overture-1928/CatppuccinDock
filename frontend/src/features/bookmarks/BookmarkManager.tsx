import {ask} from "../../shared/core/confirm";
import {tr} from "../../shared/lib/locale.js";
import { useEffect, useRef, Fragment } from "react";
import { useFormState, afterRender, classes, Dialog, SortableList } from "../../shared/core/forms";
import ThemeSelect from "../../shared/ui/ThemeSelect";
import { Plus, Pencil, Trash2, GripVertical, Star } from "lucide-react";
import { api } from "../../shared/lib/api.js";
import BookmarkIcon from "../../shared/ui/BookmarkIcon";
import IconPicker from "./IconPicker";
import IconColorPicker from "./IconColorPicker";
import BackgroundPicker from "../backgrounds/BackgroundPicker";
import { bookmarkColor } from "./bookmarkColors.js";
import BookmarkBulkEditor from "./BookmarkBulkEditor";
import { portal, type StartPage, type Bookmark } from "../../shared/core/portal";
import { request } from "../../shared/core/api";

type ItemType = "tab" | "category" | "bookmark";
type Ordered = { id: string; name: string; position: number };
type Draft = {
  name: string;
  position: number | "";
  url: string;
  icon: string;
  icon_color: string;
  managed: boolean;
  tab_id: string;
  category_id: string;
  banner: string;
  background_id: string | null;
};
const empty: Draft = {
  name: "", position: 0, url: "https://", icon: "world", icon_color: "auto", managed: false,
  tab_id: "", category_id: "", banner: "none", background_id: null,
};

export default function BookmarkManager() {
  const dialog = useRef<HTMLDialogElement>(null);
  const ui = useFormState(() => ({
    portal: null as StartPage | null,
    selectedTab: "",
    selectedCategory: "",
    error: "",
    notice: "",
    undoId: "",
    busy: false,
    savingOrder: false,
    backgroundBusy: false,
    editor: {
      type: "bookmark" as ItemType,
      id: "",
      sequence: 0,
    },
    draft: { ...empty },
  }));
  const derived = {
    get tab() {
      return ui.portal?.tabs.find((item) => item.id === ui.selectedTab);
    },
    get categories() {
      return derived.tab?.categories || [];
    },
    get category() {
      return derived.categories.find((item) => item.id === ui.selectedCategory);
    },
    get allCategories() {
      return (
        ui.portal?.tabs.flatMap((item) =>
          item.categories.map((group) => ({
            ...group,
            label: `${item.name} / ${group.name}`,
          })),
        ) || []
      );
    },
    get draftColor() {
      const destination = derived.allCategories.find((item) => item.id === ui.draft.category_id);
      const existingIndex = destination?.links.findIndex((item) => item.id === ui.editor.id) ?? -1;
      const index =
        destination?.links.filter((item) => item.id !== ui.editor.id && item.position <= Number(ui.draft.position))
          .length ?? 0;
      return bookmarkColor(
        ui.draft,
        existingIndex >= 0 && Number(ui.draft.position) === destination?.links[existingIndex].position
          ? existingIndex
          : index,
      );
    },
  };
  async function toggleFavorite(link: Bookmark) {
    const previous = !!link.favorite;
    link.favorite = !previous;
    try {
      await api(`bookmark-tools/${link.id}/favorite`, {
        method: "PUT",
        body: JSON.stringify({
          favorite: link.favorite,
        }),
      });
    } catch (cause) {
      link.favorite = previous;
      ui.error = cause instanceof Error ? cause.message : "북마크 요청을 처리하지 못했어요.";
    }
  }
  const resource = {
    tab: "tabs",
    category: "categories",
    bookmark: "bookmarks",
  };
  const labels = {
    tab: "탭",
    category: "카테고리",
    bookmark: "북마크",
  };
  async function load() {
    ui.portal = await request("portal", portal);
    if (!ui.portal.tabs.some((item) => item.id === ui.selectedTab)) ui.selectedTab = ui.portal.tabs[0]?.id || "";
    if (!derived.categories.some((item) => item.id === ui.selectedCategory))
      ui.selectedCategory = derived.categories[0]?.id || "";
  }
  function orderItems(kind: string, parentId: string | null): Ordered[] | undefined {
    if (!ui.portal) return;
    if (kind === "tabs") return ui.portal.tabs;
    if (kind === "categories") return ui.portal.tabs.find((item) => item.id === parentId)?.categories;
    return ui.portal.tabs.flatMap((item) => item.categories).find((item) => item.id === parentId)?.links;
  }
  async function reorder(kind: string, parentId: string | null, ids: string[]) {
    if (ui.savingOrder || ui.busy) return;
    const items = orderItems(kind, parentId);
    if (!items || items.every((item, index) => item.id === ids[index])) return;
    const previous = [...items];
    const byId = new Map(items.map((item) => [item.id, item]));
    if (byId.size !== ids.length || new Set(ids).size !== ids.length || ids.some(id => !byId.has(id))) return;
    items.splice(0, items.length, ...ids.map((id) => byId.get(id)!));
    ui.savingOrder = true;
    ui.error = "";
    ui.notice = "순서를 저장하는 중이에요…";
    try {
      const result = await api("reorder", {
        method: "POST",
        body: JSON.stringify({
          kind,
          parent_id: parentId || null,
          ids,
        }),
      });
      ui.undoId = result.undo_id || "";
      items.forEach((item, index) => (item.position = index));
      ui.notice = "순서를 저장했어요. 메인 패널에도 반영됩니다.";
    } catch (cause) {
      items.splice(0, items.length, ...previous);
      ui.error = cause instanceof Error ? cause.message : "북마크 요청을 처리하지 못했어요.";
      ui.notice = "";
      try {
        await load();
      } catch {
        /* Keep the restored local order if reconnecting also fails. */
      }
    } finally {
      ui.savingOrder = false;
    }
  }
  function moveKey(event: React.KeyboardEvent<HTMLButtonElement>, kind: string, parentId: string | null, index: number) {
    const direction = ["ArrowUp", "ArrowLeft"].includes(event.key)
      ? -1
      : ["ArrowDown", "ArrowRight"].includes(event.key)
        ? 1
        : 0;
    if (!direction) return;
    event.preventDefault();
    const items = orderItems(kind, parentId);
    const target = index + direction;
    if (!items || target < 0 || target >= items.length || ui.savingOrder) return;
    const ids = items.map((item) => item.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    const handle = event.currentTarget;
    reorder(kind, parentId, ids).then(() => afterRender(() => handle.focus()));
  }
  function selectTab(id: string) {
    ui.selectedTab = id;
    ui.selectedCategory = derived.categories[0]?.id || "";
  }
  function edit(type: ItemType, item?: Ordered & Partial<Omit<Draft, "icon_color">> & { icon_color?: string | null }) {
    if (!ui.portal) return;
    if (ui.savingOrder || ui.busy || ui.backgroundBusy) return;
    ui.error = "";
    ui.editor.type = type;
    ui.editor.id = item?.id || "";
    ui.editor.sequence++;
    Object.assign(ui.draft, {
      name: item?.name || "",
      url: item?.url || "https://",
      tab_id: item?.tab_id || ui.selectedTab,
      category_id: item?.category_id || ui.selectedCategory || derived.allCategories[0]?.id || "",
      banner: "none",
      background_id: item?.background_id || null,
      icon: item?.icon || "world",
      icon_color: item?.icon_color || "auto",
      managed: item?.managed || false,
      position:
        item?.position ??
        (type === "tab"
          ? ui.portal.tabs.length
          : type === "category"
            ? derived.categories.length
            : derived.category?.links.length || 0),
    });
    dialog.current?.showModal();
  }
  async function undo() {
    if (!ui.undoId || ui.busy || ui.savingOrder) return;
    ui.busy = true;
    ui.error = "";
    try {
      await api(`trash/${ui.undoId}/restore`, {
        method: "POST",
      });
      ui.undoId = "";
      await load();
      ui.notice = "이전 상태로 되돌렸어요.";
    } catch (cause) {
      ui.error = cause instanceof Error ? cause.message : "북마크 요청을 처리하지 못했어요.";
    } finally {
      ui.busy = false;
    }
  }
  async function save() {
    if (ui.busy || ui.backgroundBusy) return;
    ui.busy = true;
    ui.error = "";
    const data: Partial<Draft> = {
      name: ui.draft.name,
      position: Number(ui.draft.position),
    };
    if (ui.editor.type === "tab")
      Object.assign(data, {
        banner: ui.draft.banner,
        background_id: ui.draft.background_id || null,
      });
    if (ui.editor.type === "category") data.tab_id = ui.draft.tab_id;
    if (ui.editor.type === "bookmark")
      Object.assign(data, {
        category_id: ui.draft.category_id,
        url: ui.draft.url,
        icon: ui.draft.icon,
        icon_color: ui.draft.icon_color,
      });
    try {
      await api(`${resource[ui.editor.type]}${ui.editor.id ? `/${ui.editor.id}` : ""}`, {
        method: ui.editor.id ? "PUT" : "POST",
        body: JSON.stringify(data),
      });
      await load();
      dialog.current?.close();
      ui.notice = "저장했어요. 메인 페이지에도 반영됩니다.";
    } catch (cause) {
      ui.error = cause instanceof Error ? cause.message : "북마크 요청을 처리하지 못했어요.";
    } finally {
      ui.busy = false;
    }
  }
  async function remove(type: ItemType, item?: Ordered) {
    if (!item) return;
    if (ui.savingOrder) return;
    if (
      !await ask(
        `‘${item.name}’ ${labels[type]}을 삭제할까요?${type !== "bookmark" ? " 포함된 북마크도 삭제됩니다." : ""}`,
      )
    )
      return;
    ui.error = "";
    try {
      const result = await api(`${resource[type]}/${item.id}`, {
        method: "DELETE",
      });
      ui.undoId = result.trash_id || "";
      await load();
      ui.notice = "휴지통으로 이동했어요.";
    } catch (cause) {
      ui.error = cause instanceof Error ? cause.message : "북마크 요청을 처리하지 못했어요.";
    }
  }
  useEffect(() => {
    void (async () => {
      try {
        await load();
      } catch (cause) {
        ui.error = cause instanceof Error ? cause.message : "북마크 요청을 처리하지 못했어요.";
      }
    })();
  }, []);
  return (
    <section className="settings-section">
      <p className="settings-description">
        손잡이를 드래그해 탭·카테고리·북마크 순서를 바꾸세요. 놓으면 자동 저장됩니다. 손잡이에서 방향키로도 이동할 수
        있어요.
      </p>
      {ui.error && !dialog.current?.open ? (
        <p role="alert" className="form-error">
          {ui.error}
        </p>
      ) : null}
      {ui.notice ? (
        <p role="status" className="form-notice">
          {ui.notice}{" "}
          {ui.undoId ? (
            <button disabled={ui.busy || ui.savingOrder} className="secondary-button" onClick={undo}>
              {tr("실행 취소")}
            </button>
          ) : null}
        </p>
      ) : null}
      {ui.portal ? (
        <Fragment>
          <BookmarkBulkEditor portal={ui.portal} onChanged={load} />
          <div className="management-toolbar">
            <SortableList
              order={{
                kind: "tabs",
                disabled: ui.savingOrder || ui.busy,
              }}
              onReorder={reorder}
              className="tab-pills sortable-pills"
            >
              {ui.portal.tabs.map((item, index) => (
                <div
                  key={item.id}
                  data-sort-id={item.id}
                  className={classes("sortable-pill", {
                    selected: item.id === ui.selectedTab,
                  })}
                >
                  <button
                    aria-label={`${item.name} 탭 순서 이동`}
                    title={tr("드래그 또는 방향키로 이동")}
                    disabled={ui.savingOrder || ui.busy}
                    className="reorder-handle"
                    onKeyDown={(event) => {
                      moveKey(event, "tabs", null, index);
                    }}
                  >
                    <GripVertical size={13} />
                  </button>
                  <button
                    onClick={() => {
                      selectTab(item.id);
                    }}
                  >
                    {item.name}
                  </button>
                </div>
              ))}
            </SortableList>
            <button
              className="secondary-button"
              onClick={() => {
                edit("tab");
              }}
            >
              <Plus size={15} />{tr("탭 추가")}
            </button>
          </div>
          {derived.tab ? (
            <div className="settings-card">
              <div className="card-heading">
                <div>
                  <h2>{derived.tab.name}</h2>
                  <p>탭과 카테고리를 구성하세요.</p>
                </div>
                <div className="inline-actions">
                  <button
                    aria-label="탭 수정"
                    title="탭 수정"
                    className="icon-button"
                    onClick={() => {
                      edit("tab", derived.tab);
                    }}
                  >
                    <Pencil size={16} />
                  </button>
                  <button
                    aria-label="탭 삭제"
                    title="탭 삭제"
                    className="icon-button danger"
                    onClick={() => {
                      remove("tab", derived.tab);
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
              <div className="management-toolbar">
                <SortableList
                  order={{
                    kind: "categories",
                    parentId: ui.selectedTab,
                    disabled: ui.savingOrder || ui.busy,
                  }}
                  onReorder={reorder}
                  className="tab-pills sortable-pills"
                >
                  {derived.categories.map((item, index) => (
                    <div
                      key={item.id}
                      data-sort-id={item.id}
                      className={classes("sortable-pill", {
                        selected: item.id === ui.selectedCategory,
                      })}
                    >
                      <button
                        aria-label={`${item.name} 카테고리 순서 이동`}
                        title={tr("드래그 또는 방향키로 이동")}
                        disabled={ui.savingOrder || ui.busy}
                        className="reorder-handle"
                        onKeyDown={(event) => {
                          moveKey(event, "categories", ui.selectedTab, index);
                        }}
                      >
                        <GripVertical size={13} />
                      </button>
                      <button
                        onClick={() => {
                          ui.selectedCategory = item.id;
                        }}
                      >
                        {item.name}
                      </button>
                    </div>
                  ))}
                </SortableList>
                <button
                  className="secondary-button"
                  onClick={() => {
                    edit("category");
                  }}
                >
                  <Plus size={15} />
                  {tr("카테고리 추가")}
                </button>
              </div>
              {derived.category ? (
                <Fragment>
                  <div className="card-heading category-heading">
                    <h3>{derived.category.name}</h3>
                    <div className="inline-actions">
                      <button
                        aria-label="카테고리 수정"
                        className="icon-button"
                        onClick={() => {
                          edit("category", derived.category);
                        }}
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        aria-label="카테고리 삭제"
                        className="icon-button danger"
                        onClick={() => {
                          remove("category", derived.category);
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                      <button
                        className="primary-button"
                        onClick={() => {
                          edit("bookmark");
                        }}
                      >
                        <Plus size={15} />
                        {tr("북마크 추가")}
                      </button>
                    </div>
                  </div>
                  <SortableList
                    order={{
                      kind: "bookmarks",
                      parentId: ui.selectedCategory,
                      disabled: ui.savingOrder || ui.busy,
                    }}
                    onReorder={reorder}
                    className="editable-links sortable-bookmarks"
                  >
                    {derived.category.links.map((link, index) => (
                      <div key={link.id} data-sort-id={link.id} className="editable-link">
                        <button
                          aria-label={`${link.name} 북마크 순서 이동`}
                          title={tr("드래그 또는 방향키로 이동")}
                          disabled={ui.savingOrder || ui.busy}
                          className="reorder-handle"
                          onKeyDown={(event) => {
                            moveKey(event, "bookmarks", ui.selectedCategory, index);
                          }}
                        >
                          <GripVertical size={17} />
                        </button>
                        <span
                          style={{
                            color: bookmarkColor(link, index),
                          }}
                          className="editable-link-icon"
                        >
                          <BookmarkIcon name={link.icon} />
                        </span>
                        <a href={link.url} target="_blank" rel="noopener noreferrer">
                          <strong>{link.name}</strong>
                          <small>{link.url}</small>
                        </a>
                        <div className="inline-actions">
                          <button
                            aria-label={`${link.name} 즐겨찾기 ${link.favorite ? "해제" : "추가"}`}
                            aria-pressed={!!link.favorite}
                            className={classes("icon-button favorite-toggle", {
                              "is-favorite": link.favorite,
                            })}
                            onClick={() => {
                              toggleFavorite(link);
                            }}
                          >
                            <Star size={15} fill={link.favorite ? "currentColor" : "none"} />
                          </button>
                          <button
                            aria-label={`${link.name} 수정`}
                            className="icon-button"
                            onClick={() => {
                              edit("bookmark", link);
                            }}
                          >
                            <Pencil size={16} />
                          </button>
                          <button
                            aria-label={`${link.name} 삭제`}
                            className="icon-button danger"
                            onClick={() => {
                              remove("bookmark", link);
                            }}
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </SortableList>
                  {!derived.category.links.length ? (
                    <p className="settings-empty">아직 북마크가 없어요. 첫 링크를 추가해 보세요.</p>
                  ) : null}
                </Fragment>
              ) : (
                <p className="settings-empty">카테고리를 추가하면 북마크를 저장할 수 있어요.</p>
              )}
            </div>
          ) : null}
        </Fragment>
      ) : !ui.error ? (
        <p role="status">북마크를 불러오는 중이에요…</p>
      ) : null}
      <Dialog
        ref={dialog}
        blocked={!!(ui.busy || ui.backgroundBusy)}
        className="editor-dialog"
        onCancel={(event) => {
          ui.backgroundBusy || ui.busy ? event.preventDefault() : (ui.error = "");
        }}
      >
        <form
          className="settings-form"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div className="card-heading">
            <h2>
              {labels[ui.editor.type]} {ui.editor.id ? "수정" : "추가"}
            </h2>
            <button
              type="button"
              aria-label={tr("닫기")}
              disabled={ui.busy || ui.backgroundBusy}
              className="icon-button"
              onClick={() => {
                dialog.current?.close();
              }}
            >
              ×
            </button>
          </div>
          <label>
            {tr("이름")}
            <input
              value={ui.draft.name ?? ""}
              name="name"
              required
              maxLength={ui.editor.type === "bookmark" ? 120 : 80}
              onChange={(event) => {
                ui.draft.name = event.currentTarget.value;
              }}
            />
          </label>
          {ui.editor.type === "bookmark" ? (
            <Fragment>
              <label>
                주소
                <input
                  value={ui.draft.url ?? ""}
                  name="url"
                  type="url"
                  required
                  maxLength={2048}
                  readOnly={ui.draft.managed}
                  onChange={(event) => {
                    ui.draft.url = event.currentTarget.value;
                  }}
                />
              </label>
              <label>
                {tr("카테고리")}
                <ThemeSelect
                  value={ui.draft.category_id}
                  onValueChange={(next) => {
                    ui.draft.category_id = next;
                  }}
                  label={tr("카테고리")}
                  required
                  options={derived.allCategories.map((item) => ({
                    value: item.id,
                    label: item.label,
                  }))}
                />
              </label>
              {ui.draft.managed ? (
                <p className="settings-description">
                  공개 링크의 주소는 관리자가 관리합니다. 이름·아이콘·카테고리를 바꿀 수 있습니다.
                </p>
              ) : null}
              <IconPicker
                key={"icon-"+ui.editor.sequence}
                value={ui.draft.icon}
                onValueChange={(next: string) => {
                  ui.draft.icon = next;
                }}
                searchTerm={ui.draft.name}
                color={derived.draftColor}
                disabled={ui.busy}
                onBusy={(event: boolean) => {
                  ui.backgroundBusy = event;
                }}
              />
              {!ui.draft.icon?.startsWith("upload:") ? (
                <IconColorPicker key={"color-"+ui.editor.sequence}
                  value={ui.draft.icon_color}
                  onValueChange={(next) => {
                    ui.draft.icon_color = next;
                  }}
                />
              ) : null}
            </Fragment>
          ) : null}
          {ui.editor.type === "category" ? (
            <label>
              {tr("탭")}
              <ThemeSelect
                value={ui.draft.tab_id}
                onValueChange={(next) => {
                  ui.draft.tab_id = next;
                }}
                label={tr("탭")}
                required
                options={(ui.portal?.tabs || []).map((item) => ({
                  value: item.id,
                  label: item.name,
                }))}
              />
            </label>
          ) : null}
          {ui.editor.type === "tab" ? (
            <BackgroundPicker
              key={ui.editor.sequence}
              value={ui.draft.background_id}
              onValueChange={(next: string | null) => {
                ui.draft.background_id = next;
              }}
              banner={ui.draft.banner}
              onBannerChange={(next: string) => {
                ui.draft.banner = next;
              }}
              onBusy={(event: boolean) => {
                ui.backgroundBusy = event;
              }}
            />
          ) : null}
          <label>
            {tr("표시 순서")}
            <input
              value={ui.draft.position ?? ""}
              type="number"
              min="0"
              max="10000"
              required
              onChange={(event) => {
                ui.draft.position = event.currentTarget.value === "" ? "" : event.currentTarget.valueAsNumber;
              }}
            />
            <small>작은 숫자가 먼저 표시됩니다. 목록에서 드래그로도 바꿀 수 있어요.</small>
          </label>
          {ui.error ? (
            <p role="alert" className="form-error">
              {ui.error}
            </p>
          ) : null}
          <button disabled={ui.busy || ui.backgroundBusy} className="primary-button">
            {ui.busy ? "저장 중…" : "저장"}
          </button>
        </form>
      </Dialog>
    </section>
  );
}
