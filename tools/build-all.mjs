/**
 * 一键构建全部产物。
 *
 * 用法：
 *   node tools/build-all.mjs            构建全部
 *   node tools/build-all.mjs --no-pack  跳过安装程序（较慢）
 *
 * 产物：
 *   dist/中语.exe                编译器 / 解释器（SEA，89 MB）
 *   dist/中语启动器.exe          动态编译启动器
 *   dist/编辑器.exe              Win32 编辑器
 *   dist/中语编辑器-win32-x64/   Electron 编辑器（便携目录）
 *   dist/中语安装程序-0.3.0.exe  安装程序
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const 跳过安装 = process.argv.includes('--no-pack');

const 步骤 = [
  { 名: '中语编译器（SEA）', 脚本: 'build-sea.mjs' },
  { 名: '动态编译启动器', 脚本: 'build-launcher.mjs' },
  { 名: 'Win32 编辑器', 脚本: 'build-editor.mjs' },
  { 名: 'Electron 编辑器启动器', 脚本: 'build-editor-launcher.mjs' },
  { 名: 'Electron 编辑器（打包）', 脚本: 'build-editor-electron.mjs' },
];

const 失败 = [];

console.log('════ 中语 构建 ════\n');

for (const s of 步骤) {
  console.log('── ' + s.名 + ' ──');
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join(root, 'tools', s.脚本)], {
    cwd: root,
    stdio: 'inherit',
    timeout: 1800000,
  });
  const 秒 = ((Date.now() - t0) / 1000).toFixed(1);
  if (r.status !== 0) {
    console.log('  ✖ 失败（' + 秒 + ' 秒）');
    失败.push(s.名);
  } else {
    console.log('  ✔ 完成（' + 秒 + ' 秒）');
  }
  console.log('');
}

/* 安装程序（最后构建，包含前面所有产物） */
if (!跳过安装) {
  console.log('── 安装程序 ──');
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join(root, 'tools', 'build-installer.mjs')], {
    cwd: root,
    stdio: 'inherit',
    timeout: 1800000,
  });
  const 秒 = ((Date.now() - t0) / 1000).toFixed(1);
  if (r.status !== 0) {
    console.log('  ✖ 失败（' + 秒 + ' 秒）');
    失败.push('安装程序');
  } else {
    console.log('  ✔ 完成（' + 秒 + ' 秒）');
  }
  console.log('');
}

/* 同步原生编译运行时头文件（编译器编译时按同目录查找 zy_rt.h/zy_sys.h） */
const 原生目录 = path.join(root, 'src', 'build', 'native');
const dist = path.join(root, 'dist');
for (const 名 of ['zy_rt.h', 'zy_sys.h']) {
  const 源 = path.join(原生目录, 名);
  const 目标 = path.join(dist, 名);
  if (fs.existsSync(源)) fs.copyFileSync(源, 目标);
}
const 编辑器目录 = path.join(dist, '中语编辑器-win32-x64');
if (fs.existsSync(编辑器目录)) {
  for (const 名 of ['zy_rt.h', 'zy_sys.h']) {
    const 源 = path.join(原生目录, 名);
    const 目标 = path.join(编辑器目录, 名);
    if (fs.existsSync(源)) fs.copyFileSync(源, 目标);
  }
}

console.log('════ 产物清单 ════');
const 列 = (dir, 前缀) => {
  for (const e of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, e);
    const st = fs.statSync(p);
    if (st.isDirectory()) {
      if (e === 'examples' || e === 'locales') {
        console.log(前缀 + e + '/ (' + fs.readdirSync(p).length + ' 项)');
        continue;
      }
      console.log(前缀 + e + '/');
      if (e.indexOf('编辑器') >= 0) 列(p, 前缀 + '  ');
    } else if (/\.(exe|txt|h)$/.test(e)) {
      console.log(前缀 + e + '  ' + (st.size / 1048576).toFixed(1) + ' MB');
    }
  }
};
列(dist, '  ');

if (失败.length) {
  console.log('\n✖ 失败步骤：' + 失败.join('、'));
  process.exit(1);
}
console.log('\n✔ 全部构建成功');
