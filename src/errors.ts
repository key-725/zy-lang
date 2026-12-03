/**
 * 中语错误体系（全中文）。
 *
 * 两层错误：
 *   1) 宿主编译/运行错误：中语错误。带「种类」(词法/语法/语义/运行时)，
 *      运行时错误再细分「类型」(类型错误/数值错误/索引错误/输入输出错误/参数错误…)、
 *      「错误码」(ZYxxxx) 与「行列位置」。
 *   2) 语言级错误对象：解释器把 中语错误 或 抛出错误(...) 的结果包装成 错误对象，
 *      `捕获 e` 之后可读 e.类型 / e.消息 / e.行 / e.列 / e.文件 / e.错误码 / e.位置。
 *
 * 统一格式：文件:行:列 错误种类：消息
 *            N | 出错的源码行内容
 *              |    ^ 指示位置
 *            修复建议：……
 */

/** 错误大类（保持与历史版本兼容） */
export type 错误种类 = '词法错误' | '语法错误' | '语义错误' | '运行时错误';

/**
 * 细分错误类型。
 * 词法/语法/语义 只有大类；运行时错误会在「种类」之上再细分，
 * 供捕获后按类型分支处理（例：e.类型 等于 "索引错误"）。
 */
export type 错误类型 =
  | 错误种类
  | '名称错误' | '类型错误' | '数值错误' | '索引错误' | '键错误'
  | '输入输出错误' | '参数错误' | '模块错误' | '断言错误' | '用户错误';

/**
 * 错误码表：错误类型 → 稳定错误码。
 * 编码规则：ZY + 4 位数字；1xxx 词法，2xxx 语法/语义，3xxx 运行时细分。
 */
export const 错误码表: Record<错误类型, string> = {
  词法错误: 'ZY1001',
  语法错误: 'ZY2001',
  语义错误: 'ZY2101',
  运行时错误: 'ZY3000',
  名称错误: 'ZY3001',
  类型错误: 'ZY3002',
  数值错误: 'ZY3003',
  索引错误: 'ZY3004',
  键错误: 'ZY3005',
  输入输出错误: 'ZY3006',
  参数错误: 'ZY3007',
  模块错误: 'ZY3008',
  断言错误: 'ZY3009',
  用户错误: 'ZY3010',
};

/** 错误类型全集（供「抛出错误」校验与错误信息提示） */
export const 全部错误类型: 错误类型[] = Object.keys(错误码表) as 错误类型[];

/**
 * 根据错误消息推断运行时错误的细分类型。
 * 显式构造（类型错误(...) 等）优先；未显式指定时用本推断兜底，
 * 保证历史调用点也能带上合理的「类型」与「错误码」。
 */
export function 推断运行时类型(message: string): 错误类型 {
  const m = String(message ?? '');
  if (/循环导入|无法导入|导入模块|模块/.test(m)) return '模块错误';
  if (/无法读取|无法写入|读取文件|写入文件|文件「|目录「|磁盘|环境变量/.test(m)) return '输入输出错误';
  if (/断言/.test(m)) return '断言错误';
  if (/第[一二三四五]个参数|参数必须|参数个数|缺少参数|实参数量|参数只能/.test(m)) return '参数错误';
  if (/下标|越界|切片/.test(m)) return '索引错误';
  if (/没有属性|属性「/.test(m)) return '键错误';
  if (/未定义/.test(m)) return '名称错误';
  if (/不能为负数|无法把.*转为数字|数值溢出|除以零/.test(m)) return '数值错误';
  if (/必须是|只支持|不是函数|无法调用|不可迭代|无法索引|类型/.test(m)) return '类型错误';
  if (/参数/.test(m)) return '参数错误';
  if (/数字|数值/.test(m)) return '数值错误';
  return '运行时错误';
}

/** 语言级错误对象快照：解释器据此构造 `错误对象` 值（避免循环依赖）。 */
export interface 错误快照 {
  类型: 错误类型;
  消息: string;
  行: number;
  列: number;
  文件: string | null;
  错误码: string;
}

export class 中语错误 extends Error {
  kind: 错误种类;
  /** 细分错误类型（运行时错误会细分；词法/语法/语义与 kind 相同） */
  类型: 错误类型;
  /** 稳定错误码，例：ZY3004 */
  错误码: string;
  line: number;
  col: number;
  fix: string;
  lineText: string;
  sourcePath: string | null;

