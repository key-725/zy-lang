import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tokenize } from '../../src/lexer/lexer.ts';
import { parseProgram } from '../../src/parser/parser.ts';
import { 生成C程序 } from '../../src/build/native/gen.ts';
import { 编译原生, 找Vcvars } from '../../src/build/native/native.ts';

const 这里 = path.dirname(fileURLToPath(import.meta.url));
const 仓库 = path.resolve(这里, '..', '..');
const 临时 = path.join(仓库, 'tmp');
fs.mkdirSync(临时, { recursive: true });

test('C 代码生成：基础程序结构正确', () => {
  const 程序 = parseProgram(tokenize('变量 x = 1\n打印(x + 2)\n', 't.zy'), 't.zy');
  const c = 生成C程序(程序);
  assert.ok(c.includes('#include "zy_rt.h"'), '应包含运行时头');
  assert.ok(c.includes('int main(void)'), '应有 main 入口');
  assert.ok(c.includes('zy_init()'), '应初始化运行时');
  assert.ok(c.includes('zy_add'), '应生成加法调用');
  assert.ok(c.includes('zy_print'), '应生成打印调用');
});

test('C 代码生成：函数定义与调用', () => {
  const 程序 = parseProgram(tokenize('函数 加一(n)：\n    返回 n + 1\n\n打印(加一(5))\n', 't.zy'), 't.zy');
  const c = 生成C程序(程序);
  assert.ok(c.includes('static ZyVal 加一(ZyVal *argv, int argc)'), '应生成函数定义');
  assert.ok(c.includes('加一((ZyVal[])'), '应生成函数调用');
});

test('C 代码生成：控制流', () => {
  const src = [
    '变量 x = 0',
    '如果 x 小于 1：',
    '    打印(1)',
    '否则：',
    '    打印(2)',
    '当 x 小于 3：',
    '    赋值 x = x + 1',
    '遍历 i 于 [1, 2]：',
    '    打印(i)',
    '循环 2 次：',
    '    打印(0)',
  ].join('\n');
  const c = 生成C程序(parseProgram(tokenize(src, 't.zy'), 't.zy'));
  assert.ok(c.includes('if (zy_truthy'), '生成 if');
  assert.ok(c.includes('} else {'), '生成 else');
  assert.ok(c.includes('while (zy_truthy'), '生成 while');
  assert.ok(c.includes('.as.list->items['), '遍历列表');
  assert.ok(c.includes('zy_need_num'), '计数循环取次数');
});

test('C 代码生成：尝试/捕获生成 setjmp', () => {
  const src = '尝试：\n    抛出 "错误"\n捕获 对象：\n    打印(对象)\n';
  const c = 生成C程序(parseProgram(tokenize(src, 't.zy'), 't.zy'));
  assert.ok(c.includes('setjmp(zy_try_buf)'), '应使用 setjmp');
  assert.ok(c.includes('zy_thrown'), '应绑定异常值');
});

test('运行时：字典保持插入顺序', () => {
  const 运行时 = fs.readFileSync(path.join(仓库, 'src', 'build', 'native', 'zy_rt.h'), 'utf8');
  assert.ok(运行时.includes('order'), '字典应有插入顺序数组');
  assert.ok(运行时.includes('d->order[d->count]'), '应按顺序记录');
});

test('原生编译：产物小巧且零依赖', (t) => {
  if (!找Vcvars()) { t.skip('本机无 MSVC'); return; }
  const 程序 = parseProgram(tokenize('打印("原生测试")', 't.zy'), 't.zy');
  const 输出 = path.join(临时, 'native-unit.exe');
  try { fs.rmSync(输出, { force: true }); } catch {}
  const r = 编译原生(程序, 输出, { 工作目录: 临时 });
  assert.equal(r.ok, true, '编译应成功：' + (r.错误 || ''));
  assert.ok(r.字节数 < 1024 * 1024, '产物应小于 1 MB，实际 ' + r.字节数);

  const 隔离 = path.join(临时, 'native-iso');
  fs.mkdirSync(隔离, { recursive: true });
  const 隔离exe = path.join(隔离, 'only.exe');
  fs.copyFileSync(输出, 隔离exe);
  const run = spawnSync(隔离exe, [], { cwd: 隔离, encoding: 'utf8', timeout: 30000 });
  assert.equal(run.status, 0, '应能运行：' + (run.stderr || ''));
  assert.ok((run.stdout || '').includes('原生测试'), '输出应正确：' + run.stdout);
  fs.rmSync(输出, { force: true });
  fs.rmSync(隔离exe, { force: true });
});

