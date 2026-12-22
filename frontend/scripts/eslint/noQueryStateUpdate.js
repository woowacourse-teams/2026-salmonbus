const stateHooks = new Set(["useState", "useReducer"]);

function propertyName(property) {
  if (property.type !== "Property" || property.computed) return;
  return property.key.type === "Identifier" ? property.key.name : property.key.value;
}

function variableOf(source, identifier) {
  if (identifier.type !== "Identifier") return;
  const reference = source.getScope(identifier).references.find((ref) => ref.identifier === identifier);
  return reference?.resolved;
}

function reactImport(source, identifier) {
  const def = variableOf(source, identifier)?.defs[0];
  if (def?.type === "ImportBinding" && def.parent.source.value === "react") return def.node;
}

function requestFunctionOf(source, value) {
  // 조회 객체에 직접 넘긴 함수의 선언까지만 확인한다.
  let fn = value;
  if (value.type === "Identifier") {
    const variable = variableOf(source, value);
    const def = variable?.defs[0];
    if (def?.type === "FunctionName" && def.node.type === "FunctionDeclaration") {
      return variable.references.some((ref) => ref.isWrite()) ? undefined : def.node;
    }
    if (def?.type !== "Variable" || def.parent.kind !== "const" || def.node.id.type !== "Identifier") return;
    fn = def.node.init;
  }
  if (fn?.type === "ArrowFunctionExpression" || fn?.type === "FunctionExpression") return fn;
}

function isUpdaterCall(identifier) {
  const call = identifier.parent;
  if (call.type !== "CallExpression") return false;
  const { callee } = call;
  if (callee === identifier) return true;

  // then의 첫 두 인자는 각각 성공과 실패 시 호출되는 콜백이다.
  return (
    callee.type === "MemberExpression" &&
    !callee.computed &&
    callee.property.name === "then" &&
    (call.arguments[0] === identifier || call.arguments[1] === identifier)
  );
}

function isStateUpdater(source, variable) {
  const def = variable?.defs[0];
  if (def?.type !== "Variable") return false;
  const { id, init } = def.node;
  if (id.type !== "ArrayPattern" || id.elements[1] !== def.name || init?.type !== "CallExpression") return false;

  const { callee } = init;
  if (callee.type === "Identifier") {
    const specifier = reactImport(source, callee);
    return specifier?.type === "ImportSpecifier" && stateHooks.has(specifier.imported.name);
  }
  if (callee.type !== "MemberExpression" || callee.computed || !stateHooks.has(callee.property.name)) return false;
  const specifier = reactImport(source, callee.object);
  return specifier?.type === "ImportDefaultSpecifier" || specifier?.type === "ImportNamespaceSpecifier";
}

export default {
  meta: {
    type: "suggestion",
    schema: [],
    messages: {
      stateUpdate:
        "{{name}} 호출은 이 컴포넌트의 상태만 바꿔요. 같은 키의 요청을 공유할 때를 고려해 각 컴포넌트에서 조회 결과를 처리할 수 있는지 확인해 주세요.",
    },
  },
  create(context) {
    const source = context.sourceCode;
    const reported = new Set();
    return {
      ObjectExpression(node) {
        if (!node.properties.some((property) => propertyName(property) === "queryKey")) return;

        for (const property of node.properties) {
          const name = propertyName(property);
          if (name !== "request" && name !== "queryFn") continue;
          const fn = requestFunctionOf(source, property.value);
          if (!fn) continue;

          // 조회 함수 밖에서 선언한 변수만 살펴보면 내부 매개변수가 같은 이름을 써도 구별할 수 있다.
          for (const { identifier, resolved } of source.getScope(fn).through) {
            if (reported.has(identifier) || !isUpdaterCall(identifier)) continue;
            if (!isStateUpdater(source, resolved)) continue;
            reported.add(identifier);
            context.report({ node: identifier, messageId: "stateUpdate", data: { name: identifier.name } });
          }
        }
      },
    };
  },
};
