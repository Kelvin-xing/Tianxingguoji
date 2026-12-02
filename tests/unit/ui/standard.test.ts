import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as nodeModule from 'node:module';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

// Node 22 exposes synchronous hooks; the repository's existing Node types predate them.
type LoadResult = { format: string; source: string; shortCircuit?: boolean };
type LoadContext = { format?: string };
type NextLoad = (url: string, context: LoadContext) => LoadResult;
const { registerHooks } = nodeModule as unknown as {
  registerHooks(hooks: { load(url: string, context: LoadContext, nextLoad: NextLoad): LoadResult }): { deregister(): void };
};
const hooks = registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('/components/ui/standard.css')) return { format: 'module', source: 'export {};', shortCircuit: true };
    if (url.endsWith('/components/ui/standard.tsx')) return {
      format: 'module', shortCircuit: true,
      source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
        compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      }).outputText,
    };
    return nextLoad(url, context);
  },
});
const ui = await import('../../../components/ui/standard.tsx');
hooks.deregister();

test('shared inputs retain labels, unknown values and arbitrary existing choices', () => {
  const input = renderToStaticMarkup(createElement(ui.Input, { label: '電郵', type: 'email', name: 'email', required: true }));
  assert.match(input, /<label[^>]*><span>電郵<\/span><input/);
  assert.match(input, /type="email"/);
  assert.match(input, /required=""/);
  const select = renderToStaticMarkup(createElement(ui.Select, { label: '學段', defaultValue: '既有值' }, [
    createElement('option', { key: 'unknown', value: '' }, '未知'),
    createElement('option', { key: 'old', value: '既有值' }, '既有值'),
  ]));
  assert.match(select, /value="既有值" selected=""/);
  assert.match(select, /value=""/);
});

test('shared controls communicate status and preserve native disabled behavior', () => {
  assert.match(renderToStaticMarkup(createElement(ui.Button, { disabled: true, variant: 'primary' }, '儲存')), /disabled=""/);
  assert.match(renderToStaticMarkup(createElement(ui.Notice, { warning: true }, '保留輸入')), /role="alert"/);
  assert.match(renderToStaticMarkup(createElement(ui.Notice, {}, '載入中')), /role="status"/);
  const table = renderToStaticMarkup(createElement(ui.Table, { headings: ['學校'] }, createElement('tr', {}, createElement('td', {}, '合成'))));
  assert.match(table, /tabindex="0"/);
  assert.match(table, /scope="col"/);
});

