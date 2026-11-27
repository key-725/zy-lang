/**
 * 中语测试运行器（零依赖）
 * 沙箱限制：node --test 内部以管道 stdio spawn 子进程会被 EPERM 拦截，
 * 因此改为逐文件以 stdio:'inherit' spawn 运行（含 node:test 报告与退出码）。
 */
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const testsDir = path.join(root, 'tests');
const filter = process.argv[2];

const files = [];
(function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full);
    else if (/\.test\.(ts|mjs|js)$/.test(e.name)) files.push(full);
  }
})(testsDir);
files.sort();

if (filter) {
  const keep = files.filter((f) => path.relative(root, f).includes(filter));
  if (keep.length === 0) { console.error('没有匹配的测试文件：', filter); process.exit(2); }
  files.length = 0;
  files.push(...keep);
}

console.log('==== 中语（Zy）测试运行器 ====');
console.log('发现 ' + files.length + ' 个测试文件\n');

let failedFiles = 0;
let failedCases = 0;
for (const f of files) {
  const rel = path.relative(root, f);
  console.log('▶ ' + rel);
  const r = spawnSync(process.execPath, [f], { stdio: 'inherit' });
  if (r.status !== 0) {
    failedFiles++;
    console.log('✖ ' + rel + ' 文件失败（exit ' + r.status + '）\n');
  } else {
    console.log('✔ ' + rel + ' 通过\n');
  }
}

console.log('==== 汇总 ====');
console.log('测试文件：' + files.length + ' 个，失败：' + failedFiles + ' 个');
const ok = failedFiles === 0;
console.log(ok ? '✅ 全部通过' : '❌ 存在失败');
process.exit(ok ? 0 : 1);
