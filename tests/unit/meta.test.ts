import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('package.json 元信息正确（项目名与版本）', () => {
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.name, 'zy-lang');
  assert.equal(pkg.version, '0.2.0');
  assert.equal(pkg.scripts.test, 'node tools/run-tests.mjs');
});

test('语言规范文档存在且包含关键冻结项', () => {
  const spec = readFileSync(path.join(root, 'docs', '语言规范.md'), 'utf8');
  for (const kw of ['中语', 'v0.2', '函数', '遍历', '尝试', '打印', '对于', '选择']) {
    assert.ok(spec.includes(kw), `规范应包含 ${kw}`);
  }
});