test('standard text/background pairs meet 4.5 to 1 contrast', () => {
  const luminance = (hex: string) => {
    const c = hex.match(/../g)!.map(x => parseInt(x, 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
    return c[0]! * .2126 + c[1]! * .7152 + c[2]! * .0722;
  };
  for (const [fg, bg] of [['FFFFFF', '0F766E'], ['1F2937', 'F1F5F4'], ['4B5563', 'FFFFFF'], ['0B5A54', 'D5EFEB'], ['6B4100', 'FBE8C8'], ['374151', 'E5E9E8'], ['4B5563', 'E8EDEC']]) {
    const a = luminance(fg!), b = luminance(bg!);
    assert.ok((Math.max(a, b) + .05) / (Math.min(a, b) + .05) >= 4.5, `${fg}/${bg}`);
  }
});

test('read-only information omits missing fields but retains false and zero values', () => {
  const html = renderToStaticMarkup(createElement(ui.FilledData, {
    items: [
      { label: '空資料', value: '未知', filled: false },
      { label: '住宿', value: '否', filled: true },
      { label: '數量', value: 0, filled: true },
    ],
    missingLabel: count => `尚有 ${count} 項未填寫`,
  }));
  assert.doesNotMatch(html, /空資料|未知/);
  assert.match(html, /住宿/);
  assert.match(html, /<dd>否<\/dd>/);
  assert.match(html, /<dd>0<\/dd>/);
  assert.match(html, /尚有 1 項未填寫/);
  const complete = renderToStaticMarkup(createElement(ui.FilledData, { items: [{ label: '名稱', value: '合成', filled: true }], missingLabel: count => `尚有 ${count} 項未填寫` }));
  assert.doesNotMatch(complete, /尚有 0 項未填寫/);
});

test('card edit action is grouped with its heading and uses the text button variant', () => {
  const html = renderToStaticMarkup(createElement(ui.Card, {
    title: '名稱', action: createElement(ui.Button, { variant: 'text' }, '編輯資料'),
  }, '資料'));
  assert.match(html, /ui-card-heading.*<h2>名稱<\/h2><button[^>]*ui-text/);
  assert.doesNotMatch(html, /ui-primary/);
});


test('case form controls preserve native validation, field identity and disabled state', () => {
  const input = renderToStaticMarkup(createElement(ui.FieldInput, { type: 'datetime-local', name: 'due_local', required: true, disabled: true, 'aria-label': '到期時間' }));
  for (const attribute of ['type="datetime-local"', 'name="due_local"', 'required=""', 'disabled=""', 'aria-label="到期時間"']) assert.ok(input.includes(attribute));
  const area = renderToStaticMarkup(createElement(ui.TextArea, { name: 'reason', required: true, maxLength: 1000, rows: 4 }));
  assert.match(area, /maxLength="1000"/i);
  assert.match(area, /name="reason"/);
  const select = renderToStaticMarkup(createElement(ui.FieldSelect, { name: 'status', defaultValue: 'active' }, createElement('option', { value: 'active' }, '進行中')));
  assert.match(select, /value="active" selected=""/);
});

test('route tabs retain destination links and use page-current semantics without claiming permissions', () => {
  const html = renderToStaticMarkup(createElement(ui.RouteTabs, {
    label: '案件分區', items: [{ href: '/cases/synthetic', label: '案件概覽', current: true }, { href: '/cases/synthetic/documents', label: '文件' }],
  }));
  assert.match(html, /aria-label="案件分區"/);
  assert.match(html, /href="\/cases\/synthetic"[^>]*aria-current="page"/);
  assert.match(html, /href="\/cases\/synthetic\/documents"/);
  assert.equal((html.match(/aria-current=/g) ?? []).length, 1);
});


test('missing summary is absent for complete cards and counts incomplete cards once', () => {
  assert.equal(renderToStaticMarkup(createElement(ui.MissingCount, { count: 0, label: n => `missing ${n}` })), '');
  assert.match(renderToStaticMarkup(createElement(ui.MissingCount, { count: 3, label: n => `missing ${n}` })), /missing 3/);
});
test('confirmation retains disabled cancellation and confirmation during a pending decision', () => {
  const html = renderToStaticMarkup(createElement(ui.Confirm, { title: '合成確認', onCancel() {}, onConfirm() {}, cancelDisabled: true, confirmDisabled: true }, createElement(ui.FieldInput, { type: 'checkbox', checked: false, readOnly: true })));
  assert.match(html, /<dialog[^>]*aria-label="合成確認"/);
  assert.equal((html.match(/<button[^>]*disabled=""/g) ?? []).length, 2);
  assert.match(html, /type="checkbox"/);
});

test('confirmation trigger preserves disabled protection and does not execute on render', () => {
  let calls = 0;
  const html = renderToStaticMarkup(createElement(ui.ConfirmButton, {
    confirmation: '確認修改', confirmationDetail: '合成員工', disabled: true,
    onClick: () => { calls += 1; },
  }, '儲存'));
  assert.equal(calls, 0);
  assert.match(html, /disabled=""/);
  assert.doesNotMatch(html, /<dialog/);
  assert.doesNotMatch(html, /confirmationDetail|合成員工/);
});

test('task-only Today subtitle has matching Chinese and English task-only copy', () => {
  for (const language of ['zh-TW', 'en']) {
    const messages = JSON.parse(readFileSync(`i18n/${language}.json`, 'utf8'));
    assert.ok(messages.adminUi.taskSummary.length > 0);
    assert.doesNotMatch(messages.adminUi.taskSummary, /案件|case/i);
  }
  const source = readFileSync('app/(erp)/today/page.tsx', 'utf8');
  assert.match(source, /taskOnly \? 'adminUi.taskSummary' : 'ui.todaySummary'/);
});

test('shell state surface provides bounded standard card layout', () => {
  const html = renderToStaticMarkup(createElement(ui.StatePage, { children:
    createElement(ui.Card, {}, createElement(ui.Empty, { title: '找不到此頁面', detail: '請返回工作台。', action: createElement('a', { href: '/today' }, '返回首頁') })) }));
  assert.match(html, /ui-standard ui-shell ui-centered-state/);
  assert.match(html, /ui-card/);
  assert.match(html, /<h2>找不到此頁面<\/h2>/);
  assert.match(html, /href="\/today"/);
});

test('compact desktop density leaves the login card spacing at its original values', () => {
  const css = readFileSync('components/ui/standard.css', 'utf8');
  const base = (selector: string, property: string) => {
    const block = css.match(new RegExp(`^${selector.replace(/[.]/g, '\\.')} \\{([^}]*)\\}`, 'm'));
    assert.ok(block, `${selector} base rule`);
    return block[1]!.match(new RegExp(`${property}:([^;\\n]+)`))![1]!.trim();
  };
  const start = css.indexOf('@media (min-width:1001px) and (pointer:fine)');
  assert.ok(start > 0);
  const density = css.slice(start);
  const login = (selector: string, property: string) =>
    density.match(new RegExp(`${selector.replace(/[.]/g, '\\.')} \\{[^}]*${property}:([^;]+);`))?.[1]?.trim();
  assert.match(density, /\.ui-stack \{ gap:14px; \}/);
  assert.equal(login('.ui-login .ui-stack', 'gap'), base('.ui-stack', 'gap'));
  assert.equal(login('.ui-login .ui-notice', 'padding'), base('.ui-notice', 'padding'));
});
