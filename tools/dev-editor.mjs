/**
 * 启动 Electron 编辑器开发版。
 * 用法：node tools/dev-editor.mjs
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const electron = path.join(root, 'tmp', 'electron', 'node_modules', 'electron', 'dist', 'electron.exe');

if (!fs.existsSync(electron)) {
  console.error('未找到 Electron。请先安装：');
  console.error('  npm.cmd install --prefix tmp/electron electron');
  console.error('  然后运行：node tmp/electron/node_modules/electron/install.js');
  process.exit(2);
}

const udd = path.join(root, 'tmp', 'electron-userdata');
fs.mkdirSync(udd, { recursive: true });
const args = [path.join(root, 'editor', 'ui'), '--no-sandbox', '--user-data-dir=' + udd];
for (const a of process.argv.slice(2)) args.push(a);
const r = spawnSync(electron, args, { cwd: root, stdio: 'inherit' });
process.exit(r.status ?? 0);
