import { test } from 'node:test';
import assert from 'node:assert/strict';
import { 运行源码 } from '../../src/interp/interp.ts';
import { KEYWORDS, COMPOUND_ASSIGN, INCDEC, LANG_VERSION } from '../../src/langdef/tokens.ts';
import { BUILTINS } from '../../src/langdef/builtins.ts';

/** 收集输出后运行源码 */
function 跑(源码: string): string {
  const 缓冲: string[] = [];
  运行源码(源码, { 输出: (s) => 缓冲.push(s) });
  return 缓冲.join('\n');
}

// ==================== 语言定义 ====================

test('语言版本已升级到 0.2', () => {
  assert.equal(LANG_VERSION, '0.5.0');
});

test('关键字扩展到 37 个，含新增语法词', () => {
  assert.equal(KEYWORDS.length, 37);
  for (const kw of ['对于', '至', '步长', '重复', '直到', '选择', '情况', '默认', '除非', '断言']) {
    assert.ok((KEYWORDS as readonly string[]).includes(kw), '应含关键字 ' + kw);
  }
});

test('内建函数扩展到 125 个（含 0.5 标准库）', () => {
  assert.equal(BUILTINS.length, 125);
  const 名 = new Set(BUILTINS.map((b) => b.name));
  for (const n of ['分割', '连接', '排序', '键', '平方根', '断言', '克隆']) {
    assert.ok(名.has(n), '应含内建 ' + n);
  }
  /* 0.5 标准库：JSON / 格式化 / 正则 / 时间 / 集合 / 字符串补充 */
  for (const n of ['转JSON', '解析JSON', '格式化', '补零', '千分位', '正则匹配', '正则查找',
                   '正则替换', '当前时间戳', '格式化时间', '时间差', '去重', '交集', '差集',
                   '并集', '映射', '筛选', '归约', '分组', '分割限次', '修剪', '重复拼接']) {
    assert.ok(名.has(n), '应含标准库内建 ' + n);
  }
});

test('复合赋值与自增自减定义完整', () => {
  assert.equal(Object.keys(COMPOUND_ASSIGN).length, 10); // 5 符号 + 5 中文
  assert.equal(Object.keys(INCDEC).length, 4);            // 2 符号 + 2 中文
  assert.equal(COMPOUND_ASSIGN['+='], '加');
  assert.equal(COMPOUND_ASSIGN['加等'], '加');
  assert.equal(INCDEC['++'], 1);
  assert.equal(INCDEC['自减'], -1);
});

// ==================== 语法执行 ====================

test('复合赋值：+= -= *= /= %=', () => {
  const out = 跑('变量 a = 10\na += 5\na 减等 3\na *= 2\na /= 4\na %= 5\n打印(a)');
  assert.equal(out, '1');
});

test('自增自减：++ / -- / 自增 / 自减', () => {
  const out = 跑('变量 a = 1\na++\na++\na--\na 自增\n打印(a)');
  assert.equal(out, '3');
});

test('三元表达式', () => {
  assert.equal(跑('打印(1 小于 2 ? "是" : "否")'), '是');
  assert.equal(跑('打印(3 大于 5 ? "大" : "小")'), '小');
  assert.equal(跑('变量 x = 5\n打印(x 属于 [5] ? x * 2 : 0)'), '10');
});

test('对于循环：默认步长 1（闭区间）', () => {
  assert.equal(跑('对于 i = 1 至 4：\n    打印(i)'), '1\n2\n3\n4');
});

test('对于循环：自定义步长', () => {
  assert.equal(跑('对于 i = 10 至 1 步长 -3：\n    打印(i)'), '10\n7\n4\n1');
});

test('重复循环 until', () => {
  const out = 跑('变量 n = 0\n重复：\n    n++\n直到 n 大于等于 3\n打印(n)');
  assert.equal(out, '3');
});

test('选择语句：命中情况与默认分支', () => {
  const 源 = (v: number) => '选择 ' + v + '：\n    情况 1：\n        打印("一")\n    情况 2：\n        打印("二")\n    默认：\n        打印("其他")\n';
  assert.equal(跑(源(1)), '一');
  assert.equal(跑(源(2)), '二');
  assert.equal(跑(源(9)), '其他');
});

test('断言：通过时无输出，失败时抛错', () => {
  assert.equal(跑('断言 1 小于 2, "ok"\n打印("done")'), 'done');
  assert.throws(() => 跑('断言 1 大于 2, "应当失败"'), /应当失败/);
});

test('除非语句', () => {
  assert.equal(跑('除非 假：\n    打印("执行")'), '执行');
  assert.equal(跑('除非 真：\n    打印("执行")'), '');
});

