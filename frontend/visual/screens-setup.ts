import { rmSync } from "node:fs";
import path from "node:path";
import process from "node:process";

export function screensOutputDirectoryOf(rawName: string | undefined): string {
  const trimmed = (rawName ?? "").trim();
  const runName = trimmed.length > 0 ? trimmed : "current";
  if (!/^[A-Za-z0-9._-]+$/.test(runName) || runName === "." || runName === "..") {
    throw new Error(`화면 캡처 이름(SCREENS_NAME)은 영문자, 숫자, 점, 하이픈, 밑줄만 쓸 수 있습니다: ${runName}`);
  }
  return path.resolve(import.meta.dirname, "../visual-results/screens", runName);
}

export default function prepareScreensOutputDirectory(): void {
  rmSync(screensOutputDirectoryOf(process.env.SCREENS_NAME), { recursive: true, force: true });
}
