import { useState } from "react";
import type { ApiResult } from "@/shared/api/client";
import { usePolledQuery, usePolledRefetch, type PolledQuery } from "@/shared/api/polledQuery";
import { latestSuccessOf } from "@/shared/api/polledResource";
import { isRecord } from "@/shared/utils/valueGuards";
import type { Point } from "./homeMapData";

interface WeatherReading {
  temperature: number;
  code: number;
  time: string;
  isDay: boolean;
  precipitationProbability: number | null;
}

export interface Weather extends Omit<WeatherReading, "precipitationProbability"> {
  hourly: WeatherReading[];
}

function precipitationProbabilityFrom(value: unknown): number | null {
  return typeof value === "number" && value >= 0 && value <= 100 ? value : null;
}

function weatherFrom(value: unknown): Weather {
  if (!isRecord(value) || !isRecord(value.current)) throw new Error("날씨 응답 형식 오류");
  const current = value.current;
  if (
    typeof current.temperature_2m !== "number" ||
    !Number.isFinite(current.temperature_2m) ||
    typeof current.weather_code !== "number" ||
    typeof current.time !== "string" ||
    !Number.isFinite(Date.parse(current.time + "+09:00")) ||
    (current.is_day !== 0 && current.is_day !== 1)
  )
    throw new Error("날씨 값 오류");
  const hourly = isRecord(value.hourly) ? value.hourly : null;
  const times = Array.isArray(hourly?.time) ? hourly.time : [];
  const probabilities = Array.isArray(hourly?.precipitation_probability) ? hourly.precipitation_probability : [];
  const temperatures = Array.isArray(hourly?.temperature_2m) ? hourly.temperature_2m : [];
  const codes = Array.isArray(hourly?.weather_code) ? hourly.weather_code : [];
  const daylight = Array.isArray(hourly?.is_day) ? hourly.is_day : [];
  return {
    temperature: current.temperature_2m,
    code: current.weather_code,
    time: current.time + "+09:00",
    isDay: current.is_day === 1,
    hourly: times.flatMap((time, index) => {
      const temperature: unknown = temperatures[index];
      const code: unknown = codes[index];
      const day: unknown = daylight[index];
      if (
        typeof time !== "string" ||
        !Number.isFinite(Date.parse(time + "+09:00")) ||
        typeof temperature !== "number" ||
        !Number.isFinite(temperature) ||
        typeof code !== "number" ||
        !Number.isFinite(code) ||
        (day !== 0 && day !== 1)
      )
        return [];
      return [
        {
          time: time + "+09:00",
          temperature,
          code,
          isDay: day === 1,
          precipitationProbability: precipitationProbabilityFrom(probabilities[index]),
        },
      ];
    }),
  };
}

export type WeatherKind = "sun" | "night" | "cloud" | "fog" | "rain" | "snow" | "thunder" | "unknown";

export function weatherCondition({ code, isDay }: Pick<WeatherReading, "code" | "isDay">): {
  label: string;
  kind: WeatherKind;
} {
  if (code === 0 || code === 1) return { label: code === 0 ? "맑음" : "대체로 맑음", kind: isDay ? "sun" : "night" };
  if (code === 2 || code === 3) return { label: code === 2 ? "구름 조금" : "흐림", kind: "cloud" };
  if (code === 45 || code === 48) return { label: "안개", kind: "fog" };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { label: "눈", kind: "snow" };
  if (code >= 95) return { label: "뇌우", kind: "thunder" };
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return { label: "비", kind: "rain" };
  return { label: "날씨 정보 확인 중", kind: "unknown" };
}

const WEATHER_TIMEOUT_MS = 10_000;

async function fetchHomeWeather(longitude: string, latitude: string, signal: AbortSignal): Promise<ApiResult<Weather>> {
  const params = new URLSearchParams({
    longitude,
    latitude,
    current: "temperature_2m,weather_code,is_day",
    hourly: "temperature_2m,weather_code,is_day,precipitation_probability",
    timezone: "Asia/Seoul",
    forecast_days: "2",
  });
  const controller = new AbortController();
  const forwardAbort = () => controller.abort(signal.reason);
  signal.addEventListener("abort", forwardAbort, { once: true });
  const timeout = window.setTimeout(() => controller.abort(), WEATHER_TIMEOUT_MS);
  try {
    const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, {
      signal: controller.signal,
      credentials: "omit",
      cache: "no-cache",
    });
    if (!response.ok) return { ok: false, failure: { kind: "malformed", status: response.status, requestId: null } };
    return {
      ok: true,
      body: weatherFrom(await response.json()),
      status: response.status,
      requestId: null,
      clock: null,
      lifetime: { noStore: true, maxAgeSeconds: null, ageSeconds: 0 },
    };
  } catch (cause) {
    return { ok: false, failure: signal.aborted ? { kind: "aborted" } : { kind: "network", cause } };
  } finally {
    window.clearTimeout(timeout);
    signal.removeEventListener("abort", forwardAbort);
  }
}

function homeWeatherQuery([longitude, latitude]: Point): PolledQuery<Weather> {
  const [x, y] = [longitude.toFixed(3), latitude.toFixed(3)];
  return {
    queryKey: ["homeWeather", x, y],
    request: (signal) => fetchHomeWeather(x, y, signal),
    nextPoll: () => ({ kind: "stop" }),
  };
}

export function useHomeWeather(point: Point) {
  const { resource, requestState } = usePolledQuery(homeWeatherQuery(point));
  const refetch = usePolledRefetch();
  const [refreshed, setRefreshed] = useState(false);
  const current = latestSuccessOf(resource)?.body ?? null;
  // 위치가 바뀌어 새 날씨를 기다리는 동안에도 배경은 직전 날씨로 그린다.
  const [lastWeather, setLastWeather] = useState<Weather | null>(null);
  if (current !== null && current !== lastWeather) setLastWeather(current);
  // 직접 새로고침한 조회가 실패하면 이전 날씨 대신 실패를 알린다.
  const refreshFailed = refreshed && resource.status === "refetchError";
  const shown = current ?? lastWeather;
  return {
    weather: refreshFailed ? null : current,
    backgroundKind: shown ? weatherCondition(shown).kind : undefined,
    loading: resource.status === "pending" || requestState === "loading",
    refresh: (next: Point) => {
      setRefreshed(true);
      refetch(homeWeatherQuery(next));
    },
  };
}
