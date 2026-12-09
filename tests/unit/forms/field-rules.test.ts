import assert from "node:assert/strict";
import test from "node:test";

import { isValidEmail, isValidHttpUrl, isValidPhone } from "../../../modules/shared/domain/field-rules.ts";

test("email rule accepts real addresses and rejects common typing mistakes", () => {
  for (const ok of ["a@b.co", "chan.tai-man+hk@school.edu.hk", " parent@example.com "]) assert.equal(isValidEmail(ok), true, ok);
  for (const bad of ["", "parent@example", "parent＠example.com", "parent@example．com", "a b@example.com", "parent@example.com,", "parent@@example.com", "@example.com", "parent@.com", `${"a".repeat(320)}@example.com`]) {
    assert.equal(isValidEmail(bad), false, bad);
  }
});

test("phone rule accepts HK, mainland and international forms only", () => {
  for (const ok of ["91234567", "9123 4567", "+852 9123 4567", "+86 138-0013-8000", "(852) 2345-6789"]) assert.equal(isValidPhone(ok), true, ok);
  for (const bad of ["", "12345", "9123abcd", "９１２３４５６７", "+", "91234567 ext", "1".repeat(21)]) assert.equal(isValidPhone(bad), false, bad);
});

test("url rule accepts http(s) only", () => {
  assert.equal(isValidHttpUrl("https://api.example.com/v1"), true);
  assert.equal(isValidHttpUrl("ftp://example.com"), false);
  assert.equal(isValidHttpUrl("example.com"), false);
});
