import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const 这里 = path.dirname(fileURLToPath(import.meta.url));
const 仓库 = path.resolve(这里, '..', '..');
const 源码 = path.join(仓库, 'editor', 'main.c');
const 构建脚本 = path.join(仓库, 'tools', 'build-editor.mjs');
const 产物 = path.join(仓库, 'dist', '编辑器.exe');

test('编辑器 C 内核源码存在，并调用 中语.exe 编译运行', () => {
  const src = fs.readFileSync(源码, 'utf8');
  assert.ok(src.length > 5000, '源码应有实际内容');
  assert.ok(src.includes('CreateProcessW'), '应通过 CreateProcessW 启动编译器');
  assert.ok(src.includes('中语.exe'), '应定位并调用 中语.exe');
  assert.ok(src.includes('RunAndCapture'), '应捕获编译器输出');
  assert.ok(src.includes('WM_APP_RUN_DONE'), '应在后台线程完成后刷新界面');
  assert.ok(src.includes('SelfTest'), '应提供自测入口');
  assert.ok(src.includes('中语编辑器'), '窗口标题应为中语编辑器');
});

test('构建脚本存在且能编译出编辑器 exe（无 MSVC 时跳过）', (t) => {
  if (!fs.existsSync(构建脚本)) { t.skip('缺少 build-editor.mjs'); return; }
  const r = spawnSync(process.execPath, [构建脚本], { cwd: 仓库, stdio: 'inherit' });
  if (r.status === 2) { t.skip('本机无 MSVC（cl.exe），跳过编辑器构建测试'); return; }
  assert.equal(r.status, 0, '构建脚本应成功');
  assert.ok(fs.existsSync(产物), '应产出 dist/编辑器.exe');
  assert.ok(fs.statSync(产物).size > 50000, 'exe 应有合理大小');
});

test('编辑器自测 5/5 通过（含调用中语编译器）', (t) => {
  if (!fs.existsSync(产物)) { t.skip('编辑器未构建'); return; }
  const outFile = path.join(仓库, 'tmp', 'test-editor-report.txt');
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  try { fs.rmSync(outFile, { force: true }); } catch {}
  const r = spawnSync(产物, ['--selftest'], {
    cwd: path.join(仓库, 'dist'), stdio: 'inherit', timeout: 60000,
    env: Object.assign({}, process.env, { ZY_SELFTEST_OUT: outFile }),
  });
  assert.equal(r.status, 0, '自测退出码应为 0');
  const 报告 = fs.readFileSync(outFile, 'utf8');
  assert.ok(报告.includes('SELFTEST OK pass=5 fail=0'), '自测应全部通过：' + 报告);
  assert.equal((报告.match(/\[PASS\]/g) || []).length, 5, '应有 5 项 PASS');
});

test('编辑器 --version 输出正确', (t) => {
  if (!fs.existsSync(产物)) { t.skip('编辑器未构建'); return; }
  const r = spawnSync(产物, ['--version'], { cwd: path.join(仓库, 'dist'), stdio: 'inherit' });
  assert.equal(r.status, 0, '--version 退出码应为 0');
});
