/**
 * 错误类型体系 + 模块化增强（任务 C）单元测试。
 *
 * 覆盖：
 *   1. 运行时错误带「类型 / 错误码 / 行列位置」；
 *   2. 抛出错误(类型, 消息) 与 捕获 e 后读取 e.类型 / e.消息 / e.位置；
 *   3. 向后兼容：抛出 "文本" 与 捕获 e（e 仍是该文本）；
 *   4. 导出标记 / 显式导出列表 的模块化语义；
 *   5. 循环导入检测给出清晰中文错误。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { 运行源码 } from '../../src/interp/interp.ts';
import {
  中语错误, 错误码表, 推断运行时类型, 类型错误, 数值错误, 索引错误, 输入输出错误, 参数错误,
} from '../../src/errors.ts';

const 这里 = path.dirname(fileURLToPath(import.meta.url));
const 仓库 = path.resolve(这里, '..', '..');
const 临时 = path.join(仓库, 'tmp', 'errors-test');

/** 运行源码并收集输出 */
function 跑(src: string, sourcePath = '测试.zy'): string[] {
  const 行: string[] = [];
  运行源码(src, { 输出: (s) => 行.push(s) }, sourcePath);
  return 行;
}

/** 运行并返回最后一行输出 */
function 跑末行(src: string, sourcePath = '测试.zy'): string {
  const 行 = 跑(src, sourcePath);
  return 行.length ? 行[行.length - 1] : '';
}

function 建模块(名: string, 内容: string): string {
  fs.mkdirSync(临时, { recursive: true });
  const p = path.join(临时, 名);
  fs.writeFileSync(p, 内容, 'utf8');
  return p;
}

function 跑文件(文件: string): string[] {
  const 行: string[] = [];
  运行源码(fs.readFileSync(文件, 'utf8'), { 输出: (s) => 行.push(s), 工作目录: 临时 }, 文件);
  return 行;
}

// ==================== 1. 错误类型体系 ====================

test('错误码表：每个错误类型都有稳定错误码', () => {
  for (const [类型, 码] of Object.entries(错误码表)) {
    assert.match(码, /^ZY\d{4}$/, 类型 + ' 的错误码格式应为 ZYxxxx，实际 ' + 码);
  }
  assert.equal(new Set(Object.values(错误码表)).size, Object.keys(错误码表).length, '错误码不应重复');
  assert.ok(错误码表['类型错误'] && 错误码表['数值错误'] && 错误码表['索引错误'] && 错误码表['输入输出错误'] && 错误码表['参数错误']);
});

test('运行时错误携带类型、错误码与行列位置', () => {
  assert.throws(() => 跑('打印(不存在的变量)\n'), (e: unknown) => {
    assert.ok(e instanceof 中语错误);
    assert.equal(e.kind, '运行时错误');
    assert.equal(e.类型, '名称错误');
    assert.equal(e.错误码, 'ZY3001');
    assert.ok(e.line > 0, '应有行号，实际 ' + e.line);
    assert.ok(e.col > 0, '应有列号，实际 ' + e.col);
    return true;
  });
});

test('类型细分：索引/类型/数值/输入输出 错误各有对应类型与错误码', () => {
  const 用例: [string, string, string][] = [
    ['变量 L = [1]\n打印(L[9])\n', '索引错误', 'ZY3004'],
    ['打印(1 大于 "abc")\n', '类型错误', 'ZY3002'],
    ['打印(平方根(-1))\n', '数值错误', 'ZY3003'],
    ['打印(读取文本("绝对不存在的文件-zy.txt"))\n', '输入输出错误', 'ZY3006'],
  ];
  for (const [源, 期望类型, 期望码] of 用例) {
    assert.throws(() => 跑(源), (e: unknown) => {
      assert.ok(e instanceof 中语错误, 源 + ' 应抛中语错误');
      assert.equal(e.类型, 期望类型, 源 + ' 的类型');
      assert.equal(e.错误码, 期望码, 源 + ' 的错误码');
      return true;
    });
  }
});

