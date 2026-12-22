import { describe, expect, it } from "@jest/globals";
import type { ApiFailure } from "./client";
import { latestSuccessOf, IDLE_RESOURCE, PENDING_RESOURCE, type PolledResource } from "./polledResource";

const lifetime = { noStore: false, maxAgeSeconds: 15, ageSeconds: 0 };
const networkFailure: ApiFailure = { kind: "network", cause: new Error("offline") };

describe("latestSuccessOf", () => {
  const latestSuccess = { body: "보드A", clock: null, receivedAt: 1_000 };

  it.each<[string, PolledResource<string>]>([
    ["idle", IDLE_RESOURCE],
    ["pending", PENDING_RESOURCE],
    ["loadingError", { status: "loadingError", failure: networkFailure }],
  ])("%s 상태에서는 성공한 적이 없어 null을 돌려준다", (_status, resource) => {
    expect(latestSuccessOf(resource)).toBeNull();
  });

  it.each<[string, PolledResource<string>]>([
    ["success", { status: "success", latestSuccess, lifetime }],
    ["refetchError", { status: "refetchError", failure: networkFailure, latestSuccess }],
  ])("%s 상태에서는 가장 최근 성공을 돌려준다", (_status, resource) => {
    expect(latestSuccessOf(resource)).toEqual(latestSuccess);
  });
});
