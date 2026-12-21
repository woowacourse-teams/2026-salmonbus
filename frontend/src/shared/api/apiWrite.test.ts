import { describe, expect, it } from "@jest/globals";
import { MutationObserver, QueryClient, onlineManager } from "@tanstack/react-query";
import { apiWriteOptions } from "./apiWrite";
import type { ApiFailure, ApiResult, ApiSuccess } from "./client";

const SAVED: ApiSuccess<null> = {
  ok: true,
  body: null,
  status: 204,
  requestId: null,
  clock: null,
  lifetime: { noStore: true, ageSeconds: 0, maxAgeSeconds: null },
};
const TIMEOUT: ApiFailure = { kind: "timeout" };

function observed(onSuccess: () => void) {
  const client = new QueryClient();
  client.mount();
  const observer = new MutationObserver(client, apiWriteOptions<string>(onSuccess));
  const unsubscribe = observer.subscribe(() => undefined);
  return { client, observer, unsubscribe };
}

describe("apiWriteOptions", () => {
  it("쓰기가 성공하면 onSuccess를 부르고 그 호출에 성공을 알린다", async () => {
    const calls: string[] = [];
    const { client, observer } = observed(() => calls.push("onSuccess"));
    await observer.mutate(
      { operation: () => Promise.resolve(SAVED), label: "saveFavorite" },
      { onSuccess: () => calls.push("settled:true"), onError: () => calls.push("settled:false") },
    );
    expect(calls).toEqual(["onSuccess", "settled:true"]);
    expect(observer.getCurrentResult().isPending).toBe(false);
    client.unmount();
  });

  it("요청 함수가 돌려준 실패를 error로 바꾸고 어떤 쓰기였는지 남긴다", async () => {
    const calls: string[] = [];
    const { client, observer } = observed(() => calls.push("onSuccess"));
    const failed: ApiResult<null> = { ok: false, failure: TIMEOUT };
    await observer
      .mutate(
        { operation: () => Promise.resolve(failed), label: "deleteGroup" },
        { onSuccess: () => calls.push("settled:true"), onError: () => calls.push("settled:false") },
      )
      .catch(() => undefined);
    const result = observer.getCurrentResult();
    expect(calls).toEqual(["settled:false"]);
    expect(result.error).toBe(TIMEOUT);
    expect(result.variables?.label).toBe("deleteGroup");
    client.unmount();
  });

  it("구독이 끊긴 뒤에 끝난 쓰기는 onSuccess만 부르고 그 호출에는 알리지 않는다", async () => {
    const calls: string[] = [];
    const { client, observer, unsubscribe } = observed(() => calls.push("onSuccess"));
    let finish: (result: ApiResult<null>) => void = () => undefined;
    const response = new Promise<ApiResult<null>>((resolve) => {
      finish = resolve;
    });
    const pending = observer.mutate(
      { operation: () => response, label: "saveFavorite" },
      { onSuccess: () => calls.push("settled:true"), onError: () => calls.push("settled:false") },
    );
    unsubscribe();
    finish(SAVED);
    await pending;
    expect(calls).toEqual(["onSuccess"]);
    client.unmount();
  });

  it("오프라인에서도 요청 함수를 부른다", async () => {
    const { client, observer } = observed(() => undefined);
    onlineManager.setOnline(false);
    let requested = false;
    try {
      await observer.mutate({
        operation: () => {
          requested = true;
          return Promise.resolve(SAVED);
        },
        label: "saveFavorite",
      });
    } finally {
      onlineManager.setOnline(true);
    }
    expect(requested).toBe(true);
    client.unmount();
  });
});
