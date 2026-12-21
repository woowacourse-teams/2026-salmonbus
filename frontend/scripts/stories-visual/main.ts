import { readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { spawnSync } from "node:child_process";

const FRONTEND_DIRECTORY = path.resolve(import.meta.dirname, "../..");
const LOCKFILE_PATH = path.join(FRONTEND_DIRECTORY, "pnpm-lock.yaml");
const DEFAULT_PLATFORM = "linux/amd64";

function playwrightVersionFrom(lockfileContent: string): string {
  const pattern = /^ {2}'@playwright\/test@([0-9][0-9.]*)':$/gm;
  const versions = new Set<string>();
  for (const match of lockfileContent.matchAll(pattern)) {
    const version = match[1];
    if (version) versions.add(version);
  }
  if (versions.size !== 1) {
    const found = versions.size > 0 ? [...versions].join(", ") : "없음";
    throw new Error(`pnpm-lock.yaml에서 @playwright/test 버전을 하나로 읽지 못했습니다: ${found}`);
  }
  const [resolvedVersion] = versions;
  if (!resolvedVersion) {
    throw new Error("pnpm-lock.yaml에서 @playwright/test 버전을 읽지 못했습니다.");
  }
  return resolvedVersion;
}

function platformSlugFrom(platform: string): string {
  return platform.replace(/[^A-Za-z0-9._-]/g, "-");
}

function ensureDockerReady(): void {
  const versionCheck = spawnSync("docker", ["--version"], { stdio: "pipe", encoding: "utf8" });
  if (versionCheck.error || versionCheck.status !== 0) {
    throw new Error("Docker가 설치되어 있지 않습니다. Docker Desktop을 설치한 뒤 다시 실행해 주세요.");
  }

  const infoCheck = spawnSync("docker", ["info"], { stdio: "pipe", encoding: "utf8" });
  if (infoCheck.error || infoCheck.status !== 0) {
    throw new Error(
      "Docker 데몬이 실행 중이 아닙니다. macOS에서는 'open -a Docker'로 Docker Desktop을 먼저 켠 뒤 다시 실행해 주세요.",
    );
  }
}

function main(): void {
  const updateSnapshots = process.argv.includes("--update");
  const extraPlaywrightArguments = process.argv
    .slice(2)
    .filter((argument) => argument !== "--update" && argument !== "--");

  ensureDockerReady();

  const lockfileContent = readFileSync(LOCKFILE_PATH, "utf8");
  const playwrightVersion = playwrightVersionFrom(lockfileContent);
  const imageName = `mcr.microsoft.com/playwright:v${playwrightVersion}-noble`;
  const platform = (process.env.STORIES_VISUAL_PLATFORM ?? DEFAULT_PLATFORM).trim() || DEFAULT_PLATFORM;
  const platformSlug = platformSlugFrom(platform);

  const nodeModulesVolume = `salmonbus-stories-node-modules-${platformSlug}`;
  const pnpmStoreVolume = "salmonbus-stories-pnpm-store";
  const corepackCacheVolume = "salmonbus-stories-corepack-cache";
  const storybookStaticVolume = `salmonbus-stories-static-${platformSlug}`;

  const playwrightArguments = [
    "node_modules/@playwright/test/cli.js",
    "test",
    "--config",
    "playwright.stories.config.ts",
    ...(updateSnapshots ? ["--update-snapshots=all"] : []),
    ...extraPlaywrightArguments,
  ];

  const containerCommand = [
    "set -eu",
    "corepack pnpm install --frozen-lockfile --store-dir /cache/pnpm-store",
    'exec node "$@"',
  ].join(" && ");

  const dockerArguments = [
    "run",
    "--rm",
    "--ipc=host",
    "--platform",
    platform,
    "-w",
    "/work/frontend",
    "-e",
    "COREPACK_ENABLE_DOWNLOAD_PROMPT=0",
    "-e",
    "COREPACK_HOME=/cache/corepack",
    "-e",
    "STORYBOOK_DISABLE_TELEMETRY=1",
    ...(process.env.STORYBOOK_SKIP_BUILD ? ["-e", `STORYBOOK_SKIP_BUILD=${process.env.STORYBOOK_SKIP_BUILD}`] : []),
    "-v",
    `${FRONTEND_DIRECTORY}:/work/frontend`,
    "-v",
    `${nodeModulesVolume}:/work/frontend/node_modules`,
    "-v",
    `${storybookStaticVolume}:/work/frontend/storybook-static`,
    "-v",
    `${pnpmStoreVolume}:/cache/pnpm-store`,
    "-v",
    `${corepackCacheVolume}:/cache/corepack`,
    imageName,
    "bash",
    "-c",
    containerCommand,
    "--",
    ...playwrightArguments,
  ];

  console.log(
    `Playwright 컨테이너(${imageName}, ${platform})에서 story 시각 회귀를 ${updateSnapshots ? "갱신" : "비교"}합니다.`,
  );

  const result = spawnSync("docker", dockerArguments, { stdio: "inherit" });
  if (result.error) {
    throw new Error(`Docker 컨테이너 실행에 실패했습니다: ${result.error.message}`);
  }
  process.exit(result.status ?? 1);
}

try {
  main();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(message);
  process.exit(1);
}
