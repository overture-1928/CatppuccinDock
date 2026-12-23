import Feed from "../../features/operations/control/Feed";
import { TableProperties } from "lucide-react";
import type { Module } from "../../features/widgets/contracts";
import Fields, { FieldDesigner } from "../../features/integrations/builder/Fields";
import { View, Designer } from "../../features/studio/View";
export default {
  id: "hub",
  version: 1,
  widgets: {
    "hub.inventory": {
      schemaVersion: 1,local:true,icon:TableProperties,description:"인프라 탐색과 로그에서 쿼리를 지정하세요.",
      render: (_, item) => <Feed config={item.config} />,
      compact: (_, item) => <Feed config={item.config} small />,
    },
    "hub.fields": {
      schemaVersion: 1,
      local: true,
      icon: TableProperties,
      designer: FieldDesigner,
      description: "JSON API에서 선택한 실시간 필드",
      render: (_, item) => <Fields config={item.config} small={false} />,
      compact: (_, item) => <Fields config={item.config} small />,
    },
    "hub.view": {
      schemaVersion: 1,
      local: true,
      icon: TableProperties,
      description: "배송 현황, 정기결제, 저장한 검색과 내 앱 요약",
      designer: Designer,
      render: (_, item) => <View config={item.config} id={item.id || ""} />,
      compact: (_, item) => <View config={item.config} id={item.id || ""} small />,
    },
  },
} satisfies Module;
