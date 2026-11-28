/**
 * 验证 Electron 编辑器 UI（无头自测）。
 * 用法：node tools/verify-editor-ui.mjs
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const electron = path.join(root, 'tmp', 'electron', 'node_modules', 'electron', 'dist', 'electron.exe');
const report = path.join(root, 'tmp', 'verify-ui-report.json');

if (!fs.existsSync(electron)) {
  console.error('未找到 Electron，跳过（先执行 node tools/dev-editor.mjs 的安装步骤）。');
  process.exit(2);
}

try { fs.rmSync(report, { force: true }); } catch {}

const udd = path.join(root, 'tmp', 'electron-userdata');
fs.mkdirSync(udd, { recursive: true });

const r = spawnSync(electron, [
  path.join(root, 'editor', 'ui'),
  '--no-sandbox', '--disable-gpu',
  '--user-data-dir=' + udd,
  '--selftest=' + report,
], { cwd: root, encoding: 'utf8', timeout: 180000 });

let 通过 = 0, 失败 = 0;
if (fs.existsSync(report)) {
  const j = JSON.parse(fs.readFileSync(report, 'utf8'));
  通过 = j.pass;
  失败 = j.fail;
  for (const c of j.checks) console.log((c.ok ? "PASS " : "FAIL ") + c.name + (c.ok ? "" : " -- " + c.extra));
} else {
  console.log('FAIL 自测报告未生成');
  失败 = 1;
}

console.log('===== 验证汇总：通过 ' + 通过 + ' / 失败 ' + 失败 + ' =====');
process.exit(失败 === 0 ? 0 : 1);
