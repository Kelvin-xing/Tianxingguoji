import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../../../", import.meta.url);

test("both portal pages let parents switch language with the shared toggle", async () => {
  for (const path of ["app/(portal)/portal/access/page.tsx", "app/(portal)/portal/workspace/page.tsx"]) {
    const source = await readFile(new URL(path, root), "utf8");
    assert.match(source, /const toggleLanguage = useLangToggle\(\)/, path);
    assert.match(source, /onClick=\{toggleLanguage\}>\{i18n\.t\("common\.lang_toggle"\)\}/, path);
  }
});
