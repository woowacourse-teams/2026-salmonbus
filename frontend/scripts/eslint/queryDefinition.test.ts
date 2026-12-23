import { expect, it } from "@jest/globals";
import { ESLint } from "eslint";

const eslint = new ESLint();

async function queryErrors(code: string) {
  const [result] = await eslint.lintText(code, { filePath: "src/shared/api/example.tsx" });
  if (!result || result.fatalErrorCount) throw new Error(result?.messages[0]?.message ?? "린트 결과가 없습니다.");
  return result.messages.filter((message) => message.ruleId === "no-restricted-syntax");
}

it("상태 변경 여부와 관계없이 훅과 컴포넌트 안에서 정의한 조회를 막는다", async () => {
  const errors = await queryErrors(`function useGuidance(selection) {
  return usePolledResource({ queryKey: ["action"], request: signal => fetchAction(selection, signal) });
}
const ETABoard = () => {
  useQuery({ "queryKey": ["eta"], "queryFn": fetchEta });
  return null;
};
const Board = React.memo(forwardRef((props, ref) => {
  useQuery({ queryKey: ["board"], queryFn: fetchBoard });
  return null;
}));`);

  expect(errors).toMatchObject([
    { line: 2, severity: 2 },
    { line: 5, severity: 2 },
    { line: 9, severity: 2 },
  ]);
});

it("외부에서 정의한 조회를 훅에서 구독하거나 일반 요청 객체를 만드는 것은 허용한다", async () => {
  const errors = await queryErrors(`function actionQuery(selection) {
  return { queryKey: ["action"], request: signal => fetchAction(selection, signal) };
}
function useGuidance(selection) {
  const labels = { request: "조회 중" };
  const resource = usePolledResource(actionQuery(selection));
  return { resource, labels };
}`);

  expect(errors).toEqual([]);
});

it("대문자 상수에 담긴 조회 함수와 map 콜백을 컴포넌트로 간주하지 않는다", async () => {
  const errors = await queryErrors(`const QUERIES = {
  station: id => ({ queryKey: ["station", id], request: fetchStation }),
};
const ARRIVALS = ids.map(id => ({ queryKey: ["arrivals", id], request: fetchArrivals }));`);

  expect(errors).toEqual([]);
});
