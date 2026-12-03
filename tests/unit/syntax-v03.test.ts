import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokenize } from '../../src/lexer/lexer.ts';
import { parseProgram } from '../../src/parser/parser.ts';
import { dumpAST } from '../../src/ast/dump.ts';
import { 运行源码 } from '../../src/interp/interp.ts';
import { SYNTAX_VERSION } from '../../src/langdef/tokens.ts';

function 表达式(源码: string): any {
  return parseProgram(tokenize('变量 结果 = ' + 源码)).statements[0].init;
}

function 跑(源码: string): string {
  const 输出: string[] = [];
  运行源码(源码, { 输出: (s) => 输出.push(s) });
  return 输出.join('\n');
}

test('v0.3 语法版本', () => {
  assert.equal(SYNTAX_VERSION, '0.5.0');
});

test('符号与中文运算符归一化，兼容复合赋值', () => {
  const toks = tokenize('2 ** 3 乘方 2; a 不属于 b; a += 1; a 加等 1');
  assert.deepEqual(toks.filter(t => t.kind === '运算符').map(t => t.value), ['乘方', '乘方', '不属于']);
  assert.deepEqual(toks.filter(t => t.kind === '复合赋值').map(t => t.value), ['加', '加']);
  const 位 = tokenize('a & b | c ^ d; a << 2 >> 1; ~a; 位非 a');
  assert.deepEqual(位.filter(t => t.kind === '运算符').map(t => t.value), ['位且', '位或', '位异或', '左移', '右移', '位非', '位非']);
});

test('乘方右结合，高于乘除与取负', () => {
  const 链 = 表达式('2 ** 3 ** 2');
  assert.equal(链.kind, '调用');
  assert.equal(链.args[0].kind, '整数');
  assert.equal(链.args[1].kind, '调用');
  assert.equal(链.args[1].args[1].kind, '整数');
  const 负数 = 表达式('-2 ** 2');
  assert.equal(负数.kind, '一元');
  assert.equal(负数.op, '取负');
  assert.equal(负数.operand.kind, '调用');
  const 乘法 = 表达式('2 * 3 ** 2');
  assert.equal(乘法.kind, '二元');
  assert.equal(乘法.op, '乘');
  assert.equal(乘法.right.kind, '调用');
});

test('乘方与不属于脱糖可直接执行', () => {
  assert.equal(跑('打印(2 ** 3 ** 2)\n打印(2 乘方 3)\n打印(-2 ** 2)\n打印(4 不属于 [1, 2, 3])\n打印(2 不属于 [1, 2, 3])'), '512\n8\n-4\n真\n假');
});

test('位运算 AST 与优先级：乘方 > 乘除 > 加减 > 移位 > 比较 > 位且 > 位异或 > 位或 > 逻辑', () => {
  const e = 表达式('1 + 2 << 2 & 7 ^ 1 | 8 || 假');
  assert.equal(e.op, '或');
  assert.equal(e.left.op, '位或');
  assert.equal(e.left.left.op, '位异或');
  assert.equal(e.left.left.left.op, '位且');
  assert.equal(e.left.left.left.left.op, '左移');
  assert.equal(e.left.left.left.left.left.op, '加');
  assert.equal(表达式('~1').op, '位非');
  assert.equal(表达式('位非 1').op, '位非');
  assert.equal(表达式('2 < 3 & 真').op, '位且');
});

test('新语法可用于字符串插值、循环控制和中文 else-if 链', () => {
  const 源 = '变量 结果 = []\n对于 i = 1 至 5：\n    如果 i 等于 3：\n        继续\n    否则如果 i 等于 5：\n        跳出\n    否则：\n        追加(结果, i)\n打印("2^4=${2 ** 4}，跳过=${连接(结果, ",")}，缺5=${5 不属于 结果}")';
  assert.equal(跑(源), '2^4=16，跳过=1,2,4，缺5=真');
});

test('AST dump 保留位运算名称', () => {
  const text = dumpAST(parseProgram(tokenize('变量 x = ~1 & 3')));
  assert.match(text, /位非/);
  assert.match(text, /二元 位且/);
});

test('旧语法仍保持原优先级和解析', () => {
  assert.equal(跑('变量 x = 1\nx += 2\n打印(x * 2 + 1 等于 7 ? "旧语法正常" : "错误")'), '旧语法正常');
});
