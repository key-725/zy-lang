/**
 * 验证「中语编辑器」exe（C 内核 + Win32 GUI）。
 * 用法：node tools/verify-editor.mjs
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exe = path.join(root, 'dist', '编辑器.exe');
const outFile = path.join(root, 'tmp', 'verify-editor-report.txt');
let 通过 = 0, 失败 = 0;
function 断言(名, 条件, 附加) { if (条件) { 通过++; console.log('PASS ' + 名); } else { 失败++; console.log('FAIL ' + 名 + (附加 ? ' -- ' + 附加 : '')); } }

fs.mkdirSync(path.join(root, 'tmp'), { recursive: true });
try { fs.rmSync(outFile, { force: true }); } catch {}

断言('dist/编辑器.exe 存在', fs.existsSync(exe));
if (!fs.existsSync(exe)) {
  console.log('===== 汇总：通过 ' + 通过 + ' / 失败 ' + 失败 + ' =====');
  process.exit(1);
}

// --version
let r = spawnSync(exe, ['--version'], { encoding: 'utf8', cwd: path.join(root, 'dist'), timeout: 20000 });
断言('--version 退出码 0', r.status === 0, 'status=' + r.status);
断言('--version 输出 zy-editor', (r.stdout || '').indexOf('zy-editor v') >= 0, JSON.stringify(r.stdout));

// --selftest
r = spawnSync(exe, ['--selftest'], {
  encoding: 'utf8', cwd: path.join(root, 'dist'), timeout: 60000,
  env: Object.assign({}, process.env, { ZY_SELFTEST_OUT: outFile }),
});
断言('--selftest 退出码 0', r.status === 0, 'status=' + r.status);
let 报告 = '';
try { 报告 = fs.readFileSync(outFile, 'utf8'); } catch {}
断言('报告含 SELFTEST OK', 报告.indexOf('SELFTEST OK pass=5 fail=0') >= 0, JSON.stringify(报告));
断言('5 项自测全部 PASS', (报告.match(/\[PASS\]/g) || []).length === 5, '实际 ' + (报告.match(/\[PASS\]/g) || []).length);
断言('自测调用中语编译器成功', 报告.indexOf('[PASS] run-version') >= 0 && 报告.indexOf('[PASS] run-program') >= 0);

console.log('===== 验证汇总：通过 ' + 通过 + ' / 失败 ' + 失败 + ' =====');
process.exit(失败 === 0 ? 0 : 1);
