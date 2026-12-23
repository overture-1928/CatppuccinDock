import { useEffect, useRef } from "react";
import { useFormState, classes } from "../../shared/core/forms";
import { CloudSun, RefreshCw } from "lucide-react";
import { api } from "../../shared/lib/api.js";
import WidgetPanel from "./WidgetPanel";
export default function WeatherWidget(props) {
  const ui = useFormState(() => ({
    weather: null,
    loading: false,
  }));
  const runtime = useRef({
    timer: undefined,
    disposed: false,
  }).current;
  async function load(manual = false) {
    if (ui.loading) return;
    ui.loading = true;
    const started = Date.now();
    try {
      ui.weather = await api(
        manual ? "weather/refresh" : "weather",
        manual
          ? {
              method: "POST",
            }
          : {},
      );
    } catch {
      ui.weather = {
        available: false,
        message: "온도를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.",
      };
    } finally {
      // Keep the refresh feedback perceptible even when the response is cached.
      if (manual && Date.now() - started < 400)
        await new Promise((resolve) => setTimeout(resolve, 400 - (Date.now() - started)));
      ui.loading = false;
      clearTimeout(runtime.timer);
      if (!runtime.disposed) runtime.timer = setTimeout(() => load(), ui.weather?.available ? 600_000 : 60_000);
    }
  }
  useEffect(() => {
    runtime.disposed = false;
    load();
    return () => {
      runtime.disposed = true;
      clearTimeout(runtime.timer);
    };
  }, []);
  const temperature = ui.loading && !ui.weather
    ? "조회 중…"
    : ui.weather?.available
      ? `${Math.round(ui.weather.temperature)}°${ui.weather.scale}`
      : "조회 불가";
  return (
    <WidgetPanel
      label="날씨 정보"
      inert={props.inert}
      className="weather-anchor"
      trigger={({ open, pinned, togglePin }) => (
        <button
          aria-label={`날씨 새로고침 · ${props.config.location} · ${temperature}`}
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-busy={ui.loading}
          aria-pressed={pinned}
          className="statusbar-widget weather-widget"
          onClick={() => {
            togglePin();
            if (!pinned) load(true);
          }}
        >
          <CloudSun size={16} />
          <span aria-live="polite">
            <span className="weather-city">{props.config.location}{" · "}</span>
            {temperature}
          </span>
          <RefreshCw
            size={13}
            className={classes({
              "widget-spinning": ui.loading,
            })}
          />
        </button>
      )}
    >
      <div className="widget-panel-heading">
        <strong>날씨</strong>
        <CloudSun size={18} />
      </div>
      <p className="weather-location">{ui.weather?.resolved_location || props.config.location}</p>
      <p className="weather-temperature">
        {ui.weather?.available ? `${Math.round(ui.weather.temperature)}°${ui.weather.scale}` : "조회 불가"}
      </p>
      {!ui.weather?.available ? (
        <p className="widget-detail">{ui.loading ? "온도를 조회하고 있어요." : ui.weather?.message || "지금은 날씨 정보를 받을 수 없습니다."}</p>
      ) : null}
      {ui.weather?.observed_at ? (
        <p className="widget-detail">
          {"관측 시간 · "}
          {ui.weather.observed_at.replace("T", " ")}
          {" (현지)"}
        </p>
      ) : null}
      <p className="widget-detail">{ui.weather?.available ? "10분마다 자동 갱신" : "1분 뒤 자동 재시도"} · 수동 갱신은 1분 간격</p>
      <button
        aria-disabled={ui.loading}
        className="calendar-reset"
        onClick={() => {
          load(true);
        }}
      >
        <RefreshCw
          size={13}
          className={classes({
            "widget-spinning": ui.loading,
          })}
        />
        {ui.loading ? "새로고침 중…" : "지금 새로고침"}
      </button>
      <p className="widget-attribution">
        <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">
          Open-Meteo
        </a>
        {" · "}
        <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">
          GeoNames
        </a>
      </p>
    </WidgetPanel>
  );
}
