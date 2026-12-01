/**
 * 构建「中语编辑器」exe —— C 语言内核 + Win32 GUI。
 * 依赖 MSVC（cl.exe + vcvars64.bat，Visual Studio 或 Build Tools）。
 * 用法：node tools/build-editor.mjs
 * 产物：dist/编辑器.exe（静态链接 CRT，单文件运行）
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'editor', 'main.c');
const dist = path.join(root, 'dist');
const 最终名 = path.join(dist, '编辑器.exe');
const out = path.join(dist, 'zy-editor.exe');
const tmp = path.join(root, 'tmp');

/** 查找 vcvars64.bat（优先最高版本年份） */
function 找Vcvars() {
  const roots = ['C:/Program Files/Microsoft Visual Studio', 'C:/Program Files (x86)/Microsoft Visual Studio'];
  const 找到 = [];
  for (const r of roots) {
    let years;
    try { years = fs.readdirSync(r); } catch { continue; }
    for (const y of years) {
      for (const ed of ['Community', 'Professional', 'Enterprise', 'BuildTools']) {
        const p = path.join(r, y, ed, 'VC', 'Auxiliary', 'Build', 'vcvars64.bat');
        if (fs.existsSync(p)) 找到.push({ dir: r, year: y, ed, path: p });
      }
    }
  }
  if (!找到.length) return null;
  找到.sort((a, b) => (parseInt(b.year, 10) || 0) - (parseInt(a.year, 10) || 0));
  return 找到[0].path;
}

const vcvars = 找Vcvars();
if (!vcvars) {
  console.error('未找到 MSVC：请安装 Visual Studio（含「使用 C++ 的桌面开发」）或 Build Tools。');
  process.exit(2);
}

if (!fs.existsSync(src)) {
  console.error('缺少 editor/main.c');
  process.exit(2);
}
fs.mkdirSync(dist, { recursive: true });
fs.mkdirSync(tmp, { recursive: true });

const log = path.join(tmp, 'build-editor.log');
const bat = path.join(tmp, 'build-editor.bat');
const bat内容 = [
  '@echo off',
  'call "' + vcvars + '" >nul 2>&1',
  /* 先由 rc.exe 编译资源，再把 .res 交给链接器 */
  'rc /nologo /fo ' + path.join(tmp, 'editor.res') + ' "' + path.join(root, 'assets', 'winner-editor.rc') + '"',
  'cl /nologo /utf-8 /std:c17 /MT /O2 /W3 /Fo:"' + path.join(tmp, 'editor.obj') + '" /Fe:"' + out + '" "' + src + '" "' + path.join(tmp, 'editor.res') + '" /link /SUBSYSTEM:WINDOWS user32.lib gdi32.lib comdlg32.lib shell32.lib >"' + log + '" 2>&1',
  'echo CL_EXIT:%ERRORLEVEL% >>"' + log + '"',
].join(String.fromCharCode(13, 10));
fs.writeFileSync(bat, bat内容, 'utf8');
const r = spawnSync('cmd.exe', ['/c', bat], { encoding: 'utf8', timeout: 180000, cwd: tmp });

const 日志 = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';
const 成功 = fs.existsSync(out) && /CL_EXIT:0/.test(日志);

if (!成功) {
  console.error('编译失败：');
  console.error(日志 || (r.stderr || ''));
  process.exit(1);
}

try { fs.rmSync(最终名, { force: true }); } catch {}

// 附带用户说明（与 exe 一同分发）
const 说明 = [
  '中语编辑器 v0.3.0 —— C 语言内核 + Win32 图形界面',
  '================================================',
  '',
  '【是什么】',
  '编辑器本体用 C 语言写（纯 Win32 API，静态链接，单文件运行）；',
  '编译/运行 .zy 程序时调用同目录的「中语.exe」（词法/语法/解释器）。',
  '',
  '【使用】',
  '  · 双击 编辑器.exe 启动；也可把 .zy 文件拖到 exe 上直接打开。',
  '  · 文件菜单：新建 / 打开 / 保存 / 另存为。',
  '  · F5            运行当前程序（结果与错误显示在下方输出窗格）',
  '  · Ctrl+F5       语法检查',
  '  · Ctrl+N/O/S    新建 / 打开 / 保存',
  '  · Ctrl+Shift+S  另存为',
  '  · Ctrl+Z/X/C/V  撤销 / 剪切 / 复制 / 粘贴',
  '',
  '【编译器位置】',
  '  优先使用与编辑器同目录的 中语.exe；也可用「运行 → 选择中语.exe」手动指定，',
  '  或设置环境变量 ZY_EXE 指向 中语.exe。',
  '',
  '【自检】',
  '  命令行运行：编辑器.exe --selftest',
  '  （检查编码、文件读写、定位编译器、调用 中语.exe 运行，共 5 项）',
  '',
].join(String.fromCharCode(13, 10));
fs.writeFileSync(path.join(dist, '使用说明-编辑器.txt'), 说明, 'utf8');
fs.renameSync(out, 最终名);
console.log('✔ dist/编辑器.exe 构建完成（' + fs.statSync(最终名).size + ' 字节）');

/* 签名（须在图标设置之后：签名会改写文件） */
const 签名脚本 = path.join(root, 'tools', 'sign-one.mjs');
if (fs.existsSync(path.join(root, 'tools', 'certs', 'zy-codesign.pfx')) && fs.existsSync(签名脚本)) {
  console.log('');
  console.log('=== 代码签名 ===');
  spawnSync(process.execPath, [签名脚本, 最终名], { cwd: root, stdio: 'inherit', timeout: 600000 });
}
if (/warning/i.test(日志)) console.log('编译警告数：' + (日志.match(/warning/gi) || []).length);
