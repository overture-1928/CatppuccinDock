import {DeskPanels} from "../panels/Panels"
import { Section } from "../center/Bridge";
import { useCenter } from "../center/useHub";
import * as admin from "../../operations/hosts/Operations"
import * as personal from "../../workspace/research/Personal"
import * as design from "../../widgets/designer/Design"
import * as tools from "./Tools";
import * as ops from "./Operations";
import * as life from "./Life";
import { sections } from "./sections";

export function Additions() {
  const h = useCenter(),
    items = sections[h.panel] || {};
  if (!h.plus.ready) return null;
  return <><DeskPanels/>{Object.entries(items).map(([name, key]) => {
    const Item = tools[key] || design[key] || admin[key] || personal[key] || ops[key] || life[key];
    return (
      <Section name={name} key={name}>
        <div className="pd-stack">
          <Item />
        </div>
      </Section>
    );
  })}</>;
}
