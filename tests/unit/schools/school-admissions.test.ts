import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { decodeAdmissions } from '../../../components/schools/school-admissions-client.ts';

const row = {
  id: 'a1', admission_type: 'transfer', source_url: 'https://school.example/admission',
  form_links: [{ label: 'Form', url: 'https://school.example/form.pdf' }, { label: 'Bad', url: 'javascript:alert(1)' }, { label: '', url: 'http://school.example/f2' }],
  application_open: '2026-05-04', submission_deadline: '  ', application_period: null, exam_date: '2026-07-04 / 2026-06-30',
  interview_date: null, second_interview_date: null, result_notification_date: null, published_date: null,
  application_method: null, required_materials: 'Report cards', confidence: 'medium', review_status: 'needs_review',
  checked_at: '2026-06-10T09:26:10Z',
};

test('decodes crawler admissions, blanks become null and only http(s) links survive', () => {
  const [item] = decodeAdmissions({ admissions: [row] });
  assert.equal(item.admissionType, 'transfer');
  assert.equal(item.submission_deadline, null);
  assert.equal(item.exam_date, '2026-07-04 / 2026-06-30');
  assert.equal(item.needsReview, true);
  assert.deepEqual(item.formLinks.map(l => l.url), ['https://school.example/form.pdf', 'http://school.example/f2']);
  assert.equal(item.formLinks[1].label, 'http://school.example/f2');
  assert.deepEqual(decodeAdmissions({ admissions: [] }), []);
});

test('rejects unknown types, confidence, review status and dates', () => {
  for (const bad of [{ admission_type: 'p1' }, { confidence: 'sure' }, { review_status: 'ok' }, { checked_at: 'yesterday' }, { exam_date: 7 }, { form_links: null }]) {
    assert.throws(() => decodeAdmissions({ admissions: [{ ...row, ...bad }] }), TypeError);
  }
  assert.throws(() => decodeAdmissions({}), TypeError);
});

test('school page shows admissions before advisor notes; card is read-only with source and crawl date', () => {
  const page = readFileSync('app/(erp)/school-directory/page.tsx', 'utf8');
  assert.ok(page.indexOf('<SchoolAdmissionsCard') < page.indexOf('<SchoolNotesCard'));
  const card = readFileSync('components/schools/SchoolAdmissionsCard.tsx', 'utf8');
  assert.doesNotMatch(card, /method: ["'](POST|PUT|PATCH|DELETE)/);
  assert.match(card, /rel="noopener noreferrer"/);
  assert.match(card, /schoolAdmissions\.checkedAt/);
  assert.match(card, /schoolAdmissions\.disclaimer/);
});
