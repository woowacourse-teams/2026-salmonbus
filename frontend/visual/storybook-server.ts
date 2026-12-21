import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { parseArgs } from "node:util";

const storybookDirectory = path.resolve(import.meta.dirname, "../storybook-static");
const indexJsonPath = path.join(storybookDirectory, "index.json");

const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".cjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".map": "application/json; charset=utf-8",
};

async function resolveStaticFile(pathname: string): Promise<string | null> {
  const normalizedPathname = pathname === "/" ? "/index.html" : pathname;
  const candidatePath = path.resolve(storybookDirectory, `.${normalizedPathname}`);
  if (candidatePath !== storybookDirectory && !candidatePath.startsWith(storybookDirectory + path.sep)) {
    return null;
  }
  const fileStats = await stat(candidatePath).catch(() => null);
  return fileStats?.isFile() ? candidatePath : null;
}

const { values } = parseArgs({ options: { port: { type: "string" } } });
const port = Number(values.port);
if (!Number.isInteger(port) || port <= 0) {
  throw new Error(`유효한 --port 인자가 필요합니다: ${String(values.port ?? "")}`);
}

await stat(indexJsonPath).catch(() => {
  throw new Error(`${indexJsonPath} 파일이 없습니다. 먼저 Storybook 정적 빌드를 실행해 주세요.`);
});

createServer(async (request, response) => {
  const { pathname } = new URL(request.url ?? "/", "http://127.0.0.1");
  const filePath = await resolveStaticFile(decodeURIComponent(pathname));
  if (!filePath) {
    response.writeHead(404).end();
    return;
  }

  response.writeHead(200, { "Content-Type": contentTypes[path.extname(filePath)] ?? "application/octet-stream" });
  if (request.method === "HEAD") {
    response.end();
    return;
  }
  createReadStream(filePath).pipe(response);
}).listen(port, "127.0.0.1");
