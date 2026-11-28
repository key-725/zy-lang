/**
 * 给中语各 exe 设置图标与版本信息（rcedit）。
 *
 * 重要：rcedit 修改 PE 资源会让已有签名失效，因此必须在签名之前调用。
 * 构建流程顺序：编译/打包 → 设置图标 → 签名。
 *
 * 用法：node tools/set-icons.mjs
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const 图标 = path.join(root, 'assets', 'zy.ico');
const rcedit = path.join(root, 'tmp', 'rcedit', 'node_modules', 'rcedit', 'bin', 'rcedit.exe');
const pe资源工具 = path.join(root, 'tools', 'pe-resource.mjs');

/** 目标文件与版本信息 */
const 目标 = [
  {
    文件: path.join(root, 'dist', '中语.exe'),
    描述: '中语编译器（中语语言工具链）',
    产品: '中语',
    内部名: 'zy',
  },
  {
    文件: path.join(root, 'dist', '中语启动器.exe'),
    描述: '中语动态编译启动器',
    产品: '中语',
    内部名: 'zy-launcher',
  },
  {
    文件: path.join(root, 'dist', '编辑器.exe'),
    描述: '中语编辑器（Win32 版）',
    产品: '中语编辑器',
    内部名: 'zy-editor-win32',
  },
  {
    文件: path.join(root, 'dist', '中语编辑器-win32-x64', '中语编辑器.exe'),
    描述: '中语编辑器',
    产品: '中语编辑器',
    内部名: 'zy-editor',
  },
  {
    文件: path.join(root, 'dist', '中语编辑器-win32-x64', 'zy-editor-core.exe'),
    描述: '中语编辑器（Electron 核心）',
    产品: '中语编辑器',
    内部名: 'zy-editor-core',
  },
];

if (!fs.existsSync(图标)) {
  console.error('缺少图标文件：' + 图标);
  console.error('请先运行：python tmp/mkicon.py');
  process.exit(2);
}
if (!fs.existsSync(rcedit)) {
  console.error('缺少 rcedit：' + rcedit);
  console.error('请先运行：npm.cmd install --prefix tmp/rcedit rcedit');
  process.exit(2);
}

/* 1) 先用 rc.exe 生成 .res（图标 + 版本 + 清单） */
const vcvars = 找Vcvars();
const res文件 = path.join(root, 'tmp', 'zy-assets.res');
if (vcvars && fs.existsSync(path.join(root, 'assets', 'zy.rc'))) {
  fs.mkdirSync(path.join(root, 'tmp'), { recursive: true });
  const bat = path.join(root, 'tmp', 'mkres.bat');
  const 行 = [
    '@echo off',
    'call "' + vcvars + '" >nul 2>&1',
    'cd /d "' + path.join(root, 'assets') + '"',
    'rc /nologo /fo "' + res文件 + '" zy.rc',
  ].join(String.fromCharCode(13, 10));
  fs.writeFileSync(bat, 行, 'utf8');
  spawnSync('cmd.exe', ['/c', bat], { encoding: 'utf8', timeout: 60000, cwd: root });
}

/* 找 vcvars */
function 找Vcvars() {
  const roots = ['C:/Program Files/Microsoft Visual Studio', 'C:/Program Files (x86)/Microsoft Visual Studio'];
  const 找到 = [];
  for (const r of roots) {
    let ys; try { ys = fs.readdirSync(r); } catch { continue; }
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

let 成功 = 0, 失败 = 0, 跳过 = 0;

for (const t of 目标) {
  /* SEA 产物已在注入前由 prepare-sea-base 处理，不能再改（会破坏 SEA 偏移） */
  if (path.basename(t.文件) === '中语.exe' && t.文件.indexOf('中语编辑器') < 0) {
    console.log('跳过（SEA 产物已在底座阶段处理）：' + path.relative(root, t.文件));
    跳过++;
    continue;
  }
  if (!fs.existsSync(t.文件)) {
    console.log('跳过（不存在）：' + path.relative(root, t.文件));
    跳过++;
    continue;
  }

  const 参数 = [
    t.文件,
    '--set-icon', 图标,
    '--set-file-version', '0.1.0.0',
    '--set-product-version', '0.1.0.0',
    '--set-version-string', 'FileDescription', t.描述,
    '--set-version-string', 'ProductName', t.产品,
    '--set-version-string', 'InternalName', t.内部名,
    '--set-version-string', 'OriginalFilename', path.basename(t.文件),
    '--set-version-string', 'CompanyName', 'Zy Language Project',
    '--set-version-string', 'LegalCopyright', 'Copyright (C) 2026 Zy Language Project',
  ];

  /* 优先用 pe-resource（对 SEA 产物 rcedit 不兼容） */
  let r;
  if (fs.existsSync(res文件) && fs.existsSync(pe资源工具)) {
    const 临时 = path.join(root, 'tmp', 'pe-out-' + Date.now() + '.exe');
    const script = path.join(root, 'tmp', 'pe-apply.mjs');
    fs.writeFileSync(script, [
      "import { 替换资源 } from '" + 'file:///' + pe资源工具.replace(/\\/g, '/') + "';",
      'console.log(JSON.stringify(替换资源(' + JSON.stringify(t.文件.replace(/\\/g, '/')) + ', ' + JSON.stringify(res文件.replace(/\\/g, '/')) + ', ' + JSON.stringify(临时.replace(/\\/g, '/')) + ')));',
    ].join('\n'), 'utf8');
    const pr = spawnSync(process.execPath, [script], { encoding: 'utf8', timeout: 180000 });
    if (pr.status === 0 && fs.existsSync(临时)) {
      /* 用新文件替换原文件（若被占用会失败） */
      try {
        fs.rmSync(t.文件, { force: true });
        fs.renameSync(临时, t.文件);
        r = { status: 0, stderr: '', stdout: '' };
      } catch (e) {
        r = { status: 1, stderr: String(e && e.message || e), stdout: '' };
      }
    } else {
      r = { status: pr.status ?? 1, stderr: (pr.stderr || '') + (pr.stdout || ''), stdout: '' };
    }
  } else {
    r = spawnSync(rcedit, 参数, { encoding: 'utf8', timeout: 120000 });
  }
  if (r.status === 0) {
    console.log('OK    ' + path.relative(root, t.文件));
    成功++;
  } else {
    const msg = ((r.stderr || '') + (r.stdout || '')).trim().split('\n').slice(-2).join(' ');
    console.log('FAILED ' + path.relative(root, t.文件) + ' -- ' + msg);
    失败++;
  }
}

console.log('');
console.log('===== 图标设置汇总：成功 ' + 成功 + ' / 失败 ' + 失败 + ' / 跳过 ' + 跳过 + ' =====');
if (失败 > 0) {
  console.log('提示：若因「Unable to commit changes」失败，多为文件已签名或正被占用。');
  console.log('      请先关闭相关进程，并在签名之前运行本脚本。');
}
process.exit(失败 === 0 ? 0 : 1);
