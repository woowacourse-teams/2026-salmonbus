type InputMethod = "pointer" | "keyboard";

export const POINTER_INPUT = '[data-input-method="pointer"]';

export function recordInputMethod(method: InputMethod) {
  document.documentElement.dataset.inputMethod = method;
}

// 코드로 포커스를 옮겨도 마지막 입력 방식은 유지한다. 첫 키 입력 전에는 포인터 입력으로 간주한다.
// body에 포커스가 있을 때도 Tab 입력을 감지하도록 document에 리스너를 등록한다.
export function initInputMethod() {
  recordInputMethod("pointer");
  document.addEventListener("pointerdown", () => recordInputMethod("pointer"), true);
  document.addEventListener("keydown", () => recordInputMethod("keyboard"), true);
}
