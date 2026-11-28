/**
 * 把 Electron 编辑器打包成独立便携 exe。
 * 用法：node tools/build-editor-electron.mjs
 * 产物：dist/中语编辑器-win32-x64/中语编辑器.exe
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const uiDir = path.join(root, 'editor', 'ui');
const dist = path.join(root, 'dist');
const packagerPath = path.join(root, 'tmp', 'packager', 'node_modules', '@electron', 'packager', 'dist', 'index.js');
const electronPkg = path.join(root, 'tmp', 'electron', 'node_modules', 'electron', 'package.json');

if (!fs.existsSync(packagerPath)) {
  console.error('未找到 @electron/packager');
  console.error('  npm.cmd install --prefix tmp/packager @electron/packager');
  process.exit(2);
}
if (!fs.existsSync(electronPkg)) {
  console.error('未找到 Electron 包');
  process.exit(2);
}

/* 1) 重新生成 langdef.json */
spawnSync(process.execPath, [path.join(root, 'tools', 'gen-editor-ui.mjs')], { cwd: root, stdio: 'inherit' });

const electronVer = JSON.parse(fs.readFileSync(electronPkg, 'utf8')).version;
console.log('Electron 版本：' + electronVer);

const mod = await import(pathToFileURL(packagerPath).href);
const packager = mod.default || mod.packager || mod;

const 结果 = await packager({
  dir: uiDir,
  out: dist,
  name: '中语编辑器',
  electronVersion: electronVer,
  icon: path.join(root, 'assets', 'zy.ico'),
  platform: 'win32',
  arch: 'x64',
  overwrite: true,
  prune: true,
  asar: true,
  download: {
    mirrorOptions: {
      mirror: 'https://npmmirror.com/mirrors/electron/',
    },
  },
});


/* 2) 组装便携目录：放入编译器、启动器、示例，开箱即用 */
for (const p of 结果) {
  const 编译器 = path.join(root, 'dist', '中语.exe');
  if (fs.existsSync(编译器)) {
    fs.copyFileSync(编译器, path.join(p, '中语.exe'));
    console.log('  + 中语.exe');
  }
  const 启动器 = path.join(root, 'dist', '中语启动器.exe');
  if (fs.existsSync(启动器)) {
    fs.copyFileSync(启动器, path.join(p, '中语启动器.exe'));
    console.log('  + 中语启动器.exe');
  }
  const 示例源 = path.join(root, 'dist', 'examples');
  if (fs.existsSync(示例源)) {
    const 目标 = path.join(p, 'examples');
    fs.mkdirSync(目标, { recursive: true });
    for (const f of fs.readdirSync(示例源)) {
      fs.copyFileSync(path.join(示例源, f), path.join(目标, f));
    }
    console.log('  + examples/ (' + fs.readdirSync(目标).length + ' 个)');
  }
}


/* 4) 组装启动器：核心程序改名，启动器顶上原文件名
 *
 * 原因：Chromium 沙箱在受限环境无法初始化，会在主进程脚本之前崩溃，
 * 必须在进程创建时带 --no-sandbox。JS 侧无法干预，故用一个 C 启动器代劳。 */
for (const p of 结果) {
  const 公开名 = path.join(p, '中语编辑器.exe');
  const 核心名 = path.join(p, 'zy-editor-core.exe');
  const 启动器源 = path.join(root, 'tmp', 'zy-editor-launcher.exe');
  if (fs.existsSync(公开名) && fs.existsSync(启动器源)) {
    try {
      fs.rmSync(核心名, { force: true });
      fs.renameSync(公开名, 核心名);
      fs.copyFileSync(启动器源, 公开名);
      console.log('  + 启动器 → 中语编辑器.exe（核心：zy-editor-core.exe）');
    } catch (e) {
      console.log('  启动器组装失败：' + String(e && e.message || e));
    }
  }
}
/* 4.5) 设置图标（rcedit）；必须在签名之前 */
const 图标脚本 = path.join(root, 'tools', 'set-icons.mjs');
if (fs.existsSync(path.join(root, 'assets', 'zy.ico')) && fs.existsSync(图标脚本)) {
  console.log('');
  spawnSync(process.execPath, [图标脚本], { cwd: root, stdio: 'inherit' });
}

/* 5) 自动签名（若证书存在） */
const 证书 = path.join(root, 'tools', 'certs', 'zy-codesign.pfx');
if (fs.existsSync(证书)) {
  console.log('');
  console.log('=== 代码签名 ===');
  spawnSync(process.execPath, [path.join(root, 'tools', 'sign-exes.mjs')], { cwd: root, stdio: 'inherit' });
} else {
  console.log('（未找到签名证书，跳过签名。可运行 tools/make-cert.ps1 生成）');
}
for (const p of 结果) {
  console.log('✔ 打包完成：' + p);
  const exe = path.join(p, '中语编辑器.exe');
  if (fs.existsSync(exe)) {
    console.log('  exe 大小：' + (fs.statSync(exe).size / 1048576).toFixed(1) + ' MB');
  }
}
