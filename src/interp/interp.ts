/**
 * 中语树遍历解释器（M3 核心）。
 * 值模型：数字 | 文本 | 布尔 | 空 | 列表 | 字典 | 函数 | 错误对象
 * 控制流：返回/跳出/继续/抛出 用信号类实现非局部跳转。
 * 异常：抛出 → 抛出信号；尝试/捕获 捕获信号，未捕获则转为 中语错误 上抛。
 *
 * 错误体系（0.5）：
 *   - 运行时错误携带「类型」（类型错误/数值错误/索引错误/输入输出错误/参数错误…）、
 *     错误码与行列位置（见 errors.ts）。
 *   - 语言级错误对象 Zy错误：`捕获 e` 后可读 e.类型 / e.消息 / e.位置 / e.行 / e.列 / e.错误码。
 *   - 向后兼容：`抛出 "文本"` 仍是裸值（捕获到的就是该值）；
 *     老代码里捕获运行时错误拿到的值仍可按文本参与拼接与比较（转为文本 委托给消息）。
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

/** 供内部动态引用（保持与 ESM 导入一致的语义） */
const require_fs = () => fs;
const require_path = () => path;
import type { 程序, 语句, 表达式 } from '../ast/ast.ts';
import {
  中语错误, 运行时错误,
  名称错误, 类型错误, 数值错误, 索引错误, 输入输出错误, 参数错误, 模块错误, 断言错误, 用户错误,
  错误码表,
} from '../errors.ts';
import type { 错误类型 } from '../errors.ts';
import { tokenize } from '../lexer/lexer.ts';
import { parseProgram } from '../parser/parser.ts';
import { 创建补充内建, 标准库参数错误 } from '../builtins/stdlib.ts';
import type { 标准库宿主 } from '../builtins/stdlib.ts';

// ---------- 值模型 ----------
export type Zy值 = number | string | boolean | null | Zy值[] | ZyDict | Zy函数 | Zy错误 | Zy类 | Zy实例;

export class ZyDict {
  map: Map<string, Zy值>;
  /** 是否为「模块命名空间」：访问未导出名应报模块错误而非普通属性错误。 */
  是模块命名空间 = false;
  constructor(map: Map<string, Zy值> = new Map()) { this.map = map; }
}

/**
 * 语言级错误对象。
 *
 * 捕获（`捕获 e`）之后以属性方式读取：
 *   e.类型  e.消息  e.位置  e.行  e.列  e.文件  e.错误码
 * 同时提供方法：e.文本() 返回格式化中文错误，e.字段(名) 通用读取。
 *
 * 向后兼容：`转为文本(e)` 返回消息本身，因此旧代码
 * `打印("捕获到：" + 错误对象)` 依旧输出「捕获到：消息」。
 */
export class Zy错误 {
  类型: 错误类型;
  消息: string;
  行: number;
  列: number;
  文件: string | null;
  错误码: string;
  /** 完整中文错误文本（含修复建议），便于直接打印 */
  详情: string;

  constructor(opts: {
    类型: 错误类型;
    消息: string;
    行?: number;
    列?: number;
    文件?: string | null;
    错误码?: string;
    详情?: string;
  }) {
    this.类型 = opts.类型;
    this.消息 = opts.消息;
    this.行 = opts.行 ?? 0;
    this.列 = opts.列 ?? 0;
    this.文件 = opts.文件 ?? null;
    this.错误码 = opts.错误码 ?? 错误码表[opts.类型] ?? 'ZY3000';
    this.详情 = opts.详情 ?? this.类型 + '：' + this.消息;
  }

  /** 位置文本：文件:行:列 */
  get 位置(): string {
    return (this.文件 ?? '<无文件>') + ':' + this.行 + ':' + this.列;
  }

  /** 属性读取（字典/错误对象统一入口） */
  字段(名: string): Zy值 {
    switch (名) {
      case '类型': return this.类型;
      case '消息': case 'message': return this.消息;
      case '位置': return this.位置;
      case '行': case 'line': return this.行;
      case '列': case 'col': return this.列;
      case '文件': case 'file': return this.文件;
      case '错误码': case 'code': return this.错误码;
      case '详情': return this.详情;
      default: return null;
    }
  }

  /** 转成普通字典（便于遍历/序列化） */
  转字典(): ZyDict {
    return new ZyDict(new Map<string, Zy值>([
      ['类型', this.类型],
      ['消息', this.消息],
      ['位置', this.位置],
      ['行', this.行],
      ['列', this.列],
      ['文件', this.文件],
      ['错误码', this.错误码],
    ]));
  }
}

/** 从未捕获的中语错误 / 任意抛出值 构造语言级错误对象 */
function 转错误对象(v: unknown): Zy错误 {
  if (v instanceof Zy错误) return v;
  if (v instanceof 中语错误) {
    return new Zy错误({
      类型: v.类型, 消息: v.message, 行: v.line, 列: v.col,
      文件: v.sourcePath, 错误码: v.错误码,
      详情: v.format(),
    });
  }
  return new Zy错误({ 类型: '运行时错误', 消息: String((v as Error)?.message ?? v) });
}

export class Zy函数 {
  name: string;
  params: { name: string; hasDefault: boolean; default: 表达式 | null; variadic: boolean }[];
  body: 语句[];
  closure: 环境;
  constructor(name: string, params: Zy函数['params'], body: 语句[], closure: 环境) {
    this.name = name; this.params = params; this.body = body; this.closure = closure;
  }
}
/** 类定义（运行时）：方法表 + 父类。 */
export class Zy类 {
  name: string;
  /** 方法名 → 函数；构造器固定名为「初始化」。 */
  methods: Map<string, Zy函数>;
  parent: Zy类 | null;
  constructor(name: string, methods: Map<string, Zy函数>, parent: Zy类 | null = null) {
    this.name = name;
    this.methods = methods;
    this.parent = parent;
  }
  /** 沿继承链查找方法。 */
  找方法(name: string): Zy函数 | null {
    let c: Zy类 | null = this;
    while (c !== null) {
      const f = c.methods.get(name);
      if (f !== undefined) return f;
      c = c.parent;
    }
    return null;
  }
}

/** 类实例：字段表 + 所属类。 */
export class Zy实例 {
  cls: Zy类;
  fields: Map<string, Zy值>;
  constructor(cls: Zy类) {
    this.cls = cls;
    this.fields = new Map();
  }
}


// ---------- 环境（作用域链） ----------
/**
 * 作用域：小作用域用「名字数组 + 值数组」线性查找（函数参数通常 1-2 个，
 * 比 Map 快 3-5 倍），变量超过 8 个时自动升级为 Map。
 * 查找一律迭代上溯，避免 CJS/SEA 下递归失去内联优化。
 */
export class 环境 {
  names: string[] = [];
  vals: (Zy值 | 内建函数包装)[] = [];
  private 大表: Map<string, Zy值 | 内建函数包装> | null = null;
  parent: 环境 | null;

  constructor(parent: 环境 | null = null) {
    this.parent = parent;
  }

  /** 兼容接口：返回本层变量的 Map 视图（导入模块时枚举导出用）。 */
  get vars(): Map<string, Zy值 | 内建函数包装> {
    if (this.大表 !== null) return this.大表;
    const m = new Map<string, Zy值 | 内建函数包装>();
    for (let i = 0; i < this.names.length; i++) m.set(this.names[i], this.vals[i]);
    return m;
  }

  has(name: string): boolean {
    let cur: 环境 | null = this;
    while (cur !== null) {
      if (cur.大表 !== null) {
        if (cur.大表.has(name)) return true;
      } else {
        const ns = cur.names;
        for (let i = ns.length - 1; i >= 0; i--) if (ns[i] === name) return true;
      }
      cur = cur.parent;
    }
    return false;
  }

  get(name: string): Zy值 | 内建函数包装 {
    let cur: 环境 | null = this;
    while (cur !== null) {
      if (cur.大表 !== null) {
        const v = cur.大表.get(name);
        if (v !== undefined) return v;
      } else {
        const ns = cur.names;
        for (let i = ns.length - 1; i >= 0; i--) {
          if (ns[i] === name) return cur.vals[i];
        }
      }
      cur = cur.parent;
    }
    throw 运行时错误('未定义变量：' + name, '请先用「变量」声明它，或检查拼写', 0, 0);
  }

  set(name: string, v: Zy值): void {
    let cur: 环境 | null = this;
    while (cur !== null) {
      if (cur.大表 !== null) {
        if (cur.大表.has(name)) { cur.大表.set(name, v); return; }
      } else {
        const ns = cur.names;
        for (let i = ns.length - 1; i >= 0; i--) {
          if (ns[i] === name) { cur.vals[i] = v; return; }
        }
      }
      cur = cur.parent;
    }
    throw 运行时错误('未定义变量：' + name, '请先用「变量」声明它，或检查拼写', 0, 0);
  }

  define(name: string, v: Zy值 | 内建函数包装): void {
    if (this.大表 !== null) { this.大表.set(name, v); return; }
    const ns = this.names;
    for (let i = ns.length - 1; i >= 0; i--) {
      if (ns[i] === name) { this.vals[i] = v; return; }
    }
    ns.push(name);
    this.vals.push(v);
    if (ns.length > 8) {
      const m = new Map<string, Zy值 | 内建函数包装>();
      for (let i = 0; i < ns.length; i++) m.set(ns[i], this.vals[i]);
      this.大表 = m;
      this.names = [];
      this.vals = [];
    }
  }
}

type 内建函数包装 = { 内建: true; 名字: string; fn: (args: Zy值[]) => Zy值 };

// ---------- 信号 ----------
class 返回信号 { value: Zy值; constructor(v: Zy值) { this.value = v; } }
class 跳出信号 { }
class 继续信号 { }
class 抛出信号 { value: Zy值; constructor(v: Zy值) { this.value = v; } }

// ---------- 运行选项 ----------
export interface 运行选项 {
  /** 当前源文件路径（导入时用于定位相对路径） */
  sourcePath?: string | null;
  输出?: (文本: string) => void;
  输入?: () => string;
  工作目录?: string;
}

// ---------- 工具 ----------
function 是数字(v: unknown): v is number { return typeof v === 'number'; }
function 是文本(v: unknown): v is string { return typeof v === 'string'; }
function 是布尔(v: unknown): v is boolean { return typeof v === 'boolean'; }

function 转为文本(v: Zy值): string {
  if (v === null) return '空';
  if (typeof v === 'boolean') return v ? '真' : '假';
  if (Array.isArray(v)) return '[' + v.map(转为文本).join(', ') + ']';
  if (v instanceof ZyDict) return '[' + Array.from(v.map.entries()).map(([k, x]) => k + ': ' + 转为文本(x)).join(', ') + ']';
  if (v instanceof Zy函数) return '<函数 ' + v.name + '>';
  if (v instanceof Zy实例) return '<' + v.cls.name + ' 实例>';
  if (v instanceof Zy类) return '<类 ' + v.name + '>';
  /* 错误对象按「消息」转文本：兼容 抛出 "文本" 时代的字符串拼接习惯 */
  if (v instanceof Zy错误) return v.消息;
  return String(v);
}

