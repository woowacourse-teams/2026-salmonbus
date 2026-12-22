import { describe, expect, it } from "@jest/globals";
import { ESLint } from "eslint";

const eslint = new ESLint();
const ruleId = "salmonbus/no-query-state-update";

async function warningsFor(code: string) {
  const [result] = await eslint.lintText(code, { filePath: "src/shared/api/example.ts" });
  if (!result || result.fatalErrorCount) throw new Error(result?.messages[0]?.message ?? "린트 결과가 없습니다.");
  return result.messages.filter((message) => message.ruleId === ruleId);
}

describe(ruleId, () => {
  it("조회 함수에서 별칭으로 가져온 useState의 setter를 호출하면 해당 위치에 경고한다", async () => {
    const messages = await warningsFor(`import { useState as state } from "react";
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
      { line: 8, severity: 1, messageId: "stateUpdate", message: expect.stringContaining("markOff") },
    ]);
  });

  it("React 네임스페이스의 useReducer로 받은 dispatch도 queryFn에서 찾는다", async () => {
    const messages = await warningsFor(`import * as React from "react";
function useInfo() {
  const [, send] = React.useReducer(reducer, false);
  return queryOptions({ queryKey: ["info"], queryFn: () => load().then(value => {
    send(value);
    return value;
  }) });
}`);
    expect(messages).toHaveLength(1);
  });

  it("같은 이름의 매개변수, 일반 함수와 조회 밖의 상태 변경은 통과한다", async () => {
    const messages = await warningsFor(`import { useState } from "react";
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
});
