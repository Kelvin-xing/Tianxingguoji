import assert from "node:assert/strict";
import test from "node:test";
import { zhOfAll } from "../helpers/zh-source.ts";

import { ApiClientError } from "../../../lib/api/client.ts";
import {
  StudentCreateIdempotencyAttempt,
  classifyStudentRequestFailure,
  createStudentWithPrimaryGuardian,
  getStudent,
  listStudents,
  precheckPotentialDuplicates,
  validateStudentCreateDraft,
  type StudentCreateDraft,
} from "../../../modules/crm/client.ts";

const STUDENT_ID = "10000000-0000-4000-8000-000000000001";
const GUARDIAN_ID = "20000000-0000-4000-8000-000000000001";
const RELATIONSHIP_ID = "30000000-0000-4000-8000-000000000001";

test("student reads use cancellable same-origin API v1 requests and strict decoders", async (context) => {
  const originalFetch = globalThis.fetch;
  context.after(() => { globalThis.fetch = originalFetch; });
  const controller = new AbortController();
  const requests: string[] = [];

  globalThis.fetch = async (input, init) => {
    requests.push(String(input));
    assert.equal(init?.method, "GET");
    assert.equal(init?.signal instanceof AbortSignal, true);
    return requests.length === 1
      ? apiResponse({ students: [studentListFixture()] })
      : apiResponse({ student: studentDetailFixture() });
  };

  const students = await listStudents(controller.signal);
  const detail = await getStudent(STUDENT_ID, controller.signal);
  assert.deepEqual(requests, ["/api/v1/students", `/api/v1/students/${STUDENT_ID}`]);
  assert.equal(students[0]?.id, STUDENT_ID);
  assert.equal(detail.recordVersion, 1);
  assert.equal(detail.guardians[0]?.id, GUARDIAN_ID);
  assert.equal(detail.guardians[0]?.recordVersion, 1);
  assert.equal(Object.isFrozen(detail), true);
  assert.equal(Object.isFrozen(detail.guardians), true);

  globalThis.fetch = async () => apiResponse({ students: [{ ...studentListFixture(), unexpected: true }] });
  await assert.rejects(
    listStudents(),
    (error: unknown) => error instanceof ApiClientError && error.code === "MALFORMED_RESPONSE",
  );
});

test("create sends only the frozen aggregate fields and its idempotency key", async (context) => {
  const originalFetch = globalThis.fetch;
  context.after(() => { globalThis.fetch = originalFetch; });
  const draft = validDraft();

  globalThis.fetch = async (input, init) => {
    assert.equal(input, "/api/v1/students");
    assert.equal(init?.method, "POST");
    assert.equal(new Headers(init?.headers).get("idempotency-key"), "student-create-attempt-1");
    assert.deepEqual(JSON.parse(String(init?.body)), {
      student: {
        display_name: "Synthetic Student",
        date_of_birth: "2013-06-18",
        gender: null,
        contact_email: null,
        contact_phone: null,
      },
      primary_guardian: {
        kind: "new",
        display_name: "Synthetic Guardian",
        email: "guardian@example.invalid",
        phone: null,
        date_of_birth: null,
        gender: null,
        relationship_type: "father",
        relationship_description: null,
        is_legal_guardian: true,
        is_emergency_contact: false,
        is_billing_contact: false,
        notification_consent: false,
      },
    });
    for (const forbidden of ["organization", "actor", "role", "record_version", "is_primary_contact"]) {
      assert.equal(String(init?.body).includes(forbidden), false);
    }
    return apiResponse({
      student: { id: STUDENT_ID, record_version: 1 },
      primary_guardian: { id: GUARDIAN_ID, record_version: 1 },
      relationship: { id: RELATIONSHIP_ID, record_version: 1 },
    });
  };

  const result = await createStudentWithPrimaryGuardian(draft, "student-create-attempt-1");
  assert.deepEqual(result, {
    student: { id: STUDENT_ID, record_version: 1 },
    primary_guardian: { id: GUARDIAN_ID, record_version: 1 },
    relationship: { id: RELATIONSHIP_ID, record_version: 1 },
  });
});