test('推断运行时类型：按消息给出细分类型', () => {
  assert.equal(推断运行时类型('列表下标越界：3'), '索引错误');
  assert.equal(推断运行时类型('未定义变量：甲'), '名称错误');
  assert.equal(推断运行时类型('无法读取文件「a.txt」'), '输入输出错误');
  assert.equal(推断运行时类型('长度() 参数必须是文本、列表或字典'), '参数错误');
  assert.equal(推断运行时类型('检测到循环导入：A → B'), '模块错误');
  assert.equal(推断运行时类型('断言失败'), '断言错误');
});

test('便利构造器与错误文本包含类型/错误码/修复建议', () => {
  const e = 类型错误('应当是数字', '检查类型', 3, 5);
  assert.equal(e.类型, '类型错误');
  assert.equal(e.错误码, 'ZY3002');
  assert.equal(e.line, 3);
  assert.equal(e.col, 5);
  const 文 = e.format();
  assert.match(文, /类型错误/);
  assert.match(文, /ZY3002/);
  assert.match(文, /修复建议/);
  for (const c of [数值错误, 索引错误, 输入输出错误, 参数错误]) {
    const x = c('测试', '', 1, 1);
    assert.equal(x.kind, '运行时错误');
    assert.ok(x.错误码.startsWith('ZY'));
  }
});

// ==================== 2. 抛出错误 与 捕获读取字段 ====================

test('抛出错误(类型,消息)：捕获后能读 类型/消息/位置', () => {
  const 行 = 跑([
    '尝试：',
    '    抛出错误("类型错误", "类型不匹配")',
    '捕获 错误：',
    '    打印(错误.类型)',
    '    打印(错误.消息)',
    '    打印(错误.错误码)',
    '    打印(错误.行)',
    '    打印(错误.位置)',
    '',
  ].join('\n'));
  assert.equal(行[0], '类型错误');
  assert.equal(行[1], '类型不匹配');
  assert.equal(行[2], 'ZY3002');
  assert.equal(行[3], '2', '行号应为抛出语句所在行');
  assert.match(行[4], /测试\.zy:2:/, '位置应为 文件:行:列，实际 ' + 行[4]);
});

test('捕获运行时错误后可读取 类型/消息/位置（不再只是文本）', () => {
  const 行 = 跑([
    '尝试：',
    '    打印(甲)',
    '捕获 e：',
    '    打印(e.类型)',
    '    打印(e.行)',
    '    打印(是错误(e))',
    '',
  ].join('\n'));
  assert.equal(行[0], '名称错误');
  assert.equal(行[1], '2');
  assert.equal(行[2], '真');
});

test('类型化捕获：只捕获匹配的类型，其余继续上抛', () => {
  const 行 = 跑([
    '尝试：',
    '    抛出错误("数值错误", "除以零")',
    '捕获 类型错误 e：',
    '    打印("不该到这里")',
    '捕获 数值错误 e：',
    '    打印("数值：" + e.消息)',
    '',
  ].join('\n'));
  assert.deepEqual(行, ['数值：除以零']);
});

test('类型化捕获：不匹配时异常继续上抛到外层', () => {
  const 行 = 跑([
    '尝试：',
    '    尝试：',
    '        抛出错误("索引错误", "越界")',
    '    捕获 类型错误 e：',
    '        打印("内层不该捕获")',
    '    结束',
    '捕获 e：',
    '    打印("外层捕获：" + e.类型)',
    '',
  ].join('\n'));
  assert.deepEqual(行, ['外层捕获：索引错误']);
});

test('新建错误 / 是错误 / 错误类型表 内建', () => {
  const 行 = 跑([
    '变量 e = 新建错误("参数错误", "参数不对")',
    '打印(是错误(e))',
    '打印(e.类型, e.错误码)',
    '打印(是错误(123))',
    '打印(长度(错误类型表()) 大于 5)',
    '',
  ].join('\n'));
  assert.equal(行[0], '真');
  assert.equal(行[1], '参数错误 ZY3007');
  assert.equal(行[2], '假');
  assert.equal(行[3], '真');
});

