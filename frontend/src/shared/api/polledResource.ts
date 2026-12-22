import type { ApiFailure } from "./client";
import type { CacheLifetime } from "./cacheControl";
import type { ReferenceClock } from "./referenceClock";

export interface LatestSuccess<T> {
  body: T;
  clock: ReferenceClock | null;
  receivedAt: number;
}

export type PolledResource<T> =
  | { status: "idle" }
  | { status: "pending" }
  | { status: "loadingError"; failure: ApiFailure }
  | { status: "success"; latestSuccess: LatestSuccess<T>; lifetime: CacheLifetime }
  | { status: "refetchError"; failure: ApiFailure; latestSuccess: LatestSuccess<T> };

export const IDLE_RESOURCE: PolledResource<never> = { status: "idle" };

export const PENDING_RESOURCE: PolledResource<never> = { status: "pending" };

export function latestSuccessOf<T>(resource: PolledResource<T>): LatestSuccess<T> | null {
  return resource.status === "success" || resource.status === "refetchError" ? resource.latestSuccess : null;
}
