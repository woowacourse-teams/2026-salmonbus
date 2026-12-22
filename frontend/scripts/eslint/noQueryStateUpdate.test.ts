import { describe, expect, it } from "@jest/globals";
import { ESLint } from "eslint";

const filePath = "src/shared/api/example.ts";
// lintText에 전달하는 가상 파일만 테스트용 기본 프로젝트에서 검사한다.
const eslint = new ESLint({
  overrideConfig: { languageOptions: { parserOptions: { projectService: { allowDefaultProject: [filePath] } } } },
});
const ruleId = "salmonbus/no-query-state-update";

async function violationsFor(code: string) {
  const [result] = await eslint.lintText(
    `${code}
declare function load(): Promise<boolean>;
declare function load(signal: AbortSignal): Promise<{ kind: string }>;`,
    { filePath },
  );
  if (!result || result.fatalErrorCount) throw new Error(result?.messages[0]?.message ?? "린트 결과가 없습니다.");
  return result.messages.filter((message) => message.ruleId === ruleId);
}

describe(ruleId, () => {
  it("TypeScript의 import = 구문은 건너뛰고 다음 조회도 검사한다", async () => {
    const messages = await violationsFor(`import * as React from "react";
import state = React.useState;
function useInfo() {
  const [, first] = state(false);
  const [, second] = React.useState(false);
  return { queryKey: ["info"], request: () => { first(true); second(true); } };
}`);
    expect(messages).toMatchObject([{ message: expect.stringContaining("second") }]);
  });

  it("타입 단언을 거친 const 별칭과 호출 위치의 타입 표현을 따라간다", async () => {
    const messages = await violationsFor(`import { useState } from "react";
type Setter = (value: boolean) => void;
function useInfo() {
  const [, save] = useState(false);
  const send = save as Setter;
  return { queryKey: ["info"], queryFn: () => {
    send(true);
    save!(false);
    (save as Setter)(true);
    return load().then(save as Setter);
  }};
}`);
    expect(messages).toMatchObject([{ line: 7 }, { line: 8 }, { line: 9 }, { line: 10 }]);
  });

  it("타입을 명시한 조회 함수와 useCallback으로 감싼 요청을 검사한다", async () => {
    const messages = await violationsFor(`import { useCallback, useState } from "react";
type Request = () => Promise<void>;
function useInfo() {
  const [, save] = useState(false);
  const fn = (() => load().then(save)) satisfies Request;
  const request = useCallback((() => load().then(save)) as Request, []) as Request;
  return [
    { queryKey: ["a"], queryFn: fn! },
    { queryKey: ["b"], request },
    { queryKey: ["c"], queryFn: <Request>(() => load().then(save)) },
  ];
}`);
    expect(messages).toMatchObject([{ line: 5 }, { line: 6 }, { line: 10 }]);
  });

  it("문자열 queryKey는 건너뛰고 읽기 전용 튜플로 선언한 조회 키는 검사한다", async () => {
    const messages = await violationsFor(`import { useState } from "react";
function useInfo() {
  const [, save] = useState(false);
  const queryKey = ["info"] as const;
  return [
    { queryKey: "search", request: () => save(false) },
    { queryKey, request: () => load().then(save) },
  ];
}`);
    expect(messages).toMatchObject([{ line: 7 }]);
  });

  it("일반 객체의 동명 메서드는 건너뛰고 PromiseLike와 Promise의 콜백만 검사한다", async () => {
    const messages = await violationsFor(`import { useState } from "react";
function useInfo(pending: PromiseLike<boolean>) {
  const [, save] = useState(false);
  const queue = { then(fn: (ok: boolean) => void) {}, catch(fn: () => void) {}, finally(fn: () => void) {} };
  return { queryKey: ["info"], request: () => {
    queue.then(save);
    queue.catch(() => save(false));
    queue.finally(() => save(false));
    pending.then(save);
    return load().finally(() => save(true));
  }};
}`);
    expect(messages).toMatchObject([{ line: 9 }, { line: 10 }]);
  });

  it("조회 함수에서 별칭으로 가져온 useState의 setter를 호출하면 해당 위치에 오류를 표시한다", async () => {
    const messages = await violationsFor(`import { useState as state } from "react";
function useGuidance() {
  const [, markOff] = state(false);
  return usePolledResource({
    queryKey: ["salmonAction"],
    request: async (signal: AbortSignal) => {
      const result = await load(signal);
      if (result.kind === "DISABLED") markOff(true);
      return result;
    },
  });
}`);
    expect(messages).toMatchObject([
      { line: 8, severity: 2, messageId: "stateUpdate", message: expect.stringContaining("markOff") },
    ]);
  });

  it("React 네임스페이스의 useReducer로 받은 dispatch도 queryFn에서 찾는다", async () => {
    const messages = await violationsFor(`import * as React from "react";
function useInfo() {
  const [, send] = React.useReducer(reducer, false);
  return queryOptions({ queryKey: ["info"], queryFn: () => load().then(value => {
    send(value);
    return value;
  }) });
}`);
    expect(messages).toHaveLength(1);
  });

  it("then의 성공과 실패 콜백에 직접 넘긴 상태 변경 함수를 모두 찾는다", async () => {
    const messages = await violationsFor(`import { useState } from "react";
function useInfo() {
  const [, save] = useState(false);
  const [, fail] = useState(null);
  return { queryKey: ["info"], request: () => {
    register(save);
    return load().then(save, fail);
  }};
}`);
    expect(messages).toMatchObject([
      { line: 7, message: expect.stringContaining("save") },
      { line: 7, message: expect.stringContaining("fail") },
    ]);
  });

  it("같은 요청 함수를 여러 조회에 넘겨도 상태를 바꾸는 위치마다 한 번만 오류를 표시한다", async () => {
    const messages = await violationsFor(`import { useState } from "react";
function useInfo() {
  const [, markOff] = useState(false);
  function loadStatus() {
    markOff(true);
    return load();
  }
  const request = () => load().then(markOff);
  return [
    { queryKey: ["a"], queryFn: loadStatus },
    { queryKey: ["b"], queryFn: loadStatus },
    { queryKey: ["c"], request },
  ];
}`);
    expect(messages).toMatchObject([{ line: 5 }, { line: 8 }]);
  });

  it("요청과 이름이 같은 다른 선언이나 요청이 호출하는 외부 헬퍼까지 따라가지 않는다", async () => {
    const messages = await violationsFor(`import { useState } from "react";
function useInfo() {
  const [, save] = useState(false);
  const request = () => load().then(save);
  function options(request) {
    return { queryKey: ["info"], request };
  }
  return { queryKey: ["other"], request: () => request() };
}`);
    expect(messages).toEqual([]);
  });

  it("같은 이름의 매개변수, 일반 함수와 조회 밖의 상태 변경은 통과한다", async () => {
    const messages = await violationsFor(`import { useState } from "react";
function useInfo() {
  const [, setValue] = useState(false);
  const setTag = (data: string) => ({ tag: data });
  const query = {
    queryKey: ["info"],
    request: () => load().then(setValue => setTag(setValue())),
  };
  const onClick = () => setValue(true);
  return { query, onClick, request: () => setValue(true) };
}`);
    expect(messages).toEqual([]);
  });

  it("반환한 이벤트 핸들러와 호출하지 않은 함수는 건너뛰고 조회 도중 호출한 함수만 검사한다", async () => {
    const messages = await violationsFor(`import { useState } from "react";
function useInfo() {
  const [, save] = useState(false);
  return { queryKey: ["info"], request: async () => {
    function unused() { save(false); }
    function apply(value) { save(value); }
    const data = await load();
    apply(data);
    return { data, onClick: () => save(false) };
  }};
}`);
    expect(messages).toMatchObject([{ line: 6 }]);
  });

  it("React의 useCallback에 넘긴 요청 함수와 같은 이름의 일반 래퍼를 구분한다", async () => {
    const messages = await violationsFor(`import React, { useCallback as memo, useState } from "react";
function useInfo() {
  const [, save] = useState(false);
  const request = memo(() => load().then(save), []);
  const useCallback = fn => fn;
  return [
    { queryKey: ["a"], request },
    { queryKey: ["b"], queryFn: React.useCallback(() => load().then(save), []) },
    { queryKey: ["c"], queryFn: useCallback(() => load().then(save), []) },
  ];
}`);
    expect(messages).toMatchObject([{ line: 4 }, { line: 8 }]);
  });

  it("catch에 직접 넘긴 setter와 실패 콜백 안에서 호출한 setter를 모두 찾는다", async () => {
    const messages = await violationsFor(`import { useState } from "react";
function useInfo() {
  const [, fail] = useState(null);
  return { queryKey: ["info"], request: () =>
    load().catch(fail).catch(error => fail(error))
  };
}`);
    expect(messages).toHaveLength(2);
  });

  it("조회 안팎의 const 별칭을 따라가되 같은 이름의 매개변수는 건너뛴다", async () => {
    const messages = await violationsFor(`import { useReducer } from "react";
function useInfo() {
  const [, dispatch] = useReducer(reducer, false);
  const send = dispatch;
  return { queryKey: ["info"], request: async () => {
    const apply = send;
    await load().then(apply);
    await load().then(send => send());
    send(true);
  }};
}`);
    expect(messages).toMatchObject([{ line: 7 }, { line: 9 }]);
  });
});
