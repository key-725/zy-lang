/**
 * 下载并解压 NSIS（用于构建安装程序）。
 * 用法：node tools/get-nsis.mjs
 * 产物：tmp/nsis-extract/（含 Bin\makensis.exe）
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = path.join(root, 'tmp');
const 目标 = path.join(tmp, 'nsis-extract');
const 压缩包 = path.join(tmp, 'nsis.7z');

if (fs.existsSync(path.join(目标, 'Bin', 'makensis.exe'))) {
  console.log('NSIS 已就绪：' + 目标);
  process.exit(0);
}

fs.mkdirSync(tmp, { recursive: true });

/* 1) 下载 7z */
const 下载Url = 'https://npmmirror.com/mirrors/electron-builder-binaries/nsis-3.0.4.1/nsis-3.0.4.1.7z';
console.log('下载 NSIS…');
const ps命令 = [
  '[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; ',
  'Invoke-WebRequest -Uri "' + 下载Url + '" -OutFile "' + 压缩包 + '" -UseBasicParsing',
].join('');
const dl = spawnSync('powershell.exe', ['-NoProfile', '-Command', ps命令], { encoding: 'utf8', timeout: 300000, cwd: root });
if (!fs.existsSync(压缩包) || fs.statSync(压缩包).size < 100000) {
  console.error('下载失败');
  console.error((dl.stderr || dl.stdout || '').slice(0, 400));
  process.exit(1);
}
console.log('下载完成：' + Math.round(fs.statSync(压缩包).size / 1024) + ' KB');

/* 2) 解压 */
let 解压工具 = null;
for (const 候选 of [
  path.join(root, 'tmp', '7za.exe'),
  'C:\\Program Files\\7-Zip\\7z.exe',
]) {
  if (fs.existsSync(候选)) { 解压工具 = 候选; break; }
}
if (!解压工具) {
  console.error('未找到 7-Zip。请先安装 7-Zip，或手动将 nsis.7z 解压到 ' + 目标);
  process.exit(1);
}

fs.rmSync(目标, { recursive: true, force: true });
fs.mkdirSync(目标, { recursive: true });

const 解压 = spawnSync(解压工具, ['x', 压缩包, '-o' + 目标, '-y'], { encoding: 'utf8', timeout: 300000, cwd: root });
if (解压.status !== 0 || !fs.existsSync(path.join(目标, 'Bin', 'makensis.exe'))) {
  console.error('解压失败：' + ((解压.stderr || 解压.stdout || '').slice(0, 300)));
  process.exit(1);
}

console.log('✔ NSIS 已安装：' + 目标);
console.log('  makensis: ' + path.join(目标, 'Bin', 'makensis.exe'));
