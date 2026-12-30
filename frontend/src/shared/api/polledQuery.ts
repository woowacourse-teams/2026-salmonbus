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
  /** 이 함수가 true를 반환하면 캐시에서 직전 성공 응답을 삭제하고 다음 조회가 성공할 때까지 이전 결과를 표시하지 않는다. */
  discardsSuccess?: (failure: ApiFailure) => boolean;
  /** 버스 위치처럼 자주 바뀌는 정보는 화면 진입 시 다음 조회 예정 시각이 지난 캐시를 표시하지 않도록 설정한다. */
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

// TanStack Query는 abort()에 취소 사유를 전달하지 않는다. 오류 수집기가 정상 취소를 구분하도록 REQUEST_DISPOSED를 전달한다.
export function disposableSignalFrom(signal: AbortSignal): AbortSignal {
  const controller = new AbortController();
  if (signal.aborted) controller.abort(REQUEST_DISPOSED);
  else signal.addEventListener("abort", () => controller.abort(REQUEST_DISPOSED), { once: true });
  return controller.signal;
}

// TanStack Query가 요청 실패를 감지하려면 Promise가 거부되어야 하므로 requestJson이 반환한 실패 값을 예외로 던진다.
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

// TanStack Query는 렌더링할 때마다 조회 간격을 계산하는 함수를 호출한다.
// 서버가 지정한 시각까지 남은 시간은 매번 달라지므로 타이머가 계속 초기화될 수 있다.
// 이를 막기 위해 조회 상태가 바뀔 때만 간격을 다시 계산한다.
const pollDelays = new WeakMap<object, number | false>();

function pollDelayFrom<T>(query: PolledQuery<T>, state: PolledState<T>): number | false {
  const known = pollDelays.get(state);
  if (known !== undefined) return known;
  const decision = pollDecisionFrom(query, state);
  const delay = decision?.kind === "again" ? decision.delayMs : false;
  pollDelays.set(state, delay);
  return delay;
}

// 오류로 폴링을 중단하는 조건은 이번 구독에서 발생한 오류에만 적용한다.
// 이전 구독의 실패 기록이 남아 있어도 정류장을 다시 선택하거나 화면에 재진입하면 조회를 재개한다.
function stoppedForGood<T>(query: PolledQuery<T>, state: PolledState<T>, newErrors: number): boolean {
  const decision = pollDecisionFrom(query, state);
  if (decision?.kind !== "stop" || decision.final !== true) return false;
  return state.error === null || newErrors > 0;
}

// setQueryData는 undefined를 무시하므로 캐시에서 성공 응답을 삭제하려면 쿼리 상태를 직접 변경해야 한다.
function discardSuccess(client: QueryClient, queryKey: QueryKey, failure: ApiFailure): void {
  client
    .getQueryCache()
    .find<unknown, ApiFailure>({ queryKey, exact: true })
    ?.setState({ data: undefined, dataUpdatedAt: 0, error: failure, status: "error" });
}

/** errorsBefore는 구독을 시작할 때 캐시에 기록된 누적 실패 횟수다. */
export function polledQueryOptions<T>(query: PolledQuery<T>, active: boolean, errorsBefore = 0) {
  return queryOptions<PolledSnapshot<T>, ApiFailure>({
    queryKey: query.queryKey,
    queryFn: async ({ client, queryKey, signal }) => {
      const result = await query.request(disposableSignalFrom(signal));
      // 요청이 취소돼도 이전 응답은 여전히 유효할 수 있어 캐시에 남긴다.
      if (!result.ok && !signal.aborted && query.discardsSuccess?.(result.failure))
        discardSuccess(client, queryKey, result.failure);
      return snapshotFrom(result, Date.now());
    },
    refetchInterval: ({ state }) => pollDelayFrom(query, state),
    retry: false,
    networkMode: "always",
    // networkMode가 always이면 재연결 시 자동 조회가 기본적으로 꺼지므로 refetchOnReconnect를 명시적으로 활성화한다.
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

/** 실패 내역이 같으면 기존 Map을 반환해 참조를 유지한다. */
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

// 캐시된 데이터 없이 재조회하면 TanStack Query가 error를 초기화한다.
// 재시도 중에도 오류 화면을 유지하려고 마지막 오류를 별도로 저장한다.
function useHeldFailures(keys: readonly string[], states: readonly PolledState<unknown>[]): HeldFailures {
  const [held, setHeld] = useState(NO_HELD_FAILURES);
  const next = heldFailuresFrom(held, keys, states);
  if (next !== held) setHeld(next);
  return next;
}

/** expiresAtNextPoll이 활성화된 경우 구독 시작 시 오류가 있거나 다음 조회 시각이 지난 캐시 응답을 반환한다. */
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

/** 화면별 구독 상태를 기록한다. 쿼리 키가 바뀌면 기록을 초기화한다. */
export interface PollSession {
  key: string | null;
  errorsBefore: number;
  /** 화면이 숨겨진 시점의 누적 실패 횟수다. 화면이 보이는 동안에는 null이다. */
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
  // 화면이 숨겨진 동안 발생한 오류로 폴링이 중단되지 않도록 복귀 시 실패 횟수의 기준을 갱신한다.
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
  return usePolledSubscription(query).resource;
}

export function usePolledSubscription<T>(query: PolledQuery<T> | null): {
  resource: PolledResource<T>;
  /** 이번 구독에서 마지막으로 완료된 요청이 성공한 경우에만 해당 응답을 반환한다. */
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

/** 진행 중인 요청을 취소하고 인자로 받은 query.request로 즉시 다시 조회한다. */
export function refetchPolledQuery<T>(client: QueryClient, query: PolledQuery<T>): void {
  void client
    .cancelQueries({ queryKey: query.queryKey, exact: true })
    .then(() => client.fetchQuery({ ...polledQueryOptions(query, true), staleTime: 0 }))
    .catch(() => undefined);
}

/**
 * 변경 전 데이터가 다시 표시되지 않도록 queryKey로 시작하는 요청을 먼저 취소한다.
 * 구독 중인 쿼리는 다시 조회하고, 구독자가 없는 쿼리는 다음 방문에 이전 응답이 보이지 않도록 캐시에서 삭제한다.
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
  // 변경 전 응답이 뒤늦게 도착해 캐시를 되돌리지 않도록 진행 중인 요청을 먼저 취소한다.
  const cancelled = client.cancelQueries(filters);
  client.setQueryData<PolledSnapshot<T>>(query.queryKey, (snapshot) =>
    snapshot === undefined
      ? snapshot
      : { ...snapshot, success: { ...snapshot.success, body: next(snapshot.success.body) } },
  );
  // 진행 중인 요청을 취소했다면 최신 데이터를 다시 요청한다.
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
