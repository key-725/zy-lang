/**
 * 给单个 exe 签名（项目自签名证书）。
 * 用法：node tools/sign-one.mjs <文件.exe>
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const 目标 = process.argv[2];
if (!目标 || !fs.existsSync(目标)) {
  console.error('用法：node tools/sign-one.mjs <文件.exe>');
  process.exit(2);
}

function 找Signtool() {
  const base = 'C:/Program Files (x86)/Windows Kits/10/bin';
  if (!fs.existsSync(base)) return null;
  const 列表 = [];
  for (const ver of fs.readdirSync(base)) {
    /* 只接受与当前进程架构匹配的 signtool（x64 宿主上排除 arm64/arm）。 */
    for (const arch of ['x64', 'x86']) {
      const p = path.join(base, ver, arch, 'signtool.exe');
      if (fs.existsSync(p)) 列表.push(p);
    }
  }
  列表.sort((a, b) => {
    const ax = a.indexOf(String.fromCharCode(92) + 'x64' + String.fromCharCode(92)) >= 0 ? 1 : 0;
    const bx = b.indexOf(String.fromCharCode(92) + 'x64' + String.fromCharCode(92)) >= 0 ? 1 : 0;
    if (ax !== bx) return bx - ax;
    return b.localeCompare(a, undefined, { numeric: true });
  });
  return 列表[0] ?? null;
}

const 指纹文件 = path.join(root, 'tools', 'certs', 'thumbprint.txt');
const 指纹 = fs.existsSync(指纹文件) ? fs.readFileSync(指纹文件, 'utf8').trim() : '';
const signtool = 找Signtool();
if (!signtool || !指纹) {
  console.error('缺少 signtool 或证书指纹');
  process.exit(2);
}

const 尝试 = [
  ['sign', '/fd', 'sha256', '/sha1', 指纹, '/tr', 'http://timestamp.digicert.com', '/td', 'sha256', 目标],
  ['sign', '/fd', 'sha256', '/sha1', 指纹, 目标],
];

for (const 参数 of 尝试) {
  const r = spawnSync(signtool, 参数, { encoding: 'utf8', timeout: 300000 });
  if (r.status === 0) {
    console.log('✔ 已签名：' + path.basename(目标));
    process.exit(0);
  }
}
console.error('签名失败');
process.exit(1);
