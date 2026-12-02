import i18n from "i18next";

/**
 * Message text kept as a translation key (and values) until it is shown. Notices stored in React
 * state must use this instead of an already translated string, so they follow a later language
 * switch. Render with <CopyText> from the shared UI, or copyText() where a string is required.
 */
export type Copy = Readonly<{ key: string; values?: Readonly<Record<string, string | number>> }>;

export function copy(key: string, values?: Readonly<Record<string, string | number>>): Copy {
  return Object.freeze(values === undefined ? { key } : { key, values: Object.freeze({ ...values }) });
}

/** For string-only props; call it during render of a component that subscribes with useTranslation(). */
export function copyText(value: Copy): string {
  return i18n.t(value.key, value.values);
}
