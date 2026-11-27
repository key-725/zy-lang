import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokenize } from '../../src/lexer/lexer.ts';
import { parseProgram } from '../../src/parser/parser.ts';
import { dumpAST } from '../../src/ast/dump.ts';
import type { 程序, 语句, 表达式 } from '../../src/ast/ast.ts';
import { 中语错误 } from '../../src/errors.ts';

function 解析(src: string): 程序 {
  const toks = tokenize(src);
  return parseProgram(toks, '测试.zy');
}
function 首语句(src: string): 语句 {
  const p = 解析(src);
  assert.ok(p.statements.length >= 1, '应至少有 1 条语句: ' + dumpAST(p));
  return p.statements[0];
}
function 首表达式(src: string): 表达式 {
  const s = 首语句(src);
  assert.equal(s.kind, '表达式语句');
  return (s as { expr: 表达式 }).expr;
}

test('变量定义：无初值 / 有初值', () => {
  let s = 首语句('变量 x\n') as { kind: string; name: string; init: unknown };
  assert.equal(s.kind, '变量定义');
  assert.equal(s.name, 'x');
  assert.equal(s.init, null);
  s = 首语句('变量 名字 = 42\n') as { kind: string; name: string; init: unknown };
  assert.equal(s.name, '名字');
  assert.equal((s.init as { kind: string; value: number }).value, 42);
});

test('赋值语句与 赋值 关键字', () => {
  const a = 首语句('x = 1\n') as { kind: string; name: string; value: unknown };
  assert.equal(a.kind, '赋值');
  assert.equal(a.name, 'x');
  const b = 首语句('赋值 y = 2\n') as { kind: string; name: string; value: unknown };
  assert.equal(b.kind, '赋值');
  assert.equal(b.name, 'y');
});

test('表达式：运算符优先级（乘优先于加，加优先于比较）', () => {
  const e = 首表达式('1 + 2 * 3 等于 7\n') as { kind: string; op: string; left: unknown; right: unknown };
  assert.equal(e.kind, '二元');
  assert.equal(e.op, '等于');
  const l = e.left as { kind: string; op: string; left: unknown; right: unknown };
  assert.equal(l.kind, '二元');
  assert.equal(l.op, '加');
  const r = l.right as { kind: string; op: string };
  assert.equal(r.kind, '二元');
  assert.equal(r.op, '乘');
});

test('表达式：逻辑 或/且 与比较组合', () => {
  const e = 首表达式('a 或 b 且 c\n') as { kind: string; op: string; left: unknown; right: unknown };
  assert.equal(e.op, '或');
  const r = e.right as { kind: string; op: string };
  assert.equal(r.kind, '二元');
  assert.equal(r.op, '且');
});

test('一元负号与 非', () => {
  const a = 首表达式('-5\n') as { kind: string; op: string; operand: unknown };
  assert.equal(a.kind, '一元');
  assert.equal(a.op, '取负');
  const b = 首表达式('非 真\n') as { kind: string; op: string; operand: unknown };
  assert.equal(b.kind, '一元');
  assert.equal(b.op, '非');
});

test('如果/否则如果/否则 三分支', () => {
  const p = 解析('如果 真：\n    打印(1)\n否则如果 假：\n    打印(2)\n否则：\n    打印(3)\n');
  const s = p.statements[0] as { kind: string; branches: unknown[]; elseBody: unknown };
  assert.equal(s.kind, '如果');
  assert.equal(s.branches.length, 2);
  assert.ok(Array.isArray(s.elseBody) && s.elseBody.length === 1);
});

test('同行块：如果 真：打印(1)', () => {
  const p = 解析('如果 真：打印(1)\n打印(2)\n');
  const s = p.statements[0] as { kind: string; branches: { body: unknown[] }[] };
  assert.equal(s.kind, '如果');
  assert.equal(s.branches[0].body.length, 1);
  assert.equal(p.statements.length, 2);
  assert.equal((p.statements[1] as { kind: string }).kind, '表达式语句');
});

test('当循环', () => {
  const s = 首语句('当 x 小于 10：\n    x = x + 1\n') as { kind: string; cond: unknown; body: unknown };
  assert.equal(s.kind, '当');
  assert.ok(s.cond);
  assert.equal((s.body as unknown[]).length, 1);
});

test('计数循环 与 遍历', () => {
  const s1 = 首语句('循环 3 次：\n    打印(1)\n') as { kind: string; times: unknown; body: unknown };
  assert.equal(s1.kind, '计数循环');
  const s2 = 首语句('遍历 名字 于 列表：\n    打印(名字)\n') as { kind: string; item: string; iterable: unknown };
  assert.equal(s2.kind, '遍历');
  assert.equal(s2.item, '名字');
  assert.equal((s2.iterable as { kind: string }).kind, '标识符');
});

