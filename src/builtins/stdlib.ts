/**
 * 中语标准库补充（0.5）：集合高阶排序、字典合并、扁平化、进制转换、打乱、子串定位。
 *
 * 定位：本模块只放「由解释器内建注册」的纯实现，元数据（名称/参数/返回/中文文档）
 * 统一在 src/langdef/builtins.ts，避免出现第二份数据源。
 *
 * 与解释器的关系：本模块不 import 解释器（避免循环依赖），
 * 值模型的构造/读取/调用通过宿主适配器 标准库宿主 注入。
 */

/** 一条内建实现：名字 + 纯函数实现 */
export interface 内建实现 {
  名字: string;
  实现: (args: unknown[]) => unknown;
}

/** 解释器注入的宿主能力（只暴露标准库需要的部分） */
export interface 标准库宿主 {
  /** 用键值对构造字典值（保持顺序） */
  建字典(条目: [string, unknown][]): unknown;
  /** 是否是字典值 */
  是字典(v: unknown): boolean;
  /** 字典的键值对（插入顺序） */
  字典条目(v: unknown): [string, unknown][];
  /** 转为显示文本（与语言的 文本() 一致） */
  转文本(v: unknown): string;
  /** 是否是可调用值（语言函数/内建函数/绑定方法） */
  可调用(v: unknown): boolean;
  /** 调用可调用值 */
  调用(fn: unknown, 参数: unknown[]): unknown;
}

/** 参数校验失败：由解释器统一包成中文运行时错误 */
export class 标准库参数错误 extends Error {
  constructor(message: string) {
    super(message);
    this.name = '标准库参数错误';
  }
}

function 是列表(v: unknown): v is unknown[] {
  return Array.isArray(v);
}

function 取列表(v: unknown, 名: string): unknown[] {
  if (!是列表(v)) throw new 标准库参数错误(名 + '() 的第一个参数必须是列表');
  return v;
}

/** 数值化的比较键：数字按大小，其余按文本 */
function 比较键(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return (a ? 1 : 0) - (b ? 1 : 0);
  const 甲 = String(a);
  const 乙 = String(b);
  return 甲 < 乙 ? -1 : 甲 > 乙 ? 1 : 0;
}

/** 由宿主创建补充内建实现集 */
export function 创建补充内建(宿主: 标准库宿主): 内建实现[] {
  const 实现集: 内建实现[] = [];
  const 注册 = (名字: string, 实现: (args: unknown[]) => unknown) => 实现集.push({ 名字, 实现 });

  /* ---------- 集合：按函数排序 ---------- */
  注册('排序按', (args) => {
    const 列表 = 取列表(args[0], '排序按').slice();
    const 键函数 = args[1];
    if (!宿主.可调用(键函数)) throw new 标准库参数错误('排序按() 的第二个参数必须是函数');
    const 降序 = args.length > 2 ? Boolean(args[2]) : false;
    /* 先算一次键再排序，避免比较过程中重复调用用户函数 */
    const 装饰 = 列表.map((项) => ({ 项, 键: 宿主.调用(键函数, [项]) }));
    装饰.sort((甲, 乙) => {
      const c = 比较键(甲.键, 乙.键);
      return 降序 ? -c : c;
    });
    return 装饰.map((x) => x.项);
  });

  /* ---------- 集合：字典合并 ---------- */
  注册('字典合并', (args) => {
    const 甲 = args[0];
    const 乙 = args[1];
    if (!宿主.是字典(甲)) throw new 标准库参数错误('字典合并() 的第一个参数必须是字典');
    if (!宿主.是字典(乙)) throw new 标准库参数错误('字典合并() 的第二个参数必须是字典');
    /* 后者覆盖前者的同名键；返回新字典，不改动入参 */
    const 表 = new Map<string, unknown>();
    for (const [k, v] of 宿主.字典条目(甲)) 表.set(k, v);
    for (const [k, v] of 宿主.字典条目(乙)) 表.set(k, v);
    return 宿主.建字典(Array.from(表.entries()));
  });

  /* ---------- 集合：展开一层 ---------- */
  注册('展开', (args) => {
    const 列表 = 取列表(args[0], '展开');
    const 出: unknown[] = [];
    for (const 项 of 列表) {
      if (是列表(项)) 出.push(...项);
      else 出.push(项);
    }
    return 出;
  });

  /* ---------- 数值：进制转换 ---------- */
  注册('进制转换', (args) => {
    const 数值 = args[0];
    const 进制 = args[1];
    if (typeof 数值 !== 'number' || !Number.isFinite(数值)) throw new 标准库参数错误('进制转换() 的第一个参数必须是整数');
    const 底 = typeof 进制 === 'number' ? Math.floor(进制) : 10;
    if (底 < 2 || 底 > 36) throw new 标准库参数错误('进制转换() 的进制必须在 2 到 36 之间');
    const 整数 = Math.trunc(数值);
    return 整数 < 0 ? '-' + Math.abs(整数).toString(底) : 整数.toString(底);
  });

  /* ---------- 列表：随机打乱（Fisher–Yates，原地） ---------- */
  注册('随机打乱', (args) => {
    const 列表 = 取列表(args[0], '随机打乱');
    for (let i = 列表.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const 临时 = 列表[i];
      列表[i] = 列表[j];
      列表[j] = 临时;
    }
    return 列表;
  });

  /* ---------- 文本：全部出现位置 ---------- */
  注册('查找全部', (args) => {
    const 文本 = typeof args[0] === 'string' ? args[0] : 宿主.转文本(args[0] ?? '');
    const 子串 = typeof args[1] === 'string' ? args[1] : 宿主.转文本(args[1] ?? '');
    if (子串 === '') return [];
    const 出: number[] = [];
    let 起 = 0;
    for (;;) {
      const 位 = 文本.indexOf(子串, 起);
      if (位 < 0) break;
      出.push(位);
      起 = 位 + 子串.length;
    }
    return 出;
  });

  return 实现集;
}