test('属于运算符：列表 / 文本 / 字典', () => {
  assert.equal(跑('打印(2 属于 [1, 2, 3])'), '真');
  assert.equal(跑('打印(5 属于 [1, 2, 3])'), '假');
  assert.equal(跑('打印("b" 属于 "abc")'), '真');
  assert.equal(跑('变量 d = {"x": 1}\n打印("x" 属于 d)'), '真');
});

// ==================== 新内建 ====================

test('文本内建', () => {
  assert.equal(跑('打印(分割("a,b,c", ","))'), '[a, b, c]');
  assert.equal(跑('打印(分割("abc", ""))'), '[a, b, c]');
  assert.equal(跑('打印(连接(["x","y"], "-"))'), 'x-y');
  assert.equal(跑('打印(替换("hello", "l", "L"))'), 'heLLo');
  assert.equal(跑('打印(包含("abc", "b"))'), '真');
  assert.equal(跑('打印(开头是("abc", "ab"))'), '真');
  assert.equal(跑('打印(结尾是("abc", "bc"))'), '真');
  assert.equal(跑('打印(转大写("abc"))'), 'ABC');
  assert.equal(跑('打印(转小写("ABC"))'), 'abc');
  assert.equal(跑('打印(去空白("  中  "))'), '中');
  assert.equal(跑('打印(子文本("abcdef", 1, 3))'), 'bc');
  assert.equal(跑('打印(查找("abcabc", "bc"))'), '1');
  assert.equal(跑('打印(重复文本("ab", 3))'), 'ababab');
  assert.equal(跑('打印(填充("7", 3, "0"))'), '007');
  assert.equal(跑('打印(码点("中"))'), '20013');
  assert.equal(跑('打印(字符(20013))'), '中');
});

test('列表内建', () => {
  assert.equal(跑('变量 L = [1]\n追加(L, 2, 3)\n打印(L)'), '[1, 2, 3]');
  assert.equal(跑('变量 L = [1, 3]\n插入(L, 1, 2)\n打印(L)'), '[1, 2, 3]');
  assert.equal(跑('变量 L = [1, 2, 3]\n打印(移除(L, 1))\n打印(L)'), '2\n[1, 3]');
  assert.equal(跑('打印(排序([3, 1, 2]))'), '[1, 2, 3]');
  assert.equal(跑('打印(排序([3, 1, 2], 真))'), '[3, 2, 1]');
  assert.equal(跑('打印(反转([1, 2, 3]))'), '[3, 2, 1]');
  assert.equal(跑('打印(切片([1, 2, 3, 4], 1, 3))'), '[2, 3]');
  assert.equal(跑('打印(索引([1, 2, 3], 2))'), '1');
  assert.equal(跑('打印(含有([1, 2, 3], 5))'), '假');
});

test('字典内建', () => {
  assert.equal(跑('变量 d = {"a": 1, "b": 2}\n打印(键(d))'), '[a, b]');
  assert.equal(跑('变量 d = {"a": 1, "b": 2}\n打印(值(d))'), '[1, 2]');
  assert.equal(跑('变量 d = {"a": 1}\n打印(有键(d, "a"))'), '真');
  assert.equal(跑('变量 d = {"a": 1}\n打印(删除键(d, "a"))\n打印(d)'), '真\n[]');
});

test('数学内建', () => {
  assert.equal(跑('打印(平方根(16))'), '4');
  assert.equal(跑('打印(次方(2, 10))'), '1024');
  assert.equal(跑('打印(取整(3.7))'), '4');
  assert.equal(跑('打印(向下取整(3.7))'), '3');
  assert.equal(跑('打印(向上取整(3.2))'), '4');
  assert.equal(跑('打印(取模(-7, 3))'), '2');
  assert.equal(跑('打印(圆周率() 大于 3)'), '真');
  const r = 跑('打印(随机整数(1, 1))');
  assert.equal(r, '1');
});

test('克隆为深拷贝', () => {
  assert.equal(跑('变量 a = [1, [2]]\n变量 b = 克隆(a)\nb[0] = 9\n打印(a)\n打印(b)'), '[1, [2]]\n[9, [2]]');
});

test('新语法与旧语法混用不冲突', () => {
  const 源 = [
    '函数 累加(n)：',
    '    变量 s = 0',
    '    对于 i = 1 至 n：',
    '        s += i',
    '    返回 s',
    '打印(累加(4))',
    '选择 累加(3)：',
    '    情况 6：',
    '        打印("等于 6")',
    '    默认：',
    '        打印("其他")',
  ].join('\n');
  assert.equal(跑(源), '10\n等于 6');
});
