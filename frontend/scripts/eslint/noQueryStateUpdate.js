const stateHooks = new Set(["useState", "useReducer"]);
const arrayCallbacks = new Set([
  "every",
  "filter",
  "find",
  "findIndex",
  "findLast",
  "findLastIndex",
  "flatMap",
  "forEach",
  "map",
  "reduce",
  "reduceRight",
  "some",
  "sort",
  "toSorted",
]);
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

function* requestFunctionsOf(source, value, seen = new Set()) {
  const node = unwrap(value);
  if (!node || seen.has(node)) return;
  seen.add(node);
  if (isFunction(node)) {
    yield node;
  } else if (node.type === "Identifier") {
    const def = originalDefinition(source, variableOf(source, node));
    yield* requestFunctionsOf(source, declaredValue(def), seen);
  } else if (node.type === "ConditionalExpression") {
    // 조건에 따라 skipToken이 올 수 있다. 함수로 확인되는 분기만 검사한다.
    yield* requestFunctionsOf(source, node.consequent, seen);
    yield* requestFunctionsOf(source, node.alternate, seen);
  } else if (node.type === "CallExpression" && reactHookName(source, node.callee) === "useCallback") {
    yield* requestFunctionsOf(source, node.arguments[0], seen);
  }
}

// fetch의 Response에도 ok와 body가 있어서 성공과 실패를 가르는 리터럴 타입까지 확인한다.
function isApiResultVariant(checker, type) {
  const ok = type.getProperty("ok");
  if (!ok) return false;
  const flag = checker.getTypeOfSymbol(ok);
  return (
    (type.getProperty("body") && checker.isTypeAssignableTo(flag, checker.getTrueType())) ||
    (type.getProperty("failure") && checker.isTypeAssignableTo(flag, checker.getFalseType()))
  );
}

// 연어버스의 request는 Promise<ApiResult<T>>를 반환한다. queryFn에는 이 제약이 없다.
function returnsApiResult(source, fn) {
  const { program, getTypeAtLocation } = source.parserServices;
  const checker = program.getTypeChecker();
  return getTypeAtLocation(fn)
    .getCallSignatures()
    .some((signature) => {
      const returned = signature.getReturnType();
      const result = checker.getAwaitedType(returned);
      if (!result || result === returned) return false;
      const variants = result.isUnion() ? result.types : [result];
      return variants.every((type) => isApiResultVariant(checker, type));
    });
}

// 같은 이름의 사용자 메서드와 thisArg는 제외하고, 표준 라이브러리에서 콜백으로 받는 위치만 본다.
function isStandardCallback(source, call, index) {
  const { program, esTreeNodeToTSNodeMap } = source.parserServices;
  const signature = program.getTypeChecker().getResolvedSignature(esTreeNodeToTSNodeMap.get(call));
  const declaration = signature?.getDeclaration();
  if (!declaration || !program.isSourceFileDefaultLibrary(declaration.getSourceFile())) return false;
  const owner = declaration.parent.name?.text;
  if (call.type === "NewExpression") return owner === "PromiseConstructor" && index === 0;
  const method = declaration.name?.text;
  if (owner === "Promise" || owner === "PromiseLike") {
    if (method === "then") return index === 0 || index === 1;
    return (method === "catch" || method === "finally") && index === 0;
  }
  if (owner === "ArrayConstructor") return method === "from" && index === 1;
  return (owner === "Array" || owner === "ReadonlyArray") && arrayCallbacks.has(method) && index === 0;
}

function isInvoked(source, node) {
  while (typeWrappers.has(node.parent?.type) && node.parent.expression === node) node = node.parent;
  const call = node.parent;
  if (call.type !== "CallExpression" && call.type !== "NewExpression") return false;
  if (call.callee === node) return call.type === "CallExpression";
  const index = call.arguments.indexOf(node);
  return index >= 0 && isStandardCallback(source, call, index);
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
          for (const request of requestFunctionsOf(source, property.value)) {
            if (name === "queryFn" || returnsApiResult(source, request)) inspectRequest(request);
          }
        }
      },
    };
  },
};
