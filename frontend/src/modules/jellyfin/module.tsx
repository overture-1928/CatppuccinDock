import {lazy,Suspense} from "react"
const Linked=lazy(()=>import("../../features/bookmarks/sites/Linked"))
const screening=(server?:string|null)=>server?<Suspense fallback={null}><Linked provider="jellyfin" server={server} records={[]}/></Suspense>:null
import { z } from "zod";
import type { Module } from "../../features/widgets/contracts";
import { Reading, stat } from "../../features/widgets/Readings";
import { reading } from "../../features/integrations/readings";

const result = z.object({movies:z.number(), series:z.number(), episodes:z.number(), music:z.number(),
  playing:z.number(), paused:z.number(), transcoding:z.number()});
const titles = {movies:"영화", series:"시리즈", episodes:"에피소드", music:"음악"};
export default {
  id: "jellyfin", version: 1,
  widgets: {
    "jellyfin.library": reading("jellyfin", result, (data, {config,integration_id}) => {
      const key = config.metric as keyof typeof titles;
      return <><Reading value={data[key].toLocaleString()} unit={titles[key]} label={Object.entries(titles)
        .filter(([id]) => id !== key).map(([id,name]) => name + " " + data[id as keyof typeof titles].toLocaleString()).join(" · ")}/>{screening(integration_id)}</>;
    }, {metric:"선택한 항목 따르기", ...titles}, (data,{config}) => {
      const key = config.metric as keyof typeof titles;
      return {metric:stat(data[key], titles[key]), ...Object.fromEntries(Object.entries(titles)
        .map(([id,name]) => [id,stat(data[id as keyof typeof titles],name)]))};
    }),
    "jellyfin.playback": reading("jellyfin", result, (data, {config,integration_id}) =>
      <><Reading value={data.playing + (config.include_paused ? data.paused : 0)} unit={config.include_paused ? "세션" : "재생 중"}
        label={"일시 정지 " + data.paused + " · 트랜스코딩 " + data.transcoding}/>{screening(integration_id)}</>,
      {sessions:"재생 세션", paused:"일시 정지", transcoding:"트랜스코딩"}, (data,{config}) => ({
        sessions:stat(data.playing + (config.include_paused ? data.paused : 0),config.include_paused ? "세션" : "재생 중"),
        paused:stat(data.paused,"일시 정지"), transcoding:stat(data.transcoding,"트랜스코딩"),
      })),
  },
} satisfies Module;
