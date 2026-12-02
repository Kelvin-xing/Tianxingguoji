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
  // i18n.t("key") translates now; copy("key") stores the key for later. Both read back as the zh-TW text.
  const call = /(?:\bi18n\.t|(?<![\w.])copy)\(\s*(["'])([\w.]+)\1\s*\)/;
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

/** The zh-TW text of a stored Copy, so tests keep asserting the original Chinese wording. */
export function zhOf(value: { readonly key: string; readonly values?: Readonly<Record<string, string | number>> }): string {
  return lookup(value.key).replace(/\{\{(\w+)\}\}/g, (_match, name: string) => String(value.values?.[name] ?? `{{${name}}}`));
}

/** Maps every Copy in a validation result back to its zh-TW text. */
export function zhOfAll(value: object): Record<string, string> {
  return Object.fromEntries(Object.entries(value)
    .filter((entry): entry is [string, { readonly key: string }] => typeof entry[1]?.key === "string")
    .map(([name, message]) => [name, zhOf(message)]));
}