test('函数定义：默认参数与可变参数', () => {
  const s = 首语句('函数 打招呼(名字, 问候 = "你好", *其他)：\n    打印(问候, 名字)\n') as {
    kind: string; name: string; params: { name: string; hasDefault: boolean; variadic: boolean }[];
  };
  assert.equal(s.kind, '函数定义');
  assert.equal(s.name, '打招呼');
  assert.equal(s.params.length, 3);
  assert.equal(s.params[0].hasDefault, false);
  assert.equal(s.params[1].hasDefault, true);
  assert.equal(s.params[2].variadic, true);
});

test('调用/索引/属性 后缀链', () => {
  const e = 首表达式('对象.方法(1, 2)[0]\n') as { kind: string };
  assert.equal(e.kind, '索引');
  const call = (e as { obj: unknown }).obj as { kind: string; callee: unknown; args: unknown[] };
  assert.equal(call.kind, '调用');
  assert.equal(call.args.length, 2);
  const prop = call.callee as { kind: string; name: string };
  assert.equal(prop.kind, '属性');
  assert.equal(prop.name, '方法');
});

test('列表与字典字面量', () => {
  const le = 首表达式('[1, 2, 3]\n') as { kind: string; elements: unknown[] };
  assert.equal(le.kind, '列表');
  assert.equal(le.elements.length, 3);
  const de = 首表达式('{"名字": "中语", "版本": 1}\n') as { kind: string; entries: unknown[] };
  assert.equal(de.kind, '字典');
  assert.equal(de.entries.length, 2);
});

  const e = 首表达式('"你好，${名字}！"\n') as { kind: string; parts: (string | unknown)[] };

test('字符串插值解析为 插值 表达式', () => {
  assert.equal(e.kind, '插值');
  assert.equal(typeof e.parts[0] === 'string' ? e.parts[0] : '', '你好，');
  assert.equal((e.parts[1] as { kind: string }).kind, '标识符');
  assert.equal(typeof e.parts[2] === 'string' ? e.parts[2] : '', '！');
});

test('尝试/捕获/最后', () => {
  const p = 解析('尝试：\n    抛出 错误("出错了")\n捕获 e：\n    打印(e)\n最后：\n    打印("结束")\n');
  const s = p.statements[0] as { kind: string; body: unknown[]; handlers: unknown[]; finallyBody: unknown };
  assert.equal(s.kind, '尝试');
  assert.equal(s.handlers.length, 1);
  assert.ok(Array.isArray(s.finallyBody) && s.finallyBody.length === 1);
});

test('导入语句 与 类定义', () => {
  const s = 首语句('导入 "工具" 为 工具\n') as { kind: string; path: string; alias: string | null };
  assert.equal(s.kind, '导入语句');
  assert.equal(s.path, '工具');
  assert.equal(s.alias, '工具');
  const c = 首语句('类 人：\n    变量 名字\n') as { kind: string; name: string; body: unknown };
  assert.equal(c.kind, '类定义');
  assert.equal(c.name, '人');
});

test('全角标点：括号/逗号全角也能解析', () => {
  const p2 = 解析('打印（"a"，"b"）\n');
  const s = p2.statements[0] as { kind: string; expr: unknown };
  assert.equal(s.expr.kind, '调用');
});

test('语法错误：缺少冒号 → 中文语法错误', () => {
  assert.throws(() => 解析('如果 真\n    打印(1)\n'), (e: unknown) => {
    assert.ok(e instanceof 中语错误);
    assert.equal(e.kind, '语法错误');
    assert.match(e.message, /期望/);
    assert.match(e.format(), /修复建议/);
    return true;
  });
});

test('语法错误：期望表达式', () => {
  assert.throws(() => 解析('变量 x =\n'), (e: unknown) => {
    assert.ok(e instanceof 中语错误);
    assert.equal(e.kind, '语法错误');
    assert.match(e.message, /期望表达式/);
    return true;
  });
});

test('语法错误：表达式后多余内容', () => {
  assert.throws(() => 解析('打印(1) 2\n'), (e: unknown) => {
    assert.ok(e instanceof 中语错误);
    assert.match(e.message, /多余/);
    return true;
  });
});

test('语法错误：函数参数缺少右括号', () => {
  assert.throws(() => 解析('函数 f(a：\n    返回 a\n'), (e: unknown) => {
    assert.ok(e instanceof 中语错误);
    assert.equal(e.kind, '语法错误');
    return true;
  });
});

test('函数参数缺少右括号解析失败但给出中文错误', () => {
  assert.throws(() => 解析('函数 f(a, b, 3\n'), (e: unknown) => {
    assert.ok(e instanceof 中语错误);
    assert.equal(e.kind, '语法错误');
    return true;
  });
});

test('AST dump：可读树状文本', () => {
  const p = 解析('函数 斐波那契(n)：\n    如果 n 小于 2：\n        返回 n\n    返回 斐波那契(n-1) + 斐波那契(n-2)\n');
  const text = dumpAST(p);
  assert.match(text, /函数定义 斐波那契/);
  assert.match(text, /如果/);
  assert.match(text, /返回/);
  assert.match(text, /调用/);
});
