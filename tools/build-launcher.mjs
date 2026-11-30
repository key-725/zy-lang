/**
 * 构建「中语动态编译启动器」（tiny exe，约 50 KB）。
 * 用法：node tools/build-launcher.mjs
 * 产物：dist/中语启动器.exe
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'editor', 'launcher', 'launcher.c');
const dist = path.join(root, 'dist');
const 最终名 = path.join(dist, '中语启动器.exe');
const out = path.join(dist, 'zy-launcher.exe');
const tmp = path.join(root, 'tmp');

function 找Vcvars() {
  const roots = ['C:/Program Files/Microsoft Visual Studio', 'C:/Program Files (x86)/Microsoft Visual Studio'];
  const 找到 = [];
  for (const r of roots) {
    let years;
    try { years = fs.readdirSync(r); } catch { continue; }
    for (const y of years) {
      for (const ed of ['Community', 'Professional', 'Enterprise', 'BuildTools']) {
        const p = path.join(r, y, ed, 'VC', 'Auxiliary', 'Build', 'vcvars64.bat');
        if (fs.existsSync(p)) 找到.push({ year: y, path: p });
      }
    }
  }
  if (!找到.length) return null;
  找到.sort((a, b) => (parseInt(b.year, 10) || 0) - (parseInt(a.year, 10) || 0));
  return 找到[0].path;
}

const vcvars = 找Vcvars();
if (!vcvars) {
  console.error('未找到 MSVC（cl.exe）。请安装 Visual Studio 的 C++ 桌面开发组件。');
  process.exit(2);
}

fs.mkdirSync(dist, { recursive: true });
fs.mkdirSync(tmp, { recursive: true });

const log = path.join(tmp, 'build-launcher.log');
const bat = path.join(tmp, 'build-launcher.bat');
const bat内容 = [
  '@echo off',
  'call "' + vcvars + '" >nul 2>&1',
  /* 先由 rc.exe 编译资源，再把 .res 交给链接器 */
  'rc /nologo /fo ' + path.join(tmp, 'launcher.res') + ' "' + path.join(root, 'assets', 'launcher.rc') + '"',
  'cl /nologo /utf-8 /std:c17 /MT /O2 /W3 /Fo:"' + path.join(tmp, 'launcher.obj') + '" /Fe:"' + out + '" "' + src + '" "' + path.join(tmp, 'launcher.res') + '" /link /SUBSYSTEM:CONSOLE user32.lib >"' + log + '" 2>&1',
  'echo CL_EXIT:%ERRORLEVEL% >>"' + log + '"',
].join(String.fromCharCode(13, 10));
fs.writeFileSync(bat, bat内容, 'utf8');
spawnSync('cmd.exe', ['/c', bat], { encoding: 'utf8', timeout: 180000, cwd: tmp });

const 日志 = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';
if (!fs.existsSync(out) || !/CL_EXIT:0/.test(日志)) {
  console.error('编译失败：');
  console.error(日志);
  process.exit(1);
}

try { fs.rmSync(最终名, { force: true }); } catch {}
fs.renameSync(out, 最终名);
console.log('✔ dist/中语启动器.exe 构建完成（' + fs.statSync(最终名).size + ' 字节）');

/* 签名（须在图标设置之后：签名会改写文件） */
const 签名脚本 = path.join(root, 'tools', 'sign-one.mjs');
if (fs.existsSync(path.join(root, 'tools', 'certs', 'zy-codesign.pfx')) && fs.existsSync(签名脚本)) {
  console.log('');
  console.log('=== 代码签名 ===');
  spawnSync(process.execPath, [签名脚本, 最终名], { cwd: root, stdio: 'inherit', timeout: 600000 });
}