  constructor(opts: {
    kind: 错误种类;
    message: string;
    line: number;
    col: number;
    fix?: string;
    lineText?: string;
    sourcePath?: string | null;
    类型?: 错误类型;
    错误码?: string;
  }) {
    super(opts.message);
    this.name = '中语错误';
    this.kind = opts.kind;
    this.类型 = opts.类型 ?? (opts.kind === '运行时错误' ? 推断运行时类型(opts.message) : opts.kind);
    this.错误码 = opts.错误码 ?? 错误码表[this.类型] ?? 'ZY3000';
    this.line = opts.line;
    this.col = opts.col;
    this.fix = opts.fix ?? '';
    this.lineText = opts.lineText ?? '';
    this.sourcePath = opts.sourcePath ?? null;
  }

  /** 兼容别名：消息 / 行 / 列 / 文件 */
  get 消息(): string { return this.message; }
  get 行(): number { return this.line; }
  get 列(): number { return this.col; }
  get 文件(): string | null { return this.sourcePath; }

  /** 位置文本：文件:行:列 */
  get 位置(): string {
    return (this.sourcePath ?? '<无文件>') + ':' + this.line + ':' + this.col;
  }

  /** 快照（解释器构造语言级错误对象用） */
  快照(): 错误快照 {
    return {
      类型: this.类型,
      消息: this.message,
      行: this.line,
      列: this.col,
      文件: this.sourcePath,
      错误码: this.错误码,
    };
  }

  /** 完整中文错误文本 */
  format(): string {
    const lines = [this.位置 + ' ' + this.kind + '：' + this.message];
    lines.push('  类型：' + this.类型 + '　错误码：' + this.错误码);
    if (this.lineText) {
      const lineNo = String(this.line);
      const pad = ' '.repeat(lineNo.length);
      lines.push(pad + ' | ' + this.lineText);
      const caretCol = Math.max(1, this.col);
      const caret = ' '.repeat(caretCol - 1) + '^';
      lines.push(pad + ' | ' + caret);
    }
    lines.push('修复建议：' + this.fix);
    return lines.join('\n');
  }
}

/** 便利构造：词法/语法错误 */
export const 词法错误 = (msg: string, line: number, col: number, fix = '', lineText = '', sourcePath: string | null = null) =>
  new 中语错误({ kind: '词法错误', message: msg, line, col, fix, lineText, sourcePath });
export const 语法错误 = (msg: string, line: number, col: number, fix = '', lineText = '', sourcePath: string | null = null) =>
  new 中语错误({ kind: '语法错误', message: msg, line, col, fix, lineText, sourcePath });
/** 便利构造：语义错误 */
export const 语义错误 = (msg: string, line: number, col: number, fix = '', lineText = '', sourcePath: string | null = null) =>
  new 中语错误({ kind: '语义错误', message: msg, line, col, fix, lineText, sourcePath });

/** 便利构造：运行时错误（未指定细分类型时按消息推断） */
export const 运行时错误 = (msg: string, fix = '', line = 0, col = 0, lineText = '', sourcePath: string | null = null) =>
  new 中语错误({ kind: '运行时错误', message: msg, line, col, fix, lineText, sourcePath });

/** 按细分类型构造运行时错误（错误码自动取自错误码表） */
export function 分类运行时错误(类型: 错误类型, msg: string, fix = '', line = 0, col = 0): 中语错误 {
  return new 中语错误({ kind: '运行时错误', 类型, message: msg, line, col, fix });
}

/* ---------- 细分错误类型的便捷构造（解释器/内建使用） ---------- */
export const 名称错误 = (msg: string, fix = '', line = 0, col = 0) => 分类运行时错误('名称错误', msg, fix, line, col);
export const 类型错误 = (msg: string, fix = '', line = 0, col = 0) => 分类运行时错误('类型错误', msg, fix, line, col);
export const 数值错误 = (msg: string, fix = '', line = 0, col = 0) => 分类运行时错误('数值错误', msg, fix, line, col);
export const 索引错误 = (msg: string, fix = '', line = 0, col = 0) => 分类运行时错误('索引错误', msg, fix, line, col);
export const 键错误 = (msg: string, fix = '', line = 0, col = 0) => 分类运行时错误('键错误', msg, fix, line, col);
export const 输入输出错误 = (msg: string, fix = '', line = 0, col = 0) => 分类运行时错误('输入输出错误', msg, fix, line, col);
export const 参数错误 = (msg: string, fix = '', line = 0, col = 0) => 分类运行时错误('参数错误', msg, fix, line, col);
export const 模块错误 = (msg: string, fix = '', line = 0, col = 0) => 分类运行时错误('模块错误', msg, fix, line, col);
export const 断言错误 = (msg: string, fix = '', line = 0, col = 0) => 分类运行时错误('断言错误', msg, fix, line, col);
export const 用户错误 = (msg: string, fix = '', line = 0, col = 0) => 分类运行时错误('用户错误', msg, fix, line, col);
