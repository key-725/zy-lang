/**
 * 构建「中语」安装程序（NSIS）。
 *
 * 前置：
 *   · tmp/nsis-extract/（NSIS 3.04，见 tools/get-nsis.mjs）
 *   · dist/ 下的可执行文件与 examples
 *
 * 用法：node tools/build-installer.mjs
 * 产物：dist/中语安装程序-0.1.0.exe（并自动签名）
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const 版本 = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const nsisDir = path.join(root, 'tmp', 'nsis-extract');
const makensis = path.join(nsisDir, 'Bin', 'makensis.exe');
const 脚本源 = path.join(root, 'installer', 'zy-installer.nsi');
const dist = path.join(root, 'dist');
const assets = path.join(root, 'assets');
const 输出 = path.join(dist, `中语安装程序-${版本}.exe`);

if (!fs.existsSync(makensis)) {
  console.error('未找到 NSIS：' + makensis);
  console.error('请先运行：node tools/get-nsis.mjs');
  process.exit(2);
}
if (!fs.existsSync(脚本源)) {
  console.error('缺少安装脚本：' + 脚本源);
  process.exit(2);
}

const 必需 = [
  '中语.exe', '中语启动器.exe', '编辑器.exe', 'zy_rt.h',
  '使用说明.txt', '使用说明-编辑器.txt', 'examples',
  '中语编辑器-win32-x64',
];
const 缺失 = 必需.filter((f) => !fs.existsSync(path.join(dist, f)));
if (缺失.length) {
  console.error('dist 缺少以下内容：' + 缺失.join('、'));
  process.exit(1);
}

/* 注入路径（NSIS 的 /D 命令行宏在 File 指令中不展开，故写入脚本内） */
let 脚本 = fs.readFileSync(脚本源, 'utf8');
脚本 = 脚本
  .replace(/__ASSETS__/g, assets)
  .replace(/__DIST__/g, dist)
  .replace(/__OUT_DIR__/g, dist)


/* NSIS 按系统 ANSI(GBK) 读取脚本；先把 UTF-8 源转成 GBK 副本再编译 */
const 脚本GBK = path.join(root, 'tmp', 'zy-installer-gbk.nsi');
fs.mkdirSync(path.dirname(脚本GBK), { recursive: true });
const 转码 = spawnSync('powershell.exe', ['-NoProfile', '-Command',
  '$c=[System.IO.File]::ReadAllText(' + JSON.stringify(脚本源) + ',[Text.Encoding]::UTF8)' +
  ' -replace [regex]::Escape("__ASSETS__"), ' + JSON.stringify(assets) + '' +
  ' -replace [regex]::Escape("__DIST__"), ' + JSON.stringify(dist) + '' +
  ' -replace [regex]::Escape("__OUT_DIR__"), ' + JSON.stringify(dist) + '' +
  
  ' ; [System.IO.File]::WriteAllText(' + JSON.stringify(脚本GBK) + ', $c, [Text.Encoding]::GetEncoding(936))',
], { encoding: 'utf8', timeout: 60000, cwd: root });
if (转码.status !== 0) {
  console.error('脚本编码转换失败：' + (转码.stderr || ''));
  process.exit(1);
}

try { fs.rmSync(输出, { force: true }); } catch { /* 忽略 */ }

console.log('正在打包安装程序…');

/* NSIS 需要可写的临时目录做 mmap；系统 TEMP 在受限环境会失败 */
const nsisTmp = path.join(root, 'tmp', 'nsis-tmp');
fs.mkdirSync(nsisTmp, { recursive: true });

const r = spawnSync(makensis, [脚本GBK, '/V3'], {
  encoding: 'utf8',
  timeout: 900000,
  cwd: root,
  env: { ...process.env, TMP: nsisTmp, TEMP: nsisTmp },
});
const 日志 = ((r.stdout || '') + (r.stderr || '')).trim();

if (r.status !== 0 || !fs.existsSync(输出)) {
  console.error('NSIS 构建失败：');
  console.error(日志.split('\n').slice(-25).join('\n'));
  process.exit(1);
}

const mb = (fs.statSync(输出).size / 1048576).toFixed(1);
console.log('✔ 安装程序：' + 输出 + '（' + mb + ' MB）');

/* 自动签名 */
const 单签 = path.join(root, 'tools', 'sign-one.mjs');
if (fs.existsSync(单签) && fs.existsSync(path.join(root, 'tools', 'certs', 'zy-codesign.pfx'))) {
  console.log('');
  console.log('=== 签名安装程序 ===');
  const s = spawnSync(process.execPath, [单签, 输出], { cwd: root, stdio: 'inherit', timeout: 600000 });
  if (s.status !== 0) console.log('（签名失败，可稍后手动运行 tools/sign-one.mjs）');
}
