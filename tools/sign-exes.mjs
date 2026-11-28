/**
 * 给中语软件套件做代码签名（Authenticode）。
 * 用法：node tools/sign-exes.mjs [--verify]
 *
 * 使用自签名证书 tools/certs/zy-codesign.pfx（首次运行前执行 tools/make-cert.ps1）。
 * 注意：自签名证书适合开发与内部分发；对外公开发布应改用受信任 CA 签发的证书。
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pfx = path.join(root, 'tools', 'certs', 'zy-codesign.pfx');
const cer = path.join(root, 'tools', 'certs', 'zy-codesign.cer');
const 密码 = 'zy-lang-2026';

/* 待签名文件（按重要性排序） */
const 目标 = [
  path.join(root, 'dist', '中语.exe'),
  path.join(root, 'dist', '中语启动器.exe'),
  path.join(root, 'dist', '编辑器.exe'),
  path.join(root, 'dist', '中语编辑器-win32-x64', '中语编辑器.exe'),
  path.join(root, 'dist', '中语编辑器-win32-x64', 'zy-editor-core.exe'),
];

function 找Signtool() {
  const base = 'C:/Program Files (x86)/Windows Kits/10/bin';
  if (!fs.existsSync(base)) return null;
  const 找到 = [];
  for (const ver of fs.readdirSync(base)) {
    for (const arch of ['x64', 'x86']) {
      const p = path.join(base, ver, arch, 'signtool.exe');
      if (fs.existsSync(p)) 找到.push({ ver, p });
    }
  }
  if (!找到.length) return null;
  找到.sort((a, b) => b.ver.localeCompare(a.ver, undefined, { numeric: true }));
  return 找到[0].p;
}

const signtool = 找Signtool();
if (!signtool) {
  console.error('未找到 signtool.exe（Windows SDK）。');
  process.exit(2);
}
if (!fs.existsSync(pfx)) {
  console.error('未找到证书：' + pfx);
  console.error('请先运行：powershell -ExecutionPolicy Bypass -File tools/make-cert.ps1');
  process.exit(2);
}

const 验证模式 = process.argv.includes('--verify');
let 成功 = 0, 失败 = 0, 跳过 = 0;

for (const f of 目标) {
  if (!fs.existsSync(f)) {
    console.log('跳过（不存在）：' + path.relative(root, f));
    跳过++;
    continue;
  }

  const 大小MB = (fs.statSync(f).size / 1048576).toFixed(1);

  if (验证模式) {
    const r = spawnSync(signtool, ['verify', '/pa', '/v', f], { encoding: 'utf8', timeout: 120000 });
    const ok = r.status === 0;
    console.log((ok ? 'OK   ' : 'BAD  ') + path.relative(root, f) + ' (' + 大小MB + ' MB)');
    if (ok) 成功++; else 失败++;
    continue;
  }

  /* 签名（sha256 + RFC3161 时间戳；无网络时退回不带时间戳） */
  const 参数 = [
    'sign', '/fd', 'sha256', '/f', pfx, '/p', 密码,
    '/tr', 'http://timestamp.digicert.com', '/td', 'sha256',
    '/d', '中语语言套件', '/du', 'https://github.com/zy-lang',
    f,
  ];
  let r = spawnSync(signtool, 参数, { encoding: 'utf8', timeout: 180000 });

  if (r.status !== 0) {
    /* 时间戳服务器不可达时，重试不带 /tr */
    const 简化 = ['sign', '/fd', 'sha256', '/f', pfx, '/p', 密码,
      '/d', '中语语言套件', f];
    const r2 = spawnSync(signtool, 简化, { encoding: 'utf8', timeout: 120000 });
    if (r2.status === 0) {
      console.log('SIGNED ' + path.relative(root, f) + ' (' + 大小MB + ' MB, 无时间戳)');
      成功++;
      continue;
    }
    console.log('FAILED ' + path.relative(root, f));
    console.log('  ' + ((r2.stderr || r2.stdout || '').trim().split('\n').slice(-3).join(' ')));
    失败++;
    continue;
  }

  console.log('SIGNED ' + path.relative(root, f) + ' (' + 大小MB + ' MB)');
  成功++;
}

console.log('');
console.log('===== ' + (验证模式 ? '验证' : '签名') + '汇总：成功 ' + 成功 + ' / 失败 ' + 失败 + ' / 跳过 ' + 跳过 + ' =====');

if (!验证模式 && 成功 > 0 && fs.existsSync(cer)) {
  console.log('提示：自签名证书需被信任才能消除「未知发布者」提示。');
  console.log('  导入到「受信任的根证书颁发机构」：');
  console.log('    certutil -addstore -user Root "' + path.relative(root, cer) + '"');
}

process.exit(失败 === 0 ? 0 : 1);
