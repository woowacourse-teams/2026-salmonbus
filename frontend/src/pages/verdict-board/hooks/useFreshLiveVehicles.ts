import { useEffect, useState } from "react";
import type { LatestSuccess, PolledResource } from "@/shared/api/polledResource";
import type { RouteWatch, Vehicle } from "@/shared/api/routeForecast.types";

export const DEFAULT_LIVE_MOTION_DURATION_MS = 20_000;
const MIN_LIVE_MOTION_DURATION_MS = 5_000;
// 렌더마다 새 빈 배열을 만들면 마커 계산과 이동 효과가 매번 다시 돈다.
const NO_VEHICLES: readonly Vehicle[] = [];

export function expiredAtReceiptOf(latestSuccess: LatestSuccess<RouteWatch>): boolean {
  const staleAtMillis = Date.parse(latestSuccess.body.staleAt);
  const referenceAtReceipt = latestSuccess.clock?.servedAt ?? latestSuccess.receivedAt;
  return Number.isNaN(staleAtMillis) || staleAtMillis <= referenceAtReceipt;
}

function observationKeyOf({ route, staleAt }: RouteWatch): string {
  return JSON.stringify([route.id, route.referenceVersionId, staleAt]);
}

function remainingFreshMsOf({ body, clock }: LatestSuccess<RouteWatch>): number {
  const staleAtMillis = Date.parse(body.staleAt);
  return Number.isNaN(staleAtMillis) ? 0 : Math.max(0, staleAtMillis - (clock?.now() ?? Date.now()));
}

export function useFreshLiveVehicles(latestSuccess: LatestSuccess<RouteWatch> | null): {
  vehicles: readonly Vehicle[];
  expired: boolean;
} {
  const observationKey = latestSuccess === null ? null : observationKeyOf(latestSuccess.body);
  // 캐시에서 꺼낸 응답은 이미 만료됐을 수 있다. 타이머를 기다리면 첫 화면에 만료된 예보가 보인다.
  const [expiredObservationKey, setExpiredObservationKey] = useState(() =>
    latestSuccess !== null && remainingFreshMsOf(latestSuccess) === 0 ? observationKey : null,
  );

  useEffect(() => {
    if (latestSuccess === null) return;
    const expiryTimer = window.setTimeout(
      () => setExpiredObservationKey(observationKeyOf(latestSuccess.body)),
      remainingFreshMsOf(latestSuccess),
    );

    return () => window.clearTimeout(expiryTimer);
  }, [latestSuccess]);

  if (latestSuccess === null) {
    return { vehicles: NO_VEHICLES, expired: false };
  }

  const expired = expiredAtReceiptOf(latestSuccess) || expiredObservationKey === observationKey;
  return {
    vehicles: expired ? NO_VEHICLES : latestSuccess.body.vehicles,
    expired,
  };
}

export function liveMotionDurationOf(resource: PolledResource<RouteWatch>): number {
  if (resource.status !== "success" || resource.lifetime.noStore || resource.lifetime.maxAgeSeconds === null) {
    return DEFAULT_LIVE_MOTION_DURATION_MS;
  }

  const remainingFreshSeconds = Math.max(0, resource.lifetime.maxAgeSeconds - resource.lifetime.ageSeconds);
  return Math.max(MIN_LIVE_MOTION_DURATION_MS, remainingFreshSeconds * 1_000);
}
