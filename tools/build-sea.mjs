/**
 * 构建 中语.exe（Node SEA 单文件可执行）—— 一键脚本。
 * 步骤：esbuild bundle TS→CJS 单文件 → 生成 SEA blob → 剥离证书签名 → postject 注入。
 * 前置：tmp/esbuild、tmp/postject 已安装（见 README 或手动 npm.cmd install --prefix ...）。
 * 用法：node tools/build-sea.mjs
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = path.join(root, 'tmp');
const dist = path.join(root, 'dist');

const 存在 = (p) => fs.existsSync(p);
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

// 若无 tmp/node-src.exe，自动从系统 node 拷贝（SEA 注入的基础二进制）
const nodeSrc = path.join(tmp, 'node-src.exe');
if (!存在(nodeSrc)) {
  console.log("拷贝系统 node → tmp/node-src.exe：" + process.execPath);
  fs.copyFileSync(process.execPath, nodeSrc);
}

fs.mkdirSync(dist, { recursive: true });

// 1) esbuild bundle TS → CJS 单文件（SEA 的主脚本按 CJS 解析）。
// 性能说明：CJS 下类字段初始化会走 defineProperty 慢路径，因此解释器热路径
// 尽量避开类字段，改用构造函数内赋值（见 interp.ts 的类定义）。
const esbuild = await import(pathToFileURL(path.join(tmp, 'esbuild', 'node_modules', 'esbuild', 'lib', 'main.js')).href).then((m) => m.default || m);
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
console.log("✔ bundle → tmp/中语-bundle.cjs");

// 2) 生成 SEA blob
const seaConfig = { main: path.relative(root, path.join(tmp, '中语-bundle.cjs')), output: 'tmp/sea-prep.blob', disableExperimentalSEAWarning: true, useCodeCache: true, execArgvExtension: 'none' };
fs.writeFileSync(path.join(root, 'sea-config.json'), JSON.stringify(seaConfig, null, 2) + '\n', 'utf8');
跑(process.execPath, ['--experimental-sea-config', path.join(root, 'sea-config.json')], { cwd: root });
console.log("✔ SEA blob → tmp/sea-prep.blob");

// 3) 剥离 Authenticode 签名（postject 要求二进制无签名）
const nodeNoSig = path.join(tmp, 'node-nosig.exe');
跑(process.execPath, [path.join(root, 'tools', 'remove-authenticode.mjs'), nodeSrc, nodeNoSig]);
console.log("✔ 剥离签名 → tmp/node-nosig.exe");

// 3.5) 给底座加图标与版本信息（必须在注入前：注入后改节表会破坏 SEA 偏移）
const 底座脚本 = path.join(root, 'tools', 'prepare-sea-base.mjs');
const 底座图标 = path.join(tmp, 'node-iconed.exe');
let 待注入 = nodeNoSig;
if (fs.existsSync(底座脚本)) {
  const r = spawnSync(process.execPath, [底座脚本, nodeNoSig, 底座图标], { encoding: 'utf8', timeout: 180000, cwd: root });
  if (r.status === 0 && fs.existsSync(底座图标)) {
    待注入 = 底座图标;
    console.log('✔ 底座图标就绪');
  } else {
    console.log('⚠ 底座图标失败，继续：' + ((r.stderr || '') + (r.stdout || '')).slice(0, 200));
  }
}

// 4) postject 注入（Node 24 用 NODE_SEA_FUSE sentinel）
const 注入副本 = path.join(dist, '中语.exe');
fs.copyFileSync(待注入, 注入副本);
跑(process.execPath, [
  path.join(tmp, 'postject', 'node_modules', 'postject', 'dist', 'cli.js'),
  注入副本, 'NODE_SEA_BLOB', path.join(tmp, 'sea-prep.blob'),
  '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
]);
console.log('✔ dist/中语.exe 构建完成（' + fs.statSync(注入副本).size + ' 字节）');

/* 签名（须在图标设置之后：签名会改写文件） */
const 签名脚本 = path.join(root, 'tools', 'sign-one.mjs');
if (fs.existsSync(path.join(root, 'tools', 'certs', 'zy-codesign.pfx')) && fs.existsSync(签名脚本)) {
  console.log('');
  console.log('=== 代码签名 ===');
  spawnSync(process.execPath, [签名脚本, 注入副本], { cwd: root, stdio: 'inherit', timeout: 600000 });
}

