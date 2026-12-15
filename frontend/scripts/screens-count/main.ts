import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { countMarkdownOf, screenCountsFrom, type NamedScreenDump, type ScreenDump } from "./count.ts";

const usage = `사용법:
  node scripts/screens-count/main.ts <캡처 폴더>
  pnpm screens:count -- <캡처 폴더>

캡처 JSON 파일을 읽어 주요 버튼, 보조 버튼, 다이얼로그 껍데기, 이름 입력창 모양 수와 글자 크기, 글자 색 가짓수를 표로 출력합니다.`;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parsedScreenDumpOf(raw: unknown, filePath: string): ScreenDump {
  if (!isRecord(raw) || !Array.isArray(raw.controls) || !isRecord(raw.texts) || !isRecord(raw.colors)) {
    throw new Error(`캡처 JSON 형식이 올바르지 않습니다: ${filePath}`);
  }
  return raw as unknown as ScreenDump;
}

function loadScreenDumps(directoryPath: string): NamedScreenDump[] {
  let stats;
  try {
    stats = statSync(directoryPath);
  } catch {
    throw new Error(`캡처 폴더를 찾지 못했습니다: ${directoryPath}`);
  }
  if (!stats.isDirectory()) {
    throw new Error(`폴더 경로가 아닙니다: ${directoryPath}`);
  }

  const jsonFiles = readdirSync(directoryPath)
    .filter((fileName) => fileName.endsWith(".json"))
    .sort();
  if (jsonFiles.length === 0) {
    throw new Error(`캡처 JSON 파일이 없습니다: ${directoryPath}`);
  }

  return jsonFiles.map((fileName) => {
    const filePath = path.join(directoryPath, fileName);
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(filePath, "utf8")) as unknown;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`JSON 파일을 읽지 못했습니다(${filePath}): ${reason}`, { cause: error });
    }
    return {
      name: fileName.slice(0, -".json".length),
      dump: parsedScreenDumpOf(parsed, filePath),
    };
  });
}

function run(): void {
  const args = process.argv.slice(2).filter((argument, index) => !(index === 0 && argument === "--"));
  if (args.includes("--help") || args.includes("-h")) {
    console.log(usage);
    return;
  }
  if (args.length !== 1) {
    console.error(`캡처 폴더 경로 하나를 넘겨 주세요.\n\n${usage}`);
    process.exitCode = 1;
    return;
  }

  const targetDirectory = args[0]!;
  const resolvedDirectory = path.resolve(process.cwd(), targetDirectory);
  const screens = loadScreenDumps(resolvedDirectory);
  const counts = screenCountsFrom(screens);
  process.stdout.write(countMarkdownOf(counts, targetDirectory));
}

try {
  run();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`오류: ${message}`);
  process.exitCode = 1;
}
