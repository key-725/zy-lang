import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { 写包, 读包, 剥包, PKG_MAGIC, PKG_END, PKG_INDEX_SIZE } from '../../src/build/pkg.ts';
import { 默认输出, 找宿主exe } from '../../src/build/compiler.ts';

const 这里 = path.dirname(fileURLToPath(import.meta.url));
const 仓库 = path.resolve(这里, '..', '..');
const 临时 = path.join(仓库, 'tmp');

function 临时文件(名: string): string {
  fs.mkdirSync(临时, { recursive: true });
  return path.join(临时, 名);
}

test('包格式：写入后能原样读回（静态）', () => {
  const 宿主 = 临时文件('pkg-test-host.bin');
  fs.writeFileSync(宿主, Buffer.from('HOSTDATA_0123456789', 'latin1'));
  const 源码 = '打印("包测试")\n';
  写包(宿主, 源码, 'static');
  const 信息 = 读包(宿主);
  assert.equal(信息.ok, true, '包应可读');
  assert.equal(信息.源码, 源码, '源码应完全一致');
  assert.equal(信息.模式, 'static');
  fs.rmSync(宿主, { force: true });
});

test('包格式：动态模式标记正确', () => {
  const 宿主 = 临时文件('pkg-test-dyn.bin');
  fs.writeFileSync(宿主, 'X', 'latin1');
  写包(宿主, '打印(1)', 'dynamic');
  const 信息 = 读包(宿主);
  assert.equal(信息.ok, true);
  assert.equal(信息.模式, 'dynamic');
  fs.rmSync(宿主, { force: true });
});

test('包格式：无包的文件返回 ok:false', () => {
  const 普通 = 临时文件('pkg-test-plain.bin');
  fs.writeFileSync(普通, 'just some data, not a package', 'latin1');
  const 信息 = 读包(普通);
  assert.equal(信息.ok, false);
  fs.rmSync(普通, { force: true });
});

test('包格式：剥包后恢复原样', () => {
  const 宿主 = 临时文件('pkg-test-strip.bin');
  const 原始 = Buffer.from('ORIGINAL_HOST_DATA', 'latin1');
  fs.writeFileSync(宿主, 原始);
  写包(宿主, '打印(2)', 'static');
  assert.ok(fs.statSync(宿主).size > 原始.length, '追加后应变大');
  剥包(宿主);
  assert.equal(fs.statSync(宿主).size, 原始.length, '剥包后应恢复原大小');
  assert.equal(fs.readFileSync(宿主).toString('latin1'), 原始.toString('latin1'));
  fs.rmSync(宿主, { force: true });
});

test('包格式：索引常量与魔数正确', () => {
  assert.equal(PKG_INDEX_SIZE, 24, '索引应为 24 字节（8+4+4+8）');
  assert.equal(PKG_MAGIC.length, 8);
  assert.equal(PKG_END.length, 8);
});

test('默认输出路径：源文件同名 .exe', () => {
  assert.equal(默认输出('a/b/示例.zy'), path.join('a/b', '示例.exe'));
});

test('找宿主exe：在 dist 下能找到 中语.exe', (t) => {
  const dist = path.join(仓库, 'dist', '中语.exe');
  if (!fs.existsSync(dist)) { t.skip('未构建 中语.exe'); return; }
  const 找到 = 找宿主exe(dist);
  assert.ok(找到, '应能找到宿主');
  assert.ok(fs.existsSync(找到!), '找到的路径应存在');
});

test('语法错误的源文件不产出 exe', (t) => {
  const exe = path.join(仓库, 'dist', '中语.exe');
  if (!fs.existsSync(exe)) { t.skip('未构建 中语.exe'); return; }
  const 坏源 = 临时文件('bad-syntax.zy');
  fs.writeFileSync(坏源, '如果 真 打印(1)\n', 'utf8');
  const 输出 = 临时文件('bad-syntax.exe');
  try { fs.rmSync(输出, { force: true }); } catch {}
  const r = spawnSync(exe, ['compile', 坏源, '-o', 输出], { cwd: 仓库, encoding: 'utf8' });
  assert.notEqual(r.status, 0, '语法错误应编译失败');
  assert.equal(fs.existsSync(输出), false, '不应产出 exe');
  fs.rmSync(坏源, { force: true });
});

test('静态编译产物能独立运行（自包含）', (t) => {
  const exe = path.join(仓库, 'dist', '中语.exe');
  if (!fs.existsSync(exe)) { t.skip('未构建 中语.exe'); return; }
  const 源 = 临时文件('static-test.zy');
  fs.writeFileSync(源, '打印("静态产物运行成功")', 'utf8');
  const 输出 = 临时文件('static-test.exe');
  try { fs.rmSync(输出, { force: true }); } catch {}
  const c = spawnSync(exe, ['compile', 源, '-o', 输出], { cwd: 仓库, encoding: 'utf8', timeout: 180000 });
  assert.equal(c.status, 0, '编译应成功：' + (c.stderr || ''));
  assert.ok(fs.existsSync(输出), '应产出 exe');
  // 拷到隔离目录，证明不依赖 中语.exe
  const 隔离 = path.join(仓库, 'tmp', 'static-iso');
  fs.mkdirSync(隔离, { recursive: true });
  const 隔离exe = path.join(隔离, 'prog.exe');
  fs.copyFileSync(输出, 隔离exe);
  const 环境 = { ...process.env };
  delete 环境.ZY_EXE;
  const r = spawnSync(隔离exe, [], { cwd: 隔离, encoding: 'utf8', timeout: 60000, env: 环境 });
  assert.equal(r.status, 0, '静态产物应能运行：' + (r.stderr || ''));
  assert.ok((r.stdout || '').includes('静态产物运行成功'), '输出应正确：' + r.stdout);
  fs.rmSync(输出, { force: true });
  fs.rmSync(隔离exe, { force: true });
  fs.rmSync(源, { force: true });
});