test("existing guardian selection checks candidates and submits only the relationship", async (context) => {
  const originalFetch = globalThis.fetch;
  context.after(() => { globalThis.fetch = originalFetch; });
  let requestNumber = 0;
  globalThis.fetch = async (input, init) => {
    requestNumber += 1;
    if (requestNumber === 1) {
      assert.equal(input, "/api/v1/crm/potential-duplicates");
      assert.equal(init?.method, "POST");
      assert.deepEqual(JSON.parse(String(init?.body)), {
        kind: "guardian",
        name: "Synthetic Guardian",
        email: "guardian@example.invalid",
        phone: null,
      });
      return apiResponse({
        warnings: [{
          id: GUARDIAN_ID,
          matching_fields: ["email"],
          display_name_hint: "Synthetic Guardian",
          email_hint: "g***@example.invalid",
          phone_hint: null,
        }],
        warning_token: "synthetic-warning-token",
      });
    }
    assert.equal(input, "/api/v1/students");
    assert.equal(init?.method, "POST");
    assert.deepEqual(JSON.parse(String(init?.body)), {
      student: {
        display_name: "Synthetic Student",
        date_of_birth: "2013-06-18",
        gender: null,
        contact_email: null,
        contact_phone: null,
      },
      primary_guardian: {
        kind: "existing",
        guardian_id: GUARDIAN_ID,
        relationship_type: "father",
        relationship_description: null,
        is_legal_guardian: true,
        is_emergency_contact: false,
        is_billing_contact: false,
        notification_consent: false,
      },
    });
    return apiResponse({
      student: { id: STUDENT_ID, record_version: 1 },
      primary_guardian: { id: GUARDIAN_ID, record_version: 1 },
      relationship: { id: RELATIONSHIP_ID, record_version: 1 },
    });
  };

  const lookup = await precheckPotentialDuplicates({
    kind: "guardian",
    name: " Synthetic Guardian ",
    email: "guardian@example.invalid",
    phone: null,
  });
  assert.equal(lookup.warning_token, "synthetic-warning-token");
  assert.equal(lookup.warnings[0]?.id, GUARDIAN_ID);

  const draft = validDraft();
  const existingDraft: StudentCreateDraft = {
    ...draft,
    primary_guardian: { ...draft.primary_guardian, existing_guardian_id: GUARDIAN_ID },
  };
  assert.deepEqual(validateStudentCreateDraft({
    ...existingDraft,
    primary_guardian: { ...existingDraft.primary_guardian, display_name: "", email: "", phone: "" },
  }), {});
  await createStudentWithPrimaryGuardian(existingDraft, "student-existing-guardian-test");
});

test("create decoder validates every ADR-002 field and rejects contract drift", async (context) => {
  const originalFetch = globalThis.fetch;
  context.after(() => { globalThis.fetch = originalFetch; });
  const valid = {
    student: { id: STUDENT_ID, record_version: 1 },
    primary_guardian: { id: GUARDIAN_ID, record_version: 1 },
    relationship: { id: RELATIONSHIP_ID, record_version: 1 },
  };
  const malformed = [
    { ...valid, student: { id: STUDENT_ID } },
    { ...valid, student: { ...valid.student, unexpected: true } },
    { ...valid, primary_guardian: { ...valid.primary_guardian, record_version: 0 } },
    { ...valid, relationship: { ...valid.relationship, record_version: 0 } },
    { ...valid, unexpected: true },
  ];

  for (const response of malformed) {
    globalThis.fetch = async () => apiResponse(response);
    await assert.rejects(
      createStudentWithPrimaryGuardian(validDraft(), "student-create-contract-test"),
      (error: unknown) => error instanceof ApiClientError && error.code === "MALFORMED_RESPONSE",
    );
  }
});

test("creation validation enforces names, date and at least one guardian contact", () => {
  assert.deepEqual(validateStudentCreateDraft(validDraft()), {});
  const invalid: StudentCreateDraft = {
    student: { display_name: " ", date_of_birth: "2026-02-31", gender: "", contact_email: "invalid", contact_phone: "" },
    primary_guardian: { display_name: "", email: "", phone: "", date_of_birth: "", gender: "", relationship_type: "mother", relationship_description: "", is_legal_guardian: false, is_emergency_contact: false, is_billing_contact: false, notification_consent: false },
  };
  assert.deepEqual(zhOfAll(validateStudentCreateDraft(invalid)), {
    studentDisplayName: "請輸入學生姓名。",
    studentDateOfBirth: "請輸入有效的出生日期。",
    studentEmail: "學生 Email 格式不正確，例如 name@example.com（請用半形 @ 和 .，不要有空格或逗號）。",
    guardianDisplayName: "請輸入主要監護人姓名。",
    guardianContact: "監護人 Email 和電話至少填寫一項。",
  });
});

