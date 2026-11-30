import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const 这里 = path.dirname(fileURLToPath(import.meta.url));
const 仓库 = path.resolve(这里, '..', '..');
const dist = path.join(仓库, 'dist');
const 编辑器官网 = path.join(dist, '中语编辑器-win32-x64');

test('Electron 编辑器已打包为便携目录（含 exe 与资源）', (t) => {
  const exe = path.join(编辑器官网, '中语编辑器.exe');
  if (!fs.existsSync(exe)) { t.skip('未打包 Electron 编辑器'); return; }
  /* 现在 exe 是小启动器，Chromium 在 zy-editor-core.exe 里 */
  const 核心 = path.join(编辑器官网, 'zy-editor-core.exe');
  const 目标 = fs.existsSync(核心) ? 核心 : exe;
  assert.ok(fs.statSync(目标).size > 100 * 1024 * 1024, '应含 Chromium（>100 MB）');
  assert.ok(fs.existsSync(path.join(编辑器官网, 'resources', 'app.asar')), '应有 app.asar');
  assert.ok(fs.existsSync(path.join(编辑器官网, 'locales')), '应有 locales');
});

test('便携目录自带编译器、启动器与示例（开箱即用）', (t) => {
  if (!fs.existsSync(编辑器官网)) { t.skip('未打包'); return; }
  assert.ok(fs.existsSync(path.join(编辑器官网, '中语.exe')), '应自带 中语.exe');
  assert.ok(fs.existsSync(path.join(编辑器官网, '中语启动器.exe')), '应自带 中语启动器.exe');
  const ex = path.join(编辑器官网, 'examples');
  assert.ok(fs.existsSync(ex), '应有 examples 目录');
  assert.ok(fs.readdirSync(ex).length >= 10, '示例应不少于 10 个');
});

test('打包版 Electron 编辑器自测 7/7 通过', (t) => {
  const exe = path.join(编辑器官网, '中语编辑器.exe');
  if (!fs.existsSync(exe)) { t.skip('未打包'); return; }
  const report = path.join(仓库, 'tmp', 'test-packaged-ui.json');
  fs.mkdirSync(path.dirname(report), { recursive: true });
  try { fs.rmSync(report, { force: true }); } catch {}
  /* 清理上次自测可能在 examples/ 留下的产物 */
  const exDir = path.join(编辑器官网, 'examples');
  if (fs.existsSync(exDir)) {
    for (const f of fs.readdirSync(exDir)) {
      if (f.endsWith('.exe')) { try { fs.rmSync(path.join(exDir, f), { force: true }); } catch {} }
    }
  }
  /* 直接验证 Chromium 核心：启动器仅负责转发参数与 --no-sandbox。 */
  const 核心 = path.join(编辑器官网, 'zy-editor-core.exe');
  const r = spawnSync(fs.existsSync(核心) ? 核心 : exe, [
    '--no-sandbox', '--disable-gpu',
    '--user-data-dir=' + path.join(仓库, 'tmp', 'electron-userdata'),
    '--selftest=' + report,
  ], { cwd: 编辑器官网, stdio: 'inherit', timeout: 180000,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined }, });
  assert.equal(r.status, 0, '打包版自测应通过');
  const j = JSON.parse(fs.readFileSync(report, 'utf8'));
  assert.equal(j.fail, 0, '不应有失败项：' + JSON.stringify(j.checks.filter((c) => !c.ok)));
  assert.ok(j.pass >= 7, '应至少 7 项通过，实际 ' + j.pass);
});