test('抛出错误：未知类型给出清晰中文参数错误', () => {
  assert.throws(() => 跑('抛出错误("不存在的类型", "消息")\n'), (e: unknown) => {
    assert.ok(e instanceof 中语错误);
    assert.equal(e.类型, '参数错误');
    assert.match(e.message, /未知的错误类型/);
    assert.match(e.message, /类型错误/, '错误消息应列出可用类型');
    return true;
  });
});

test('未捕获的错误对象上抛为带类型/位置的 中语错误', () => {
  assert.throws(() => 跑('抛出错误("模块错误", "模块炸了")\n'), (e: unknown) => {
    assert.ok(e instanceof 中语错误);
    assert.equal(e.kind, '运行时错误');
    assert.equal(e.类型, '模块错误');
    assert.equal(e.错误码, 'ZY3008');
    assert.match(e.message, /未捕获的抛出/);
    assert.match(e.message, /模块炸了/);
    return true;
  });
});

// ==================== 3. 向后兼容 ====================

test('兼容：抛出 "文本" 后捕获到的仍是该文本', () => {
  const 行 = 跑([
    '尝试：',
    '    抛出 "出错了"',
    '捕获 e：',
    '    打印("捕获：" + e)',
    '    打印(e 等于 "出错了")',
    '最后：',
    '    打印("最后执行")',
    '',
  ].join('\n'));
  assert.deepEqual(行, ['捕获：出错了', '真', '最后执行']);
});

test('兼容：裸值抛出可以被无类型捕获，并按原值使用', () => {
  const 行 = 跑([
    '尝试：',
    '    抛出 42',
    '捕获 e：',
    '    打印(e + 1)',
    '',
  ].join('\n'));
  assert.deepEqual(行, ['43']);
});

test('兼容：捕获到的错误对象参与字符串拼接得到消息', () => {
  const 行 = 跑([
    '尝试：',
    '    打印(甲)',
    '捕获 e：',
    '    打印("错误信息：" + e)',
    '    打印(e 等于 "未定义变量：甲")',
    '',
  ].join('\n'));
  assert.equal(行[0], '错误信息：未定义变量：甲');
  assert.equal(行[1], '真');
});

test('兼容：最后 子句在捕获后仍执行，且异常不吞掉后续语句', () => {
  const 行 = 跑([
    '尝试：',
    '    抛出 "第一处"',
    '捕获 e：',
    '    打印("捕获 " + e)',
    '最后：',
    '    打印("清理")',
    '打印("继续运行")',
    '',
  ].join('\n'));
  assert.deepEqual(行, ['捕获 第一处', '清理', '继续运行']);
});

// ==================== 4. 模块化：导出 ====================

test('模块导出标记：未导出的内部定义不可见', () => {
  建模块('导出工具.zy', [
    '导出 函数 平方(n)：',
    '    返回 n * n',
    '结束',
    '导出 变量 版本 = "3.0"',
    '函数 内部函数()：',
    '    返回 99',
    '结束',
  ].join('\n'));
  const 主 = 建模块('导出主.zy', [
    '导入 "导出工具.zy"',
    '打印(导出工具.平方(4))',
    '打印(导出工具.版本)',
    '打印(导出工具.内部函数)',
  ].join('\n'));
  assert.throws(() => 跑文件(主), (e: unknown) => {
    assert.ok(e instanceof 中语错误);
    assert.equal(e.类型, '模块错误');
    assert.match(e.message, /内部函数/, '错误应指出缺失的名字');
    return true;
  });
});

test('模块导出标记：导出的定义可正常访问', () => {
  建模块('导出工具2.zy', [
    '导出 函数 平方(n)：',
    '    返回 n * n',
    '结束',
    '导出 变量 版本 = "3.0"',
  ].join('\n'));
  const 主 = 建模块('导出主2.zy', [
    '导入 "导出工具2.zy"',
    '打印(导出工具2.平方(5))',
    '打印(导出工具2.版本)',
  ].join('\n'));
  assert.deepEqual(跑文件(主), ['25', '3.0']);
});

