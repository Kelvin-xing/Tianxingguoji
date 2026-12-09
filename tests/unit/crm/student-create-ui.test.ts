import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const formPath = new URL("../../../components/crm/StudentCreateForm.tsx", import.meta.url);
const directoryPath = new URL("../../../app/(erp)/students/page.tsx", import.meta.url);

test("creation entry and page obey only the students.create capability", async () => {
  const [form, directory] = await Promise.all([
    readFile(formPath, "utf8"),
    readFile(directoryPath, "utf8"),
  ]);
  assert.match(form, /capability\) => String\(capability\) === 'students\.create'/);
  assert.match(directory, /has\('students\.create'\)/);
  assert.doesNotMatch(form, /access\.role|role === ['"](?:founder|advisor|admin)/);
  assert.doesNotMatch(directory, /access\.role|role === ['"](?:founder|advisor|admin)/);
  assert.doesNotMatch(form, /服務端仍會獨立驗證每次保存/);
});

test("relationship is a fixed native select and no identity or authorization fields are submitted", async () => {
  const source = await readFile(formPath, "utf8");
  const relationship = source.match(/<FieldSelect id="guardian-relationship-type"[\s\S]*?<\/FieldSelect>/)?.[0];
  assert.ok(relationship);
  // Options come from the same RELATIONSHIP_TYPES list the server accepts; the
  // old hard-coded "other_guardian" value was rejected by the server every time.
  assert.match(relationship, /RELATIONSHIP_TYPES\.map\(\(type\) => <option key=\{type\} value=\{type\}>/);
  assert.doesNotMatch(source, /other_guardian/);
  assert.match(source, /relationship_type === 'other' \? <Field label=\{i18n\.t\("studentUi\.form\.relationshipDescription"\)\} required/);
  assert.doesNotMatch(source, /name="(?:student_id|guardian_id|organization_id|actor|role|is_primary_contact)"/);
});

test("form protects duplicate submits and does not persist or log private fields", async () => {
  const source = await readFile(formPath, "utf8");
  assert.match(source, /const submissionLocked = useRef\(false\)/);
  assert.match(source, /if \(submissionLocked\.current \|\| accessState !== 'allowed'\)\s+return/);
  assert.match(source, /submissionLocked\.current = true/);
  assert.match(source, /disabled=\{pending\}/);
  assert.match(source, /aria-busy=\{pending\}/);
  assert.doesNotMatch(source, /localStorage|sessionStorage|console\.|JSON\.stringify\(draft/);
});

test("form exposes required, contact validation, success and retry-safe unavailable states", async () => {
  const source = await readFile(formPath, "utf8");
  assert.match(source, /validateStudentCreateDraft\(draft\)/);
  const copy = JSON.parse(await readFile(new URL("../../../i18n/zh-TW.json", import.meta.url), "utf8")).studentUi.form;
  assert.match(source, /i18n\.t\("studentUi\.form\.guardianHint"\)/);
  assert.match(copy.guardianHint, /電郵和電話至少填寫一項/);
  assert.match(source, /i18n\.t\("studentUi\.form\.created"\)/);
  assert.match(copy.created, /學生與主要監護人已建立/);
  assert.match(source, /i18n\.t\("studentUi\.form\.unavailable"\)/);
  assert.match(copy.unavailable, /重試不會重複建立資料/);
  assert.doesNotMatch(source, /[一-鿿]/u);
  assert.match(source, /router\.push\(`\/students\/\$\{result\.student\.id\}`\)/);
});

test("errors say which fields to fix and do not blame the person for server or lookup failures", async () => {
  const source = await readFile(formPath, "utf8");
  assert.match(source, /kind: 'validation', requestId: null, fields: invalidFieldLabels\(errors\)/);
  assert.match(source, /failure === 'validation'\) \{\s+setSubmitState\(\{ kind: 'serverValidation', requestId \}\)/);
  assert.match(source, /setSubmitState\(\{ kind: 'lookupFailed', requestId: safeRequestId\(error\) \}\)/);
  assert.match(source, /studentUi\.form\.validationFields/);
});
