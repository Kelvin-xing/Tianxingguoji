import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path: string) => readFile(new URL(`../../../${path}`, import.meta.url), "utf8");

test("student search waits for typing and cancels older requests", async () => {
  const page = await read("app/(erp)/students/page.tsx");
  const contract = await read("components/crm/f2-contract.ts");
  assert.match(contract, /listStudents\([^)]*signal\?: AbortSignal\)/);
  assert.match(page, /listStudents\(\{ q: search, status: status \|\| undefined \}, controller\.signal\)/);
  assert.match(page, /if \(controller\.signal\.aborted\) return/);
  assert.match(page, /return \(\) => \{ clearTimeout\(timer\); controller\.abort\(\) \}/);
});

test("student and case lists tell an empty system apart from an empty search", async () => {
  const students = await read("app/(erp)/students/page.tsx");
  assert.match(students, /studentUi\.list\.none"/);
  assert.match(students, /canCreate \? <Link href="\/students\/new"/);
  assert.match(students, /setSearch\(''\); setStatus\('active'\)/);
  const cases = await read("app/(erp)/cases/page.tsx");
  assert.match(cases, /caseRecords\.length === 0/);
  assert.match(cases, /caseUi\.list\.none"/);
  assert.match(cases, /setSearch\(''\); setStatus\('all'\); setStage\('all'\)/);
  for (const language of ["zh-TW", "en"]) {
    const dictionary = JSON.parse(await read(`i18n/${language}.json`));
    for (const value of [dictionary.ui.clearFilters, dictionary.studentUi.list.none, dictionary.studentUi.list.noneDetail, dictionary.studentUi.list.noneReadOnly, dictionary.caseUi.list.none, dictionary.caseUi.list.noneDetail, dictionary.caseUi.list.emptyDetail]) assert.ok(value);
  }
});

test("a missing or forbidden task offers the way back to the task list", async () => {
  const view = await read("components/tasks/TaskDetailView.tsx");
  assert.match(view, /state === "assignment_ended" \|\| state === "denied" \|\| state === "not_found" \? <div className="flex justify-center"><Link href="\/tasks"/);
});