test('导入显式导出列表：只引入指定名字', () => {
  建模块('列表工具.zy', [
    '变量 甲 = 1',
    '变量 乙 = 2',
    '函数 丙()：',
    '    返回 3',
    '结束',
  ].join('\n'));
  const 主 = 建模块('列表主.zy', [
    '导入 "列表工具.zy" 导出 甲, 丙',
    '打印(列表工具.甲)',
    '打印(列表工具.丙())',
  ].join('\n'));
  assert.deepEqual(跑文件(主), ['1', '3']);
});

test('导入显式导出列表：名字不存在时给出清晰中文错误', () => {
  建模块('列表工具2.zy', '变量 甲 = 1\n');
  const 主 = 建模块('列表主2.zy', '导入 "列表工具2.zy" 导出 不存在\n');
  assert.throws(() => 跑文件(主), (e: unknown) => {
    assert.ok(e instanceof 中语错误);
    assert.equal(e.类型, '模块错误');
    assert.match(e.message, /未导出/);
    assert.match(e.message, /不存在/);
    return true;
  });
});

test('无导出声明的旧模块仍导出全部顶层定义（向后兼容）', () => {
  建模块('旧模块.zy', [
    '函数 问候()：',
    '    返回 "你好"',
    '结束',
    '变量 数字 = 7',
  ].join('\n'));
  const 主 = 建模块('旧主.zy', [
    '导入 "旧模块.zy"',
    '打印(旧模块.问候(), 旧模块.数字)',
  ].join('\n'));
  assert.deepEqual(跑文件(主), ['你好 7']);
});

// ==================== 5. 循环导入检测 ====================

test('循环导入：A→B→A 给出清晰中文模块错误并列出导入链', () => {
  建模块('循环甲.zy', '导入 "循环乙.zy"\n变量 甲 = 1\n');
  建模块('循环乙.zy', '导入 "循环甲.zy"\n变量 乙 = 2\n');
  const 主 = 建模块('循环主.zy', '导入 "循环甲.zy"\n');
  assert.throws(() => 跑文件(主), (e: unknown) => {
    assert.ok(e instanceof 中语错误);
    assert.equal(e.kind, '运行时错误');
    assert.equal(e.类型, '模块错误');
    assert.match(e.message, /检测到循环导入/);
    assert.match(e.message, /循环甲/);
    assert.match(e.message, /循环乙/);
    assert.match(e.message, /→/, '应展示导入链');
    assert.match(e.fix, /模块/, '应给出可操作修复建议');
    return true;
  });
});

test('循环导入：三层 A→B→C→A 同样能检测', () => {
  建模块('三层甲.zy', '导入 "三层乙.zy"\n');
  建模块('三层乙.zy', '导入 "三层丙.zy"\n');
  建模块('三层丙.zy', '导入 "三层甲.zy"\n');
  const 主 = 建模块('三层主.zy', '导入 "三层甲.zy"\n');
  assert.throws(() => 跑文件(主), (e: unknown) => {
    assert.ok(e instanceof 中语错误);
    assert.equal(e.类型, '模块错误');
    assert.match(e.message, /检测到循环导入/);
    return true;
  });
});

test('导入缺失文件：模块错误，消息给出已查找的绝对路径', () => {
  const 主 = 建模块('缺失主.zy', '导入 "压根不存在的模块.zy"\n');
  assert.throws(() => 跑文件(主), (e: unknown) => {
    assert.ok(e instanceof 中语错误);
    assert.equal(e.类型, '模块错误');
    assert.match(e.message, /无法导入模块/);
    assert.match(e.message, /已查找/);
    return true;
  });
});

test('菱形导入（A→B、A→C、B→D、C→D）不应误报循环', () => {
  建模块('菱形丁.zy', '变量 值 = 1\n');
  建模块('菱形乙.zy', '导入 "菱形丁.zy"\n变量 乙 = 菱形丁.值\n');
  建模块('菱形丙.zy', '导入 "菱形丁.zy"\n变量 丙 = 菱形丁.值\n');
  建模块('菱形甲.zy', '导入 "菱形乙.zy"\n导入 "菱形丙.zy"\n变量 甲 = 菱形乙.乙 + 菱形丙.丙\n');
  const 主 = 建模块('菱形主.zy', '导入 "菱形甲.zy"\n打印(菱形甲.甲)\n');
  assert.deepEqual(跑文件(主), ['2']);
});