test("one logical save and uncertain retries reuse a key; a business edit rotates it", () => {
  let sequence = 0;
  const attempt = new StudentCreateIdempotencyAttempt(() => `student-attempt-${++sequence}`);

  const first = attempt.keyForSubmission();
  assert.equal(attempt.keyForSubmission(), first);
  attempt.markBusinessFieldChanged();
  const afterEdit = attempt.keyForSubmission();
  assert.notEqual(afterEdit, first);
  assert.equal(attempt.keyForSubmission(), afterEdit);
  attempt.complete();
  assert.notEqual(attempt.keyForSubmission(), afterEdit);
});

test("failure classification covers all creation presentation states", () => {
  assert.equal(classifyStudentRequestFailure(apiError("UNAUTHENTICATED", 401)), "unauthenticated");
  assert.equal(classifyStudentRequestFailure(apiError("FORBIDDEN", 403)), "forbidden");
  assert.equal(classifyStudentRequestFailure(apiError("NOT_FOUND", 404)), "not_found");
  assert.equal(classifyStudentRequestFailure(apiError("VALIDATION_FAILED", 422)), "validation");
  assert.equal(classifyStudentRequestFailure(apiError("CONFLICT", 409)), "conflict");
  assert.equal(classifyStudentRequestFailure(apiError("SERVICE_UNAVAILABLE", 503, true)), "unavailable");
  assert.equal(classifyStudentRequestFailure(new Error("private detail")), "unavailable");
});

test("create draft validation mirrors the server so it never fails there for a hidden reason", () => {
  const base = validDraft();
  const withGuardian = (patch: Partial<StudentCreateDraft["primary_guardian"]>): StudentCreateDraft => ({ ...base, primary_guardian: { ...base.primary_guardian, ...patch } });
  assert.deepEqual(Object.keys(validateStudentCreateDraft(base)), []);
  assert.deepEqual(Object.keys(validateStudentCreateDraft(withGuardian({ relationship_type: "other", relationship_description: "  " }))), ["relationshipDescription"]);
  assert.deepEqual(Object.keys(validateStudentCreateDraft(withGuardian({ relationship_type: "other", relationship_description: "Godmother" }))), []);
  assert.deepEqual(Object.keys(validateStudentCreateDraft(withGuardian({ relationship_type: "other_guardian" as never }))), ["relationshipDescription"]);
  assert.deepEqual(Object.keys(validateStudentCreateDraft(withGuardian({ phone: "9".repeat(65) }))), ["guardianPhone"]);
  assert.deepEqual(Object.keys(validateStudentCreateDraft({ ...base, student: { ...base.student, contact_phone: "9".repeat(65) } })), ["studentPhone"]);
  assert.deepEqual(Object.keys(validateStudentCreateDraft({ ...base, student: { ...base.student, contact_email: `${"a".repeat(310)}@example.com` } })), ["studentEmail"]);
  assert.deepEqual(Object.keys(validateStudentCreateDraft({ ...base, student: { ...base.student, contact_email: "  " } })), []);
});

function validDraft(): StudentCreateDraft {
  return {
    student: { display_name: " Synthetic Student ", date_of_birth: "2013-06-18", gender: "", contact_email: "", contact_phone: "" },
    primary_guardian: { display_name: " Synthetic Guardian ", email: "guardian@example.invalid", phone: "", date_of_birth: "", gender: "", relationship_type: "father", relationship_description: "", is_legal_guardian: true, is_emergency_contact: false, is_billing_contact: false, notification_consent: false },
  };
}

function studentListFixture() {
  return {
    id: STUDENT_ID,
    displayName: "Synthetic Student",
    dateOfBirth: "2013-06-18",
    gender: null,
    status: "active",
    primaryGuardianName: "Synthetic Guardian",
    updatedAt: "2026-08-22T00:00:00.000Z",
  } as const;
}

function studentDetailFixture() {
  return {
    ...studentListFixture(),
    contactEmail: null,
    contactPhone: null,
    recordVersion: 1,
    guardians: [{
      id: GUARDIAN_ID,
      displayName: "Synthetic Guardian",
      email: "guardian@example.invalid",
      phone: null,
      dateOfBirth: null,
      gender: null,
      status: "active",
      recordVersion: 1,
      relationshipType: "father",
      isLegalGuardian: true,
      isPrimaryContact: true,
      isEmergencyContact: false,
      isBillingContact: false,
      notificationConsent: false,
    }],
  } as const;
}

function apiResponse(data: unknown): Response {
  return Response.json({ api_version: "v1", request_id: "student-client-test", data }, {
    headers: { "x-request-id": "student-client-test" },
  });
}

function apiError(code: string, status: number, retryable = false): ApiClientError {
  return new ApiClientError({ code, status, retryable, requestId: "student-client-test" });
}
