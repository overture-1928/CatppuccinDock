import { PanelsTopLeft } from "lucide-react";
import type { Module } from "../../features/widgets/contracts";
import { gridHeight, load, sourceKey, type Canvas, type Values } from "./model";
import { Card } from "./Card";
import { Designer } from "./Designer";

export default {
  id: "custom",
  version: 1,
  widgets: {
    "custom.canvas": {
      icon: PanelsTopLeft,
      schemaVersion: 1,
      designer: Designer,
      minRows: gridHeight,
      description: "앱 · 서비스 · 날씨를 한 카드에 조합",
      dataKey: (item) => sourceKey(item.config as Canvas),
      load: (item, signal, previous) => load(item.config as Canvas, signal, previous as Values, item.id || ''),
      compact: (value, item) => <Card card={item.config as Canvas} values={value as Values} />,
      render: (value, item) => <Card card={item.config as Canvas} values={value as Values} detailed />,
    },
  },
} satisfies Module;
