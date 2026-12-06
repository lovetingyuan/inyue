import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { removePublicSourcemaps, uploadSentrySourcemaps } from "./sentry-sourcemaps.mjs";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("../", import.meta.url));
const nuxt = join(dirname(require.resolve("nuxt/package.json")), "bin/nuxt.mjs");
const wrangler = join(dirname(require.resolve("wrangler/package.json")), "bin/wrangler.js");
const deployOptions = ["--config", ".output/server/wrangler.json", "--env", "production"];
const migrationOptions = ["DB", "--config", "wrangler.jsonc", "--env", "production", "--remote"];
const clientAssets = join(root, ".output/public/_nuxt");
const temp = join(root, "temp");

checkMigrations();
mkdirSync(temp, { recursive: true });
const workerBundle = mkdtempSync(join(temp, "sentry-worker-"));

execFileSync(process.execPath, [nuxt, "build"], {
  cwd: root,
  env: { ...process.env, INYUE_SENTRY_SOURCEMAPS: "1" },
  stdio: "inherit",
});
uploadSentrySourcemaps(root, "inyue-web", clientAssets);
removePublicSourcemaps(clientAssets);

runWrangler(["deploy", ...deployOptions, "--dry-run", "--outdir", workerBundle]);
uploadSentrySourcemaps(root, "inyue-server", workerBundle);
// Ship the exact bundle whose debug ID was uploaded to Sentry.
runWrangler(["deploy", join(workerBundle, "index.js"), ...deployOptions, "--no-bundle"]);

function runWrangler(args) {
  execFileSync(process.execPath, [wrangler, ...args], { cwd: root, stdio: "inherit" });
}

function checkMigrations() {
  const expected = readdirSync(join(root, "server/database/migrations"))
    .filter((name) => name.endsWith(".sql"))
    .sort();
  const apply = `npx wrangler d1 migrations apply ${migrationOptions.join(" ")}`;
  let rows;
  try {
    const output = execFileSync(
      process.execPath,
      [
        wrangler,
        "d1",
        "execute",
        ...migrationOptions,
        "--json",
        "--command",
        "SELECT name FROM d1_migrations",
      ],
      { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
    );
    const [query] = JSON.parse(output);
    if (!query?.success || !Array.isArray(query.results)) {
      throw new Error("Invalid D1 migration response.");
    }
    rows = query.results;
  } catch (cause) {
    throw new Error(`无法确认生产 D1 迁移状态。首次部署请先执行 ${apply}`, { cause });
  }
  const applied = new Set(rows.map(({ name }) => name));
  const pending = expected.filter((name) => !applied.has(name));
  if (pending.length) {
    throw new Error(`生产 D1 尚未应用 ${pending.join("、")}。请先执行 ${apply}`);
  }
}
