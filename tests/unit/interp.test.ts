import { test } from 'node:test';
import assert from 'node:assert/strict';
import { 运行源码 } from '../../src/interp/interp.ts';
import { 中语错误 } from '../../src/errors.ts';

function 运行(src: string): string[] {
  const out: string[] = [];
  运行源码(src, { 输出: (s) => out.push(s) }, '测试.zy');
  return out;
}
function 运行末值(src: string): string {
  const out = 运行(src);
  return out.length ? out[out.length - 1] : '';
}

test('变量定义与赋值', () => {
  const out = 运行('变量 x = 10\n变量 y = x + 5\nx = 20\n打印(x, y)\n');
  assert.deepEqual(out, ['20 15']);
});

test('四则运算', () => {
  const out = 运行('打印(7 + 3 * 2)\n打印((7 + 3) * 2)\n打印(10 - 3 - 2)\n打印(7 / 2)\n打印(7 % 3)\n');
  assert.deepEqual(out, ['13', '20', '5', '3.5', '1']);
});

test('比较与逻辑', () => {
  const out = 运行('打印(1 小于 2)\n打印(3 大于等于 3)\n打印(2 不等于 2)\n打印(真 且 假)\n打印(假 或 真)\n打印(非 假)\n');
  assert.deepEqual(out, ['真', '真', '假', '假', '真', '真']);
});

test('如果/否则/否则如果', () => {
  const out = 运行('变量 x = 5\n如果 x 大于 10：\n    打印("大")\n否则如果 x 大于 3：\n    打印("中")\n否则：\n    打印("小")\n');
  assert.deepEqual(out, ['中']);
});

test('当循环', () => {
  const out = 运行('变量 i = 0\n当 i 小于 3：\n    打印(i)\n    i = i + 1\n');
  assert.deepEqual(out, ['0', '1', '2']);
});

test('计数循环与隐式变量 次数', () => {
  const out = 运行('循环 3 次：\n    打印(次数)\n');
  assert.deepEqual(out, ['1', '2', '3']);
});

test('遍历列表', () => {
  const out = 运行('遍历 水果 于 ["苹果", "香蕉", "橙子"]：\n    打印(水果)\n');
  assert.deepEqual(out, ['苹果', '香蕉', '橙子']);
});

test('函数定义与调用（递归斐波那契）', () => {
  const out = 运行('函数 斐波那契(n)：\n    如果 n 小于 2：\n        返回 n\n    返回 斐波那契(n - 1) + 斐波那契(n - 2)\n打印(斐波那契(10))\n');
  assert.deepEqual(out, ['55']);
});

test('函数默认参数', () => {
  const out = 运行('函数 打招呼(名字, 标点 = "！")：\n    返回 名字 + 标点\n打印(打招呼("你好"))\n打印(打招呼("嗨", "?"))\n');
  assert.deepEqual(out, ['你好！', '嗨?']);
});


test('函数可变参数（遍历累加）', () => {
  const out = 运行('函数 累加(*数)：\n    变量 总 = 0\n    遍历 项 于 数：\n        总 = 总 + 项\n    返回 总\n打印(累加(1, 2, 3, 4))\n');
  assert.deepEqual(out, ['10']);
});

test('跳出与继续', () => {
  // 次数=2 继续（不打印），次数=4 跳出（终止循环）
  const out = 运行('循环 5 次：\n    如果 次数 等于 4：\n        跳出\n    如果 次数 等于 2：\n        继续\n    打印(次数)\n');
  assert.deepEqual(out, ['1', '3']);
});

test('列表操作：索引/追加/长度', () => {
  const out = 运行('变量 列表 = [10, 20, 30]\n打印(列表[1])\n列表[2] = 99\n打印(列表)\n打印(长度(列表))\n');
  assert.deepEqual(out, ['20', '[10, 20, 99]', '3']);
});

test('字典操作', () => {
  const out = 运行('变量 统计 = {}\n统计["a"] = 1\n统计["b"] = 2\n打印(统计["a"])\n打印(长度(统计))\n');
  assert.deepEqual(out, ['1', '2']);
});

test('字符串插值', () => {
  const out = 运行('变量 名字 = "中语"\n打印("你好，${名字}！")\n');
  assert.deepEqual(out, ['你好，中语！']);
});

test('内建函数：范围/数字/文本/类型', () => {
  const out = 运行('变量 数组 = 范围(0, 5)\n打印(数组)\n打印(数字("42"))\n打印(文本(123) + "是文本")\n打印(类型(数组))\n打印(类型(42))\n打印(类型("嗨"))\n');
  assert.deepEqual(out, ['[0, 1, 2, 3, 4]', '42', '123是文本', '列表', '整数', '文本']);
});

test('内建函数：最大值/最小值/绝对值', () => {
  const out = 运行('打印(最大值(1, 5, 3))\n打印(最小值([7, 2, 9]))\n打印(绝对值(-8))\n');
  assert.deepEqual(out, ['5', '2', '8']);
});

test('抛出/尝试/捕获/最后', () => {
  const out = 运行('尝试：\n    抛出 "出错了"\n捕获 错误对象：\n    打印("捕获：" + 错误对象)\n最后：\n    打印("最后执行")\n');
  assert.deepEqual(out, ['捕获：出错了', '最后执行']);
});

test('未定义变量报运行时错误', () => {
  assert.throws(() => 运行('打印(不存在的变量)\n'), (e: unknown) => {
    assert.ok(e instanceof 中语错误);
    assert.equal(e.kind, '运行时错误');
    return true;
  });
});

test('列表下标越界报错', () => {
  assert.throws(() => 运行('变量 列表 = [1, 2]\n打印(列表[9])\n'), (e: unknown) => {
    assert.ok(e instanceof 中语错误);
    assert.match(e.message, /越界/);
    return true;
  });
});

test('读取文本与写入文本', () => {
  const out = 运行('写入文本("tmp/测试输出.txt", "文件内容")\n打印(读取文本("tmp/测试输出.txt"))\n');
  assert.deepEqual(out, ['文件内容']);
});

test('文件读写示例跑通', () => {
  const out = 运行('变量 内容 = "你好，文件！\\n这是第二行"\n写入文本("tmp/示例输出.txt", 内容)\n打印(读取文本("tmp/示例输出.txt"))\n');
  assert.deepEqual(out, ['你好，文件！\n这是第二行']);
});