test('原生编译：全部示例输出与解释器一致', (t) => {
  if (!找Vcvars()) { t.skip('本机无 MSVC'); return; }
  const exe = path.join(仓库, 'dist', '中语.exe');
  if (!fs.existsSync(exe)) { t.skip('未构建 中语.exe'); return; }
  const 示例目录 = path.join(仓库, 'dist', 'examples');
  if (!fs.existsSync(示例目录)) { t.skip('无示例目录'); return; }

  const 隔离 = path.join(临时, 'native-all');
  fs.mkdirSync(隔离, { recursive: true });
  fs.mkdirSync(path.join(隔离, 'tmp'), { recursive: true });

  const 文件 = fs.readdirSync(示例目录).filter((f) => f.endsWith('.zy')).sort();
  const 失败: string[] = [];

  for (let i = 0; i < 文件.length; i++) {
    const 源 = path.join(示例目录, 文件[i]);
    const 输出 = path.join(隔离, 'p' + i + '.exe');
    try { fs.rmSync(输出, { force: true }); } catch {}
    const c = spawnSync(exe, ['compile', 源, '--native', '-o', 输出], { cwd: 隔离, encoding: 'utf8', timeout: 300000 });
    if (!c.stdout || !c.stdout.includes('编译成功')) { 失败.push(文件[i] + ': 编译失败：' + ((c.stdout || '') + (c.stderr || '')).trim().slice(-500)); continue; }
    const run = spawnSync(输出, [], { cwd: 隔离, encoding: 'utf8', timeout: 30000 });
    const 参考 = spawnSync(exe, ['run', 源], { cwd: 隔离, encoding: 'utf8', timeout: 30000 });
    if ((run.stdout || '').trim() !== (参考.stdout || '').trim()) 失败.push(文件[i] + ': 输出不一致：原生=' + JSON.stringify((run.stdout || '').trim().slice(-300)) + '；解释器=' + JSON.stringify((参考.stdout || '').trim().slice(-300)));
  }

  assert.deepEqual(失败, [], '所有示例应与解释器一致：' + 失败.join('; '));
});

test('原生编译：在 对于/重复 循环中使用 继续 不会死循环', (t) => {
  if (!找Vcvars()) { t.skip('未安装 MSVC'); return; }
  const 源码 = [
    '变量 命中 = 0',
    '对于 n = 1 至 10：',
    '    如果 n 不属于 [1, 2, 3]：',
    '        继续',
    '    命中 += 1',
    '打印(命中)',
    '变量 i = 0',
    '重复：',
    '    i += 1',
    '    如果 i 小于 3：',
    '        继续',
    '    打印(i)',
    '直到 i 大于等于 5',
  ].join('\n');
  const 工作 = path.join(临时, 'native-continue');
  fs.mkdirSync(工作, { recursive: true });
  const 源文件 = path.join(工作, '循环.zy');
  const 产物 = path.join(工作, '循环.exe');
  fs.writeFileSync(源文件, 源码, 'utf8');
  const r = 编译原生(parseProgram(tokenize(源码, 源文件), 源文件), 产物, { 工作目录: 工作 });
  assert.ok(r.ok, '原生编译应成功：' + (r.错误 || ''));
  const run = spawnSync(产物, [], { encoding: 'utf8', timeout: 30000, cwd: 工作 });
  assert.equal(run.status, 0, '运行应正常结束（不能死循环）：' + (run.stderr || ''));
  const 行 = run.stdout.trim().split(/\r?\n/);
  assert.equal(行[0], '3', '对于 + 继续 应只统计命中的 3 次');
  assert.deepEqual(行.slice(1), ['3', '4', '5'], '重复 + 继续 应输出 3/4/5');
});

test('原生编译：遍历文本按 UTF-8 码点拆分', (t) => {
  if (!找Vcvars()) { t.skip('未安装 MSVC'); return; }
  const 源码 = [
    '变量 结果 = ""',
    '遍历 ch 于 "中文ab"：',
    '    结果 += ch + "|"',
    '打印(结果)',
  ].join('\n');
  const 工作 = path.join(临时, 'native-utf8-loop');
  fs.mkdirSync(工作, { recursive: true });
  const 源文件 = path.join(工作, '文本遍历.zy');
  const 产物 = path.join(工作, '文本遍历.exe');
  fs.writeFileSync(源文件, 源码, 'utf8');
  const r = 编译原生(parseProgram(tokenize(源码, 源文件), 源文件), 产物, { 工作目录: 工作 });
  assert.ok(r.ok, '原生编译应成功：' + (r.错误 || ''));
  const run = spawnSync(产物, [], { encoding: 'utf8', timeout: 30000, cwd: 工作 });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout.trim(), '中|文|a|b|', '应按码点拆分而非按字节，实际：' + run.stdout.trim());
});
