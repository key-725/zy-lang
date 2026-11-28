/**
 * 给 SEA 底座（未注入的 node.exe 副本）添加图标与版本信息。
 * 必须在 postject 注入之前执行：注入后再改节表会破坏 SEA 的偏移计算。
 * 用法：node tools/prepare-sea-base.mjs <底座.exe> <输出.exe>
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { 替换资源 } from './pe-resource.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const 输入 = process.argv[2] || path.join(root, 'tmp', 'node-nosig.exe');
const 输出 = process.argv[3] || path.join(root, 'tmp', 'node-iconed.exe');
const rc = path.join(root, 'assets', 'zy.rc');
const res = path.join(root, 'tmp', 'zy-assets.res');

function 找Vcvars() {
  const roots = ['C:/Program Files/Microsoft Visual Studio', 'C:/Program Files (x86)/Microsoft Visual Studio'];
  const 找到 = [];
  for (const r of roots) {
    let ys;
    try { ys = fs.readdirSync(r); } catch { continue; }
    for (const y of ys) {
      for (const ed of ['Community', 'Professional', 'Enterprise', 'BuildTools']) {
        const p = path.join(r, y, ed, 'VC', 'Auxiliary', 'Build', 'vcvars64.bat');
        if (fs.existsSync(p)) 找到.push({ y, p });
      }
    }
  }
  找到.sort((a, b) => (parseInt(b.y, 10) || 0) - (parseInt(a.y, 10) || 0));
  return 找到[0] ? 找到[0].p : null;
}

if (!fs.existsSync(rc)) {
  console.error('缺少 ' + rc);
  process.exit(2);
}

/* 1) rc.exe 生成 .res */
const vcvars = 找Vcvars();
if (!vcvars) {
  console.error('未找到 MSVC，跳过图标');
  process.exit(2);
}
fs.mkdirSync(path.dirname(res), { recursive: true });
const bat = path.join(root, 'tmp', 'mkres-base.bat');
const 行 = [
  '@echo off',
  'call "' + vcvars + '" >nul 2>&1',
  'cd /d "' + path.dirname(rc) + '"',
  'rc /nologo /fo "' + res + '" "' + path.basename(rc) + '"',
].join(String.fromCharCode(13, 10));
fs.writeFileSync(bat, 行, 'utf8');
const rcRun = spawnSync('cmd.exe', ['/c', bat], { encoding: 'utf8', timeout: 60000, cwd: root });
if (!fs.existsSync(res)) {
  console.error('rc 编译失败：' + ((rcRun.stderr || '') + (rcRun.stdout || '')).slice(0, 400));
  process.exit(1);
}

/* 2) 替换资源 */
try {
  const r = 替换资源(输入, res, 输出);
  console.log('✔ 底座已加图标：' + 输出 + '（资源项 ' + r.资源项 + '）');
} catch (e) {
  console.error('资源替换失败：' + String((e && e.message) || e));
  process.exit(1);
}
