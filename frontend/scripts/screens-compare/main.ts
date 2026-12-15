import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";
import { PNG } from "pngjs";
import { compareMarkdownOf, comparisonBundleFrom, type RawImage, type ScreenArtifacts } from "./compare.ts";

const usage = `사용법:
  node scripts/screens-compare/main.ts <전 폴더> <후 폴더>
  pnpm screens:compare -- <전 폴더> <후 폴더>

두 캡처 폴더의 PNG 픽셀과 렌더링 값 JSON을 비교해 달라진 화면 목록을 출력하고,
픽셀이 달라진 화면마다 차이 그림을 폴더에 저장합니다.`;

function decodePng(filePath: string): RawImage {
  try {
    const decoded = PNG.sync.read(readFileSync(filePath));
    return {
      width: decoded.width,
      height: decoded.height,
      pixels: decoded.data,
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`PNG 파일을 읽지 못했습니다(${filePath}): ${reason}`, { cause: error });
  }
}

function encodePng(image: RawImage): Buffer {
  const png = new PNG({ width: image.width, height: image.height });
  png.data = Buffer.from(image.pixels);
  return PNG.sync.write(png);
}

function loadScreenDirectory(directoryPath: string, label: string): Map<string, ScreenArtifacts> {
  let stats;
  try {
    stats = statSync(directoryPath);
  } catch {
    throw new Error(`${label} 캡처 폴더를 찾지 못했습니다: ${directoryPath}`);
  }
  if (!stats.isDirectory()) {
    throw new Error(`${label} 경로가 폴더가 아닙니다: ${directoryPath}`);
  }

  const entries = readdirSync(directoryPath).sort();
  const pngScreenNames = new Set<string>();
  const jsonScreenNames = new Set<string>();

  for (const fileName of entries) {
    if (fileName.endsWith(".png")) {
      pngScreenNames.add(fileName.slice(0, -".png".length));
    } else if (fileName.endsWith(".json")) {
      jsonScreenNames.add(fileName.slice(0, -".json".length));
    }
  }

  const screenNames = [...new Set([...pngScreenNames, ...jsonScreenNames])].sort();
  if (screenNames.length === 0) {
    throw new Error(`${label} 캡처 폴더에 PNG 또는 JSON 파일이 없습니다: ${directoryPath}`);
  }

  const missingPairs: string[] = [];
  for (const screenName of screenNames) {
    if (!pngScreenNames.has(screenName)) {
      missingPairs.push(`- ${screenName}: PNG 없음`);
    } else if (!jsonScreenNames.has(screenName)) {
      missingPairs.push(`- ${screenName}: JSON 없음`);
    }
  }

  if (missingPairs.length > 0) {
    throw new Error(
      `${label} 캡처 폴더(${directoryPath})에 짝이 맞지 않는 화면이 있습니다:\n${missingPairs.join("\n")}\n캡처를 다시 찍어 주세요.`,
    );
  }

  const screens = new Map<string, ScreenArtifacts>();
  for (const screenName of screenNames) {
    screens.set(screenName, {
      png: decodePng(path.join(directoryPath, `${screenName}.png`)),
      jsonText: readFileSync(path.join(directoryPath, `${screenName}.json`), "utf8"),
    });
  }
  return screens;
}

function diffDirectoryOf(beforePath: string, afterPath: string): string {
  const beforeName = path.basename(path.resolve(beforePath));
  const afterName = path.basename(path.resolve(afterPath));
  return path.join("visual-results", "screens-diff", `${beforeName}-vs-${afterName}`);
}

function run(): void {
  const rawArgs = process.argv.slice(2).filter((argument, index) => !(index === 0 && argument === "--"));
  const { values, positionals } = parseArgs({
    args: rawArgs,
    options: {
      help: { type: "boolean", short: "h" },
    },
    allowPositionals: true,
  });

  if (values.help) {
    console.log(usage);
    return;
  }

  if (positionals.length !== 2) {
    console.error(`전 폴더와 후 폴더 경로 두 개를 넘겨 주세요.\n\n${usage}`);
    process.exitCode = 1;
    return;
  }

  const beforeLabel = positionals[0]!;
  const afterLabel = positionals[1]!;
  const beforeDirectory = path.resolve(process.cwd(), beforeLabel);
  const afterDirectory = path.resolve(process.cwd(), afterLabel);
  const diffLabel = diffDirectoryOf(beforeLabel, afterLabel);
  const diffDirectory = path.resolve(process.cwd(), diffLabel);

  const beforeScreens = loadScreenDirectory(beforeDirectory, "전");
  const afterScreens = loadScreenDirectory(afterDirectory, "후");

  const bundle = comparisonBundleFrom(beforeScreens, afterScreens, {
    beforeLabel,
    afterLabel,
    diffDirectory: diffLabel,
  });

  rmSync(diffDirectory, { recursive: true, force: true });
  if (bundle.diffImages.size > 0) {
    mkdirSync(diffDirectory, { recursive: true });
    for (const [fileName, image] of bundle.diffImages) {
      writeFileSync(path.join(diffDirectory, fileName), encodePng(image));
    }
  }

  process.stdout.write(compareMarkdownOf(bundle.summary));
}

try {
  run();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`오류: ${message}`);
  process.exitCode = 1;
}