function 真值(v: Zy值): boolean {
  if (v === null) return false;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0 && !Number.isNaN(v);
  if (typeof v === 'string') return v.length > 0;
  return true;
}

function 深度相等(a: Zy值, b: Zy值): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((x, i) => 深度相等(x, b[i]));
  }
  if (a instanceof ZyDict && b instanceof ZyDict) {
    if (a.map.size !== b.map.size) return false;
    for (const [k, v] of a.map) {
      if (!b.map.has(k)) return false;
      if (!深度相等(v, b.map.get(k)!)) return false;
    }
    return true;
  }
  /* 错误对象与文本比较时按消息比较：兼容 错误对象 等于 "文本" */
  if (a instanceof Zy错误 && typeof b === 'string') return a.消息 === b;
  if (b instanceof Zy错误 && typeof a === 'string') return b.消息 === a;
  if (a instanceof Zy错误 && b instanceof Zy错误) return a.类型 === b.类型 && a.消息 === b.消息;
  return false;
}

// ---------- 解释器 ----------
/** 深拷贝列表/字典，其他值原样返回（0.2 新增，供 克隆() 使用） */
function 深拷贝(v: Zy值): Zy值 {
  if (Array.isArray(v)) return v.map(深拷贝);
  if (v instanceof ZyDict) {
    const m = new Map<string, Zy值>();
    for (const [k, x] of v.map) m.set(k, 深拷贝(x));
    return new ZyDict(m);
  }
  return v;
}

/** 去掉路径的 .zy 后缀，得到默认命名空间名 */
function 取命名空间名(p: string): string {
  const i = p.lastIndexOf('/');
  const 文件 = i >= 0 ? p.slice(i + 1) : p;
  return 文件.endsWith('.zy') ? 文件.slice(0, -3) : 文件;
}

export class 解释器 {
  /** 已导入模块的缓存：绝对路径 → 该模块导出的顶层定义 */
  private 模块缓存 = new Map<string, Map<string, Zy值>>();
  /** 共享的「正在加载」模块栈：用于循环导入检测（相对路径链） */
  private 加载中: string[] = [];
  /** 当前源文件路径（导入时定位相对路径用） */
  private sourcePath: string | null;

  /** 导入模块：执行一次并返回其顶层定义 */
  private 导入模块(相对路径: string, 别名: string | null, 导出列表: string[] | null, line: number, col: number): Map<string, Zy值> {
    const fsMod = require_fs();
    const pathMod = require_path();
    const 基 = this.sourcePath ? pathMod.dirname(this.sourcePath) : (this.cwd || process.cwd());
    const 绝对 = pathMod.isAbsolute(相对路径) ? 相对路径 : pathMod.resolve(基, 相对路径);

    const 缓存 = this.模块缓存.get(绝对);
    if (缓存) return this.挑选导出(缓存, 导出列表, 相对路径, line, col);

    /* 循环导入检测：A → B → A 时给出清晰中文错误，并列出完整导入链。 */
    const 环位置 = this.加载中.indexOf(绝对);
    if (环位置 >= 0) {
      const 链条 = [...this.加载中.slice(环位置), 绝对].map((p) => 取命名空间名(p.replace(/\\/g, '/')));
      throw 模块错误(
        '检测到循环导入：' + 链条.join(' → '),
        '把互相引用的定义拆到第三个模块，或改为运行时传参，避免 A/B 相互导入',
        line, col,
      );
    }

    let 源码: string;
    try {
      源码 = fsMod.readFileSync(绝对, 'utf8');
    } catch {
      throw 模块错误(
        '无法导入模块「' + 相对路径 + '」（已查找：' + 绝对 + '）',
        '请确认文件存在且为 UTF-8 编码，路径相对当前源文件所在目录',
        line, col,
      );
    }

    /* 在独立环境里执行模块，取其顶层定义 */
    const 模块环境 = new 环境(this.global);
    const 子解释器 = new 解释器({
      工作目录: this.cwd,
      输出: this.输出,
      输入: this.输入,
      sourcePath: 绝对,
    });
    子解释器.模块缓存 = this.模块缓存;
    子解释器.加载中 = this.加载中;
    this.加载中.push(绝对);
    let 程序对象;
    try {
      程序对象 = parseProgram(tokenize(源码, 绝对), 绝对);
      /* 导出声明在解析阶段已汇总到 程序.导出列表 */
      子解释器.运行(程序对象, 模块环境);
    } catch (e) {
      if (e instanceof 中语错误 && e.类型 === '模块错误') throw e;   // 保留内层循环导入链
      throw 模块错误(
        '导入模块「' + 相对路径 + '」失败：' + String((e as Error)?.message ?? e),
        '检查模块内容，修复其中报错的语句',
        line, col,
      );
    } finally {
      this.加载中.pop();
    }

    /* 导出集合：显式「导出」优先；一个都没有时保持历史行为（全部顶层定义可见） */
    const 全部 = new Map<string, Zy值>();
    for (const [k, v] of 模块环境.vars) 全部.set(k, v);
    const 导出 = this.挑选导出(全部, 程序对象?.导出列表 ?? null, 相对路径, line, col);
    this.模块缓存.set(绝对, 导出);
    return this.挑选导出(导出, 导出列表, 相对路径, line, col);
  }

  /** 按显式导出列表筛选；请求的名字不存在时给出清晰中文错误 */
  private 挑选导出(全部: Map<string, Zy值>, 列表: string[] | null, 相对路径: string, line: number, col: number): Map<string, Zy值> {
    if (!列表 || 列表.length === 0) return 全部;
    const 出 = new Map<string, Zy值>();
    const 缺失: string[] = [];
    for (const 名 of 列表) {
      if (全部.has(名)) 出.set(名, 全部.get(名)!);
      else 缺失.push(名);
    }
    if (缺失.length > 0) {
      throw 模块错误(
        '模块「' + 相对路径 + '」未导出：' + 缺失.join('、'),
        '请在模块里用「导出 名字」声明，或检查导入处的名字拼写',
        line, col,
      );
    }
    return 出;
  }

  private global: 环境;
  private 输出: (文本: string) => void;
  private 输入: () => string;
  private cwd: string;
  private loopDepth = 0;
  private tryDepth = 0;
  /** 当前正在执行的语句/表达式的行列（运行时错误定位用） */
  private 当前行 = 0;
  private 当前列 = 0;

  constructor(opts: 运行选项 = {}) {
    this.sourcePath = opts.sourcePath ?? null;
    this.global = new 环境();
    this.输出 = opts.输出 ?? ((s) => console.log(s));
    this.输入 = opts.输入 ?? (() => { try { return fs.readFileSync(0, 'utf8').split('\n')[0] ?? ''; } catch { return ''; } });
    this.cwd = opts.工作目录 ?? process.cwd();
    this.注册内建();
  }

