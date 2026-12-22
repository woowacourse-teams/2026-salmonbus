const stateHooks = new Set(["useState", "useReducer"]);
const typeWrappers = new Set([
  "TSAsExpression",
  "TSSatisfiesExpression",
  "TSNonNullExpression",
  "TSTypeAssertion",
  "TSInstantiationExpression",
]);

// 타입 표현은 런타임에 사라지므로 선언과 호출 양쪽에서 같은 값으로 본다.
function unwrap(node) {
  while (typeWrappers.has(node?.type)) node = node.expression;
  return node;
}

function propertyName(property) {
  if (property.type !== "Property" || property.computed) return;
  return property.key.type === "Identifier" ? property.key.name : property.key.value;
}

function hasQueryKey(source, node) {
  const key = node.properties.find((property) => propertyName(property) === "queryKey");
  if (!key) return false;
  const { program, getTypeAtLocation } = source.parserServices;
  return program.getTypeChecker().isArrayLikeType(getTypeAtLocation(key.value));
}

function variableOf(source, identifier) {
  if (identifier.type !== "Identifier") return;
  const reference = source.getScope(identifier).references.find((ref) => ref.identifier === identifier);
  return reference?.resolved;
}

function reactHookName(source, expression) {
  const callee = unwrap(expression);
  const member = callee.type === "MemberExpression" && !callee.computed;
  const def = variableOf(source, member ? unwrap(callee.object) : callee)?.defs[0];
  if (def?.type !== "ImportBinding" || def.parent?.type !== "ImportDeclaration" || def.parent.source.value !== "react")
    return;
  if (!member && def.node.type === "ImportSpecifier") return def.node.imported.name;
  if (member && (def.node.type === "ImportDefaultSpecifier" || def.node.type === "ImportNamespaceSpecifier")) {
    return callee.property.name;
  }
}

// const로 이름만 바꾼 경우에 한해 원래 선언까지 따라간다.
function originalDefinition(source, variable) {
  const seen = new Set();
  while (variable && !seen.has(variable)) {
    seen.add(variable);
    const def = variable.defs[0];
    if (def?.type === "FunctionName" && variable.references.some((ref) => ref.isWrite())) return;
    if (def?.type !== "Variable" || def.parent.kind !== "const") return def;
    const init = unwrap(def.node.init);
    if (def.node.id.type !== "Identifier" || init?.type !== "Identifier") return def;
    variable = variableOf(source, init);
  }
}

function declaredValue(def) {
  if (def?.type === "FunctionName" && def.node.type === "FunctionDeclaration") return def.node;
  if (def?.type === "Variable" && def.parent.kind === "const" && def.node.id.type === "Identifier") {
    return unwrap(def.node.init);
  }
}

function isFunction(node) {
  return (
    node?.type === "ArrowFunctionExpression" ||
    node?.type === "FunctionExpression" ||
    node?.type === "FunctionDeclaration"
  );
}

function requestFunctionOf(source, value) {
  function resolve(expression) {
    const node = unwrap(expression);
    if (node?.type !== "Identifier") return node;
    return declaredValue(originalDefinition(source, variableOf(source, node)));
  }

  let fn = resolve(value);
  if (fn?.type === "CallExpression" && reactHookName(source, fn.callee) === "useCallback") {
    fn = resolve(fn.arguments[0]);
  }
  if (isFunction(fn)) return fn;
}

// 이름만 같은 메서드까지 막지 않도록 표준 라이브러리의 선언을 확인한다.
function isPromiseMethod(source, member) {
  const { program, getTypeAtLocation } = source.parserServices;
  const receiver = getTypeAtLocation(member.object).getNonNullableType();
  const declarations = receiver.getProperty(member.property.name)?.getDeclarations();
  return (
    !!declarations?.length &&
    declarations.every(
      (declaration) =>
        program.isSourceFileDefaultLibrary(declaration.getSourceFile()) &&
        ["Promise", "PromiseLike"].includes(declaration.parent.name?.text),
    )
  );
}

function isInvoked(source, node) {
  while (typeWrappers.has(node.parent?.type) && node.parent.expression === node) node = node.parent;
  const call = node.parent;
  if (call.type !== "CallExpression") return false;
  if (call.callee === node) return true;

  // 일반 함수에 인자로 전달했다는 사실만으로는 언제 호출될지 알 수 없다.
  const callee = unwrap(call.callee);
  if (callee.type !== "MemberExpression" || callee.computed) return false;
  const method = callee.property.name;
  if (method !== "then" && method !== "catch" && method !== "finally") return false;
  if (call.arguments[0] !== node && !(method === "then" && call.arguments[1] === node)) return false;
  return isPromiseMethod(source, callee);
}

function isStateUpdater(source, def) {
  if (def?.type !== "Variable") return false;
  const { id } = def.node;
  const init = unwrap(def.node.init);
  if (id.type !== "ArrayPattern" || id.elements[1] !== def.name || init?.type !== "CallExpression") return false;
  return stateHooks.has(reactHookName(source, init.callee));
}

export default {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      stateUpdate:
        "{{name}} 호출은 이 컴포넌트의 상태만 바꿔요. 같은 키의 요청을 공유할 수 있도록 조회 함수 밖에서 각 컴포넌트가 응답을 처리해 주세요.",
    },
  },
  create(context) {
    const source = context.sourceCode;
    const reported = new Set();

    function inspectRequest(request) {
      const visited = new Set();
      function inspect(scope) {
        if (visited.has(scope)) return;
        visited.add(scope);
        for (const { identifier, resolved } of scope.references) {
          if (!isInvoked(source, identifier)) continue;
          const def = originalDefinition(source, resolved);
          if (isStateUpdater(source, def)) {
            if (reported.has(identifier)) continue;
            reported.add(identifier);
            context.report({ node: identifier, messageId: "stateUpdate", data: { name: identifier.name } });
            continue;
          }
          // 요청 안에서 선언한 함수만 호출 위치에서 따라간다. 외부 헬퍼는 검사하지 않는다.
          const local = declaredValue(def);
          if (isFunction(local) && local.range[0] >= request.range[0] && local.range[1] <= request.range[1]) {
            inspect(source.getScope(local));
          }
        }
        for (const child of scope.childScopes) {
          if (child.type !== "function" || isInvoked(source, child.block)) inspect(child);
        }
      }
      inspect(source.getScope(request));
    }

    return {
      ObjectExpression(node) {
        if (!hasQueryKey(source, node)) return;
        for (const property of node.properties) {
          const name = propertyName(property);
          if (name !== "request" && name !== "queryFn") continue;
          const request = requestFunctionOf(source, property.value);
          if (request) inspectRequest(request);
        }
      },
    };
  },
};
