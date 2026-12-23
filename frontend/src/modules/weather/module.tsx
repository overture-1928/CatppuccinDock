import { CloudSun } from "lucide-react";
import { z } from "zod";
import type { Module } from "../../features/widgets/contracts";
import { request } from "../../shared/core/api";
import { Reading, stat } from "../../features/widgets/Readings";

export const weather = z.object({
  available: z.boolean(), temperature: z.number().optional(), location: z.string().optional(),
  scale: z.string().optional(), resolved_location: z.string().optional(), observed_at:z.string().nullish(),
});
export default {
  id: "weather", version: 1,
  widgets: {
    "weather.current": {
      icon: CloudSun,
      summary: {
        fields:{temperature:"기온", location:"지역", observed:"현지 관측 시각"},
        values(value) {
          const data = weather.parse(value);
          return data.available ? {temperature:stat(data.temperature,"°"+(data.scale ?? "C")),
            location:data.resolved_location || data.location || "지역 미지정",
            observed:data.observed_at?.replace("T"," ") || "관측 시각 미제공"} : null;
        },
      },
      schemaVersion: 1,
      dataKey: () => "weather",
      load: (_, signal) => request("weather", weather, { signal }),
      render(value) {
        const data = weather.parse(value);
        return data.available && data.temperature != null
          ? <><Reading value={data.temperature} unit={"°" + (data.scale ?? "C")} label={data.resolved_location || data.location}/>
              {data.observed_at && <p>현지 관측 시각 · {data.observed_at.replace("T"," ")}</p>}
              <p className="widget-attribution"><a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a>
                {" · "}<a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">GeoNames</a></p>
            </>
          : <p>날씨를 불러올 수 없어요.</p>;
      },
    },
  },
} satisfies Module;
