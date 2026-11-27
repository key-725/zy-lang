/**
 * 构建中语.exe（Node SEA 单文件可执行）。
 * 步骤：esbuild bundle TS→CJS 单文件 → 生成 SEA blob → 剥离签名 → postject 注入。
 * 前置：tmp/esbuild 与 tmp/postject 已安装（npm install --prefix tmp/...）。
 * 用法：node tools/build-sea.mjs
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = path.join(root, 'tmp');
const dist = path.join(root, 'dist');

const 存在 = p => fs.existsSync(p);
function 跑(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', ...opts });
  if (r.status !== 0) throw new Error('命令失败: ' + cmd + ' ' + args.join(' ') + (r.error ? '（' + r.error.message + '）' : ''));
  return r;
}

if (!存在(path.join(tmp, 'esbuild', 'node_modules', 'esbuild', 'lib', 'main.js'))) {
  console.error('缺少 esbuild：请先 npm.cmd install --prefix tmp\esbuild esbuild');
  process.exit(2);
}
if (!存在(path.join(tmp, 'postject', 'node_modules', 'postject', 'dist', 'cli.js'))) {
  console.error('缺少 postject：请先 npm.cmd install --prefix tmp\postject postject');
  process.exit(2);
}
if (!存在(path.join(tmp, 'node-src.exe'))) {
  console.error('缺少 tmp\node-src.exe（官方 node.exe 副本）：请先 Copy-Item (Get-Command node).Source tmp\node-src.exe');
  process.exit(2);
}

fs.mkdirSync(dist, { recursive: true });

// 1) bundle TS → CJS 单文件
const esbuild = await import(pathToFileURL(path.join(tmp, 'esbuild', 'node_modules', 'esbuild', 'lib', 'main.js')).href);
await esbuild.build({
  entryPoints: [path.join(root, 'src', 'cli', 'main.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  outfile: path.join(tmp, '中语-bundle.cjs'),
  external: ['node:*'],
  logLevel: 'warning',
});
console.log('✔ bundle → tmp/中语-bundle.cjs');

// 2) 生成 SEA blob
const seaConfig = { main: 'tmp/中语-bundle.cjs', output: 'tmp/sea-prep.blob', disableExperimentalSEAWarning: true };
fs.writeFileSync(path.join(root, 'sea-config.json'), JSON.stringify(seaConfig, null, 2) + '\n', 'utf8');
跑(process.execPath, ['--experimental-sea-config', path.join(root, 'sea-config.json')], { cwd: root });
console.log('✔ SEA blob → tmp/sea-prep.blob');

// 3) 剥离签名
const nodeNoSig = path.join(tmp, 'node-nosig.exe');
跑(process.execPath, [path.join(root, 'tools', 'remove-authenticode.mjs'), path.join(tmp, 'node-src.exe'), nodeNoSig]);
console.log('✔ 剥离签名 → tmp/node-nosig.exe');

// 4) postject 注入（Node 24 用 NODE_SEA_FUSE sentinel）
const 注入副本 = path.join(dist, '中语.exe');
fs.copyFileSync(nodeNoSig, 注入副本);
跑(process.execPath, [
  path.join(tmp, 'postject', 'node_modules', 'postject', 'dist', 'cli.js'),
  注入副本, 'NODE_SEA_BLOB', path.join(tmp, 'sea-prep.blob'),
  '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
]);
console.log('✔ dist/中语.exe 构建完成（' + fs.statSync(注入副本).size + ' 字节）');
