import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokenize } from '../../src/lexer/lexer.ts';
import { 中语错误 } from '../../src/errors.ts';

function 种类(src: string): string[] {
  return tokenize(src).filter(t => !['换行', '缩进', '反缩进', '文件结束'].includes(t.kind)).map(t => t.kind);
}

test('全角标点归一化：括号/逗号/冒号 全角转为半角', () => {
  const toks = tokenize('打印（"你好，世界"）\n');
  const sig = toks.filter(t => t.kind === '标点').map(t => t.value);
  assert.deepEqual(sig, ['(', ')']);
  // 字符串内容保留全角逗号
  const str = toks.find(t => t.kind === '文本');
  assert.equal(str?.value, '你好，世界');
});

test('中文标识符与关键字', () => {
  const toks = tokenize('变量 名字 = 42\n');
  assert.deepEqual(toks.map(t => t.kind), ['关键字', '标识符', '赋值等号', '整数', '换行', '文件结束']);
  assert.equal(toks[0].value, '变量');
  assert.equal(toks[1].value, '名字');
  assert.equal(toks[3].value, 42);
});

test('运算符：中文别名与符号等价，且归一为规范名', () => {
  const a = tokenize('a 加 b 减 1\n');
  const b = tokenize('a + b - 1\n');
  const opA = a.filter(t => t.kind === '运算符').map(t => t.value);
  const opB = b.filter(t => t.kind === '运算符').map(t => t.value);
  assert.deepEqual(opA, ['加', '减']);
  assert.deepEqual(opB, ['加', '减']);
});

test('中文运算符整词识别：加/等于 是运算符，加总 是标识符', () => {
  const toks = tokenize('加 加总 等于\n');
  assert.deepEqual(toks.map(t => t.kind), ['运算符', '标识符', '运算符', '换行', '文件结束']);
});

test('长中文运算符优先：小于等于 是整体', () => {
  const toks = tokenize('a 小于等于 b\n');
  const ops = toks.filter(t => t.kind === '运算符').map(t => t.value);
  assert.deepEqual(ops, ['小于等于']);
});

test('关键字全集可识别：如 否则如果/尝试/捕获', () => {
  const toks = tokenize('否则如果 尝试 捕获 最后 抛出 跳出 继续 遍历 于 次\n');
  const ks = toks.filter(t => t.kind === '关键字').map(t => t.value);
  assert.deepEqual(ks, ['否则如果', '尝试', '捕获', '最后', '抛出', '跳出', '继续', '遍历', '于', '次']);
});

test('缩进：产生 缩进/反缩进 token', () => {
  const toks = tokenize('如果 真：\n    打印(1)\n打印(2)\n');
  const sig = toks.filter(t => ['缩进', '反缩进', '换行'].includes(t.kind)).map(t => t.kind);
  assert.deepEqual(sig, ['换行', '缩进', '换行', '反缩进', '换行']);
});

test('缩进错误：中途改变缩进宽度报中文词法错误', () => {
  assert.throws(() => tokenize('如果 真：\n    打印(1)\n  打印(2)\n'), (e: unknown) => {
    assert.ok(e instanceof 中语错误);
    assert.equal(e.kind, '词法错误');
    assert.match(e.message, /缩进/);
    assert.match(e.format(), /修复建议/);
    return true;
  });
});

test('插值字符串：拆分为文本片段与内嵌表达式', () => {
  const toks = tokenize('打印("你好，${名字}！")\n');
  const it = toks.find(t => t.kind === '插值文本');
  assert.ok(it);
  const parts = it.parts!;
  assert.equal(parts.length, 3);
  assert.equal(typeof parts[0] === 'string' ? parts[0] : '', '你好，');
  assert.ok(Array.isArray(parts[1]));
  assert.equal((parts[1] as unknown as { kind: string; value: unknown }[])[0].kind, '标识符');
  assert.equal(typeof parts[2] === 'string' ? parts[2] : '', '！');
});

test('字符串内容不归一化：全角标点原样保留', () => {
  const toks = tokenize('变量 s = "你好，世界！"\n');
  const str = toks.find(t => t.kind === '文本');
  assert.equal(str?.value, '你好，世界！');
});

test('注释：// 跳过，字符串内的 // 不当作注释', () => {
  const toks = tokenize('// 普通注释\n变量 s = "a//b"\n');
  const strs = toks.filter(t => t.kind === '文本');
  assert.equal(strs.length, 1);
  assert.equal(strs[0].value, 'a//b');
});

test('非法输入报全中文词法错误：数字后紧跟标识符', () => {
  assert.throws(() => tokenize('变量 x = 12abc\n'), (e: unknown) => {
    assert.ok(e instanceof 中语错误);
    assert.equal(e.kind, '词法错误');
    assert.match(e.message, /12abc/);
    assert.match(e.format(), /\^/);
    return true;
  });
});

test('未闭合字符串报错', () => {
  assert.throws(() => tokenize('变量 s = "abc\n'), (e: unknown) => {
    assert.ok(e instanceof 中语错误);
    assert.match(e.message, /未闭合/);
    return true;
  });
});

test('无法识别的字符报错', () => {
  assert.throws(() => tokenize('变量 x = @\n'), (e: unknown) => {
    assert.ok(e instanceof 中语错误);
    assert.match(e.message, /无法识别/);
    return true;
  });
});

test('关键字不得作为标识符：加 是运算符', () => {
  const toks = tokenize('加\n');
  assert.equal(toks[0].kind, '运算符');
});

test('分号分隔多条语句：分号后继续同行的下一条语句，仅行尾有一个换行', () => {
  const toks = tokenize('变量 a = 1；变量 b = 2\n');
  const semis = toks.filter(t => t.kind === '标点' && t.value === ';');
  assert.equal(semis.length, 1);
  const idxSemi = toks.findIndex(t => t.kind === '标点' && t.value === ';');
  // 分号 token 后跟的是下一条语句的关键字
  assert.equal(toks[idxSemi + 1].kind, '关键字');
  assert.equal(toks[idxSemi + 1].value, '变量');
  // 整个输入只有行尾一个换行 token
  const nls = toks.filter(t => t.kind === '换行');
  assert.equal(nls.length, 1);
});
