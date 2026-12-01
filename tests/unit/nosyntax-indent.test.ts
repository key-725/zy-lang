import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokenize } from '../../src/lexer/lexer.ts';
import { parseProgram } from '../../src/parser/parser.ts';
import { 运行源码 } from '../../src/interp/interp.ts';

/** 收集输出 */
function 跑(src) {
  const 行 = [];
  const 值 = 运行源码(src, { 输出: (s) => 行.push(s) });
  return { 行, 值 };
}

test('无缩进：用「结束」闭合，缩进完全不参与语义', () => {
  const src = [
    '变量 总 = 0',
    '如果 1 小于 2：',
    '总 += 1',
    '结束',
    '打印(总)',
  ].join('\n');
  assert.deepEqual(跑(src).行, ['1']);
});

test('无缩进：嵌套块与循环', () => {
  const src = [
    '变量 总 = 0',
    '对于 i = 1 至 5：',
    '如果 i 等于 3：',
    '继续',
    '结束',
    '总 += i',
    '结束',
    '打印(总)',
  ].join('\n');
  assert.deepEqual(跑(src).行, ['12']);
});

test('无缩进：函数、当、选择、尝试', () => {
  const src = [
    '函数 加一(n)：',
    '返回 n + 1',
    '结束',
    '变量 x = 加一(1)',
    '当 x 小于 4：',
    'x += 1',
    '结束',
    '选择 x：',
    '情况 4：',
    '打印("四")',
    '结束',
    '默认：',
    '打印("其他")',
    '结束',
    '结束',
    '尝试：',
    '抛出 "错误"',
    '结束',
    '捕获 e：',
    '打印(e)',
    '结束',
  ].join('\n');
  assert.deepEqual(跑(src).行, ['四', '错误']);
});

test('兼容：旧的纯缩进写法仍然可用', () => {
  const src = [
    '函数 平方(n)：',
    '    返回 n * n',
    '打印(平方(3))',
  ].join('\n');
  assert.deepEqual(跑(src).行, ['9']);
});

test('无缩进：多余的「结束」给出中文错误', () => {
  assert.throws(() => parseProgram(tokenize('结束\n', 't.zy'), 't.zy'), /多余的「结束」/);
});
