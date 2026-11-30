/**
 * CLI E2E / check (CI gate)
 */
import { describe, it, expect } from "vitest";
import { withDir } from "tmp-promise";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { runZodEnvkit } from "@test/helpers/cli";
import { writeFile } from "@test/helpers/fs";
import { makeMeta } from "@test/helpers/meta";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_FIXTURE = path.resolve(__dirname, "../../fixtures/schema.env.cjs");

async function writeCombinedViolations(dir: string) {
  await writeFile(
    path.join(dir, "env.meta.json"),
    makeMeta(["Z_MISSING", "A_MISSING", "Z_EMPTY", "A_EMPTY", "Z_VALUE", "A_VALUE"]
      .map((key) => ({ key, required: true, example: "example" })))
  );
  await writeFile(
    path.join(dir, ".env"),
    "Z_UNKNOWN=1\nA_UNKNOWN=1\nZ_EMPTY=\nA_EMPTY=\nZ_VALUE=todo\nA_VALUE=changeme\n"
  );
}

function runCombinedViolations(cwd: string, lang: "en" | "ru") {
  return runZodEnvkit({
    cwd,
    args: ["check", "--production", "--lang", lang],
    reject: false,
    inheritProcessEnv: false,
  });
}

describe("CLI E2E / check", () => {
  it("check passes when env ok", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(
        path.join(dir, "env.meta.json"),
        makeMeta([{ key: "PORT", required: true, example: "3000" }])
      );
      await writeFile(path.join(dir, ".env"), "PORT=3000\n");

      const r = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--dotenv", ".env"],
        reject: false,
        inheritProcessEnv: false,
      });

      expect(r.exitCode).toBe(0);
      expect(r.all).toMatch(/ok|в порядке/i);
    }, { unsafeCleanup: true });
  });

  it("check fails on missing required vars", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(
        path.join(dir, "env.meta.json"),
        makeMeta([{ key: "PORT", required: true, example: "3000" }])
      );
      // no .env written

      const r = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--dotenv", ".env"],
        reject: false,
        inheritProcessEnv: false,
      });

      expect(r.exitCode).toBe(1);
      expect((r.all ?? "")).toMatch(/Missing|required|Отсутствуют|обязател/i);
      expect((r.all ?? "")).toContain("PORT");
    }, { unsafeCleanup: true });
  });

  it("check --strict fails on unknown env vars from dotenv", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(
        path.join(dir, "env.meta.json"),
        makeMeta([{ key: "PORT", required: true, example: "3000" }])
      );
      await writeFile(path.join(dir, ".env"), "PORT=3000\nEXTRA=1\n");

      const r = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--strict", "--dotenv", ".env"],
        reject: false,
        inheritProcessEnv: false,
      });

      expect(r.exitCode).toBe(1);
      expect(r.all).toMatch(/Unknown|неизвест/i);
      expect(r.all).toMatch(/dotenv-loaded|dotenv|dotenv-файл/i);
      expect(r.all).toContain("EXTRA");
    }, { unsafeCleanup: true });
  });

  it("check --strict groups missing and unknown sections in one failure", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(
        path.join(dir, "env.meta.json"),
        makeMeta([{ key: "PORT", required: true, example: "3000" }])
      );
      await writeFile(path.join(dir, ".env"), "EXTRA=1\n");

      const r = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--strict", "--dotenv", ".env"],
        reject: false,
        inheritProcessEnv: false,
      });

      expect(r.exitCode).toBe(1);
      expect(r.all).toMatch(/Environment is invalid|некорректно/i);
      expect(r.all).toMatch(/Missing|required|Отсутствуют|обязател/i);
      expect(r.all).toMatch(/Unknown|неизвест/i);
      expect(r.all).toContain("PORT");
      expect(r.all).toContain("EXTRA");
    }, { unsafeCleanup: true });
  });

  it("check --strict output stays deterministic across repeated runs", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(
        path.join(dir, "env.meta.json"),
        makeMeta([{ key: "PORT", required: true, example: "3000" }])
      );
      await writeFile(path.join(dir, ".env"), "EXTRA=1\n");

      const run1 = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--strict", "--dotenv", ".env", "--lang", "en"],
        reject: false,
        inheritProcessEnv: false,
      });
      const run2 = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--strict", "--dotenv", ".env", "--lang", "en"],
        reject: false,
        inheritProcessEnv: false,
      });

      expect(run1.exitCode).toBe(1);
      expect(run2.exitCode).toBe(1);

      // Exact string lock to prevent accidental formatting drift.
      expect(run2.all).toBe(run1.all);
    }, { unsafeCleanup: true });
  });

  it("check --strict ignores host env noise (dotenv-only unknown check)", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(
        path.join(dir, "env.meta.json"),
        makeMeta([{ key: "PORT", required: true, example: "3000" }])
      );
      await writeFile(path.join(dir, ".env"), "PORT=3000\n");

      const r = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--strict", "--dotenv", ".env"],
        reject: false,
        // важно: разрешаем host env, но strict должен смотреть только на dotenv env
        inheritProcessEnv: true,
        env: { EXTRA_HOST_NOISE: "1" },
      });

      expect(r.exitCode).toBe(0);
      expect(r.all).not.toMatch(/EXTRA_HOST_NOISE/i);
    }, { unsafeCleanup: true });
  });

  it("check --production fails on unknown env vars from dotenv", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(
        path.join(dir, "env.meta.json"),
        makeMeta([{ key: "PORT", required: true, example: "3000" }])
      );
      await writeFile(path.join(dir, ".env"), "PORT=1\nEXTRA=1\n");

      const r = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--production", "--dotenv", ".env"],
        reject: false,
        inheritProcessEnv: false,
      });

      expect(r.exitCode).toBe(1);
      expect(r.all).toMatch(/Unknown|неизвест/i);
      expect(r.all).toMatch(/dotenv-loaded|dotenv|dotenv-файл/i);
      expect(r.all).toContain("EXTRA");
    }, { unsafeCleanup: true });
  });

  it("check --production ignores host env noise (dotenv-only unknown check)", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(
        path.join(dir, "env.meta.json"),
        makeMeta([{ key: "PORT", required: true, example: "3000" }])
      );
      // value must differ from meta example so placeholder rule does not fire
      await writeFile(path.join(dir, ".env"), "PORT=8080\n");

      const r = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--production", "--dotenv", ".env"],
        reject: false,
        inheritProcessEnv: true,
        env: { EXTRA_HOST_NOISE: "1" },
      });

      expect(r.exitCode).toBe(0);
      expect(r.all).not.toMatch(/EXTRA_HOST_NOISE/i);
    }, { unsafeCleanup: true });
  });

  it("check --production reports combined violations in a fixed order", async () => {
    await withDir(async ({ path: dir }) => {
      await writeCombinedViolations(dir);

      const first = await runCombinedViolations(dir, "en");
      const second = await runCombinedViolations(dir, "en");

      expect(first.exitCode).toBe(1);
      expect(second.exitCode).toBe(1);
      expect(second.all).toBe(first.all);

      expect(first.stderr.split("\n\n").map((section) =>
        Array.from(section.matchAll(/^- (\S+)/gm), ([, key]) => key)
      )).toEqual([
        ["A_UNKNOWN", "Z_UNKNOWN"],
        ["A_MISSING", "Z_MISSING"],
        ["A_EMPTY", "Z_EMPTY"],
        ["A_VALUE", "Z_VALUE"],
      ]);
    }, { unsafeCleanup: true });
  });

  it("check --production keeps the same error structure in en and ru", async () => {
    await withDir(async ({ path: dir }) => {
      await writeCombinedViolations(dir);

      const en = await runCombinedViolations(dir, "en");
      const ru = await runCombinedViolations(dir, "ru");
      expect(en.exitCode).toBe(1);
      expect(ru.exitCode).toBe(1);

      const markers = (output: string) => output.split("\n").map((line) => {
        if (line.startsWith("❌")) return "❌";
        if (line.startsWith("- ")) return "- ";
        return line ? "heading" : "";
      });
      expect(markers(en.stderr)).toEqual([
        "❌", "heading", "- ", "- ", "",
        "heading", "- ", "- ", "",
        "heading", "- ", "- ", "",
        "heading", "- ", "- ",
      ]);
      expect(markers(ru.stderr)).toEqual(markers(en.stderr));
    }, { unsafeCleanup: true });
  });

  it("check --production unknown output stays deterministic in ru", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(
        path.join(dir, "env.meta.json"),
        makeMeta([{ key: "PORT", required: true, example: "3000" }])
      );
      await writeFile(path.join(dir, ".env"), "PORT=8080\nEXTRA=1\n");
      const run1 = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--production", "--dotenv", ".env", "--lang", "ru"],
        reject: false,
        inheritProcessEnv: false,
      });
      const run2 = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--production", "--dotenv", ".env", "--lang", "ru"],
        reject: false,
        inheritProcessEnv: false,
      });

      expect(run1.exitCode).toBe(1);
      expect(run2.exitCode).toBe(1);
      expect(run2.all).toBe(run1.all);
    }, { unsafeCleanup: true });
  });

  it("check --production fails on empty required dotenv value (PORT=)", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(
        path.join(dir, "env.meta.json"),
        makeMeta([{ key: "PORT", required: true, example: "3000" }])
      );
      await writeFile(path.join(dir, ".env"), "PORT=\n");

      const r = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--production", "--dotenv", ".env"],
        reject: false,
        inheritProcessEnv: false,
      });

      expect(r.exitCode).toBe(1);
      expect(r.all).toMatch(/empty|пуст/i);
      expect(r.all).toContain("PORT");
    }, { unsafeCleanup: true });
  });

  it("check --production fails on whitespace-only required dotenv value", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(
        path.join(dir, "env.meta.json"),
        makeMeta([{ key: "PORT", required: true, example: "3000" }])
      );
      await writeFile(path.join(dir, ".env"), 'PORT="   "\n');

      const r = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--production", "--dotenv", ".env"],
        reject: false,
        inheritProcessEnv: false,
      });

      expect(r.exitCode).toBe(1);
      expect(r.all).toMatch(/empty|пуст/i);
      expect(r.all).toContain("PORT");
    }, { unsafeCleanup: true });
  });

  it("check without --production keeps current behavior for whitespace-only dotenv value", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(
        path.join(dir, "env.meta.json"),
        makeMeta([{ key: "PORT", required: true, example: "3000" }])
      );
      await writeFile(path.join(dir, ".env"), 'PORT="   "\n');

      const r = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--dotenv", ".env"],
        reject: false,
        inheritProcessEnv: false,
      });

      expect(r.exitCode).toBe(0);
      expect(r.all).toMatch(/ok|в порядке/i);
    }, { unsafeCleanup: true });
  });

  it("check without --production still fails on empty dotenv value (PORT=)", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(
        path.join(dir, "env.meta.json"),
        makeMeta([{ key: "PORT", required: true, example: "3000" }])
      );
      await writeFile(path.join(dir, ".env"), "PORT=\n");

      const r = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--dotenv", ".env"],
        reject: false,
        inheritProcessEnv: false,
      });

      expect(r.exitCode).toBe(1);
      expect(r.all).toMatch(/Missing|required|Отсутствуют|обязател/i);
      expect(r.all).toContain("PORT");
    }, { unsafeCleanup: true });
  });

  it("check --production empty required output stays deterministic across repeated runs", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(
        path.join(dir, "env.meta.json"),
        makeMeta([{ key: "PORT", required: true, example: "3000" }])
      );
      await writeFile(path.join(dir, ".env"), "PORT=\n");

      const run1 = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--production", "--dotenv", ".env", "--lang", "en"],
        reject: false,
        inheritProcessEnv: false,
      });
      const run2 = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--production", "--dotenv", ".env", "--lang", "en"],
        reject: false,
        inheritProcessEnv: false,
      });

      expect(run1.exitCode).toBe(1);
      expect(run2.exitCode).toBe(1);
      expect(run2.all).toBe(run1.all);
    }, { unsafeCleanup: true });
  });

  it("check --production fails when value matches meta example", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(
        path.join(dir, "env.meta.json"),
        makeMeta([{ key: "PORT", required: true, example: "3000" }])
      );
      await writeFile(path.join(dir, ".env"), "PORT=3000\n");

      const r = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--production", "--dotenv", ".env"],
        reject: false,
        inheritProcessEnv: false,
      });

      expect(r.exitCode).toBe(1);
      expect(r.all).toMatch(/Placeholder|placeholder/i);
      expect(r.all).toContain("PORT");
      expect(r.all).toMatch(/matches meta example/i);
    }, { unsafeCleanup: true });
  });

  it("check --production fails on literal placeholders (changeme/todo/xxx)", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(
        path.join(dir, "env.meta.json"),
        makeMeta([
          { key: "APP_NAME", required: true, example: "my-app" },
          { key: "FEATURE", required: true, example: "on" },
          { key: "CODE", required: true, example: "abc" },
        ])
      );
      await writeFile(path.join(dir, ".env"), "APP_NAME=changeme\nFEATURE=TODO\nCODE=xxx\n");

      const r = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--production", "--dotenv", ".env", "--lang", "en"],
        reject: false,
        inheritProcessEnv: false,
      });

      expect(r.exitCode).toBe(1);
      expect(r.all).toContain("APP_NAME");
      expect(r.all).toContain("FEATURE");
      expect(r.all).toContain("CODE");
      expect(r.all).toMatch(/literal: changeme/);
      expect(r.all).toMatch(/literal: todo/);
      expect(r.all).toMatch(/literal: xxx/);
    }, { unsafeCleanup: true });
  });

  it("check --production fails on angle-bracket and YOUR_*_HERE templates", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(
        path.join(dir, "env.meta.json"),
        makeMeta([
          { key: "HOST", required: true, example: "localhost" },
          { key: "CLIENT_ID", required: true, example: "id" },
        ])
      );
      await writeFile(
        path.join(dir, ".env"),
        "HOST=<HOSTNAME>\nCLIENT_ID=YOUR_CLIENT_ID_HERE\n"
      );

      const r = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--production", "--dotenv", ".env", "--lang", "en"],
        reject: false,
        inheritProcessEnv: false,
      });

      expect(r.exitCode).toBe(1);
      expect(r.all).toContain("HOST");
      expect(r.all).toContain("CLIENT_ID");
      expect(r.all).toMatch(/angle-bracket template/);
      expect(r.all).toMatch(/YOUR_\*_HERE template/);
    }, { unsafeCleanup: true });
  });

  it("check --production does not false-positive on real URLs or valid values", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(
        path.join(dir, "env.meta.json"),
        makeMeta([
          { key: "PORT", required: true, example: "3000" },
          { key: "SITE_URL", required: true, example: "https://example.com" },
          { key: "NOTE", required: false, example: "note" },
        ])
      );
      await writeFile(
        path.join(dir, ".env"),
        "PORT=8080\nSITE_URL=https://api.example.com/v1/todo?x=1\nNOTE=ready\n"
      );

      const r = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--production", "--dotenv", ".env"],
        reject: false,
        inheritProcessEnv: false,
      });

      expect(r.exitCode).toBe(0);
      expect(r.all).toMatch(/ok|в порядке/i);
      expect(r.all).not.toMatch(/Placeholder|placeholder/i);
    }, { unsafeCleanup: true });
  });

  it("check --production masks secret placeholder output (no raw value)", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(
        path.join(dir, "env.meta.json"),
        makeMeta([{ key: "API_KEY", required: true, example: "sk_live_xxx" }])
      );
      await writeFile(path.join(dir, ".env"), "API_KEY=changeme\n");

      const r = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--production", "--dotenv", ".env", "--lang", "en"],
        reject: false,
        inheritProcessEnv: false,
      });

      expect(r.exitCode).toBe(1);
      expect(r.all).toContain("API_KEY");
      expect(r.all).toMatch(/literal placeholder/);
      expect(r.all).not.toMatch(/literal: changeme/);
      expect(r.all).not.toContain("sk_live_xxx");
    }, { unsafeCleanup: true });
  });

  it("check without --production allows placeholder values", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(
        path.join(dir, "env.meta.json"),
        makeMeta([{ key: "PORT", required: true, example: "3000" }])
      );
      await writeFile(path.join(dir, ".env"), "PORT=changeme\n");

      const r = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--dotenv", ".env"],
        reject: false,
        inheritProcessEnv: false,
      });

      expect(r.exitCode).toBe(0);
      expect(r.all).toMatch(/ok|в порядке/i);
    }, { unsafeCleanup: true });
  });

  it("check without --strict passes when unknown vars present in dotenv", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(
        path.join(dir, "env.meta.json"),
        makeMeta([{ key: "PORT", required: true, example: "3000" }])
      );
      await writeFile(path.join(dir, ".env"), "PORT=3000\nEXTRA=1\n");

      const r = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--dotenv", ".env"],
        reject: false,
        inheritProcessEnv: false,
      });

      expect(r.exitCode).toBe(0);
      expect(r.all).toMatch(/ok|в порядке/i);
    }, { unsafeCleanup: true });
  });

  it("dotenv priority: later files override earlier ones", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(
        path.join(dir, "env.meta.json"),
        makeMeta([{ key: "PORT", required: true, example: "3000" }])
      );

      await writeFile(path.join(dir, ".env"), "PORT=3000\n");
      await writeFile(path.join(dir, ".env.local"), "PORT=4000\n");

      const r = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--dotenv", ".env,.env.local"],
        reject: false,
        inheritProcessEnv: false,
      });

      // check не выводит значение, но должен пройти (PORT присутствует)
      expect(r.exitCode).toBe(0);

      // Доп. проверка через show чтобы гарантировать override семантику (не ломает контракт check)
      const s = await runZodEnvkit({
        cwd: dir,
        args: ["show", "--dotenv", ".env,.env.local", "--mask-mode", "none"],
        reject: false,
        inheritProcessEnv: false,
      });

      expect(s.exitCode).toBe(0);
      expect(s.all).toContain("4000");
      expect(s.all).not.toContain("3000");
    }, { unsafeCleanup: true });
  });

  it("check --schema accepts an empty Zod object with empty meta", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(path.join(dir, "env.meta.json"), "{}");
      const zodPath = createRequire(import.meta.url).resolve("zod");
      await writeFile(
        path.join(dir, "schema.cjs"),
        `const { z } = require(${JSON.stringify(zodPath)}); module.exports = z.object({});\n`
      );
      const result = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--schema", "schema.cjs"],
        inheritProcessEnv: false,
      });

      expect(result.exitCode).toBe(0);
    }, { unsafeCleanup: true });
  });

  it("check --schema with matching meta passes", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(
        path.join(dir, "env.meta.json"),
        makeMeta([
          { key: "PORT", required: true, example: "3000" },
          { key: "NODE_ENV", required: true, example: "development" },
        ])
      );
      await writeFile(path.join(dir, ".env"), "PORT=3000\nNODE_ENV=test\n");

      const r = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--dotenv", ".env", "--schema", SCHEMA_FIXTURE],
        reject: false,
        inheritProcessEnv: false,
      });

      expect(r.exitCode).toBe(0);
      expect(r.all).toMatch(/ok|в порядке/i);
    }, { unsafeCleanup: true });
  });

  it("check --schema with schema key not in meta fails in strict mode", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(
        path.join(dir, "env.meta.json"),
        makeMeta([{ key: "PORT", required: true, example: "3000" }])
      );
      await writeFile(path.join(dir, ".env"), "PORT=3000\nNODE_ENV=test\n");

      const r = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--dotenv", ".env", "--schema", SCHEMA_FIXTURE, "--schema-mode", "strict"],
        reject: false,
        inheritProcessEnv: false,
      });

      expect(r.exitCode).toBe(1);
      expect(r.all).toMatch(/not listed in env\.meta|not in meta|SCHEMA_VARS_NOT_IN_META|отсутствуют/i);
      expect(r.all).toContain("NODE_ENV");
    }, { unsafeCleanup: true });
  });

  it("check --schema strict mismatch output stays deterministic across repeated runs", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(
        path.join(dir, "env.meta.json"),
        makeMeta([{ key: "PORT", required: true, example: "3000" }])
      );
      await writeFile(path.join(dir, ".env"), "PORT=3000\nNODE_ENV=test\n");

      const run1 = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--dotenv", ".env", "--schema", SCHEMA_FIXTURE, "--schema-mode", "strict", "--lang", "en"],
        reject: false,
        inheritProcessEnv: false,
      });
      const run2 = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--dotenv", ".env", "--schema", SCHEMA_FIXTURE, "--schema-mode", "strict", "--lang", "en"],
        reject: false,
        inheritProcessEnv: false,
      });

      expect(run1.exitCode).toBe(1);
      expect(run2.exitCode).toBe(1);
      expect(run2.all).toBe(run1.all);
    }, { unsafeCleanup: true });
  });

  it("check --schema-mode invalid keeps same error structure in en and ru", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(
        path.join(dir, "env.meta.json"),
        makeMeta([{ key: "PORT", required: true, example: "3000" }])
      );
      await writeFile(path.join(dir, ".env"), "PORT=3000\n");

      const en = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--dotenv", ".env", "--schema", SCHEMA_FIXTURE, "--schema-mode", "oops", "--lang", "en"],
        reject: false,
        inheritProcessEnv: false,
      });
      const ru = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--dotenv", ".env", "--schema", SCHEMA_FIXTURE, "--schema-mode", "oops", "--lang", "ru"],
        reject: false,
        inheritProcessEnv: false,
      });

      expect(en.exitCode).toBe(1);
      expect(ru.exitCode).toBe(1);

      const enAll = en.all ?? "";
      const ruAll = ru.all ?? "";
      expect(enAll).toContain("warn | strict");
      expect(ruAll).toContain("warn | strict");
      expect(enAll.match(/^- /gm)?.length ?? 0).toBe(1);
      expect(ruAll.match(/^- /gm)?.length ?? 0).toBe(1);
      expect(enAll).toMatch(/Invalid schema mode/i);
      expect(ruAll).toMatch(/Неверный режим schema/i);
    }, { unsafeCleanup: true });
  });

  it("check --schema with meta key not in schema fails in strict mode", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(
        path.join(dir, "env.meta.json"),
        makeMeta([
          { key: "PORT", required: true, example: "3000" },
          { key: "NODE_ENV", required: true, example: "development" },
          { key: "EXTRA_IN_META", required: false, example: "x" },
        ])
      );
      await writeFile(path.join(dir, ".env"), "PORT=3000\nNODE_ENV=test\nEXTRA_IN_META=x\n");

      const r = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--dotenv", ".env", "--schema", SCHEMA_FIXTURE, "--schema-mode", "strict"],
        reject: false,
        inheritProcessEnv: false,
      });

      expect(r.exitCode).toBe(1);
      expect(r.all).toMatch(/not in schema|META_VARS_NOT_IN_SCHEMA|отсутствуют в схеме/i);
      expect(r.all).toContain("EXTRA_IN_META");
    }, { unsafeCleanup: true });
  });

  it("check --schema --schema-mode warn exits 0 but prints mismatch", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(
        path.join(dir, "env.meta.json"),
        makeMeta([{ key: "PORT", required: true, example: "3000" }])
      );
      await writeFile(path.join(dir, ".env"), "PORT=3000\nNODE_ENV=test\n");

      const r = await runZodEnvkit({
        cwd: dir,
        args: ["check", "--dotenv", ".env", "--schema", SCHEMA_FIXTURE, "--schema-mode", "warn"],
        reject: false,
        inheritProcessEnv: false,
      });

      expect(r.exitCode).toBe(0);
      expect(r.all).toMatch(/NODE_ENV|not listed|not in meta/i);
      expect(r.all).toMatch(/ok|в порядке/i);
    }, { unsafeCleanup: true });
  });
});