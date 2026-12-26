/** 本番と同じ TypeScript（src/）を、Node でそのまま読み込むための準備。load("lib/games/…") で使う */
import { register } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const loader = `
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
const SRC = ${JSON.stringify(path.join(ROOT, "src"))};
export async function resolve(specifier, context, next) {
  let spec = specifier;
  if (spec.startsWith("@/")) spec = pathToFileURL(path.join(SRC, spec.slice(2))).href;
  const rel = spec.startsWith("./") || spec.startsWith("../");
  const file = spec.startsWith("file://");
  if ((rel || file) && !path.extname(spec) && context.parentURL) {
    const base = file ? fileURLToPath(spec) : path.resolve(path.dirname(fileURLToPath(context.parentURL)), spec);
    for (const ext of [".ts", ".tsx", "/index.ts"]) if (existsSync(base + ext)) return { ...(await next(pathToFileURL(base + ext).href, context)), format: "module-typescript" };
  }
  const found = await next(spec, context);
  return found.url.endsWith(".ts") ? { ...found, format: "module-typescript" } : found;
}`;
register(`data:text/javascript,${encodeURIComponent(loader)}`);

export const load = (name) => import(pathToFileURL(path.join(ROOT, "src", name)).href);
