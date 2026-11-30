/**
 * ROBUST / invalid or missing meta
 */

import { describe, it, expect } from "vitest";
import { withDir } from "tmp-promise";
import path from "node:path";
import { runZodEnvkit } from "../../helpers/cli";
import { writeFile, exists } from "../../helpers/fs";

describe("ROBUST / meta invalid", () => {
  it("missing env.meta.json (and no .env.example) => generate exit != 0", async () => {
    await withDir(async ({ path: dir }) => {
      const r = await runZodEnvkit({ cwd: dir, args: ["generate"], reject: false });
      expect(r.exitCode).not.toBe(0);
      expect(r.all).toMatch(/Run:\s*npx zod-envkit generate/i);
    }, { unsafeCleanup: true });
  });

  it("invalid env.meta.json => generate exit != 0", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(path.join(dir, "env.meta.json"), "{not json}");
      const r = await runZodEnvkit({ cwd: dir, args: ["generate"], reject: false });

      expect(r.exitCode).not.toBe(0);

      const out = (r.all ?? "").toLowerCase();
      expect(out).toMatch(/parse|json|syntax|failed|error|invalid/);
      expect(r.all).toMatch(/Run:\s*npx zod-envkit generate/i);
    }, { unsafeCleanup: true });
  });

  it("missing meta but .env.example exists => generate succeeds (fallback)", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(path.join(dir, ".env.example"), "PORT=3000\n");

      const r = await runZodEnvkit({ cwd: dir, args: ["generate"], reject: false });

      expect(r.exitCode).toBe(0);

      const out = r.all ?? "";
      expect(out).toMatch(/falling back|minimal meta|\.env\.example/i);
      expect(out).not.toMatch(/^❌/m);
    }, { unsafeCleanup: true });
  });

  it("missing meta + empty/comment-only .env.example => generate fails with actionable hint", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(path.join(dir, ".env.example"), "\n   \n# comment only\n   # another\n  \n");

      const r = await runZodEnvkit({ cwd: dir, args: ["generate"], reject: false });
      expect(r.exitCode).not.toBe(0);
      expect(r.all).toMatch(/no parseable variables|нет распознаваемых переменных/i);
      expect(r.all).toMatch(/Add at least one KEY=value|create env\.meta\.json/i);
    }, { unsafeCleanup: true });
  });

  it("invalid env.meta.json => show exit != 0", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(path.join(dir, "env.meta.json"), "{not json}");
      const r = await runZodEnvkit({ cwd: dir, args: ["show"], reject: false });
      expect(r.exitCode).not.toBe(0);
      expect((r.all ?? "").toLowerCase()).toMatch(/parse|json|failed|error|invalid/);
    }, { unsafeCleanup: true });
  });

  it("invalid env.meta.json => check exit != 0", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(path.join(dir, "env.meta.json"), "{broken");
      const r = await runZodEnvkit({ cwd: dir, args: ["check"], reject: false });
      expect(r.exitCode).not.toBe(0);
      expect((r.all ?? "").toLowerCase()).toMatch(/parse|json|failed|error|invalid/);
    }, { unsafeCleanup: true });
  });

  it.each(["null", "[]", '{"PORT":null}', '{"PORT":{"example":3000}}'])(
    "rejects invalid metadata shape %s with a CLI error",
    async (input) => {
      await withDir(async ({ path: dir }) => {
        await writeFile(path.join(dir, "env.meta.json"), input);
        const result = await runZodEnvkit({ cwd: dir, args: ["check", "--lang", "en"] });

        expect(result.exitCode).toBe(1);
        expect(result.stderr).toMatch(/^❌ Failed to read\/parse env meta file:/);
        expect(result.stderr).not.toMatch(/TypeError|^\s+at /m);
      }, { unsafeCleanup: true });
    }
  );

  it("valid empty env.meta.json {} => generate exit 0", async () => {
    await withDir(async ({ path: dir }) => {
      await writeFile(path.join(dir, "env.meta.json"), "{}");
      const r = await runZodEnvkit({ cwd: dir, args: ["generate"], reject: false });
      expect(r.exitCode).toBe(0);
    }, { unsafeCleanup: true });
  });
});