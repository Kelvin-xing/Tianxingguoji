import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";

test("only the notes repository owns advisor note storage and only notes routes consume it", async () => {
  async function scan(dir: string) {
    for (const entry of await readdir(dir,{withFileTypes:true})) {
      const path = join(dir,entry.name);
      if (entry.isDirectory()) { await scan(path); continue; }
      if (!/\.(?:tsx?|m?js|sql)$/.test(path)) continue;
      const source = await readFile(path,"utf8");
      if (/schools_directory_note(?:s|_receipts)\b/.test(source)) {
        assert.equal(path,"modules/schools/infrastructure/school-notes.ts");
      }
      if (/\bSchoolNotesRepository\b|infrastructure\/school-notes\b/.test(source)) {
        assert.ok(["modules/schools/infrastructure/school-notes.ts","modules/schools/server.ts",
          "app/api/v1/school-directory/[schoolId]/notes/handle.ts"].includes(path),path);
      }
    }
  }
  for (const dir of ["app","modules","workers","scripts","components"]) await scan(dir);
});
