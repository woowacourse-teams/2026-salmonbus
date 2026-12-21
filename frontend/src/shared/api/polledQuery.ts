import { useMemo, useState, useSyncExternalStore } from "react";
import {
  focusManager,
  hashKey,
  queryOptions,
  useIsFetching,
  useQueries,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { REQUEST_DISPOSED } from "./cancellation";
import type { ApiFailure, ApiResult, ApiSuccess } from "./client";
import { nextPollFrom, type PollDecision } from "./pollSchedule";
import { IDLE_RESOURCE, PENDING_RESOURCE, type PolledResource } from "./polledResource";

export interface PolledQuery<T> {
  queryKey: QueryKey;
  request: (signal: AbortSignal) => Promise<ApiResult<T>>;
  nextPoll?: (result: ApiResult<T>, latestSuccess: ApiSuccess<T> | null) => PollDecision;
}

export type PolledRequestState = "idle" | "loading" | "scheduled" | "stopped";

export interface PolledRequest<T> {
  resource: PolledResource<T>;
  requestState: PolledRequestState;
}

export interface PolledSnapshot<T> {
  success: ApiSuccess<T>;
  receivedAt: number;
}

interface PolledState<T> {
  data: PolledSnapshot<T> | undefined;
  error: ApiFailure | null;
}

const IDLE_QUERY_KEY: QueryKey = ["idle"];

function idleQuery<T>(): PolledQuery<T> {
  return { queryKey: IDLE_QUERY_KEY, request: () => Promise.resolve({ ok: false, failure: { kind: "aborted" } }) };
}

// TanStack Query는 사유 없이 abort()를 부른다. 실패 수집이 정상 취소로 알아보는 사유로 바꿔 넘긴다.
export function disposableSignalFrom(signal: AbortSignal): AbortSignal {
  const controller = new AbortController();
  if (signal.aborted) controller.abort(REQUEST_DISPOSED);
  else signal.addEventListener("abort", () => controller.abort(REQUEST_DISPOSED), { once: true });
  return controller.signal;
}

// TanStack Query는 reject된 Promise만 실패로 본다. requestJson은 실패를 값으로 돌려주므로 여기서 던진다.
export function snapshotFrom<T>(result: ApiResult<T>, receivedAt: number): PolledSnapshot<T> {
  if (!result.ok) throw result.failure;
  return { success: result, receivedAt };
}

export function pollDecisionFrom<T>(query: PolledQuery<T>, { data, error }: PolledState<T>): PollDecision | null {
  const nextPoll = query.nextPoll ?? nextPollFrom;
  if (error !== null) return nextPoll({ ok: false, failure: error }, data?.success ?? null);
  return data === undefined ? null : nextPoll(data.success, data.success);
}

export function resourceFrom<T>({ data, error }: PolledState<T>): PolledResource<T> {
  if (data === undefined) return error === null ? PENDING_RESOURCE : { status: "loadingError", failure: error };
  const latestSuccess = { body: data.success.body, clock: data.success.clock, receivedAt: data.receivedAt };
  return error === null
    ? { status: "success", latestSuccess, lifetime: data.success.lifetime }
    : { status: "refetchError", failure: error, latestSuccess };
}

export function requestStateFrom(
  fetching: boolean,
  focused: boolean,
  decision: PollDecision | null,
): PolledRequestState {
  if (fetching) return "loading";
  if (!focused) return "stopped";
  if (decision === null) return "loading";
  return decision.kind === "again" ? "scheduled" : "stopped";
}

// 다음 조회까지의 간격은 상태가 바뀐 시점에 한 번만 계산한다.
// TanStack Query는 렌더링할 때마다 간격을 다시 묻는다. 서버가 알려 준 시각까지 남은 시간처럼
// 시계에 기대는 규칙은 물을 때마다 값이 달라져서 타이머를 계속 다시 건다.
const pollDelays = new WeakMap<object, number | false>();

function pollDelayFrom<T>(query: PolledQuery<T>, state: PolledState<T>): number | false {
  const known = pollDelays.get(state);
  if (known !== undefined) return known;
  const decision = pollDecisionFrom(query, state);
  const delay = decision?.kind === "again" ? decision.delayMs : false;
  pollDelays.set(state, delay);
  return delay;
}

// 최종 멈춤이 실패라면 이 구독이 시작된 뒤에 난 실패일 때만 막는다.
// 캐시에 남은 이전 구독의 실패는 정류장을 다시 고르거나 화면에 다시 들어오면 새로 조회한다.
function stoppedForGood<T>(query: PolledQuery<T>, state: PolledState<T>, newErrors: number): boolean {
  const decision = pollDecisionFrom(query, state);
  if (decision?.kind !== "stop" || decision.final !== true) return false;
  return state.error === null || newErrors > 0;
}

/** errorsBefore는 구독을 시작할 때 캐시에 이미 쌓여 있던 실패 횟수다. */
export function polledQueryOptions<T>(query: PolledQuery<T>, active: boolean, errorsBefore = 0) {
  return queryOptions<PolledSnapshot<T>, ApiFailure>({
    queryKey: query.queryKey,
    queryFn: async ({ signal }) => snapshotFrom(await query.request(disposableSignalFrom(signal)), Date.now()),
    refetchInterval: ({ state }) => pollDelayFrom(query, state),
    retry: false,
    networkMode: "always",
    // networkMode가 always면 기본값이 꺼져 있어서 켠다.
    refetchOnReconnect: true,
    enabled: ({ state }) => active && !stoppedForGood(query, state, state.errorUpdateCount - errorsBefore),
  });
}

function useFocused(): boolean {
  return useSyncExternalStore(
    focusManager.subscribe,
    () => focusManager.isFocused(),
    () => true,
  );
}

export function usePolledResource<T>(query: PolledQuery<T> | null): PolledResource<T> {
  const client = useQueryClient();
  const focused = useFocused();
  const key = query === null ? null : hashKey(query.queryKey);
  const errorsNow = query === null ? 0 : (client.getQueryState(query.queryKey)?.errorUpdateCount ?? 0);
  const [session, setSession] = useState({ key, errorsBefore: errorsNow });
  if (session.key !== key) setSession({ key, errorsBefore: errorsNow });
  const errorsBefore = session.key === key ? session.errorsBefore : errorsNow;
  const { data, error } = useQuery(
    polledQueryOptions(query ?? idleQuery<T>(), query !== null && focused, errorsBefore),
  );
  // 데이터 없이 다시 조회하면 TanStack Query가 error를 비운다. 재시도 중에도 실패 화면을 유지하려고 직전 실패를 들고 있는다.
  const [held, setHeld] = useState<{ key: string; failure: ApiFailure } | null>(null);
  if (key === null || data !== undefined) {
    if (held !== null) setHeld(null);
  } else if (error !== null && (held?.key !== key || held.failure !== error)) {
    setHeld({ key, failure: error });
  }
  const failure = error ?? (held !== null && held.key === key ? held.failure : null);
  const resource = useMemo(() => resourceFrom({ data, error: failure }), [data, failure]);
  return query === null ? IDLE_RESOURCE : resource;
}

function resourcesFrom(results: readonly PolledState<unknown>[]): PolledResource<unknown>[] {
  return results.map(({ data, error }) => resourceFrom({ data, error }));
}

export function usePolledResources<T>(queries: readonly PolledQuery<T>[]): PolledResource<T>[] {
  const focused = useFocused();
  return useQueries({
    queries: queries.map((query) => polledQueryOptions(query, focused)),
    combine: resourcesFrom,
  }) as PolledResource<T>[];
}

export function usePolledRequestState<T>(query: PolledQuery<T> | null): PolledRequestState {
  const client = useQueryClient();
  const focused = useFocused();
  const queryKey = query?.queryKey ?? IDLE_QUERY_KEY;
  const fetching = useIsFetching({ queryKey, exact: true }) > 0;
  if (query === null) return "idle";
  const state = client.getQueryState<PolledSnapshot<T>, ApiFailure>(queryKey);
  const decision = state === undefined ? null : pollDecisionFrom(query, state);
  return requestStateFrom(fetching, focused, decision);
}

export function usePolledQuery<T>(query: PolledQuery<T> | null): PolledRequest<T> {
  return { resource: usePolledResource(query), requestState: usePolledRequestState(query) };
}

/** 진행 중인 요청은 버리고 넘긴 query.request로 지금 다시 조회한다. */
export function refetchPolledQuery<T>(client: QueryClient, query: PolledQuery<T>): void {
  void client
    .cancelQueries({ queryKey: query.queryKey, exact: true })
    .then(() => client.fetchQuery({ ...polledQueryOptions(query, true), staleTime: 0 }))
    .catch(() => undefined);
}

/** 키가 queryKey로 시작하는 조회를 모두 다시 받는다. 진행 중인 요청은 쓰기 전의 응답일 수 있어서 먼저 버린다. */
export function reloadPolledQueries(client: QueryClient, queryKey: QueryKey): void {
  void client.cancelQueries({ queryKey }).then(() => client.invalidateQueries({ queryKey }));
}

export function updatePolledBody<T>(client: QueryClient, query: PolledQuery<T>, next: (body: T) => T): void {
  // 진행 중인 조회가 쓰기 전의 응답으로 이 변경을 덮어쓰지 않게 먼저 취소한다.
  void client.cancelQueries({ queryKey: query.queryKey, exact: true });
  client.setQueryData<PolledSnapshot<T>>(query.queryKey, (snapshot) =>
    snapshot === undefined
      ? snapshot
      : { ...snapshot, success: { ...snapshot.success, body: next(snapshot.success.body) } },
  );
}

export function usePolledBodyUpdate(): <T>(query: PolledQuery<T>, next: (body: T) => T) => void {
  const client = useQueryClient();
  return (query, next) => updatePolledBody(client, query, next);
}

export function usePolledRefetch(): <T>(query: PolledQuery<T>) => void {
  const client = useQueryClient();
  return (query) => refetchPolledQuery(client, query);
}
