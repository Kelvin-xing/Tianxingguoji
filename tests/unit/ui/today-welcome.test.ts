import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('empty Today shows a welcome with start actions filtered by capability', () => {
  const source = readFileSync('app/(erp)/today/page.tsx', 'utf8');
  assert.match(source, /state\.status === 'empty'\) return <TodayWelcome/);
  // Trial levels receive visible_tasks: [] when they have nothing; that is empty too.
  assert.match(source, /data\.cases\.length === 0 && \(data\.visible_tasks\?\.length \?\? 0\) === 0 \? \{ status: 'empty' \}/);
  for (const [href, capability] of [['/students/new', 'students.create'], ['/cases/new', 'cases.create'],
    ['/school-directory', 'school_directory.manage'], ['/tasks', 'tasks.read']]) {
    assert.match(source, new RegExp(`href: '${href}', capability: '${capability.replace('.', '\\.')}'`));
  }
  assert.match(source, /START_ACTIONS\.filter\(action => capabilities\.includes\(action\.capability\)\)/);
  for (const file of ['i18n/zh-TW.json', 'i18n/en.json']) {
    const start = JSON.parse(readFileSync(file, 'utf8')).todayUi.start;
    for (const key of ['title', 'newStudent', 'newStudentDetail', 'newCase', 'newCaseDetail', 'schools', 'schoolsDetail', 'tasks', 'tasksDetail']) {
      assert.equal(typeof start[key], 'string', `${file} todayUi.start.${key}`);
    }
  }
});

test('saved crawler settings can be tested without opening the editor', () => {
  const source = readFileSync('app/(erp)/admin/crawler-ai/page.tsx', 'utf8');
  const readView = source.slice(source.indexOf('{!editing && settings.configured'), source.indexOf('{editing && <Card'));
  assert.match(readView, /onClick=\{\(\) => void runTest\(\)\}/);
  assert.match(readView, /<TestResult result=\{testResult\} \/>/);
});