  private 注册内建(): void {
    const 定义 = (名字: string, fn: (args: Zy值[]) => Zy值) => {
      this.global.define(名字, { 内建: true, 名字, fn });
    };
    /* 错误类型校验：允许的细分类型名与错误码表一致 */
    const 校验错误类型 = (名: string): 错误类型 => {
      const 表 = 错误码表 as Record<string, string>;
      if (名 in 表) return 名 as 错误类型;
      throw 参数错误(
        '未知的错误类型「' + 名 + '」，可用：' + Object.keys(表).join('、'),
        '请从错误类型表中选一个（例：抛出错误("类型错误", "消息")）',
        0, 0,
      );
    };

    定义('打印', (args) => { this.输出(args.map(转为文本).join(' ')); return null; });
    定义('输入', (args) => {
      if (args.length > 0) this.输出(转为文本(args[0]));
      return this.输入();
    });
    定义('长度', (args) => {
      const v = args[0];
      if (v === null || v === undefined) return 0;
      if (typeof v === 'string') return v.length;
      if (Array.isArray(v)) return v.length;
      if (v instanceof ZyDict) return v.map.size;
      throw 运行时错误('长度() 参数必须是文本、列表或字典', '请检查传入的值类型', 0, 0);
    });
    定义('范围', (args) => {
      if (args.length === 1) {
        const n = args[0]; if (!是数字(n)) throw 运行时错误('范围() 参数必须是数字', '', 0, 0);
        const out: number[] = [];
        for (let i = 0; i < n; i++) out.push(i);
        return out;
      }
      const a = args[0], b = args[1], step = args.length > 2 ? args[2] : 1;
      if (!是数字(a) || !是数字(b) || !是数字(step)) throw 运行时错误('范围() 参数必须是数字', '', 0, 0);
      const out: number[] = [];
      if (step > 0) { for (let i = a; i < b; i += step) out.push(i); }
      else { for (let i = a; i > b; i += step) out.push(i); }
      return out;
    });
    定义('数字', (args) => {
      const v = args[0];
      if (是数字(v)) return v;
      if (是文本(v)) {
        const n = Number(v.trim());
        if (Number.isNaN(n)) throw 运行时错误('无法把「' + v + '」转为数字', '', 0, 0);
        return n;
      }
      if (是布尔(v)) return v ? 1 : 0;
      throw 运行时错误('数字() 参数必须是文本或数字', '', 0, 0);
    });
    定义('文本', (args) => 转为文本(args[0]));
    定义('类型', (args) => {
      const v = args[0];
      if (v === null) return '空';
      if (是布尔(v)) return '布尔';
      if (是数字(v)) return Number.isInteger(v) ? '整数' : '小数';
      if (是文本(v)) return '文本';
      if (Array.isArray(v)) return '列表';
      if (v instanceof ZyDict) return '字典';
      if (v instanceof Zy函数) return '函数';
      return '未知';
    });
    定义('最大值', (args) => {
      const 列表 = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
      if (列表.length === 0) throw 运行时错误('最大值() 需要至少一个数字', '', 0, 0);
      return Math.max(...列表.map((x) => { if (!是数字(x)) throw 运行时错误('最大值() 参数必须是数字', '', 0, 0); return x; }));
    });
    定义('最小值', (args) => {
      const 列表 = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
      if (列表.length === 0) throw 运行时错误('最小值() 需要至少一个数字', '', 0, 0);
      return Math.min(...列表.map((x) => { if (!是数字(x)) throw 运行时错误('最小值() 参数必须是数字', '', 0, 0); return x; }));
    });
    定义('绝对值', (args) => {
      const v = args[0];
      if (!是数字(v)) throw 运行时错误('绝对值() 参数必须是数字', '', 0, 0);
      return Math.abs(v);
    });
    定义('读取文本', (args) => {
      const p = 转为文本(args[0]);
      const full = this.cwd ? (p.startsWith('/') || /^[A-Za-z]:/.test(p) ? p : this.cwd + '/' + p) : p;
      try { return fs.readFileSync(full, 'utf8'); }
      catch { throw 运行时错误('无法读取文件「' + p + '」', '请确认文件存在', 0, 0); }
    });
    定义('写入文本', (args) => {
      const p = 转为文本(args[0]);
      const 内容 = 转为文本(args[1] ?? '');
      const full = this.cwd ? (p.startsWith('/') || /^[A-Za-z]:/.test(p) ? p : this.cwd + '/' + p) : p;
      try { fs.writeFileSync(full, 内容, 'utf8'); return 内容.length; }
      catch { throw 运行时错误('无法写入文件「' + p + '」', '请确认目录存在', 0, 0); }
    });
    /* ================= 0.2 新增内建 ================= */

    /* ---------- 文本 ---------- */
    定义('分割', (args) => {
      const s = 转为文本(args[0] ?? '');
      const sep = 转为文本(args[1] ?? '');
      return sep === '' ? Array.from(s) : s.split(sep);
    });
    定义('连接', (args) => {
      const list = args[0];
      if (!Array.isArray(list)) throw 运行时错误('连接() 第一个参数必须是列表', '', 0, 0);
      return list.map(转为文本).join(args.length > 1 ? 转为文本(args[1]) : '');
    });
    定义('替换', (args) => {
      const s = 转为文本(args[0] ?? '');
      const 旧 = 转为文本(args[1] ?? '');
      const 新 = 转为文本(args[2] ?? '');
      if (旧 === '') return s;
      return s.split(旧).join(新);
    });
    定义('包含', (args) => 转为文本(args[0] ?? '').includes(转为文本(args[1] ?? '')));
    定义('开头是', (args) => 转为文本(args[0] ?? '').startsWith(转为文本(args[1] ?? '')));
    定义('结尾是', (args) => 转为文本(args[0] ?? '').endsWith(转为文本(args[1] ?? '')));
    定义('转大写', (args) => 转为文本(args[0] ?? '').toUpperCase());
    定义('转小写', (args) => 转为文本(args[0] ?? '').toLowerCase());
    定义('去空白', (args) => 转为文本(args[0] ?? '').trim());
    定义('子文本', (args) => {
      const s = 转为文本(args[0] ?? '');
      const 起 = Number(args[1] ?? 0);
      const 止 = args.length > 2 ? Number(args[2]) : s.length;
      return s.slice(起, 止);
    });
    定义('查找', (args) => {
      const s = 转为文本(args[0] ?? '');
      const 子 = 转为文本(args[1] ?? '');
      const 起 = args.length > 2 ? Number(args[2]) : 0;
      return s.indexOf(子, 起);
    });
    定义('重复文本', (args) => 转为文本(args[0] ?? '').repeat(Math.max(0, Math.floor(Number(args[1] ?? 0)))));
    定义('填充', (args) => {
      const s = 转为文本(args[0] ?? '');
      const 长 = Math.max(0, Math.floor(Number(args[1] ?? 0)));
      const 符 = 转为文本(args[2] ?? ' ');
      return s.padStart(长, 符 || ' ');
    });
    定义('字符', (args) => String.fromCodePoint(Number(args[0] ?? 0)));
    定义('码点', (args) => 转为文本(args[0] ?? '').codePointAt(0) ?? -1);

    /* ---------- 列表 ---------- */
    定义('追加', (args) => {
      const list = args[0];
      if (!Array.isArray(list)) throw 运行时错误('追加() 第一个参数必须是列表', '', 0, 0);
      for (let i = 1; i < args.length; i++) list.push(args[i]);
      return list;
    });
    定义('插入', (args) => {
      const list = args[0];
      if (!Array.isArray(list)) throw 运行时错误('插入() 第一个参数必须是列表', '', 0, 0);
      const 位 = Math.max(0, Math.min(list.length, Math.floor(Number(args[1] ?? 0))));
      list.splice(位, 0, args[2] ?? null);
      return list;
    });
    定义('移除', (args) => {
      const list = args[0];
      if (!Array.isArray(list)) throw 运行时错误('移除() 第一个参数必须是列表', '', 0, 0);
      const 位 = Math.floor(Number(args[1] ?? 0));
      const 出 = list.splice(位, 1);
      return 出.length ? 出[0] : null;
    });
    定义('排序', (args) => {
      const list = args[0];
      if (!Array.isArray(list)) throw 运行时错误('排序() 第一个参数必须是列表', '', 0, 0);
      const 降序 = 真值(args[1] ?? false);
      list.sort((a, b) => {
        if (是数字(a) && 是数字(b)) return 降序 ? b - a : a - b;
        return 降序 ? 转为文本(b).localeCompare(转为文本(a)) : 转为文本(a).localeCompare(转为文本(b));
      });
      return list;
    });
    定义('反转', (args) => {
      const list = args[0];
      if (!Array.isArray(list)) throw 运行时错误('反转() 第一个参数必须是列表', '', 0, 0);
      list.reverse();
      return list;
    });
    定义('切片', (args) => {
      const list = args[0];
      if (!Array.isArray(list)) throw 运行时错误('切片() 第一个参数必须是列表', '', 0, 0);
      const 起 = args.length > 1 && args[1] !== null ? Math.floor(Number(args[1])) : 0;
      const 止 = args.length > 2 && args[2] !== null ? Math.floor(Number(args[2])) : list.length;
      return list.slice(起, 止);
    });
    定义('索引', (args) => {
      const list = args[0];
      if (!Array.isArray(list)) throw 运行时错误('索引() 第一个参数必须是列表', '', 0, 0);
      return list.findIndex((x) => 深度相等(x, args[1] ?? null));
    });
    定义('含有', (args) => {
      const list = args[0];
      if (!Array.isArray(list)) throw 运行时错误('含有() 第一个参数必须是列表', '', 0, 0);
      return list.some((x) => 深度相等(x, args[1] ?? null));
    });

    /* ---------- 字典 ---------- */
    const 要字典 = (v: Zy值, 名: string): ZyDict => {
      if (!(v instanceof ZyDict)) throw 运行时错误(名 + '() 第一个参数必须是字典', '', 0, 0);
      return v;
    };
    定义('键', (args) => Array.from(要字典(args[0], '键').map.keys()));
    定义('值', (args) => Array.from(要字典(args[0], '值').map.values()));
    定义('有键', (args) => 要字典(args[0], '有键').map.has(转为文本(args[1] ?? '')));
    定义('删除键', (args) => 要字典(args[0], '删除键').map.delete(转为文本(args[1] ?? '')));

    /* ---------- 数学 ---------- */
    定义('平方根', (args) => {
      const n = args[0];
      if (!是数字(n)) throw 运行时错误('平方根() 参数必须是数字', '', 0, 0);
      if (n < 0) throw 运行时错误('平方根() 参数不能为负数', '', 0, 0);
      return Math.sqrt(n);
    });
    定义('次方', (args) => Math.pow(Number(args[0] ?? 0), Number(args[1] ?? 0)));
    定义('取整', (args) => Math.round(Number(args[0] ?? 0)));
    定义('向下取整', (args) => Math.floor(Number(args[0] ?? 0)));
    定义('向上取整', (args) => Math.ceil(Number(args[0] ?? 0)));
    定义('随机数', () => Math.random());
    定义('随机整数', (args) => {
      const a = Math.ceil(Number(args[0] ?? 0));
      const b = Math.floor(Number(args[1] ?? 0));
      return a + Math.floor(Math.random() * (b - a + 1));
    });
    定义('圆周率', () => Math.PI);
    定义('对数', (args) => {
      const n = Number(args[0] ?? 0);
      const 底 = args.length > 1 && args[1] !== null ? Number(args[1]) : Math.E;
      return Math.log(n) / Math.log(底);
    });

    /* ---------- 0.5 新增：错误类型体系 ---------- */
    /**
     * 抛出错误(类型, 消息) —— 创建错误对象并立刻抛出。
     * 类型必须是 类型错误/数值错误/索引错误/输入输出错误/参数错误/模块错误/用户错误 等。
     */
    定义('抛出错误', (args) => {
      const 类型 = 校验错误类型(转为文本(args[0] ?? ''));
      const 消息 = 转为文本(args[1] ?? '');
      throw new 抛出信号(new Zy错误({ 类型, 消息 }));
    });
    /** 新建错误(类型, 消息) —— 只创建不抛出，便于返回/传递/延迟抛出 */
    定义('新建错误', (args) => {
      const 类型 = 校验错误类型(转为文本(args[0] ?? ''));
      const 消息 = 转为文本(args[1] ?? '');
      return new Zy错误({ 类型, 消息 });
    });
    /** 错误类型表：返回全部可用的错误类型名（供程序自省） */
    定义('错误类型表', () => Object.keys(错误码表));
    /** 是错误(值)：判断是否为错误对象 */
    定义('是错误', (args) => args[0] instanceof Zy错误);

    /* ---------- 其他 ---------- */
    定义('断言', (args) => {
      if (!真值(args[0] ?? null)) {
        throw 断言错误(args.length > 1 ? 转为文本(args[1]) : '断言失败', '检查断言条件是否应当成立', 0, 0);
      }
      return null;
    });
    定义('克隆', (args) => 深拷贝(args[0] ?? null));
    定义('取模', (args) => {
      const a = Number(args[0] ?? 0);
      const b = Number(args[1] ?? 1);
      return ((a % b) + b) % b;
    });

    /* ---------- 0.3 系统 API ---------- */
    const 路径值 = (v: Zy值): string => {
      const p = 转为文本(v ?? '');
      return path.isAbsolute(p) ? p : path.resolve(this.cwd, p);
    };
    const 新建字典 = (对象: Record<string, Zy值>): ZyDict => new ZyDict(new Map(Object.entries(对象)));
    const 运行注册表 = (参数: string[]) => spawnSync('reg.exe', 参数, { encoding: 'utf8', windowsHide: true, timeout: 30000 });
    const 注册表根 = (名: string): string => {
      const 上 = 名.toUpperCase();
      if (上 === 'HKLM' || 上 === 'HKEY_LOCAL_MACHINE') return 'HKLM';
      if (上 === 'HKCU' || 上 === 'HKEY_CURRENT_USER') return 'HKCU';
      if (上 === 'HKCR' || 上 === 'HKEY_CLASSES_ROOT') return 'HKCR';
      if (上 === 'HKU' || 上 === 'HKEY_USERS') return 'HKU';
      return '';
    };
    const 注册表路径 = (args: Zy值[]): string => {
      const 根 = 注册表根(转为文本(args[0] ?? ''));
      const 子 = 转为文本(args[1] ?? '');
      if (!根 || !子) return '';
      return 根 + '\\' + 子;
    };
    const 注册表输出 = (结果: ReturnType<typeof 运行注册表>): string => (结果.stdout || '') + (结果.stderr || '');
    const 解析注册表值 = (行: string): Zy值 => {
      const m = 行.match(/\s{2,}(REG_[A-Z_]+)\s{2,}(.*)$/);
      if (!m) return null;
      const 类型 = m[1];
      const 原文 = m[2].trim();
      if (类型 === 'REG_DWORD') return Number.parseInt(原文, 16);
      if (类型 === 'REG_QWORD') return Number.parseInt(原文, 16);
      return 原文;
    };

    定义('环境变量', (args) => process.env[转为文本(args[0] ?? '')] ?? null);
    定义('设置环境变量', (args) => {
      const 名 = 转为文本(args[0] ?? '');
      if (!名) return false;
      process.env[名] = 转为文本(args[1] ?? '');
      return true;
    });
    定义('删除环境变量', (args) => {
      const 名 = 转为文本(args[0] ?? '');
      if (!名 || process.env[名] === undefined) return false;
      delete process.env[名];
      return true;
    });
    定义('当前目录', () => process.cwd());
    定义('设置当前目录', (args) => {
      try { process.chdir(路径值(args[0])); return true; } catch { return false; }
    });
    定义('文件存在', (args) => {
      try { return fs.statSync(路径值(args[0])).isFile(); } catch { return false; }
    });
    定义('目录存在', (args) => {
      try { return fs.statSync(路径值(args[0])).isDirectory(); } catch { return false; }
    });
    定义('文件大小', (args) => {
      try { return fs.statSync(路径值(args[0])).size; } catch { return -1; }
    });
    定义('创建目录', (args) => {
      try { fs.mkdirSync(路径值(args[0]), { recursive: true }); return true; } catch { return false; }
    });
    定义('删除文件', (args) => {
      try { fs.unlinkSync(路径值(args[0])); return true; } catch { return false; }
    });
    定义('删除目录', (args) => {
      try { fs.rmdirSync(路径值(args[0])); return true; } catch { return false; }
    });
    定义('复制文件', (args) => {
      const 源 = 路径值(args[0]);
      const 目标 = 路径值(args[1]);
      const 覆盖 = args.length > 2 ? 真值(args[2]) : false;
      try {
        if (!覆盖 && fs.existsSync(目标)) return false;
        fs.copyFileSync(源, 目标);
        return true;
      } catch { return false; }
    });
    定义('移动文件', (args) => {
      const 源 = 路径值(args[0]);
      const 目标 = 路径值(args[1]);
      const 覆盖 = args.length > 2 ? 真值(args[2]) : false;
      try {
        if (!覆盖 && fs.existsSync(目标)) return false;
        fs.renameSync(源, 目标);
        return true;
      } catch { return false; }
    });
    定义('目录列表', (args) => {
      const 目录 = 路径值(args[0]);
      try {
        return fs.readdirSync(目录, { withFileTypes: true }).map((项) => {
          const 完整 = path.join(目录, 项.name);
          let 大小 = 0;
          let 修改时间 = 0;
          try { const st = fs.statSync(完整); 大小 = st.size; 修改时间 = st.mtimeMs; } catch { /* 忽略 */ }
          return 新建字典({ 名称: 项.name, 路径: 完整, 是否目录: 项.isDirectory(), 大小, 修改时间 });
        });
      } catch { return null; }
    });
    定义('绝对路径', (args) => {
      try { return path.resolve(路径值(args[0])); } catch { return null; }
    });
    定义('路径连接', (args) => path.join(...args.map((x) => 转为文本(x ?? ''))));
    定义('临时目录', () => os.tmpdir());
    定义('当前进程号', () => process.pid);
    定义('可执行文件路径', () => process.execPath);
    定义('命令行参数', () => process.argv.slice(2));
    定义('启动进程', (args) => {
      const 程序 = 路径值(args[0]);
      const 参数 = Array.isArray(args[1]) ? args[1].map((x) => 转为文本(x)) : [];
      const 工作目录 = args.length > 2 && args[2] !== null ? 路径值(args[2]) : undefined;
      try {
        const 子 = spawn(程序, 参数, { cwd: 工作目录, detached: true, stdio: 'ignore', windowsHide: true });
        子.unref();
        return 子.pid ?? -1;
      } catch { return -1; }
    });
    定义('运行进程', (args) => {
      const 程序 = 路径值(args[0]);
      const 参数 = Array.isArray(args[1]) ? args[1].map((x) => 转为文本(x)) : [];
      const 工作目录 = args.length > 2 && args[2] !== null ? 路径值(args[2]) : undefined;
      const 等待 = args.length > 3 && args[3] !== null ? Math.max(1, Number(args[3])) : undefined;
      const 结果 = spawnSync(程序, 参数, { cwd: 工作目录, timeout: 等待, encoding: 'utf8', windowsHide: true });
      const 超时 = Boolean(结果.error && (结果.error as NodeJS.ErrnoException).code === 'ETIMEDOUT');
      return 新建字典({ 进程号: 结果.pid ?? -1, 退出码: 结果.status ?? -1, 已超时: 超时 });
    });
    定义('结束进程', (args) => {
      const pid = Number(args[0] ?? -1);
      if (!Number.isInteger(pid) || pid <= 0) return false;
      const 结果 = spawnSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      return 结果.status === 0;
    });
    定义('进程存在', (args) => {
      const pid = Number(args[0] ?? -1);
      if (!Number.isInteger(pid) || pid <= 0) return false;
      try { process.kill(pid, 0); return true; } catch { return false; }
    });
    定义('睡眠', (args) => {
      const 毫秒 = Math.max(0, Number(args[0] ?? 0));
      const 截止 = Date.now() + 毫秒;
      while (Date.now() < 截止) { /* 同步等待 */ }
      return null;
    });
    定义('电脑名', () => os.hostname());
    定义('用户名', () => { try { return os.userInfo().username; } catch { return null; } });
    定义('系统目录', () => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32'));
    定义('Windows目录', () => process.env.SystemRoot || process.env.windir || 'C:\\Windows');
    定义('系统信息', () => {
      const 发行 = os.release().split('.');
      return 新建字典({
        系统版本: 'Windows',
        版本号: Number(发行[0] || 0) * 100 + Number(发行[1] || 0),
        构建号: Number(发行[2] || 0),
        处理器数: os.cpus().length,
        架构: os.arch(),
        电脑名: os.hostname(),
        用户名: (() => { try { return os.userInfo().username; } catch { return ''; } })(),
      });
    });
    定义('内存信息', () => 新建字典({
      物理总量: os.totalmem(), 物理可用: os.freemem(), 虚拟总量: os.totalmem(), 虚拟可用: os.freemem(),
    }));
    定义('磁盘空间', (args) => {
      try {
        const st = fs.statfsSync(路径值(args[0]));
        return 新建字典({ 总字节: Number(st.blocks) * Number(st.bsize), 可用字节: Number(st.bavail) * Number(st.bsize), 剩余字节: Number(st.bfree) * Number(st.bsize) });
      } catch { return null; }
    });
    定义('系统时间', () => {
      const d = new Date();
      return 新建字典({
        年: d.getFullYear(), 月: d.getMonth() + 1, 日: d.getDate(),
        时: d.getHours(), 分: d.getMinutes(), 秒: d.getSeconds(),
        毫秒: d.getMilliseconds(), 星期: d.getDay(),
      });
    });
    定义('注册表读取', (args) => {
      const 路径 = 注册表路径(args);
      const 名 = 转为文本(args[2] ?? '');
      if (!路径) return null;
      const 结果 = 运行注册表(['query', 路径, 名 ? '/v' : '/ve', ...(名 ? [名] : [])]);
      if (结果.status !== 0) return null;
      for (const 行 of 注册表输出(结果).split(/\r?\n/)) {
        if (/REG_[A-Z_]+/.test(行)) return 解析注册表值(行);
      }
      return null;
    });
    定义('注册表写入', (args) => {
      const 路径 = 注册表路径(args);
      const 名 = 转为文本(args[2] ?? '');
      if (!路径 || !名) return false;
      const 值 = args[3] ?? '';
      const 参数 = ['add', 路径, 名 ? '/v' : '/ve', ...(名 ? [名] : [])];
      if (typeof 值 === 'number' && Number.isInteger(值)) 参数.push('/t', 'REG_DWORD', '/d', String(值));
      else 参数.push('/t', 'REG_SZ', '/d', 转为文本(值));
      参数.push('/f');
      return 运行注册表(参数).status === 0;
    });
    定义('注册表删除值', (args) => {
      const 路径 = 注册表路径(args);
      const 名 = 转为文本(args[2] ?? '');
      if (!路径 || !名) return false;
      return 运行注册表(['delete', 路径, '/v', 名, '/f']).status === 0;
    });
    定义('注册表删除键', (args) => {
      const 路径 = 注册表路径(args);
      if (!路径) return false;
      return 运行注册表(['delete', 路径, '/f']).status === 0;
    });
    定义('注册表键列表', (args) => {
      const 路径 = 注册表路径(args);
      if (!路径) return [];
      const 结果 = 运行注册表(['query', 路径]);
      if (结果.status !== 0) return [];
      return 注册表输出(结果).split(/\r?\n/)
        .map((s) => s.trim())
        .filter((s) => s && !s.startsWith('HKEY_') && !/REG_[A-Z_]+/.test(s));
    });
    定义('注册表值列表', (args) => {
      const 路径 = 注册表路径(args);
      if (!路径) return 新建字典({});
      const 结果 = 运行注册表(['query', 路径]);
      if (结果.status !== 0) return 新建字典({});
      const 出 = new Map<string, Zy值>();
      for (const 行 of 注册表输出(结果).split(/\r?\n/)) {
        if (!/REG_[A-Z_]+/.test(行)) continue;
        const 名 = (行.trim().split(/\s{2,}/)[0] || '').replace(/^\(默认\)$/, '');
        出.set(名, 解析注册表值(行));
      }
      return new ZyDict(出);
    });
    定义('系统错误码', () => 0);
    定义('系统错误信息', (args) => {
      try { return os.constants.errno[Number(args[0] ?? 0)] ? '错误码 ' + 转为文本(args[0]) : ''; } catch { return ''; }
    });

    /* ================= 0.5 标准库：JSON ================= */
    const 到原生 = (v: Zy值): unknown => {
      if (v === null) return null;
      if (v instanceof Zy实例) {
        const o: Record<string, unknown> = {};
        for (const [k, x] of v.fields) o[k] = 到原生(x);
        return o;
      }
      if (v instanceof ZyDict) {
        const o: Record<string, unknown> = {};
        for (const [k, x] of v.map) o[k] = 到原生(x);
        return o;
      }
      if (Array.isArray(v)) return v.map(到原生);
      if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') return v;
      if (v instanceof Zy函数 || v instanceof Zy类 || v instanceof Zy错误) {
        throw 类型错误('转JSON() 无法序列化' + (v instanceof Zy函数 ? '函数' : v instanceof Zy类 ? '类' : '错误对象'), '先把它转成文本或字典再序列化', 0, 0);
      }
      if (v !== null && typeof v === 'object' && '内建' in v) {
        throw 类型错误('转JSON() 无法序列化内建函数', '先把它转成文本再序列化', 0, 0);
      }
      return v;
    };
    const 从原生 = (v: unknown): Zy值 => {
      if (v === null || v === undefined) return null;
      if (Array.isArray(v)) return v.map(从原生);
      if (typeof v === 'object') {
        const m = new Map<string, Zy值>();
        for (const [k, x] of Object.entries(v as Record<string, unknown>)) m.set(k, 从原生(x));
        return new ZyDict(m);
      }
      if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') return v;
      return null;
    };

    定义('转JSON', (args) => {
      const 紧凑 = args.length > 1 ? !真值(args[1]) : true;
      return JSON.stringify(到原生(args[0] ?? null), null, 紧凑 ? 0 : 2);
    });
    定义('解析JSON', (args) => {
      const 文本 = 转为文本(args[0] ?? '');
      try {
        return 从原生(JSON.parse(文本));
      } catch (e) {
        throw 运行时错误('JSON 解析失败：' + String((e as Error)?.message ?? e), '检查 JSON 文本是否合法', 0, 0);
      }
    });

    /* ================= 0.5 标准库：格式化 ================= */
    定义('格式化', (args) => {
      /* 支持 {} 顺序占位与 {名} 字典取值。 */
      const 模板 = 转为文本(args[0] ?? '');
      const 参数 = args.slice(1);
      let 序 = 0;
      return 模板.replace(/\{([^{}]*)\}/g, (_m, 键: string) => {
        if (键 === '') {
          const v = 参数[序++];
          return 转为文本(v ?? '');
        }
        if (/^\d+$/.test(键)) {
          const v = 参数[Number(键)];
          return 转为文本(v ?? '');
        }
        const 源 = 参数[0];
        if (源 instanceof ZyDict) {
          const v = 源.map.get(键);
          return 转为文本(v ?? '');
        }
        if (源 instanceof Zy实例) {
          const v = 源.fields.get(键);
          return 转为文本(v ?? '');
        }
        return '';
      });
    });
    定义('补零', (args) => {
      const n = Math.floor(Number(args[0] ?? 0));
      const 宽 = Math.max(0, Math.floor(Number(args[1] ?? 2)));
      return String(Math.abs(n)).padStart(宽, '0');
    });
    定义('千分位', (args) => {
      const n = Number(args[0] ?? 0);
      const 位 = args.length > 1 ? Math.max(0, Math.floor(Number(args[1]))) : 3;
      const 负 = n < 0;
      const 串 = Math.abs(n).toFixed(0);
      let 出 = '';
      for (let i = 0; i < 串.length; i++) {
        if (i > 0 && (串.length - i) % 位 === 0) 出 += ',';
        出 += 串[i];
      }
      return (负 ? '-' : '') + 出;
    });

    /* ================= 0.5 标准库：正则 ================= */
    const 构造正则 = (v: Zy值, 名 = '正则'): RegExp => {
      const 模式 = 转为文本(v ?? '');
      try {
        return new RegExp(模式);
      } catch (e) {
        throw 类型错误(名 + '() 的正则表达式无效：' + 模式 + '（' + String((e as Error)?.message ?? e) + '）', '检查括号、方括号与转义是否配对', 0, 0);
      }
    };
    定义('正则匹配', (args) => {
      const re = new RegExp(构造正则(args[1]));
      return re.test(转为文本(args[0] ?? ''));
    });
    定义('正则查找', (args) => {
      const re = new RegExp(构造正则(args[1]), 'g');
      const 串 = 转为文本(args[0] ?? '');
      const 出: Zy值[] = [];
      let m: RegExpExecArray | null;
      while ((m = re.exec(串)) !== null) {
        出.push(m[0]);
        if (m.index === re.lastIndex) re.lastIndex++;
      }
      return 出;
    });
    定义('正则替换', (args) => {
      const re = new RegExp(构造正则(args[1]), 'g');
      return 转为文本(args[0] ?? '').replace(re, 转为文本(args[2] ?? ''));
    });
    定义('正则分组', (args) => {
      const re = new RegExp(构造正则(args[1]));
      const m = re.exec(转为文本(args[0] ?? ''));
      if (m === null) return null;
      return m.map((x) => (x === undefined ? null : x));
    });

    /* ================= 0.5 标准库：时间 ================= */
    定义('当前时间戳', () => Date.now());
    定义('格式化时间', (args) => {
      const 毫秒 = args.length > 0 && args[0] !== null ? Number(args[0]) : Date.now();
      const d = new Date(毫秒);
      const 补 = (n: number, w = 2) => String(n).padStart(w, '0');
      const 模板 = args.length > 1 ? 转为文本(args[1]) : 'YYYY-MM-DD HH:mm:ss';
      return 模板
        .replace(/YYYY/g, String(d.getFullYear()))
        .replace(/MM/g, 补(d.getMonth() + 1))
        .replace(/DD/g, 补(d.getDate()))
        .replace(/HH/g, 补(d.getHours()))
        .replace(/mm/g, 补(d.getMinutes()))
        .replace(/ss/g, 补(d.getSeconds()))
        .replace(/SSS/g, 补(d.getMilliseconds(), 3));
    });
    定义('时间差', (args) => {
      const a = Number(args[0] ?? 0);
      const b = Number(args[1] ?? 0);
      return Math.abs(a - b);
    });

    /* ================= 0.5 标准库：集合运算 ================= */
    定义('去重', (args) => {
      const list = args[0];
      if (!Array.isArray(list)) throw 运行时错误('去重() 参数必须是列表', '', 0, 0);
      const 出: Zy值[] = [];
      for (const x of list) if (!出.some((y) => 深度相等(x, y))) 出.push(x);
      return 出;
    });
    定义('交集', (args) => {
      const a = args[0], b = args[1];
      if (!Array.isArray(a) || !Array.isArray(b)) throw 运行时错误('交集() 需要两个列表', '', 0, 0);
      return a.filter((x) => b.some((y) => 深度相等(x, y)));
    });
    定义('差集', (args) => {
      const a = args[0], b = args[1];
      if (!Array.isArray(a) || !Array.isArray(b)) throw 运行时错误('差集() 需要两个列表', '', 0, 0);
      return a.filter((x) => !b.some((y) => 深度相等(x, y)));
    });
    定义('并集', (args) => {
      const a = args[0], b = args[1];
      if (!Array.isArray(a) || !Array.isArray(b)) throw 运行时错误('并集() 需要两个列表', '', 0, 0);
      const 出: Zy值[] = [];
      for (const x of [...a, ...b]) if (!出.some((y) => 深度相等(x, y))) 出.push(x);
      return 出;
    });
    定义('映射', (args) => {
      const list = args[0];
      const fn = args[1];
      if (!Array.isArray(list)) throw 运行时错误('映射() 第一个参数必须是列表', '', 0, 0);
      return list.map((x) => this.调用值(fn, [x], 0, 0));
    });
    定义('筛选', (args) => {
      const list = args[0];
      const fn = args[1];
      if (!Array.isArray(list)) throw 运行时错误('筛选() 第一个参数必须是列表', '', 0, 0);
      return list.filter((x) => 真值(this.调用值(fn, [x], 0, 0)));
    });
    定义('归约', (args) => {
      const list = args[0];
      const fn = args[1];
      let acc = args.length > 2 ? args[2] : (Array.isArray(list) && list.length > 0 ? list[0] : null);
      const 起点 = args.length > 2 ? 0 : 1;
      if (!Array.isArray(list)) throw 运行时错误('归约() 第一个参数必须是列表', '', 0, 0);
      for (let i = 起点; i < list.length; i++) acc = this.调用值(fn, [acc, list[i]], 0, 0);
      return acc;
    });
    定义('分组', (args) => {
      const list = args[0];
      const fn = args[1];
      if (!Array.isArray(list)) throw 运行时错误('分组() 第一个参数必须是列表', '', 0, 0);
      const m = new Map<string, Zy值>();
      for (const x of list) {
        const k = 转为文本(this.调用值(fn, [x], 0, 0));
        const 组 = m.get(k);
        if (Array.isArray(组)) 组.push(x);
        else m.set(k, [x]);
      }
      return new ZyDict(m);
    });

    /* ================= 0.5 标准库：字符串补充 ================= */
    定义('分割限次', (args) => {
      const 串 = 转为文本(args[0] ?? '');
      const 分隔 = 转为文本(args[1] ?? '');
      const 次 = Math.max(1, Math.floor(Number(args[2] ?? 1)));
      if (分隔 === '') return Array.from(串);
      const 出: string[] = [];
      let 剩 = 串;
      for (let i = 0; i < 次 - 1; i++) {
        const k = 剩.indexOf(分隔);
        if (k < 0) break;
        出.push(剩.slice(0, k));
        剩 = 剩.slice(k + 分隔.length);
      }
      出.push(剩);
      return 出;
    });
    定义('修剪', (args) => 转为文本(args[0] ?? '').trim());
    定义('重复拼接', (args) => {
      const 串 = 转为文本(args[0] ?? '');
      const 次 = Math.max(0, Math.floor(Number(args[1] ?? 0)));
      return 串.repeat(次);
    });

    /* ================= 0.5 标准库补充：集合/字典/文本实用项 ================= */
    /* 实现放在 src/builtins/stdlib.ts；这里只做宿主适配与注册。 */
    const 宿主: 标准库宿主 = {
      建字典: (条目) => new ZyDict(new Map(条目 as [string, Zy值][])),
      是字典: (v) => v instanceof ZyDict,
      字典条目: (v) => Array.from((v as ZyDict).map.entries()),
      转文本: (v) => 转为文本(v as Zy值),
      可调用: (v) => v instanceof Zy函数 || (v !== null && typeof v === 'object' && ('内建' in v || '绑定方法' in v)),
      调用: (fn, 参数) => this.调用值(fn as Zy值, 参数 as Zy值[], 0, 0),
    };
    for (const { 名字, 实现 } of 创建补充内建(宿主)) {
      定义(名字, (args) => {
        try {
          return 实现(args) as Zy值;
        } catch (e) {
          if (e instanceof 标准库参数错误) throw 参数错误(e.message, '请检查参数类型与个数', 0, 0);
          throw e;
        }
      });
    }
  }

  /** 运行整个程序；传入 目标环境 时，程序在该环境中执行（用于导入模块） */
  运行(程序: 程序, 目标环境?: 环境): Zy值 {
    const env = 目标环境 ?? new 环境(this.global);
    try {
      for (const st of 程序.statements) this.执行语句(st, env);
    } catch (e) {
      if (e instanceof 返回信号 || e instanceof 跳出信号 || e instanceof 继续信号) {
        throw 运行时错误('「返回/跳出/继续」出现在函数或循环之外', '', 0, 0);
      }
      if (e instanceof 抛出信号) {
        /* 未捕获：抛出的若是语言级错误对象，保留其类型/位置；否则包装成用户错误 */
        if (e.value instanceof Zy错误) {
          throw new 中语错误({
            kind: '运行时错误', 类型: e.value.类型, 错误码: e.value.错误码,
            message: '未捕获的抛出：' + e.value.消息,
            line: e.value.行 || this.当前行, col: e.value.列 || this.当前列,
            sourcePath: e.value.文件 ?? this.sourcePath,
            fix: '用「尝试/捕获」捕获它，或删除抛出的语句',
          });
        }
        throw new 中语错误({
          kind: '运行时错误', 类型: '用户错误',
          message: '未捕获的抛出：' + 转为文本(e.value),
          line: this.当前行, col: this.当前列, sourcePath: this.sourcePath,
          fix: '用「尝试/捕获」捕获它，或删除抛出的语句',
        });
      }
      /* 运行时错误的行列若缺失，用最近执行位置补全（不覆盖已有精确定位）。 */
      if (e instanceof 中语错误) this.补位置(e);
      throw e;
    }
    return null;
  }

  // ---------- 语句 ----------
  private 执行语句(st: 语句, env: 环境): void {
    /* 记录位置：内层语句覆盖外层，异常时用最近一次位置补全行列。 */
    if (st.line) { this.当前行 = st.line; this.当前列 = st.col; }
    switch (st.kind) {
      case '表达式语句': this.求值(st.expr, env); return;
      case '变量定义': env.define(st.name, st.init ? this.求值(st.init, env) : null); return;
      case '赋值': env.set(st.name, this.求值(st.value, env)); return;
      case '复合赋值': return this.执行复合赋值(st, env);
      case '自增自减': return this.执行自增自减(st, env);
      case '返回': throw new 返回信号(st.value ? this.求值(st.value, env) : null);
      case '跳出': {
        if (this.loopDepth === 0) throw 运行时错误('「跳出」只能用于循环内', '', st.line, st.col);
        throw new 跳出信号();
      }
      case '继续': {
        if (this.loopDepth === 0) throw 运行时错误('「继续」只能用于循环内', '', st.line, st.col);
        throw new 继续信号();
      }
      case '抛出': {
        const 值 = st.value ? this.求值(st.value, env) : null;
        /* 错误对象补全抛出点位置（便于捕获后读取 e.行 / e.位置） */
        if (值 instanceof Zy错误) {
          if (!值.行) { 值.行 = st.line; 值.列 = st.col; }
          if (!值.文件) 值.文件 = this.sourcePath;
        }
        throw new 抛出信号(值);
      }
      case '函数定义': {
        env.define(st.name, new Zy函数(st.name, st.params, st.body, env));
        return;
      }
      case '断言': return this.执行断言(st, env);
      /* 其余分支拆到独立方法，保持本函数体积小以便 V8 优化。 */
      default: return this.执行复杂语句(st, env);
    }
  }

  /** 复合赋值（数字走快速路径）。 */
  private 执行复合赋值(st: { name: string; op: string; value: 表达式; line: number; col: number }, env: 环境): void {
    const 旧 = env.get(st.name);
    const 右 = this.求值(st.value, env);
    if (typeof 旧 === 'number' && typeof 右 === 'number') {
      const 新 = st.op === '加' ? 旧 + 右
        : st.op === '减' ? 旧 - 右
        : st.op === '乘' ? 旧 * 右
        : st.op === '除' ? 旧 / 右
        : st.op === '取余' ? 旧 % 右
        : this.二元运算(st.op, 旧, 右, st.line, st.col);
      env.set(st.name, 新);
      return;
    }
    env.set(st.name, this.二元运算(st.op, 旧, 右, st.line, st.col));
  }

  private 执行自增自减(st: { name: string; delta: number; line: number; col: number }, env: 环境): void {
    const 旧 = env.get(st.name);
    if (typeof 旧 !== 'number') throw 运行时错误('「自增/自减」只能用于数字变量', '', st.line, st.col);
    env.set(st.name, 旧 + st.delta);
  }

  private 执行断言(st: { cond: 表达式; message: 表达式 | null; line: number; col: number }, env: 环境): void {
    if (真值(this.求值(st.cond, env))) return;
    const 消息 = st.message ? 转为文本(this.求值(st.message, env)) : '断言失败';
    throw 运行时错误(消息, '检查断言条件是否应当成立', st.line, st.col);
  }

  /** 复杂语句（控制流/循环/异常/导入）。 */
  /** 复杂语句分派：只负责转发，保持本函数体积小以便 V8 优化。 */
  private 执行复杂语句(st: 语句, env: 环境): void {
    switch (st.kind) {
      case '赋值目标': {
        this.赋值到目标(st.target, this.求值(st.value, env), env);
        return;
      }
      case '对于': case '重复': case '选择': case '当':
      case '遍历': case '计数循环':
        return this.执行循环类(st, env);
      case '如果':
        return this.执行条件类(st, env);
      case '尝试': case '导入语句': case '导出语句': case '类定义':
        return this.执行异常与模块(st, env);
      default: {
        const never: never = st as never;
        throw 运行时错误('不支持的语句种类：' + String((never as { kind?: string }).kind), '', st.line, st.col);
      }
    }
  }

  /** 循环与选择（体积较大，单独成方法）。 */
  private 执行循环类(st: 语句, env: 环境): void {
    switch (st.kind) {
    case '对于': {
      const 循环环境 = new 环境(env);
      if (st.init) this.执行语句(st.init, 循环环境);
      this.loopDepth++;
      try {
        for (;;) {
          if (st.cond && !真值(this.求值(st.cond, 循环环境))) break;
          try { this.执行块(st.body, 循环环境); }
          catch (e) {
            if (e instanceof 继续信号) { /* 继续执行 update */ }
            else if (e instanceof 跳出信号) break;
            else throw e;
          }
          if (st.update) this.执行语句(st.update, 循环环境);
        }
      } finally { this.loopDepth--; }
      break;
    }
    case '重复': {
      this.loopDepth++;
      try {
        for (;;) {
          try { this.执行块(st.body, env); }
          catch (e) {
            if (e instanceof 继续信号) { /* 继续检查条件 */ }
            else if (e instanceof 跳出信号) break;
            else throw e;
          }
          if (真值(this.求值(st.until, env))) break;
        }
      } finally { this.loopDepth--; }
      break;
    }
    case '选择': {
      const 目标 = this.求值(st.value, env);
      let 命中 = false;
      for (const cs of st.cases) {
        if (深度相等(目标, this.求值(cs.value, env))) {
          this.执行块(cs.body, env);
          命中 = true;
          break;
        }
      }
      if (!命中 && st.defaultBody) this.执行块(st.defaultBody, env);
      break;
    }
    case '当': {
      this.loopDepth++;
      try {
        while (真值(this.求值(st.cond, env))) {
          try { this.执行块(st.body, env); }
          catch (e) {
            if (e instanceof 继续信号) continue;
            if (e instanceof 跳出信号) break;
            throw e;
          }
        }
      } finally { this.loopDepth--; }
      break;
    }
    case '遍历': {
      const 可迭代 = this.求值(st.iterable, env);
      const 项集合 = this.解包迭代(可迭代, st.line, st.col);
      this.loopDepth++;
      try {
        for (const 项 of 项集合) {
          const 内层 = new 环境(env);
          内层.define(st.item, 项);
          try { this.执行块(st.body, 内层); }
          catch (e) {
            if (e instanceof 继续信号) continue;
            if (e instanceof 跳出信号) break;
            throw e;
          }
        }
      } finally { this.loopDepth--; }
      break;
    }
    case '计数循环': {
      const 次数 = this.求值(st.times, env);
      if (!是数字(次数)) throw 运行时错误('循环次数必须是数字', '', st.line, st.col);
      const count = Math.max(0, Math.floor(次数));
      this.loopDepth++;
      try {
        for (let i = 1; i <= count; i++) {
          const 内层 = new 环境(env);
          内层.define('次数', i); // ADR-011：隐式变量 次数（1 起）
          try { this.执行块(st.body, 内层); }
          catch (e) {
            if (e instanceof 继续信号) continue;
            if (e instanceof 跳出信号) break;
            throw e;
          }
        }
      } finally { this.loopDepth--; }
      break;
    }
      default: throw 运行时错误('内部错误：非循环类语句', '', st.line, st.col);
    }
  }

  /** 条件分支。 */
  private 执行条件类(st: 语句, env: 环境): void {
    switch (st.kind) {
    case '如果': {
      for (const br of st.branches) {
        if (真值(this.求值(br.cond, env))) { this.执行块(br.body, env); return; }
      }
      if (st.elseBody) this.执行块(st.elseBody, env);
      break;
    }
      default: throw 运行时错误('内部错误：非条件类语句', '', st.line, st.col);
    }
  }

  /** 异常与模块。 */
  private 执行异常与模块(st: 语句, env: 环境): void {
    switch (st.kind) {
    case '尝试': {
      this.tryDepth++;
      try {
        this.执行块(st.body, env);
      } catch (e) {
        /* 统一转成「抛出值 + 细分类型」：语言级错误对象 / 裸抛出值 / 宿主中语错误 */
        let 抛出值: Zy值;
        let 细分类型: 错误类型 | null = null;
        let 是抛出 = false;
        if (e instanceof 抛出信号) {
          抛出值 = e.value; 是抛出 = true;
          if (e.value instanceof Zy错误) {
            细分类型 = e.value.类型;
            /* 内建「抛出错误」直接抛信号，位置在捕获点补全 */
            if (!e.value.行) { e.value.行 = this.当前行; e.value.列 = this.当前列; }
            if (!e.value.文件) e.value.文件 = this.sourcePath;
          } else {
            细分类型 = null;
          }
        } else if (e instanceof 中语错误) {
          // 运行时错误也可被捕获（如 未定义变量）：包装成错误对象，保留类型/位置
          this.补位置(e);
          抛出值 = 转错误对象(e);
          细分类型 = e.类型;
        } else {
          throw e;
        }
        let 处理 = false;
        for (const h of st.handlers) {
          if (!this.捕获匹配(h.typeName, 细分类型, 是抛出)) continue;
          const 内层 = new 环境(env);
          内层.define(h.name, 抛出值);
          this.执行块(h.body, 内层);
          处理 = true;
          break;
        }
        if (!处理) throw e;
      } finally {
        this.tryDepth--;
        if (st.finallyBody) this.执行块(st.finallyBody, env);
      }
      break;
    }
    case '导入语句': {
      const 定义 = this.导入模块(st.path, st.alias, st.exports, st.line, st.col);
      const 名字 = st.alias ?? 取命名空间名(st.path);
      const 命名空间 = new ZyDict(new Map());
      命名空间.是模块命名空间 = true;
      for (const [k, v] of 定义) 命名空间.map.set(k, v);
      env.define(名字, 命名空间);
      break;
    }
    case '导出语句': {
      /* 导出声明只影响模块可见性（解析期已汇总），这里仍需执行其声明的定义 */
      if (st.declaration) this.执行语句(st.declaration, env);
      break;
    }
    case '类定义': return this.执行类定义(st, env);
      default: throw 运行时错误('内部错误：非异常/模块语句', '', st.line, st.col);
    }
  }

  /** 运行时错误若没有行列，用最近一次执行位置补全（保持已有精确定位不变）。 */
  private 补位置(e: 中语错误): void {
    if (!e.line && this.当前行) {
      e.line = this.当前行;
      e.col = this.当前列;
      if (!e.sourcePath) e.sourcePath = this.sourcePath;
    }
  }

  /**
   * 捕获子句是否匹配本次异常。
   * 未写类型（`捕获 e`）捕一切 —— 保持历史行为；
   * 写了类型（`捕获 类型错误 e`）只捕错误对象类型相同者；
   * 裸值抛出（`抛出 "文本"`）没有类型，只被无类型子句捕获。
   */
  private 捕获匹配(声明类型: string | null, 实际类型: 错误类型 | null, 是抛出: boolean): boolean {
    if (声明类型 === null) return true;
    if (实际类型 !== null) return 声明类型 === 实际类型;
    /* 裸值抛出：允许「捕获 用户错误 e」兜底 */
    return 是抛出 && 声明类型 === '用户错误';
  }

  private 执行块(块: 语句[], env: 环境): void {
    /* 下标循环比 for..of 略快，且避免迭代器分配。 */
    for (let i = 0, n = 块.length; i < n; i++) this.执行语句(块[i], env);
  }

  /**
   * 执行类定义：把类体里的 函数定义 收进方法表，绑定到当前环境。
   * 名为「初始化」的方法即构造器；支持 类 子 继承 父：。
   */
  private 执行类定义(st: { name: string; parent: string | null; body: 语句[]; line: number; col: number }, env: 环境): void {
    let 父类: Zy类 | null = null;
    if (st.parent !== null) {
      let 父值: Zy值 | unknown;
      try { 父值 = env.get(st.parent); }
      catch { 父值 = undefined; }
      if (!(父值 instanceof Zy类)) {
        throw 运行时错误(
          '父类「' + st.parent + '」不存在或不是类',
          '请先定义父类（类 父：…），并让子类声明出现在父类之后',
          st.line, st.col,
        );
      }
      父类 = 父值;
    }
    const 方法表 = new Map<string, Zy函数>();
    for (const m of st.body) {
      if (m.kind !== '函数定义') {
        throw 运行时错误('类体中只能定义方法（函数）', '把语句移出类体，或写成 函数 方法名(…)：', m.line, m.col);
      }
      /* 方法闭包为定义处的环境；调用时再注入「自我」。 */
      方法表.set(m.name, new Zy函数(m.name, m.params, m.body, env));
    }
    env.define(st.name, new Zy类(st.name, 方法表, 父类));
  }

  private 解包迭代(v: Zy值, line: number, col: number): Zy值[] {
    if (Array.isArray(v)) return v;
    if (typeof v === 'string') return Array.from(v);
    if (v instanceof ZyDict) return Array.from(v.map.values());
    if (v instanceof Zy函数) throw 运行时错误('不能遍历函数', '', line, col);
    if (v === null || v === undefined) return [];
    throw 运行时错误('不可迭代的值', '遍历需要列表、文本或字典', line, col);
  }

  private 赋值到目标(target: 表达式, v: Zy值, env: 环境): void {
    if (target.kind === '标识符') { env.set(target.name, v); return; }
    if (target.kind === '索引') {
      const obj = this.求值(target.obj, env);
      const idx = this.求值(target.index, env);
      if (Array.isArray(obj)) {
        if (!是数字(idx)) throw 运行时错误('列表下标必须是数字', '', target.line, target.col);
        const i = Math.floor(idx);
        if (i < 0 || i >= obj.length) throw 运行时错误('列表下标越界：' + i, '', target.line, target.col);
        obj[i] = v;
        return;
      }
      if (obj instanceof ZyDict) {
        obj.map.set(转为文本(idx), v);
        return;
      }
      throw 运行时错误('索引赋值目标必须是列表或字典', '', target.line, target.col);
    }
    if (target.kind === '属性') {
      const obj = this.求值(target.obj, env);
      if (obj instanceof Zy实例) { obj.fields.set(target.name, v); return; }
      if (obj instanceof ZyDict) { obj.map.set(target.name, v); return; }
      throw 运行时错误('属性赋值目标必须支持属性', '', target.line, target.col);
    }
    throw 运行时错误('不支持的赋值目标', '', target.line, target.col);
  }

  // ---------- 表达式 ----------
  private 求值(e: 表达式, env: 环境): Zy值 {
    /* 快路径：字面量与变量读取占绝大多数，放在最前面。 */
    if (e.line) { this.当前行 = e.line; this.当前列 = e.col; }
    switch (e.kind) {
      case '整数': return e.value;
      case '小数': return e.value;
      case '文本': return e.value;
      case '标识符': {
        const v = env.get(e.name);
        return v;
      }
      case '真': return true;
      case '假': return false;
      case '空': return null;
      case '自我': {
        try { return env.get('自我'); }
        catch { throw 运行时错误('「自我」只能在类方法中使用', '在函数外或普通函数里不能使用 自我', e.line, e.col); }
      }
      case '二元': return this.求值二元(e, env);
      case '调用': return this.求值调用(e, env);
      case '三元': return 真值(this.求值(e.cond, env)) ? this.求值(e.then, env) : this.求值(e.else, env);
      default: return this.求值复杂(e, env);
    }
  }

  /** 二元表达式（数字走内联快路径）。 */
  private 求值二元(e: { op: string; left: 表达式; right: 表达式; line: number; col: number }, env: 环境): Zy值 {
    const l = this.求值(e.left, env);
    const r = this.求值(e.right, env);
    if (typeof l === 'number' && typeof r === 'number') {
      switch (e.op) {
        case '加': return l + r;
        case '减': return l - r;
        case '乘': return l * r;
        case '除': return l / r;
        case '取余': return l % r;
        case '小于': return l < r;
        case '大于': return l > r;
        case '小于等于': return l <= r;
        case '大于等于': return l >= r;
        case '等于': return l === r;
        case '不等于': return l !== r;
        case '位且': return l & r;
        case '位或': return l | r;
        case '位异或': return l ^ r;
        case '左移': return l << r;
        case '右移': return l >> r;
      }
    }
    return this.二元运算(e.op, l, r, e.line, e.col);
  }

  /** 函数/内建调用。 */
  private 求值调用(e: { callee: 表达式; args: 表达式[]; line: number; col: number }, env: 环境): Zy值 {
    /* 实例.方法(...)：优先查方法表，避免与同名字段冲突。 */
    if (e.callee.kind === '属性') {
      const obj = this.求值(e.callee.obj, env);
      if (obj instanceof Zy实例) {
        const 方法 = obj.cls.找方法(e.callee.name);
        if (方法 !== null) {
          const 参数表0 = e.args;
          const 实参0 = new Array<Zy值>(参数表0.length);
          for (let k = 0; k < 参数表0.length; k++) 实参0[k] = this.求值(参数表0[k], env);
          return this.调用函数(方法, 实参0, e.line, e.col, obj);
        }
      }
    }
    const callee = this.求值(e.callee, env);
    const 参数表 = e.args;
    const 实参 = new Array<Zy值>(参数表.length);
    for (let k = 0; k < 参数表.length; k++) 实参[k] = this.求值(参数表[k], env);
    if (callee instanceof Zy类) return this.构造实例(callee, 实参, e.line, e.col);
    if (callee instanceof Zy函数) return this.调用函数(callee, 实参, e.line, e.col);
    if (callee !== null && typeof callee === 'object' && '绑定方法' in callee) {
      const 绑 = callee as unknown as { 绑定方法: true; fn: Zy函数; 接收者: Zy实例 };
      return this.调用函数(绑.fn, 实参, e.line, e.col, 绑.接收者);
    }
    if (callee !== null && typeof callee === 'object' && '内建' in callee && (callee as { 内建: boolean }).内建) {
      return (callee as { fn: (a: Zy值[]) => Zy值 }).fn(实参);
    }
    throw 运行时错误('无法调用：' + 转为文本(callee), '「' + (e.callee.kind === '标识符' ? (e.callee as { name: string }).name : '表达式') + '」不是函数', e.line, e.col);
  }

  /** 其余表达式（列表/字典/插值/索引/属性/一元/三元/自我）。 */
  private 求值复杂(e: 表达式, env: 环境): Zy值 {
    switch (e.kind) {
      case '列表': {
        const out: Zy值[] = [];
        for (const el of e.elements) out.push(this.求值(el, env));
        return out;
      }
      case '字典': {
        const m = new Map<string, Zy值>();
        for (const en of e.entries) m.set(转为文本(this.求值(en.key, env)), this.求值(en.value, env));
        return new ZyDict(m);
      }
      case '插值': {
        let s = '';
        for (const p of e.parts) {
          if (typeof p === 'string') s += p;
          else s += 转为文本(this.求值(p, env));
        }
        return s;
      }
      case '调用': {
        const callee = this.求值(e.callee, env);
        const 实参: Zy值[] = [];
        for (const a of e.args) 实参.push(this.求值(a, env));
        if (callee instanceof Zy类) return this.构造实例(callee, 实参, e.line, e.col);
        if (callee instanceof Zy函数) return this.调用函数(callee, 实参, e.line, e.col);
        if (callee !== null && typeof callee === 'object' && '绑定方法' in callee) {
          const 绑 = callee as unknown as { 绑定方法: true; fn: Zy函数; 接收者: Zy实例 };
          return this.调用函数(绑.fn, 实参, e.line, e.col, 绑.接收者);
        }
        if (callee !== null && typeof callee === 'object' && '内建' in callee && (callee as { 内建: boolean }).内建) {
          return (callee as { fn: (a: Zy值[]) => Zy值 }).fn(实参);
        }
        throw 运行时错误('无法调用：' + 转为文本(callee), '「' + (e.callee.kind === '标识符' ? (e.callee as { name: string }).name : '表达式') + '」不是函数', e.line, e.col);
      }
      case '索引': {
        const obj = this.求值(e.obj, env);
        const idx = this.求值(e.index, env);
        if (Array.isArray(obj)) {
          if (!是数字(idx)) throw 运行时错误('列表下标必须是数字', '', e.line, e.col);
          const i = Math.floor(idx);
          if (i < 0 || i >= obj.length) throw 运行时错误('列表下标越界：' + i + '（长度 ' + obj.length + '）', '', e.line, e.col);
          return obj[i];
        }
        if (obj instanceof ZyDict) {
          const k = 转为文本(idx);
          return obj.map.has(k) ? obj.map.get(k)! : null;
        }
        if (typeof obj === 'string') {
          if (!是数字(idx)) throw 运行时错误('字符串下标必须是数字', '', e.line, e.col);
          const i = Math.floor(idx);
          if (i < 0 || i >= obj.length) throw 运行时错误('字符串下标越界：' + i, '', e.line, e.col);
          return obj[i];
        }
        throw 运行时错误('无法索引的值', '', e.line, e.col);
      }
      case '属性': {
        const obj = this.求值(e.obj, env);
        if (obj instanceof Zy实例) {
          if (obj.fields.has(e.name)) return obj.fields.get(e.name)!;
          const 方法 = obj.cls.找方法(e.name);
          if (方法 !== null) return { 绑定方法: true, fn: 方法, 接收者: obj } as unknown as Zy值;
          throw 运行时错误('实例「' + obj.cls.name + '」没有属性或方法「' + e.name + '」', '检查拼写，或先在 初始化 里赋值该字段', e.line, e.col);
        }
        if (obj instanceof ZyDict && obj.map.has(e.name)) return obj.map.get(e.name)!;
        /* 模块命名空间：访问未导出名报「模块错误」，提示需用「导出」标记。 */
        if (obj instanceof ZyDict && obj.是模块命名空间) {
          throw 模块错误(
            '模块未导出「' + e.name + '」',
            '该名字不在模块的导出列表中；如需使用，请在模块里用「导出」标记它',
            e.line, e.col,
          );
        }
        if (obj instanceof Zy错误) {
          const 字段值 = obj.字段(e.name);
          if (字段值 !== null || e.name === '文件') return 字段值;
          throw 键错误('错误对象没有属性「' + e.name + '」', '可用属性：类型、消息、位置、行、列、文件、错误码、详情', e.line, e.col);
        }
        throw 运行时错误('对象没有属性「' + e.name + '」', '', e.line, e.col);
      }
      case '一元': {
        const v = this.求值(e.operand, env);
        if (e.op === '取负') {
          if (!是数字(v)) throw 运行时错误('取负只支持数字', '', e.line, e.col);
          return -v;
        }
        if (e.op === '位非') {
          if (!是数字(v)) throw 运行时错误('「位非」只支持数字', '', e.line, e.col);
          return ~v;
        }
        return !真值(v);
      }
      case '二元': {
        const 左式 = e.left, 右式 = e.right;
        const l = this.求值(左式, env);
        const r = this.求值(右式, env);
        if (typeof l === 'number' && typeof r === 'number') {
          switch (e.op) {
            case '加': return l + r;
            case '减': return l - r;
            case '乘': return l * r;
            case '除': return l / r;
            case '取余': return l % r;
            case '小于': return l < r;
            case '大于': return l > r;
            case '小于等于': return l <= r;
            case '大于等于': return l >= r;
            case '等于': return l === r;
            case '不等于': return l !== r;
            case '位且': return l & r;
            case '位或': return l | r;
            case '位异或': return l ^ r;
            case '左移': return l << r;
            case '右移': return l >> r;
          }
        }
        return this.二元运算(e.op, l, r, e.line, e.col);
      }
      default: {
        const never: never = e as never;
        throw 运行时错误('不支持的表达式种类：' + String((never as { kind?: string }).kind), '', e.line, e.col);
      }
    }
  }


  /** 二元运算（供 二元 表达式与复合赋值共用） */
  private 二元运算(op: string, l: Zy值, r: Zy值, line: number, col: number): Zy值 {
    const e = { line, col };
    switch (op) {
      case '加':
        if (是数字(l) && 是数字(r)) return l + r;
        if (Array.isArray(l) && Array.isArray(r)) return [...l, ...r];
        return 转为文本(l) + 转为文本(r);
      case '减':
        if (是数字(l) && 是数字(r)) return l - r;
        throw 运行时错误('「减」只支持数字', '', e.line, e.col);
      case '乘':
        if (是数字(l) && 是数字(r)) return l * r;
        throw 运行时错误('「乘」只支持数字', '', e.line, e.col);
      case '除':
        if (是数字(l) && 是数字(r)) return l / r;
        throw 运行时错误('「除」只支持数字', '', e.line, e.col);
      case '取余':
        if (是数字(l) && 是数字(r)) return l % r;
        throw 运行时错误('「取余」只支持数字', '', e.line, e.col);
      case '位且': case '位或': case '位异或': case '左移': case '右移': {
        if (!是数字(l) || !是数字(r)) throw 运行时错误('「' + op + '」只支持数字', '', e.line, e.col);
        if (op === '位且') return l & r;
        if (op === '位或') return l | r;
        if (op === '位异或') return l ^ r;
        if (op === '左移') return l << r;
        return l >> r;
      }
      case '等于': return 深度相等(l, r);
      case '不等于': return !深度相等(l, r);
      case '小于':
        if (是数字(l) && 是数字(r)) return l < r;
        if (是文本(l) && 是文本(r)) return l < r;
        throw 运行时错误('「小于」只支持数字或文本', '', e.line, e.col);
      case '大于':
        if (是数字(l) && 是数字(r)) return l > r;
        if (是文本(l) && 是文本(r)) return l > r;
        throw 运行时错误('「大于」只支持数字或文本', '', e.line, e.col);
      case '小于等于':
        if (是数字(l) && 是数字(r)) return l <= r;
        if (是文本(l) && 是文本(r)) return l <= r;
        throw 运行时错误('「小于等于」只支持数字或文本', '', e.line, e.col);
      case '大于等于':
        if (是数字(l) && 是数字(r)) return l >= r;
        if (是文本(l) && 是文本(r)) return l >= r;
        throw 运行时错误('「大于等于」只支持数字或文本', '', e.line, e.col);
      case '且': return 真值(l) && 真值(r);
      case '或': return 真值(l) || 真值(r);
      case '属于': {
        // 值 属于 列表 / 字典（键）/ 文本（子串）
        if (Array.isArray(r)) return r.some((x) => 深度相等(x, l));
        if (r instanceof ZyDict) return r.map.has(转为文本(l));
        if (是文本(r)) return 是文本(l) && r.includes(l);
        throw 运行时错误('「属于」的右侧必须是列表、字典或文本', '', e.line, e.col);
      }
      default: throw 运行时错误('未知运算符：' + op, '', e.line, e.col);
    }
  }

  /** 构造实例：新建对象 → 绑定 自我 → 执行 初始化 构造器。 */
  private 构造实例(cls: Zy类, 实参: Zy值[], line: number, col: number): Zy值 {
    const 实例 = new Zy实例(cls);
    const 构造器 = cls.找方法('初始化');
    if (构造器 !== null) {
      this.调用函数(构造器, 实参, line, col, 实例);
    } else if (实参.length > 0) {
      throw 运行时错误('类「' + cls.name + '」没有 初始化 构造器，却传入了 ' + 实参.length + ' 个参数', '要么定义 函数 初始化(…)，要么不传参', line, col);
    }
    return 实例;
  }

  /**
   * 调用函数。传 自我实例 时按方法调用处理：作用域里额外绑定「自我」。
   */
  private 调用函数(f: Zy函数, 实参: Zy值[], line: number, col: number, 自我实例?: Zy实例): Zy值 {
    const env = new 环境(f.closure);
    if (自我实例 !== undefined) env.define('自我', 自我实例);
    /* 参数绑定：常见「数量刚好、无默认值/变参」情况走直通路径。 */
    const 形参 = f.params;
    const n = 形参.length;
    if (n === 实参.length) {
      let 需慢路径 = false;
      for (let k = 0; k < n; k++) {
        const pk = 形参[k];
        if (pk.hasDefault || pk.variadic) { 需慢路径 = true; break; }
        env.define(pk.name, 实参[k]);
      }
      if (!需慢路径) return this.执行函数体(f, env);
    }
    let i = 0;
    for (let k = 0; k < n; k++) {
      const p = 形参[k];
      if (p.variadic) {
        env.define(p.name, 实参.slice(i));
        i = 实参.length;
        continue;
      }
      if (i < 实参.length) { env.define(p.name, 实参[i]); i++; }
      else if (p.hasDefault) { env.define(p.name, p.default ? this.求值(p.default, env) : null); }
      else {
        // 查看后续是否有可变参数兜底
        let 后面有变参 = false;
        for (let j = k + 1; j < n; j++) if (形参[j].variadic) { 后面有变参 = true; break; }
        if (后面有变参) env.define(p.name, null);
        else throw 运行时错误('函数「' + f.name + '」缺少参数「' + p.name + '」', '', line, col);
      }
    }
    return this.执行函数体(f, env);
  }

  /** 调用任意可调用值（供 映射/筛选/归约/分组 等高阶内建使用）。 */
  private 调用值(fn: Zy值, 实参: Zy值[], line: number, col: number): Zy值 {
    if (fn instanceof Zy函数) return this.调用函数(fn, 实参, line, col);
    if (fn !== null && typeof fn === 'object' && '内建' in fn && (fn as { 内建: boolean }).内建) {
      return (fn as { fn: (a: Zy值[]) => Zy值 }).fn(实参);
    }
    if (fn !== null && typeof fn === 'object' && '绑定方法' in fn) {
      const 绑 = fn as unknown as { 绑定方法: true; fn: Zy函数; 接收者: Zy实例 };
      return this.调用函数(绑.fn, 实参, line, col, 绑.接收者);
    }
    throw 运行时错误('该值不可调用', '高阶函数需要传入函数', line, col);
  }

  /** 执行函数体并处理 return 信号（从 调用函数 拆出，便于复用）。 */
  private 执行函数体(f: Zy函数, env: 环境): Zy值 {
    try {
      this.执行块(f.body, env);
    } catch (e) {
      if (e instanceof 返回信号) return e.value;
      throw e;
    }
    return null;
  }
}

/** 便捷入口：解析并运行源码字符串 */
export function 运行源码(src: string, opts: 运行选项 = {}, sourcePath: string | null = null): Zy值 {
  const toks = tokenize(src, sourcePath);
  const 程序 = parseProgram(toks, sourcePath);
  return new 解释器({ ...opts, sourcePath }).运行(程序);
}
