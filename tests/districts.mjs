// Districts ship one file per metro for the app's sake; tests want them all at once.
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "app", "districts");
const entries = await Promise.all(
  readdirSync(dir).filter((f) => f.endsWith(".js")).sort()
    .map(async (f) => [f.replace(/\.js$/, ""), (await import(join(dir, f))).default]),
);
export const DISTRICTS = Object.fromEntries(entries);
