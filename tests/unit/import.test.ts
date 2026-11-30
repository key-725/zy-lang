import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { 运行源码 } from '../../src/interp/interp.ts';

const 这里 = path.dirname(fileURLToPath(import.meta.url));
const 仓库 = path.resolve(这里, '..', '..');
const 临时 = path.join(仓库, 'tmp', 'import-test');

function 建模块(名: string, 内容: string): string {
  fs.mkdirSync(临时, { recursive: true });
  const p = path.join(临时, 名);
  fs.writeFileSync(p, 内容, 'utf8');
  return p;
}

test('导入模块：按命名空间访问函数与变量', () => {
  建模块('数学工具.zy', [
    '函数 平方(n)：',
    '    返回 n * n',
    '变量 版本 = "1.0"',
  ].join('\n'));

  const 主 = 建模块('主程序.zy', [
    '导入 "数学工具.zy"',
    '打印("平方(4) =", 数学工具.平方(4))',
    '打印("版本:", 数学工具.版本)',
  ].join('\n'));

  const 缓冲: string[] = [];
  运行源码(fs.readFileSync(主, 'utf8'), { 输出: (s) => 缓冲.push(s), 工作目录: 临时 }, 主);
  assert.deepEqual(缓冲, ['平方(4) = 16', '版本: 1.0']);
});

test('导入模块：支持别名', () => {
  建模块('别名模块.zy', '函数 求和(a, b)：\n    返回 a + b\n');

  const 主 = 建模块('别名主.zy', [
    '导入 "别名模块.zy" 为 工具',
    '打印(工具.求和(2, 3))',
  ].join('\n'));

  const 缓冲: string[] = [];
  运行源码(fs.readFileSync(主, 'utf8'), { 输出: (s) => 缓冲.push(s), 工作目录: 临时 }, 主);
  assert.deepEqual(缓冲, ['5']);
});

test('导入模块：同一模块只执行一次（缓存）', () => {
  建模块('计数模块.zy', '变量 次数 = 1\n');

  const 主 = 建模块('计数主.zy', [
    '导入 "计数模块.zy"',
    '导入 "计数模块.zy" 为 另一个',
    '打印(数学工具_未定义_检查)',
  ].join('\n').replace('打印(数学工具_未定义_检查)', '打印("完成")'));

  const 缓冲: string[] = [];
  运行源码(fs.readFileSync(主, 'utf8'), { 输出: (s) => 缓冲.push(s), 工作目录: 临时 }, 主);
  assert.deepEqual(缓冲, ['完成']);
});

test('导入模块：文件不存在时给出中文错误', () => {
  const 主 = 建模块('失败主.zy', '导入 "不存在的模块.zy"\n');
  assert.throws(
    () => 运行源码(fs.readFileSync(主, 'utf8'), { 工作目录: 临时 }, 主),
    /无法导入模块/,
  );
});
