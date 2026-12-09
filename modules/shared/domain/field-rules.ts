/**
 * Format rules shared by every registration form, so the same input is accepted or
 * rejected the same way everywhere and the person is told which field is wrong
 * before anything is sent. The server applies the same rules (see the v77 ticket).
 */

/** Plain ASCII address with a dotted domain and a 2+ letter top-level part. Catches
 * full-width ＠ and ．, commas, spaces and a missing ".com"-style ending. */
export const EMAIL_PATTERN = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,}$/;
export const EMAIL_MAX = 320;

/** Digits with optional leading +, spaces, dashes and brackets; 6–20 digits in all.
 * Accepts HK 8-digit, mainland 11-digit and +852 / +86 forms. */
export const PHONE_PATTERN = /^\+?[0-9(][0-9 ()-]*[0-9]$/;
export const PHONE_MAX = 64;

export function isValidEmail(value: string): boolean {
  const text = value.trim();
  return text.length <= EMAIL_MAX && EMAIL_PATTERN.test(text);
}

export function isValidPhone(value: string): boolean {
  const text = value.trim();
  if (text.length > PHONE_MAX || !PHONE_PATTERN.test(text)) return false;
  const digits = text.replace(/\D/g, "").length;
  return digits >= 6 && digits <= 20;
}

export function isValidHttpUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return (url.protocol === "https:" || url.protocol === "http:") && Boolean(url.hostname);
  } catch {
    return false;
  }
}