test('动态编译产物体积小且能借助 中语.exe 运行', (t) => {
  const exe = path.join(仓库, 'dist', '中语.exe');
  const 启动器 = path.join(仓库, 'dist', '中语启动器.exe');
  if (!fs.existsSync(exe) || !fs.existsSync(启动器)) { t.skip('未构建编译器或启动器'); return; }
  const 源 = 临时文件('dyn-test.zy');
  fs.writeFileSync(源, '打印("动态产物运行成功")', 'utf8');
  const 输出 = path.join(仓库, 'dist', 'dyn-test.exe');
  /* 动态产物须与 中语.exe 同目录（启动器按自身位置查找） */
  try { fs.rmSync(输出, { force: true }); } catch {}
  const c = spawnSync(exe, ['compile', 源, '--dynamic', '-o', 输出], { cwd: 仓库, encoding: 'utf8' });
  assert.equal(c.status, 0, '编译应成功：' + (c.stderr || ''));
  const 大小 = fs.statSync(输出).size;
  assert.ok(大小 < 1024 * 1024, '动态产物应小于 1 MB，实际 ' + 大小);
  const 环境 = { ...process.env };
  delete 环境.ZY_EXE;
  const r = spawnSync(输出, [], { cwd: path.join(仓库, 'dist'), encoding: 'utf8', timeout: 60000, env: 环境 });
  assert.equal(r.status, 0, '动态产物应能运行：' + (r.stderr || ''));
  assert.ok((r.stdout || '').includes('动态产物运行成功'), '输出应正确：' + r.stdout);
  fs.rmSync(输出, { force: true });
  fs.rmSync(源, { force: true });
});

test('编译默认自动重签（产物签名有效且能运行）', (t) => {
  const exe = path.join(仓库, 'dist', '中语.exe');
  const pfx = path.join(仓库, 'tools', 'certs', 'zy-codesign.pfx');
  if (!fs.existsSync(exe)) { t.skip('未构建 中语.exe'); return; }
  if (!fs.existsSync(pfx)) { t.skip('无签名证书'); return; }

  const 源 = 临时文件('autosign.zy');
  fs.writeFileSync(源, '打印("自动签名测试")', 'utf8');
  const 输出 = 临时文件('autosign-out.exe');
  try { fs.rmSync(输出, { force: true }); } catch {}

  const c = spawnSync(exe, ['compile', 源, '-o', 输出], { cwd: 仓库, encoding: 'utf8', timeout: 300000 });
  assert.equal(c.status, 0, '编译应成功');
  assert.ok((c.stdout || '').includes('已重新签名'), '输出应显示已重签：' + c.stdout);

  /* 验证签名有效 */
  const 命令 = '(Get-AuthenticodeSignature "' + 输出.split('/').join('\\') + '").Status';
  const ps = spawnSync('powershell.exe', ['-NoProfile', '-Command', 命令], { encoding: 'utf8', timeout: 60000 });
  assert.equal((ps.stdout || '').trim(), 'Valid', '签名应为 Valid');

  /* 签名后仍能读包运行 */
  const 环境 = { ...process.env };
  delete 环境.ZY_EXE;
  const r = spawnSync(输出, [], { cwd: 临时, encoding: 'utf8', timeout: 60000, env: 环境 });
  assert.equal(r.status, 0, '应能运行：' + (r.stderr || ''));
  assert.ok((r.stdout || '').includes('自动签名测试'), '输出应正确：' + r.stdout);

  fs.rmSync(输出, { force: true });
  fs.rmSync(源, { force: true });
});

test('编译后包仍可读（签名不遮挡索引）', (t) => {
  const exe = path.join(仓库, 'dist', '中语.exe');
  const pfx = path.join(仓库, 'tools', 'certs', 'zy-codesign.pfx');
  if (!fs.existsSync(exe) || !fs.existsSync(pfx)) { t.skip('前置缺失'); return; }

  const 源 = 临时文件('sigpkg.zy');
  fs.writeFileSync(源, '打印(42)', 'utf8');
  const 输出 = 临时文件('sigpkg.exe');
  try { fs.rmSync(输出, { force: true }); } catch {}
  spawnSync(exe, ['compile', 源, '-o', 输出], { cwd: 仓库, encoding: 'utf8', timeout: 300000 });

  const 信息 = 读包(输出);
  assert.equal(信息.ok, true, '签名后包应仍可读');
  assert.ok(信息.源码.includes('打印(42)'), '源码应完整：' + 信息.源码);

  fs.rmSync(输出, { force: true });
  fs.rmSync(源, { force: true });
});
