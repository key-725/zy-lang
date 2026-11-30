import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tokenize } from '../../src/lexer/lexer.ts';
import { parseProgram } from '../../src/parser/parser.ts';
import { 编译原生, 找Vcvars } from '../../src/build/native/native.ts';

const 这里 = path.dirname(fileURLToPath(import.meta.url));
const 仓库 = path.resolve(这里, '..', '..');
const 工作 = path.join(仓库, 'tmp', 'native-system-api-test');
fs.mkdirSync(工作, { recursive: true });

test('原生系统 API：环境、目录、路径、进程与系统信息', (t) => {
  if (!找Vcvars()) { t.skip('未安装 MSVC'); return; }
  const 源码 = [
    '变量 名 = "ZY_NATIVE_SYS_TEST"',
    '打印(设置环境变量(名, "值-42"))',
    '打印(环境变量(名))',
    '打印(删除环境变量(名))',
    '打印(目录存在(当前目录()))',
    '打印(路径连接("a", "b", "c"))',
    '打印(绝对路径("."))',
    '打印(类型(系统信息()))',
    '打印(类型(内存信息()))',
    '打印(类型(磁盘空间(".")))',
    '打印(类型(系统时间()))',
    '打印(进程存在(当前进程号()))',
    '变量 结果 = 运行进程("ping.exe", ["-n", "1", "127.0.0.1"], 当前目录(), 5000)',
    '打印(结果["退出码"])',
    '打印(结果["已超时"])',
  ].join('\n');
  const 源文件 = path.join(工作, '系统.zy');
  const 产物 = path.join(工作, '系统.exe');
  fs.writeFileSync(源文件, 源码, 'utf8');
  const r = 编译原生(parseProgram(tokenize(源码, 源文件), 源文件), 产物, { 工作目录: 工作 });
  assert.ok(r.ok, '原生编译应成功：' + (r.错误 || ''));
  const run = spawnSync(产物, [], { encoding: 'utf8', timeout: 60000, cwd: 工作 });
  assert.equal(run.status, 0, run.stderr);
  const lines = run.stdout.trim().split(/\r?\n/);
  assert.equal(lines[0], '真', '设置环境变量');
  assert.equal(lines[1], '值-42', '环境变量');
  assert.equal(lines[2], '真', '删除环境变量');
  assert.equal(lines[3], '真', '当前目录存在');
  assert.equal(lines[4], path.join('a', 'b', 'c'), '路径连接');
  assert.equal(lines[6], '字典', '系统信息');
  assert.equal(lines[7], '字典', '内存信息');
  assert.equal(lines[8], '字典', '磁盘空间');
  assert.equal(lines[9], '字典', '系统时间');
  assert.equal(lines[10], '真', '进程存在');
  assert.equal(lines[11], '1', '运行进程退出码');
  assert.equal(lines[12], '假', '运行进程未超时');
});
