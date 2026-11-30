// src/cli/commands/check.ts
import type { Command } from "commander";
import type { Lang } from "../../i18n.js";
import { t } from "../../i18n.js";
import { loadDotEnv } from "../lib/dotenv.js";
import { loadMeta } from "../lib/meta.js";
import { loadSchemaFile } from "../lib/schema.js";
import { fail, type MsgKey } from "../lib/fail.js";
import { getMissingEnv, getUnknownEnv, getEmptyRequiredEnv } from "../../env.js";
import {
  findProductionPlaceholders,
  formatPlaceholderHit,
} from "../lib/production-placeholder.js";

type ErrorRow = { key: string; line: string };

function keyRows(keys: string[]): ErrorRow[] {
  return keys.map((key) => ({ key, line: `- ${key}` }));
}

function formatErrorSections(
  lang: Lang,
  sections: Array<{ heading: MsgKey; rows: ErrorRow[] }>
): string[] {
  const lines: string[] = [];
  for (const { heading, rows } of sections) {
    if (!rows.length) continue;
    if (lines.length) lines.push("");

    lines.push(t(lang, heading));
    rows.sort((a, b) => a.key.localeCompare(b.key, "en") ||
      (a.key < b.key ? -1 : Number(a.key > b.key)));
    lines.push(...rows.map(({ line }) => line));
  }
  return lines;
}

/**
 * Register `zod-envkit check`.
 *
 * CONTRACT (stable in 1.x):
 * - exit 0 when env is OK
 * - exit 1 on user errors (missing/unknown/invalid config)
 * - in --strict mode unknown vars are checked against dotenv-only keys
 * - with --production: unknown dotenv keys fail like --strict; empty required and placeholder values fail
 * - with --schema: compare schema keys vs meta keys; --schema-mode warn|strict
 */
export function registerCheck(program: Command, getLang: () => Lang) {
  program
    .command("check")
    .description("Exit with code 1 if env is invalid (loads dotenv)")
    .option("-c, --config <file>", "Path to env meta json", "env.meta.json")
    .option("--dotenv <list>", "Comma-separated dotenv files (default: .env)", ".env")
    .option("--strict", "Fail if unknown env vars are present (dotenv-only)")
    .option(
      "--production",
      "Production guard: stricter deploy/CI checks (unknown dotenv keys, empty required, placeholders)"
    )
    .option(
      "--schema <file>",
      "Path to JS file exporting Zod object; run schema↔meta consistency check"
    )
    .option(
      "--schema-mode <mode>",
      "Schema↔meta consistency: warn (report, exit 0) or strict (report, exit 1)",
      "strict"
    )
    .action(async (opts) => {
      const lang = getLang();
      const production = Boolean(opts.production);
      const strictEffective = Boolean(opts.strict) || production;

      const loaded = loadDotEnv(opts.dotenv);
      const { meta } = loadMeta(lang, opts.config);

      const unknown = strictEffective ? getUnknownEnv(meta, loaded.env) : [];
      const emptyRequired = production ? getEmptyRequiredEnv(meta, loaded.env) : [];
      const emptyRequiredSet = new Set(emptyRequired);
      const missing = getMissingEnv(meta, process.env).filter(
        (key) => !emptyRequiredSet.has(key)
      );
      const placeholders = production ? findProductionPlaceholders(meta, loaded.env) : [];

      const sections = formatErrorSections(lang, [
        { heading: "UNKNOWN_ENV", rows: keyRows(unknown) },
        { heading: "MISSING_ENV", rows: keyRows(missing) },
        { heading: "EMPTY_REQUIRED_ENV", rows: keyRows(emptyRequired) },
        {
          heading: "PLACEHOLDER_ENV",
          rows: placeholders.map((hit) => ({ key: hit.key, line: formatPlaceholderHit(hit) })),
        },
      ]);

      if (sections.length) {
        fail(lang, "ENV_INVALID", sections);
      }

      if (opts.schema) {
        const schemaMode = String(opts.schemaMode ?? "strict").toLowerCase();
        if (schemaMode !== "warn" && schemaMode !== "strict") {
          fail(lang, "INVALID_SCHEMA_MODE", ["- warn | strict"]);
        }

        const { keys: schemaKeys } = await loadSchemaFile(opts.schema, lang);
        const metaKeys = new Set(Object.keys(meta));

        const inSchemaNotMeta = schemaKeys.filter((k) => !metaKeys.has(k));
        const inMetaNotSchema = [...metaKeys].filter((k) => !schemaKeys.includes(k));

        const hasMismatch = inSchemaNotMeta.length > 0 || inMetaNotSchema.length > 0;

        if (hasMismatch) {
          const lines: string[] = [];
          if (inSchemaNotMeta.length) {
            lines.push(`❌ ${t(lang, "SCHEMA_VARS_NOT_IN_META")}`);
            inSchemaNotMeta.sort((a, b) => a.localeCompare(b)).forEach((k) => lines.push(`- ${k}`));
            lines.push(`   ${t(lang, "SCHEMA_HINT_ADD_TO_META")}`);
            lines.push("");
          }
          if (inMetaNotSchema.length) {
            lines.push(`❌ ${t(lang, "META_VARS_NOT_IN_SCHEMA")}`);
            inMetaNotSchema.sort((a, b) => a.localeCompare(b)).forEach((k) => lines.push(`- ${k}`));
            lines.push(`   ${t(lang, "META_HINT_SYNC_SCHEMA")}`);
          }
          const out = lines.join("\n");
          if (schemaMode === "strict") {
            console.error(out);
            process.exit(1);
          }
          console.warn(out);
        }
      }

      console.log(`✅ ${t(lang, "ENV_OK")}`);
      process.exit(0);
    });
}