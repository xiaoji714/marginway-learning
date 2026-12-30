import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { transformSync } from "esbuild";
import { expect, test } from "vitest";

test("the SideOrb installer upgrades existing extension folders without changing the native host identity", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "sideorb-install-"));
  t.onTestFinished(() => rmSync(temp, { recursive: true, force: true }));
  const media = join(temp, "media");
  const runtime = join(media, "runtime");
  const installer = join(runtime, "install.mjs");
  const home = join(temp, "home");
  const target = join(temp, "extension");
  for (const dir of [
    runtime,
    join(media, "extension"),
    join(media, "skills"),
    target,
  ])
    mkdirSync(dir, { recursive: true });
  writeFileSync(
    installer,
    transformSync(readFileSync("scripts/install.ts", "utf8"), {
      loader: "ts",
      format: "esm",
    }).code,
  );
  writeFileSync(join(runtime, "native-host.js"), "");
  copyFileSync(
    "apps/extension/public/manifest.json",
    join(media, "extension/manifest.json"),
  );
  const id = "a".repeat(32);
  const install = () =>
    spawnSync(
      process.execPath,
      [
        installer,
        "--skip-registration",
        "--home",
        home,
        "--extension-id",
        id,
        "--extension-dir",
        target,
      ],
      { encoding: "utf8" },
    );
  const manifest = join(target, "manifest.json");
  writeFileSync(manifest, JSON.stringify({ name: "Unrelated extension" }));
  expect(install().status).not.toBe(0);
  expect(JSON.parse(readFileSync(manifest, "utf8")).name).toBe(
    "Unrelated extension",
  );
  expect(existsSync(home)).toBe(false);

  const names = [
    "语境 Context · 双语学习",
    "语境 · Marginway",
    "Marginway · 语境",
    "SideOrb 阅读助手",
  ];
  for (const name of names) {
    writeFileSync(manifest, JSON.stringify({ name }));
    const result = install();
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(readFileSync(manifest, "utf8")).name).toBe(
      "SideOrb 阅读助手",
    );
    expect(result.stdout).toContain("SideOrb 阅读助手");
  }
  const backups = join(home, ".local/share/learning-companion/backups");
  expect(
    readdirSync(backups)
      .map(
        (dir) =>
          JSON.parse(readFileSync(join(backups, dir, "manifest.json"), "utf8"))
            .name,
      )
      .sort(),
  ).toEqual(names.sort());
  const host = readdirSync(home, { recursive: true }).find((path) =>
    String(path).endsWith("com.learning_companion.host.json"),
  );
  expect(
    JSON.parse(readFileSync(join(home, String(host)), "utf8")),
  ).toMatchObject({
    name: "com.learning_companion.host",
    allowed_origins: [`chrome-extension://${id}/`],
  });
});
