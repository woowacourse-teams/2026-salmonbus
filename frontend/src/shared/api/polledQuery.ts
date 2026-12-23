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
import { IDLE_RESOURCE, PENDING_RESOURCE, type LatestSuccess, type PolledResource } from "./polledResource";

export interface PolledQuery<T> {
  queryKey: QueryKey;
  request: (signal: AbortSignal) => Promise<ApiResult<T>>;
  nextPoll?: (result: ApiResult<T>, latestSuccess: ApiSuccess<T> | null) => PollDecision;
  /** true를 돌려주는 실패가 오면 캐시의 직전 성공을 버린다. 다음에 성공할 때까지 이전 응답을 보여 주지 않는다. */
  discardsSuccess?: (failure: ApiFailure) => boolean;
  /** 켜면 다음 조회 시각이 지난 응답을 새로 들어온 화면에 보여 주지 않는다. 버스 위치처럼 금방 틀려지는 응답에 켠다. */
  expiresAtNextPoll?: boolean;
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

// setQueryData는 undefined를 무시해서 성공 데이터를 지우지 못한다.
function discardSuccess(client: QueryClient, queryKey: QueryKey, failure: ApiFailure): void {
  client
    .getQueryCache()
    .find<unknown, ApiFailure>({ queryKey, exact: true })
    ?.setState({ data: undefined, dataUpdatedAt: 0, error: failure, status: "error" });
}

/** errorsBefore는 구독을 시작할 때 캐시에 이미 쌓여 있던 실패 횟수다. */
export function polledQueryOptions<T>(query: PolledQuery<T>, active: boolean, errorsBefore = 0) {
  return queryOptions<PolledSnapshot<T>, ApiFailure>({
    queryKey: query.queryKey,
    queryFn: async ({ client, queryKey, signal }) => {
      const result = await query.request(disposableSignalFrom(signal));
      // 취소는 직전 성공이 틀렸다는 뜻이 아니라서 버리지 않는다.
      if (!result.ok && !signal.aborted && query.discardsSuccess?.(result.failure))
        discardSuccess(client, queryKey, result.failure);
      return snapshotFrom(result, Date.now());
    },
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

type HeldFailures = ReadonlyMap<string, ApiFailure>;
const NO_HELD_FAILURES: HeldFailures = new Map();

/** 바뀐 것이 없으면 previous를 그대로 돌려준다. */
export function heldFailuresFrom(
  previous: HeldFailures,
  keys: readonly string[],
  states: readonly PolledState<unknown>[],
): HeldFailures {
  const next = new Map<string, ApiFailure>();
  keys.forEach((key, index) => {
    const state = states[index];
    if (state === undefined || state.data !== undefined) return;
    const failure = state.error ?? previous.get(key);
    if (failure !== undefined) next.set(key, failure);
  });
  const unchanged = next.size === previous.size && [...next].every(([key, failure]) => previous.get(key) === failure);
  return unchanged ? previous : next;
}

// 데이터 없이 다시 조회하면 TanStack Query가 error를 비운다. 재시도 중에도 실패 화면을 유지하려고 직전 실패를 들고 있는다.
function useHeldFailures(keys: readonly string[], states: readonly PolledState<unknown>[]): HeldFailures {
  const [held, setHeld] = useState(NO_HELD_FAILURES);
  const next = heldFailuresFrom(held, keys, states);
  if (next !== held) setHeld(next);
  return next;
}

/** 구독을 시작할 때 캐시에 있던 응답이 이미 다음 조회 시각을 넘겼으면 그 응답을 돌려준다. */
export function outdatedSnapshotOf<T>(
  query: PolledQuery<T>,
  state: PolledState<T>,
  now: number,
): PolledSnapshot<T> | null {
  if (query.expiresAtNextPoll !== true || state.data === undefined) return null;
  if (state.error !== null) return state.data;
  const delay = pollDelayFrom(query, state);
  return delay !== false && state.data.receivedAt + delay <= now ? state.data : null;
}

/** 화면 하나가 조회 하나를 구독하는 동안의 기록. 조회가 바뀌면 새로 시작한다. */
export interface PollSession {
  key: string | null;
  errorsBefore: number;
  /** 화면이 숨을 때까지 쌓인 실패 횟수. 보이는 동안에는 null이다. */
  errorsWhenHidden: number | null;
  outdated: PolledSnapshot<unknown> | null;
}

export function nextPollSession(
  previous: PollSession | null,
  key: string | null,
  focused: boolean,
  errors: number,
  outdatedNow: () => PolledSnapshot<unknown> | null,
): PollSession {
  const session =
    previous?.key === key ? previous : { key, errorsBefore: errors, errorsWhenHidden: null, outdated: outdatedNow() };
  if (!focused) return session.errorsWhenHidden === null ? { ...session, errorsWhenHidden: errors } : session;
  if (session.errorsWhenHidden === null) return session;
  // 숨은 동안 난 실패는 최종 멈춤으로 치지 않는다. 돌아오면 다시 조회한다.
  const errorsBefore = errors > session.errorsWhenHidden ? errors : session.errorsBefore;
  return { ...session, errorsBefore, errorsWhenHidden: null };
}

function usePollSession<T>(query: PolledQuery<T> | null, key: string | null, focused: boolean): PollSession {
  const client = useQueryClient();
  const state = query === null ? undefined : client.getQueryState<PolledSnapshot<T>, ApiFailure>(query.queryKey);
  const nextFrom = (previous: PollSession | null) =>
    nextPollSession(previous, key, focused, state?.errorUpdateCount ?? 0, () =>
      query === null || state === undefined ? null : outdatedSnapshotOf(query, state, Date.now()),
    );
  const [stored, setStored] = useState(() => nextFrom(null));
  const session = nextFrom(stored);
  if (session !== stored) setStored(session);
  return session;
}

export function usePolledResource<T>(query: PolledQuery<T> | null): PolledResource<T> {
  return usePolledResourceWithMeta(query).resource;
}

export function usePolledResourceWithMeta<T>(query: PolledQuery<T> | null): {
  resource: PolledResource<T>;
  /** 이번 구독에서 마지막으로 완료한 조회가 성공했을 때만 그 응답을 돌려준다. */
  freshSuccess: LatestSuccess<T> | null;
} {
  const focused = useFocused();
  const key = query === null ? null : hashKey(query.queryKey);
  const { errorsBefore, outdated } = usePollSession(query, key, focused);
  const {
    data: cached,
    error,
    isFetchedAfterMount,
  } = useQuery(polledQueryOptions(query ?? idleQuery<T>(), query !== null && focused, errorsBefore));
  const data = cached === outdated ? undefined : cached;
  const held = useHeldFailures(key === null ? [] : [key], [{ data, error }]);
  const failure = error ?? (key === null ? null : (held.get(key) ?? null));
  const resource = useMemo(() => resourceFrom({ data, error: failure }), [data, failure]);
  if (query === null) return { resource: IDLE_RESOURCE, freshSuccess: null };

  // 실패해도 isFetchedAfterMount는 true가 되고, 캐시에는 이전 구독의 성공 응답이 남을 수 있다.
  const freshSuccess = isFetchedAfterMount && resource.status === "success" ? resource.latestSuccess : null;
  return { resource, freshSuccess };
}

function statesFrom(results: readonly PolledState<unknown>[]): PolledState<unknown>[] {
  return results.map(({ data, error }) => ({ data, error }));
}

export function usePolledResources<T>(queries: readonly PolledQuery<T>[]): PolledResource<T>[] {
  const focused = useFocused();
  const states = useQueries({
    queries: queries.map((query) => polledQueryOptions(query, focused)),
    combine: statesFrom,
  }) as PolledState<T>[];
  const keys = useMemo(() => queries.map((query) => hashKey(query.queryKey)), [queries]);
  const held = useHeldFailures(keys, states);
  return useMemo(
    () =>
      states.map(({ data, error }, index) =>
        resourceFrom({ data, error: error ?? held.get(keys[index] ?? "") ?? null }),
      ),
    [states, held, keys],
  );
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

/**
 * 키가 queryKey로 시작하는 조회를 모두 다시 받는다. 진행 중인 요청은 쓰기 전의 응답일 수 있어서 먼저 버린다.
 * 보고 있는 화면이 없는 조회는 캐시에서 지운다. 남겨 두면 다음에 들어올 때 쓰기 전의 응답이 먼저 보인다.
 */
export function reloadPolledQueries(client: QueryClient, queryKey: QueryKey): void {
  void client.cancelQueries({ queryKey }).then(() => {
    client.removeQueries({ queryKey, type: "inactive" });
    return client.invalidateQueries({ queryKey });
  });
}

export function updatePolledBody<T>(client: QueryClient, query: PolledQuery<T>, next: (body: T) => T): void {
  const filters = { queryKey: query.queryKey, exact: true };
  const fetching = client.isFetching(filters) > 0;
  // 진행 중인 조회가 쓰기 전의 응답으로 이 변경을 덮어쓰지 않게 먼저 취소한다.
  const cancelled = client.cancelQueries(filters);
  client.setQueryData<PolledSnapshot<T>>(query.queryKey, (snapshot) =>
    snapshot === undefined
      ? snapshot
      : { ...snapshot, success: { ...snapshot.success, body: next(snapshot.success.body) } },
  );
  // 취소한 조회가 받아 오려던 최신 응답을 대신 받는다.
  if (fetching) void cancelled.then(() => client.invalidateQueries(filters));
}

export function usePolledBodyUpdate(): <T>(query: PolledQuery<T>, next: (body: T) => T) => void {
  const client = useQueryClient();
  return (query, next) => updatePolledBody(client, query, next);
}

export function usePolledRefetch(): <T>(query: PolledQuery<T>) => void {
  const client = useQueryClient();
  return (query) => refetchPolledQuery(client, query);
}
