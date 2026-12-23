import {tr} from "../../../shared/lib/locale.js";
import { Section } from "../center/Bridge";
import { useCenter } from "../center/useHub";
import { Lists } from "./Bookmarks";
import { Operations, Costs, Certificates } from "./Operations";
import { Incident, Weekly, Knowledge, Organize, Automation } from "../../bookmarks/tools/Insights";
import { Links } from "../../bookmarks/tools/History";

import { deskSections } from "./sections";
import { Displays, Sync, Scenes } from "../insights/Display";
import { Compare, Usage, Meter, Replay } from "../insights/Operations";
import { Quality } from "../insights/Quality";
import { Replan, Receipt, Payments, Parcels } from "../insights/Personal";
import { Resume } from "../insights/Resume";
import { Briefing } from "../insights/Briefing";
import { lazy, Suspense } from "react";
import "../activity/pulse.css";
const panels = {
  AccessPanel: lazy(()=>import("../../workspace/teams/Access").then(m=>({default:m.AccessPanel}))),
  QualityCheck: lazy(()=>import("../../workspace/Quality").then(m=>({default:m.QualityCheck}))),
  Collection: lazy(()=>import("../../widgets/templates/Collection").then(m=>({default:m.Collection}))),
  Incoming: lazy(()=>import("../../workspace/teams/Incoming").then(m=>({default:m.Incoming}))),
  Equipment: lazy(()=>import("../../operations/monitoring/Equipment").then(m=>({default:m.Equipment}))),
  MoveDevice: lazy(()=>import("../../bookmarks/sites/Move").then(m=>({default:m.Move}))),
  PublicStatus: lazy(()=>import("../../operations/release/Publish").then(m=>({default:m.PublicStatus}))),
  Inventory: lazy(()=>import("../../operations/monitoring/Cluster").then(m=>({default:m.Inventory}))),
  Journeys: lazy(()=>import("../../workspace/teams/Planning").then(m=>({default:m.Journeys}))),
  Impact: lazy(()=>import("../../workspace/teams/Planning").then(m=>({default:m.Impact}))),
  Faults: lazy(()=>import("../../workspace/teams/Planning").then(m=>({default:m.Faults}))),
  Replicas: lazy(()=>import("../../workspace/teams/Planning").then(m=>({default:m.Replicas}))),
  Battery: lazy(()=>import("../../workspace/teams/Planning").then(m=>({default:m.Battery}))),
  Delivery: lazy(()=>import("../../workspace/teams/Delivery").then(m=>({default:m.Delivery}))),
  Patterns: lazy(()=>import("../../workspace/research/Patterns").then(m=>({default:m.Patterns}))),
  Releases: lazy(()=>import("../../operations/release/Releases").then(m=>({default:m.Releases}))),
  BuildStats: lazy(()=>import("../../operations/release/Releases").then(m=>({default:m.BuildStats}))),
  Contracts: lazy(()=>import("../../operations/release/Engineering").then(m=>({default:m.Contracts}))),
  DeployWindows: lazy(()=>import("../../operations/release/Engineering").then(m=>({default:m.DeployWindows}))),
  Handover: lazy(()=>import("../../operations/release/Engineering").then(m=>({default:m.Handover}))),
  CodeReview: lazy(()=>import("../../workspace/teams/Reviews").then(m=>({default:m.CodeReview}))),
  Bundles: lazy(()=>import("../../workspace/transfer/Passage").then(m=>({default:m.Bundles}))),
  Passage: lazy(()=>import("../../workspace/transfer/Passage").then(m=>({default:m.Passage}))),
  DiagnosticFile: lazy(()=>import("../../operations/monitoring/Diagnostics").then(m=>({default:m.DiagnosticFile}))),
  CostsForecast: lazy(()=>import("../../operations/monitoring/Diagnostics").then(m=>({default:m.CostsForecast}))),
  Speed: lazy(()=>import("../../operations/monitoring/PerfPanel").then(m=>({default:m.Speed}))),
  Isolation: lazy(()=>import("../../operations/monitoring/PerfPanel").then(m=>({default:m.Isolation}))),
  Playground: lazy(()=>import("../../widgets/templates/Playground").then(m=>({default:m.Playground}))),
  Upgrade: lazy(()=>import("../../widgets/templates/Playground").then(m=>({default:m.Upgrade}))),
  Trials: lazy(()=>import("../../operations/release/Trials").then(m=>({default:m.Trials}))),
  Allowance: lazy(()=>import("../../workspace/personal/Allowance").then(m=>({default:m.Allowance}))),
  Floor: lazy(()=>import("../../operations/inventory/Habitat").then(m=>({default:m.Floor}))),
  SensorCalendar: lazy(()=>import("../../operations/monitoring/SensorLog").then(m=>({default:m.SensorCalendar}))),
  Environment: lazy(()=>import("../../operations/monitoring/SensorLog").then(m=>({default:m.Environment}))),
  Standby: lazy(()=>import("../../operations/monitoring/SensorLog").then(m=>({default:m.Standby}))),
  Solar: lazy(()=>import("../../operations/monitoring/SensorLog").then(m=>({default:m.Solar}))),
  Water: lazy(()=>import("../../operations/monitoring/SensorLog").then(m=>({default:m.Water}))),
  Appliances: lazy(()=>import("../../operations/inventory/Appliances").then(m=>({default:m.Appliances}))),
  Plants: lazy(()=>import("../../operations/monitoring/SensorLog").then(m=>({default:m.Plants}))),
  CommandReview: lazy(()=>import("../../operations/monitoring/SensorLog").then(m=>({default:m.CommandReview}))),
  Stays: lazy(()=>import("../../workspace/personal/Stay").then(m=>({default:m.Stays}))),
  BundlePanel: lazy(()=>import("../../workspace/transfer/Bundles").then(m=>({default:m.BundlePanel}))),
  Swap: lazy(()=>import("../../operations/monitoring/Readiness").then(m=>({default:m.Swap}))),
  Away: lazy(()=>import("../../operations/monitoring/Readiness").then(m=>({default:m.Away}))),
  Bulletin: lazy(()=>import("../../workspace/teams/Bulletin").then(m=>({default:m.Bulletin}))),
  Yearbook: lazy(()=>import("../../workspace/personal/Yearbook").then(m=>({default:m.Yearbook}))),
  Assets: lazy(()=>import("../../operations/inventory/Assets").then(m=>({default:m.Assets}))),
  StoragePanel: lazy(()=>import("../../operations/inventory/Assets").then(m=>({default:m.StoragePanel}))),
  Research: lazy(()=>import("../../workspace/research/Research").then(m=>({default:m.Research}))),
  Study: lazy(()=>import("../../workspace/research/Study").then(m=>({default:m.Study}))),
  Cases: lazy(()=>import("../../workspace/teams/Cases").then(m=>({default:m.Cases}))),
  Timeline: lazy(()=>import("../navigation/Timeline").then(m=>({default:m.Timeline}))),
  Reliability: lazy(()=>import("../../operations/monitoring/Ops").then(m=>({default:m.Reliability}))),
  Responses: lazy(()=>import("../../operations/monitoring/Ops").then(m=>({default:m.Responses}))),
  Budget: lazy(()=>import("../../workspace/personal/Budget").then(m=>({default:m.Budget}))),
  DeviceSettings: lazy(()=>import("../../operations/inventory/Device").then(m=>({default:m.DeviceSettings}))),
  SmartModes: lazy(()=>import("../../operations/inventory/Device").then(m=>({default:m.Modes}))),
  Review: lazy(()=>import("../../workspace/teams/Activity").then(m=>({default:m.Review}))),
  Sites: lazy(() => import("../../bookmarks/sites/Sites").then(m=>({default:m.Sites}))),
  Relocate: lazy(() => import("../../bookmarks/sites/Sites").then(m=>({default:m.Relocate}))),
  Quiet: lazy(() => import("../activity/Controls").then((m) => ({ default: m.Quiet }))),
  Keys: lazy(() => import("../activity/Controls").then((m) => ({ default: m.Keys }))),
  Access: lazy(() => import("../activity/Controls").then((m) => ({ default: m.Access }))),
  Log: lazy(() => import("../activity/Controls").then((m) => ({ default: m.Log }))),
  Storage: lazy(() => import("../activity/Controls").then((m) => ({ default: m.Storage }))),
  Preview: lazy(() => import("../activity/Layout").then((m) => ({ default: m.Preview }))),
  Devices: lazy(() => import("../activity/Layout").then((m) => ({ default: m.Devices }))),
  Bus: lazy(() => import("../activity/Bus").then((m) => ({ default: m.Bus }))),
  Origin: lazy(() => import("../activity/Bus").then((m) => ({ default: m.Origin }))),
  Correlate: lazy(() => import("../activity/Ops").then((m) => ({ default: m.Correlate }))),
  Allocate: lazy(() => import("../activity/Ops").then((m) => ({ default: m.Allocate }))),
  Conflicts: lazy(() => import("../activity/Ops").then((m) => ({ default: m.Conflicts }))),
  Trace: lazy(() => import("../activity/Ops").then((m) => ({ default: m.Trace }))),
  Clean: lazy(() => import("../activity/Personal").then((m) => ({ default: m.Clean }))),
  Reconcile: lazy(() => import("../activity/Personal").then((m) => ({ default: m.Reconcile }))),
  Jam: lazy(() => import("../../music/audio/Music").then((m) => ({ default: m.Jam }))),
  Plays: lazy(() => import("../../music/audio/Music").then((m) => ({ default: m.Plays }))),
  Sleep: lazy(() => import("../../music/audio/Music").then((m) => ({ default: m.Sleep }))),

  Briefing,
  Resume,
  Replan,
  Receipt,
  Payments,
  Parcels,
  Quality,
  Compare,
  Usage,
  Meter,
  Replay,
  Displays,
  Sync,
  Scenes,
  Links,
  Lists,
  Organize,
  Operations,
  Costs,
  Certificates,
  Incident,
  Weekly,
  Knowledge,
  Automation,
};
export function DeskPanels() {
  const h = useCenter(),
    d = h.desk;
  return (
    <>
      {Object.entries(deskSections[h.panel] || {}).map(([label, type]) => {
        const Panel = panels[type];
        return (
          <Section key={label} name={label}>
            <div className="pd-stack">
              {d?.prefs ? (
                <Suspense fallback={<small>{tr("불러오는 중…")}</small>}>
                  <Panel />
                </Suspense>
              ) : (
                <small>{tr("불러오는 중…")}</small>
              )}
              {d?.issue && <small role="alert">{d.issue}</small>}
            </div>
          </Section>
        );
      })}
    </>
  );
}
