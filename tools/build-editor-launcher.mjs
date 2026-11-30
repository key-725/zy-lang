/**
 * 构建「中语编辑器」启动器（带 --no-sandbox 拉起 Electron 核心）。
 * 用法：node tools/build-editor-launcher.mjs
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'editor', 'launcher', 'editor-launcher.c');
const tmp = path.join(root, 'tmp');
const out = path.join(tmp, 'zy-editor-launcher.exe');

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

const vcvars = 找Vcvars();
if (!vcvars) {
  console.error('未找到 MSVC');
  process.exit(2);
}
fs.mkdirSync(tmp, { recursive: true });

const log = path.join(tmp, 'launcher-build.log');
const bat = path.join(tmp, 'launcher-build.bat');
const 行 = [
  '@echo off',
  'call "' + vcvars + '" >nul 2>&1',
  /* 先由 rc.exe 编译资源，再把 .res 交给链接器 */
  'rc /nologo /fo ' + path.join(tmp, 'launcher-editor.res') + ' "' + path.join(root, 'assets', 'editor-launcher.rc') + '"',
  'cl /nologo /utf-8 /std:c17 /MT /O2 /W3 /Fo:"' + path.join(tmp, 'launcher-editor.obj') + '" /Fe:"' + out + '" "' + src + '" "' + path.join(tmp, 'launcher-editor.res') + '" /link /SUBSYSTEM:WINDOWS user32.lib shell32.lib >"' + log + '" 2>&1',
  'echo CL_EXIT:%ERRORLEVEL% >>"' + log + '"',
].join(String.fromCharCode(13, 10));
fs.writeFileSync(bat, 行, 'utf8');
spawnSync('cmd.exe', ['/c', bat], { encoding: 'utf8', timeout: 180000, cwd: tmp });

const 日志 = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';
if (!fs.existsSync(out)) {
  console.error('编译失败：', 日志.slice(-800));
  process.exit(1);
}
console.log('✔ 启动器已构建：' + out + '（' + fs.statSync(out).size + ' B）');

/* 签名（须在图标设置之后：签名会改写文件） */
const 签名脚本 = path.join(root, 'tools', 'sign-one.mjs');
if (fs.existsSync(path.join(root, 'tools', 'certs', 'zy-codesign.pfx')) && fs.existsSync(签名脚本)) {
  console.log('');
  console.log('=== 代码签名 ===');
  const 签 = spawnSync(process.execPath, [签名脚本, out], { cwd: root, stdio: 'inherit', timeout: 600000 });
  /* 文件被占用等情况下签名可能失败；启动器本身仍可用，不阻断构建。 */
  if (签.status !== 0) console.warn('⚠ 启动器签名失败（文件可能被占用），产物仍可使用');
}