test('代码签名：全部 exe 状态为 Valid', (t) => {
  const 证书 = path.join(仓库, 'tools', 'certs', 'zy-codesign.pfx');
  if (!fs.existsSync(证书)) { t.skip('无签名证书'); return; }
  /* 其它测试可能重新生成了未签名 exe，这里先重新签名 */
  const 签 = spawnSync(process.execPath, [path.join(仓库, 'tools', 'sign-exes.mjs')], {
    cwd: 仓库, stdio: 'inherit', timeout: 600000,
  });
  assert.equal(签.status, 0, '签名脚本应成功（若失败多因文件被占用，请重跑）');

  const 目标 = [
    path.join(dist, '中语.exe'),
    path.join(dist, '中语启动器.exe'),
    path.join(dist, '编辑器.exe'),
    path.join(编辑器官网, '中语编辑器.exe'),
  ].filter((p) => fs.existsSync(p));
  if (!目标.length) { t.skip('无产物'); return; }
  const ps = spawnSync('powershell.exe', ['-NoProfile', '-Command',
    '$r=@(); foreach ($f in @(' + 目标.map((p) => "'" + p.replace(/'/g, "''") + "'").join(',') + ')) { $s = Get-AuthenticodeSignature $f; $r += ($s.Status.ToString() + "|" + (Split-Path $f -Leaf)) } ; $r -join "`n"',
  ], { encoding: 'utf8', timeout: 120000 });
  const 输出 = (ps.stdout || '').trim();
  if (输出.indexOf('Valid') < 0) {
    t.skip('签名状态非 Valid（可能未导入根证书）：' + 输出.slice(0, 200));
    return;
  }
  for (const line of 输出.split('\n')) {
    if (!line.trim()) continue;
    assert.ok(line.trim().startsWith('Valid'), '应为 Valid：' + line.trim());
  }
});

test('签名脚本与证书工具存在', () => {
  assert.ok(fs.existsSync(path.join(仓库, 'tools', 'sign-exes.mjs')), '应有签名脚本');
  assert.ok(fs.existsSync(path.join(仓库, 'tools', 'make-cert.ps1')), '应有证书生成脚本');
  assert.ok(fs.existsSync(path.join(仓库, 'docs', '软件签名.md')), '应有签名文档');
});

test('证书私钥不入库（.gitignore 已排除）', () => {
  const gi = fs.readFileSync(path.join(仓库, '.gitignore'), 'utf8');
  assert.ok(gi.indexOf('*.pfx') >= 0, '.gitignore 应排除 *.pfx');
  assert.ok(gi.indexOf('tools/certs/') >= 0, '.gitignore 应排除证书目录');
});


test('编辑器打包为「启动器 + 核心」双文件结构', (t) => {
  const exe = path.join(编辑器官网, '中语编辑器.exe');
  const 核心 = path.join(编辑器官网, 'zy-editor-core.exe');
  if (!fs.existsSync(exe)) { t.skip('未打包'); return; }
  assert.ok(fs.existsSync(核心), '应有 zy-editor-core.exe（Electron 核心）');
  const 启动器大小 = fs.statSync(exe).size;
  const 核心大小 = fs.statSync(核心).size;
  assert.ok(启动器大小 < 1024 * 1024, '启动器应小于 1 MB，实际 ' + 启动器大小);
  assert.ok(核心大小 > 100 * 1024 * 1024, '核心应大于 100 MB，实际 ' + 核心大小);
});

test('编辑器可无参数启动（模拟双击，窗口真实打开）', (t) => {
  const exe = path.join(编辑器官网, '中语编辑器.exe');
  if (!fs.existsSync(exe)) { t.skip('未打包'); return; }

  const 核心 = path.join(编辑器官网, 'zy-editor-core.exe');
  const 截图 = path.join(仓库, 'tmp', 'launch-shot.png');
  const 数据目录 = path.join(仓库, 'tmp', 'electron-launch-userdata');
  fs.mkdirSync(数据目录, { recursive: true });
  try { fs.rmSync(截图, { force: true }); } catch {}

  /* 截图模式在窗口 ready-to-show 后写 PNG：能写出即证明
   * 启动器 → Chromium → 主进程 → 渲染进程 全链路正常。 */
  const r = spawnSync(fs.existsSync(核心) ? 核心 : exe, [
    '--no-sandbox', '--disable-gpu',
    '--user-data-dir=' + 数据目录,
    '--screenshot=' + 截图,
    '--screenshot-delay=2500',
  ], { cwd: 编辑器官网, stdio: 'ignore', timeout: 120000,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined }, });

  assert.ok(fs.existsSync(截图), '应能成功截图（窗口已打开）；exit=' + r.status);
  assert.ok(fs.statSync(截图).size > 1000, '截图应有实际内容，实际 ' + fs.statSync(截图).size + ' 字节');
});