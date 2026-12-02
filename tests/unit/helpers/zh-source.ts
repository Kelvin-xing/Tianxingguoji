import { readFileSync } from "node:fs";

const zh = JSON.parse(readFileSync(new URL("../../../i18n/zh-TW.json", import.meta.url), "utf8")) as Record<string, unknown>;

function lookup(key: string): string {
  const value = key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], zh);
  if (typeof value !== "string") throw new TypeError(`zh-TW is missing ${key}`);
  return value;
}

/**
 * Re-inserts the zh-TW copy for every parameterless i18n.t("key") call, so source-level
 * assertions written against the original Chinese text keep checking the same wording.
 * Throws when a referenced key is missing, so a typo cannot pass silently.
 */
export function withZhCopy(source: string, options: { readonly keyLiterals?: string } = {}): string {
  const call = /\bi18n\.t\(\s*(["'])([\w.]+)\1\s*\)/;
  const withCalls = source
    .replace(new RegExp(`=\\{${call.source}\\}`, "g"), (_match, _quote, key: string) => `="${lookup(key)}"`)
    .replace(new RegExp(`\\{${call.source}\\}`, "g"), (_match, _quote, key: string) => lookup(key))
    .replace(new RegExp(call.source, "g"), (_match, _quote, key: string) => `'${lookup(key)}'`);
  if (!options.keyLiterals) return withCalls;
  // Server pages keep translation keys as plain strings and render them through TranslatedText.
  const namespace = options.keyLiterals.replace(/\./g, "\\.");
  return withCalls
    .replace(new RegExp(`<TranslatedText translationKey="(${namespace}\\.[\\w.]+)" />`, "g"), (_match, key: string) => lookup(key))
    .replace(new RegExp(`(["'])(${namespace}\\.[\\w.]+)\\1`, "g"), (_match, quote: string, key: string) => `${quote}${lookup(key)}${quote}`);
}
