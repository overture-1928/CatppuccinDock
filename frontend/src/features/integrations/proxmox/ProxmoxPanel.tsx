import {tr} from "../../../shared/lib/locale.js";
import { useEffectEvent, useEffect, useRef, Fragment } from "react";
import { useFormState, useChange, afterRender, classes, Dialog, SortableList } from "../../../shared/core/forms";
import { ExternalLink, GripVertical, Pencil, RefreshCw, Search, Server, X } from "lucide-react";
import ThemeSelect from "../../../shared/ui/ThemeSelect";
import { api } from "../../../shared/lib/api.js";
import {
  actionLabels,
  bytes,
  cell,
  columnLabels,
  metricLabels,
  metricText,
  presentation,
  sectionLabels,
} from "../proxmox.js";
import "../../../shared/styles/proxmox.css";
import { createPortal } from "react-dom";
import type { Action, Connection, Intent, IntentParameters, Layout, Resource, Task } from "../../../modules/proxmox/types";

type Props = { integration: Connection; onClose: () => void; onUpdated: (row: Connection) => void };
type Details = { actions: Action[]; snapshots: { name: string }[] };

export default function ProxmoxPanel(props: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const ui = useFormState(() => ({
    busy: false,
    refreshing: false,
    error: "",
    notice: "",
    query: "",
    filter: "all",
    editing: false,
    layout: presentation(props.integration.config) as Layout,
    chosen: null as Resource | null,
    details: null as Details | null,
    action: "",
    parameters: {} as IntentParameters,
    intent: null as Intent | null,
    confirmation: "",
    tasks: [] as Task[],
    guestPage: 0,
  }));
  const runtime = useRef({
    timer: undefined as number | undefined,
    mounted: true,
  }).current;
  const derived = {
    get base() {
      return `integrations/proxmox/${props.integration.id}`;
    },
    get sections() {
      return (ui.editing ? ui.layout.sections : props.integration.config.sections).filter(
        (section) => ui.editing || section.visible,
      );
    },
    get columns() {
      return ui.editing ? ui.layout.columns : props.integration.config.columns;
    },
    get guests() {
      return (props.integration.data.guests || []).filter(
        (row) =>
          (ui.filter === "all" || row.type === ui.filter || row.status === ui.filter) &&
          `${row.name} ${row.vmid} ${row.node}`.toLocaleLowerCase().includes(ui.query.toLocaleLowerCase().trim()),
      );
    },
    get pageCount() {
      return Math.max(1, Math.ceil(derived.guests.length / 25));
    },
    get pagedGuests() {
      return derived.guests.slice(
        Math.min(ui.guestPage, derived.pageCount - 1) * 25,
        (Math.min(ui.guestPage, derived.pageCount - 1) + 1) * 25,
      );
    },
    get actionOptions() {
      return (ui.details?.actions || [])
        .filter((key) => !["snapshot_delete", "rollback"].includes(key) || ui.details?.snapshots.length)
        .map((value) => ({
          value,
          label: actionLabels[value],
        }));
    },
    get storageOptions() {
      return (props.integration.data.storage || [])
        .filter((row) => row.node === ui.chosen?.node)
        .map((row) => ({
          value: row.storage,
          label: row.storage,
        }));
    },
    get nodeOptions() {
      return (props.integration.data.nodes || [])
        .filter((row) => row.node !== ui.chosen?.node && row.status === "online")
        .map((row) => ({
          value: row.node,
          label: row.node,
        }));
    },
    get snapshotOptions() {
      return (ui.details?.snapshots || []).map((row) => ({
        value: row.name,
        label: row.name,
      }));
    },
    get blockDismiss() {
      return ui.busy && !ui.refreshing;
    },
  };
  function publish(row: Connection) {
    if (runtime.mounted) props.onUpdated?.(row);
  }
  async function refresh() {
    if (ui.busy || document.hidden) return;
    ui.refreshing = true;
    ui.busy = true;
    ui.error = "";
    try {
      publish(
        await api(derived.base + "/refresh", {
          method: "POST",
        }),
      );
      if (runtime.mounted) await loadTasks();
    } catch (cause) {
      ui.error = cause instanceof Error ? cause.message : "Proxmox 요청을 처리하지 못했어요.";
    } finally {
      ui.busy = false;
      ui.refreshing = false;
    }
  }
  async function loadTasks() {
    ui.tasks = await api(derived.base + "/tasks");
  }
  async function tick() {
    if (!runtime.mounted || document.hidden || ui.busy) return;
    try {
      for (const task of ui.tasks.filter((task) => task.state === "running").slice(0, 8)) {
        const updated = await api(`${derived.base}/tasks/${task.id}/refresh`, {
          method: "POST",
        });
        const index = ui.tasks.findIndex((item) => item.id === updated.id);
        if (index >= 0) ui.tasks[index] = updated;
      }
      if (props.integration.refreshing || props.integration.next_check <= Date.now() / 1000) await refresh();
    } catch (cause) {
      ui.error = cause instanceof Error ? cause.message : "Proxmox 요청을 처리하지 못했어요.";
    }
  }
  async function choose(resource: Resource) {
    if (ui.busy || ui.editing) return;
    ui.chosen = resource;
    ui.details = null;
    ui.action = "";
    ui.intent = null;
    ui.confirmation = "";
    ui.error = "";
    ui.busy = true;
    try {
      ui.details = await api(`${derived.base}/resource?resource=${encodeURIComponent(resource.id)}`);
    } catch (cause) {
      ui.error = cause instanceof Error ? cause.message : "Proxmox 요청을 처리하지 못했어요.";
    } finally {
      ui.busy = false;
    }
    await afterRender();
    dialog.current?.querySelector(".pve-resource-detail")?.scrollIntoView({
      block: "nearest",
    });
  }
  async function preview() {
    if (!ui.chosen || !ui.action || ui.busy) return;
    ui.busy = true;
    ui.error = "";
    try {
      ui.intent = await api(derived.base + "/intents", {
        method: "POST",
        body: JSON.stringify({
          resource: ui.chosen.id,
          action: ui.action,
          parameters: ui.parameters,
        }),
      });
      ui.confirmation = "";
    } catch (cause) {
      ui.error = cause instanceof Error ? cause.message : "Proxmox 요청을 처리하지 못했어요.";
    } finally {
      ui.busy = false;
    }
  }
  async function execute() {
    if (!ui.intent || ui.confirmation !== ui.intent.confirmation) return;
    ui.busy = true;
    ui.error = "";
    try {
      const result = await api(derived.base + "/execute", {
        method: "POST",
        body: JSON.stringify({
          intent: ui.intent.intent,
          confirmation: ui.confirmation,
        }),
      });
      ui.intent = null;
      ui.action = "";
      ui.chosen = null;
      ui.details = null;
      ui.notice =
        result.state === "running"
          ? "작업을 접수했어요. 작업 내역에서 진행 상황을 확인할 수 있습니다."
          : result.state === "ok"
            ? "작업을 완료했어요."
            : result.detail;
      await loadTasks();
      publish(
        await api(derived.base + "/refresh", {
          method: "POST",
        }),
      );
    } catch (cause) {
      ui.error = cause instanceof Error ? cause.message : "Proxmox 요청을 처리하지 못했어요.";
      ui.intent = null;
    } finally {
      ui.busy = false;
    }
  }
  function beginEdit() {
    ui.layout = presentation(props.integration.config) as Layout;
    ui.editing = true;
    ui.chosen = null;
  }
  function reorder(_kind: string, _parent: string | null, ids: string[]) {
    const rows = new Map<string, Layout["sections"][number]>(ui.layout.sections.map((section) => [section.id, section]));
    if (rows.size !== ids.length || ids.some(id => !rows.has(id))) return;
    ui.layout.sections = ids.map((id) => rows.get(id)!);
  }
  function move(id: Layout["sections"][number]["id"], offset: number) {
    const ids = ui.layout.sections.map((section) => section.id),
      index = ids.indexOf(id),
      next = index + offset;
    if (next < 0 || next >= ids.length) return;
    [ids[index], ids[next]] = [ids[next], ids[index]];
    reorder("", "", ids);
  }
  async function saveLayout() {
    ui.busy = true;
    ui.error = "";
    try {
      publish(
        await api(derived.base + "/presentation", {
          method: "PUT",
          body: JSON.stringify(ui.layout),
        }),
      );
      ui.editing = false;
      ui.notice = "패널 구성을 저장했어요.";
    } catch (cause) {
      ui.error = cause instanceof Error ? cause.message : "Proxmox 요청을 처리하지 못했어요.";
    } finally {
      ui.busy = false;
    }
  }
  function stateLabel(state: Task["state"]) {
    return (
      {
        submitting: "요청 전송 중",
        running: "진행 중",
        ok: "완료",
        failed: "실패",
        unknown: "결과 확인 필요",
      }[state] || state
    );
  }
  useChange([ui.query, ui.filter], () => (ui.guestPage = 0));
  useChange([ui.action], () => {
    ui.parameters = {};
    ui.intent = null;
    ui.confirmation = "";
  });
  useChange([props.integration.id], () => {
    ui.chosen = null;
    ui.details = null;
    ui.editing = false;
    ui.layout = presentation(props.integration.config) as Layout;
  });
  const poll = useEffectEvent(tick);
  useEffect(() => {
    const element = dialog.current!;
    runtime.mounted = true;
    element.showModal();
    void refresh().then(() => {
      if (runtime.mounted) runtime.timer = window.setInterval(poll, 5_000);
    });
    return () => {
      runtime.mounted = false;
      clearInterval(runtime.timer);
      element.close();
    };
  }, []);
  return createPortal(
    <Dialog
      ref={dialog}
      blocked={derived.blockDismiss}
      aria-labelledby="pve-panel-title"
      className="pve-drawer"
      onClose={() => {
        props.onClose?.();
      }}
    >
      <header className="pve-header">
        <div>
          <span className="pve-kicker">PROXMOX · 내 서비스</span>
          <h2 id="pve-panel-title">{props.integration.config.name}</h2>
        </div>
        <div className="pve-actions">
          <button
            disabled={ui.busy || ui.editing}
            aria-label="상세 패널 편집"
            className="icon-button"
            onClick={beginEdit}
          >
            <Pencil size={17} />
          </button>
          <a
            href={props.integration.config.base_url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Proxmox 열기"
            className="icon-button"
          >
            <ExternalLink size={17} />
          </a>
          <button
            disabled={derived.blockDismiss}
            aria-label="Proxmox 패널 닫기"
            className="icon-button"
            onClick={() => {
              dialog.current?.close();
            }}
          >
            <X size={20} />
          </button>
        </div>
      </header>
      <div className="pve-drawer-body">
        {props.integration.error ? (
          <p role="status" className="pve-warning">
            {props.integration.error}
            {props.integration.checked_at ? <span>{" 마지막으로 확인한 정보를 표시합니다."}</span> : null}
          </p>
        ) : null}
        {ui.error ? (
          <p role="alert" className="form-error">
            {ui.error}
          </p>
        ) : null}
        {ui.notice ? (
          <p role="status" className="form-notice">
            {ui.notice}
          </p>
        ) : null}
        {ui.editing ? (
          <div className="pve-edit-toolbar">
            <strong>패널 편집</strong>
            <span>카드 손잡이를 드래그하거나 위아래 방향키로 이동하세요.</span>
            <fieldset className="pve-fieldset">
              <legend>북마크 요약</legend>
              <div className="pve-checks">
                {Object.entries(metricLabels).map(([key, label]) => (
                  <label key={key}>
                    <input
                      checked={ui.layout.metrics.includes(key)}
                      type="checkbox"
                      disabled={!ui.layout.metrics.includes(key) && ui.layout.metrics.length >= 3}
                      onChange={(event) => {
                        ui.layout.metrics = event.currentTarget.checked
                          ? [...ui.layout.metrics, key]
                          : ui.layout.metrics.filter((entry) => entry !== key);
                      }}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset className="pve-fieldset">
              <legend>게스트 목록 열</legend>
              <div className="pve-checks">
                {(Object.entries(columnLabels) as [keyof typeof columnLabels, string][]).map(([key, label]) => (
                  <label key={key}>
                    <input
                      checked={ui.layout.columns.includes(key)}
                      type="checkbox"
                      onChange={(event) => {
                        ui.layout.columns = event.currentTarget.checked
                          ? [...ui.layout.columns, key]
                          : ui.layout.columns.filter((entry) => entry !== key);
                      }}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="pve-actions">
              <button
                disabled={ui.busy}
                className="secondary-button"
                onClick={() => {
                  ui.editing = false;
                }}
              >
                {tr("취소")}
              </button>
              <button disabled={ui.busy} className="primary-button" onClick={saveLayout}>
                구성 저장
              </button>
            </div>
          </div>
        ) : null}
        {ui.chosen && !ui.editing ? (
          <section aria-label="리소스 관리" className="pve-resource-detail settings-card">
            <div className="pve-header">
              <h3>
                {ui.chosen.name} <small>{ui.chosen.id}</small>
              </h3>
              <button
                disabled={ui.busy}
                aria-label="리소스 관리 닫기"
                className="icon-button"
                onClick={() => {
                  ui.chosen = null;
                }}
              >
                <X size={16} />
              </button>
            </div>
            {!ui.details ? (
              <p>리소스와 권한을 확인하고 있어요…</p>
            ) : (
              <Fragment>
                {ui.details.snapshots.length ? (
                  <div className="pve-snapshots">
                    {ui.details.snapshots.map((snapshot) => (
                      <span key={snapshot.name}>{snapshot.name}</span>
                    ))}
                  </div>
                ) : null}
                {!derived.actionOptions.length ? (
                  <p className="settings-description">현재 권한과 상태에서 실행할 수 있는 작업이 없습니다.</p>
                ) : (
                  <form
                    className="pve-operation"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void preview();
                    }}
                  >
                    <label>
                      {tr("작업")}
                      <ThemeSelect
                        value={ui.action}
                        onValueChange={(next) => {
                          ui.action = next;
                        }}
                        label="Proxmox 작업"
                        options={derived.actionOptions}
                        disabled={ui.busy || !!ui.intent}
                      />
                    </label>
                    {ui.action && !ui.intent ? (
                      <Fragment>
                        {ui.action === "snapshot" ? (
                          <label>
                            스냅샷 이름
                            <input
                              value={ui.parameters.snapname ?? ""}
                              required
                              maxLength={40}
                              pattern="[a-zA-Z][a-zA-Z0-9_.-]*"
                              placeholder="before-update"
                              onChange={(event) => {
                                ui.parameters.snapname = event.currentTarget.value;
                              }}
                            />
                          </label>
                        ) : null}
                        {["snapshot_delete", "rollback"].includes(ui.action) ? (
                          <label>
                            스냅샷
                            <ThemeSelect
                              value={ui.parameters.snapname}
                              onValueChange={(next) => {
                                ui.parameters.snapname = next;
                              }}
                              label="스냅샷"
                              options={derived.snapshotOptions}
                            />
                          </label>
                        ) : null}
                        {["backup", "clone"].includes(ui.action) ? (
                          <label>
                            스토리지
                            <ThemeSelect
                              value={ui.parameters.storage}
                              onValueChange={(next) => {
                                ui.parameters.storage = next;
                              }}
                              label="대상 스토리지"
                              options={derived.storageOptions}
                            />
                          </label>
                        ) : null}
                        {ui.action === "clone" ? (
                          <Fragment>
                            <label>
                              새 VM ID
                              <input
                                value={ui.parameters.newid ?? ""}
                                required
                                type="number"
                                min="100"
                                max="999999999"
                                onChange={(event) => {
                                  ui.parameters.newid =
                                    event.currentTarget.value === "" ? "" : event.currentTarget.valueAsNumber;
                                }}
                              />
                            </label>
                            <label>
                              새 이름
                              <input
                                value={ui.parameters.name ?? ""}
                                required
                                maxLength={128}
                                pattern="[a-zA-Z0-9_.-]+"
                                onChange={(event) => {
                                  ui.parameters.name = event.currentTarget.value;
                                }}
                              />
                            </label>
                          </Fragment>
                        ) : null}
                        {ui.action === "migrate" ? (
                          <label>
                            대상 노드
                            <ThemeSelect
                              value={ui.parameters.target}
                              onValueChange={(next) => {
                                ui.parameters.target = next;
                              }}
                              label="대상 노드"
                              options={derived.nodeOptions}
                            />
                          </label>
                        ) : null}
                        {["cpu", "memory"].includes(ui.action) ? (
                          <label>
                            {ui.action === "cpu" ? "CPU 코어 수 (1–128)" : "메모리 MiB (16–1048576)"}
                            <input
                              value={ui.parameters.value ?? ""}
                              required
                              type="number"
                              min={ui.action === "cpu" ? 1 : 16}
                              max={ui.action === "cpu" ? 128 : 1048576}
                              onChange={(event) => {
                                ui.parameters.value =
                                  event.currentTarget.value === "" ? "" : event.currentTarget.valueAsNumber;
                              }}
                            />
                          </label>
                        ) : null}
                        {ui.action === "onboot" ? (
                          <label>
                            호스트 부팅 시 자동 시작
                            <ThemeSelect
                              value={ui.parameters.value}
                              onValueChange={(next) => {
                                ui.parameters.value = next;
                              }}
                              label="자동 시작"
                              options={[
                                {
                                  value: 1,
                                  label: "켜기",
                                },
                                {
                                  value: 0,
                                  label: "끄기",
                                },
                              ]}
                            />
                          </label>
                        ) : null}
                        {ui.action === "migrate" ? (
                          <p className="settings-description">
                            실행 중인 VM은 온라인 이동합니다. 실행 중인 LXC는 재시작하며 이동합니다.
                          </p>
                        ) : null}
                        {["cpu", "memory"].includes(ui.action) ? (
                          <p className="settings-description">
                            일부 변경은 게스트를 종료한 뒤 다시 시작해야 적용됩니다.
                          </p>
                        ) : null}
                        <button disabled={ui.busy} className="primary-button">
                          작업 확인
                        </button>
                      </Fragment>
                    ) : null}
                  </form>
                )}
                {ui.intent ? (
                  <form
                    className="pve-confirm"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void execute();
                    }}
                  >
                    <strong>
                      {ui.intent.target}
                      {" · "}
                      {ui.intent.label}
                    </strong>
                    <p>
                      {ui.intent.dangerous
                        ? "데이터 손실이나 서비스 중단이 발생할 수 있습니다."
                        : "선택한 리소스에 작업을 실행합니다."}
                    </p>
                    {Object.keys(ui.intent.parameters).length ? (
                      <dl>
                        {Object.entries(ui.intent.parameters).map(([key, value]) => (
                          <Fragment key={key}>
                            <dt>
                              {{
                                snapname: "스냅샷",
                                storage: "스토리지",
                                newid: "새 VM ID",
                                name: "새 이름",
                                target: "대상 노드",
                                value: "설정값",
                              }[key] || key}
                            </dt>
                            <dd>{value}</dd>
                          </Fragment>
                        ))}
                      </dl>
                    ) : null}
                    <label>
                      {"대상 ID "}
                      <strong>{ui.intent.confirmation}</strong>
                      {" 입력"}
                      <input
                        value={ui.confirmation ?? ""}
                        required
                        autoComplete="off"
                        disabled={ui.busy}
                        onChange={(event) => {
                          ui.confirmation = event.currentTarget.value;
                        }}
                      />
                    </label>
                    <div className="pve-actions">
                      <button
                        type="button"
                        disabled={ui.busy}
                        className="secondary-button"
                        onClick={() => {
                          ui.intent = null;
                        }}
                      >
                        {tr("취소")}
                      </button>
                      <button
                        disabled={ui.busy || ui.confirmation !== ui.intent.confirmation}
                        className={classes(ui.intent.dangerous ? "danger-button" : "primary-button")}
                      >
                        {ui.busy ? "요청 중…" : "실행"}
                      </button>
                    </div>
                  </form>
                ) : null}
              </Fragment>
            )}
          </section>
        ) : null}
        <SortableList
          order={{
            kind: "pve-cards",
            disabled: !ui.editing || ui.busy,
          }}
          onReorder={reorder}
          className="pve-panel-sections"
        >
          {derived.sections.map((section) => (
            <section
              key={section.id}
              data-sort-id={section.id}
              className={classes("pve-card", {
                "pve-half": section.width === "half",
                "pve-section-hidden": !section.visible,
              })}
            >
              <header className="pve-card-heading">
                {ui.editing ? (
                  <button
                    aria-label={`${sectionLabels[section.id]} 카드 순서 변경 · 위아래 방향키`}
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
                ) : null}
                <h3>{sectionLabels[section.id]}</h3>
                {ui.editing ? (
                  <Fragment>
                    <label>
                      <input
                        checked={!!section.visible}
                        type="checkbox"
                        onChange={(event) => {
                          section.visible = event.currentTarget.checked;
                        }}
                      />
                      {tr("표시")}
                    </label>
                    <ThemeSelect
                      value={section.width}
                      onValueChange={(next) => {
                        section.width = next;
                      }}
                      label={`${sectionLabels[section.id]} 카드 너비`}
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
                  </Fragment>
                ) : null}
              </header>
              {section.visible ? (
                <Fragment>
                  {section.id === "overview" ? (
                    <div className="pve-overview">
                      {Object.entries(metricLabels).map(([key, label]) => (
                        <div key={key}>
                          <span>{label}</span>
                          <strong>{metricText(props.integration.data.summary, key)}</strong>
                        </div>
                      ))}
                    </div>
                  ) : section.id === "nodes" ? (
                    <div className="pve-node-list">
                      {props.integration.data.nodes?.map((node) => (
                        <button
                          key={node.id}
                          disabled={ui.busy || ui.editing}
                          className="pve-node"
                          onClick={() => {
                            choose(node);
                          }}
                        >
                          <span>
                            <Server size={16} />
                            <strong>{node.name}</strong>
                            <i className={classes("pve-dot", node.status === "online" ? "up" : "down")} />
                          </span>
                          <small>
                            {"CPU "}
                            {(node.cpu * 100).toFixed(1)}
                            {"% · "}
                            {bytes(node.mem)}
                            {" / "}
                            {bytes(node.maxmem)}
                          </small>
                          <meter
                            value={node.maxmem ? node.mem / node.maxmem : 0}
                            min="0"
                            max="1"
                            aria-label="메모리 사용량"
                          />
                        </button>
                      ))}
                      {!props.integration.data.nodes?.length ? (
                        <p className="pve-empty">조회 가능한 노드가 없습니다.</p>
                      ) : null}
                    </div>
                  ) : section.id === "guests" ? (
                    <Fragment>
                      <div className="pve-guest-filters">
                        <label className="pve-search">
                          <Search size={15} />
                          <input
                            value={ui.query ?? ""}
                            type="search"
                            placeholder="이름 · ID · 노드 검색"
                            aria-label="Proxmox 게스트 검색"
                            onChange={(event) => {
                              ui.query = event.currentTarget.value;
                            }}
                          />
                        </label>
                        <ThemeSelect
                          value={ui.filter}
                          onValueChange={(next) => {
                            ui.filter = next;
                          }}
                          label="게스트 필터"
                          options={[
                            {
                              value: "all",
                              label: "전체",
                            },
                            {
                              value: "qemu",
                              label: "VM",
                            },
                            {
                              value: "lxc",
                              label: "LXC",
                            },
                            {
                              value: "running",
                              label: "가동",
                            },
                            {
                              value: "stopped",
                              label: "중지",
                            },
                          ]}
                        />
                      </div>
                      <div className="pve-table-wrap">
                        <table className="pve-table">
                          <thead>
                            <tr>
                              <th scope="col">{tr("이름")}</th>
                              {derived.columns.map((key) => (
                                <th key={key} scope="col">
                                  {columnLabels[key]}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {derived.pagedGuests.map((guest) => (
                              <tr key={guest.id}>
                                <th scope="row">
                                  <button
                                    disabled={ui.busy || ui.editing}
                                    onClick={() => {
                                      choose(guest);
                                    }}
                                  >
                                    <span>{guest.name}</span>
                                    <small>
                                      {guest.type === "qemu" ? "VM" : "LXC"} {guest.vmid}
                                      {guest.template ? " · 템플릿" : ""}
                                    </small>
                                  </button>
                                </th>
                                {derived.columns.map((key) => (
                                  <td key={key}>
                                    {key === "status" ? (
                                      <i className={classes("pve-dot", guest.status === "running" ? "up" : "idle")} />
                                    ) : null}
                                    {cell(guest, key)}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {!derived.guests.length ? <p className="pve-empty">일치하는 게스트가 없습니다.</p> : null}
                      </div>
                      {derived.pageCount > 1 ? (
                        <nav aria-label="게스트 목록 페이지" className="pve-pagination">
                          <button
                            disabled={ui.guestPage === 0}
                            className="secondary-button"
                            onClick={() => {
                              ui.guestPage--;
                            }}
                          >
                            {tr("이전")}
                          </button>
                          <span>
                            {Math.min(ui.guestPage + 1, derived.pageCount)}
                            {" / "}
                            {derived.pageCount}
                            {" · "}
                            {derived.guests.length}{tr("개")}
                          </span>
                          <button
                            disabled={ui.guestPage >= derived.pageCount - 1}
                            className="secondary-button"
                            onClick={() => {
                              ui.guestPage++;
                            }}
                          >
                            {tr("다음")}
                          </button>
                        </nav>
                      ) : null}
                    </Fragment>
                  ) : section.id === "storage" ? (
                    <div className="pve-storage-list">
                      {props.integration.data.storage?.map((storage) => (
                        <div key={storage.id}>
                          <span>
                            <strong>{storage.storage}</strong>
                            <small>{storage.node}</small>
                          </span>
                          <span>
                            {bytes(storage.disk)}
                            {" / "}
                            {bytes(storage.maxdisk)}
                          </span>
                          <meter
                            value={storage.maxdisk ? storage.disk / storage.maxdisk : 0}
                            min="0"
                            max="1"
                            aria-label="스토리지 사용량"
                          />
                        </div>
                      ))}
                      {!props.integration.data.storage?.length ? (
                        <p className="pve-empty">조회 가능한 스토리지가 없습니다.</p>
                      ) : null}
                    </div>
                  ) : section.id === "tasks" ? (
                    <div className="pve-task-list">
                      {ui.tasks.map((task) => (
                        <article key={task.id}>
                          <span>
                            <strong>
                              {actionLabels[task.action]}
                              {" · "}
                              {task.target}
                            </strong>
                            <small>{new Date(task.created_at * 1000).toLocaleString()}</small>
                            {task.detail ? <small>{task.detail}</small> : null}
                          </span>
                          <span data-state={task.state} className="pve-task-state">
                            {stateLabel(task.state)}
                          </span>
                        </article>
                      ))}
                      {!ui.tasks.length ? <p className="pve-empty">이 앱에서 실행한 작업이 없습니다.</p> : null}
                    </div>
                  ) : null}
                </Fragment>
              ) : null}
            </section>
          ))}
        </SortableList>
      </div>
      <footer className="pve-panel-footer">
        <span>
          {props.integration.checked_at
            ? `최근 확인 ${new Date(props.integration.checked_at * 1000).toLocaleTimeString()}`
            : "확인한 정보 없음"}
        </span>
        <button disabled={ui.busy || !props.integration.config.enabled} className="secondary-button" onClick={refresh}>
          <RefreshCw
            size={14}
            className={classes({
              "pve-spinning": ui.busy,
            })}
          />
          {ui.busy ? "확인 중…" : "새로고침"}
        </button>
      </footer>
    </Dialog>,
    document.body,
  );
}
