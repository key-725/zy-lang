/**
 * 中语树遍历解释器（M3 核心）。
 * 值模型：数字 | 文本 | 布尔 | 空 | 列表 | 字典 | 函数
 * 控制流：返回/跳出/继续/抛出 用信号类实现非局部跳转。
 * 异常：抛出 → 抛出信号；尝试/捕获 捕获信号，未捕获则转为 中语错误 上抛。
 */
import * as fs from 'node:fs';
import type { 程序, 语句, 表达式 } from '../ast/ast.ts';
import { 中语错误, 运行时错误 } from '../errors.ts';
import { tokenize } from '../lexer/lexer.ts';
import { parseProgram } from '../parser/parser.ts';

// ---------- 值模型 ----------
export type Zy值 = number | string | boolean | null | Zy值[] | ZyDict | Zy函数;

export class ZyDict {
  map: Map<string, Zy值>;
  constructor(map: Map<string, Zy值> = new Map()) { this.map = map; }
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

// ---------- 环境（作用域链） ----------
export class 环境 {
  vars = new Map<string, Zy值 | 内建函数包装>();
  parent: 环境 | null;
  constructor(parent: 环境 | null = null) { this.parent = parent; }

  has(name: string): boolean {
    return this.vars.has(name) || (this.parent != null && this.parent.has(name));
  }
  get(name: string): Zy值 | 内建函数包装 {
    if (this.vars.has(name)) return this.vars.get(name)!;
    if (this.parent != null) return this.parent.get(name);
    throw 运行时错误('未定义变量：' + name, '请先用「变量」声明它，或检查拼写', 0, 0);
  }
  set(name: string, v: Zy值): void {
    if (this.vars.has(name)) { this.vars.set(name, v); return; }
    if (this.parent != null) { this.parent.set(name, v); return; }
    throw 运行时错误('未定义变量：' + name, '请先用「变量」声明它，或检查拼写', 0, 0);
  }
  define(name: string, v: Zy值 | 内建函数包装): void { this.vars.set(name, v); }
}

type 内建函数包装 = { 内建: true; 名字: string; fn: (args: Zy值[]) => Zy值 };

// ---------- 信号 ----------
class 返回信号 { value: Zy值; constructor(v: Zy值) { this.value = v; } }
class 跳出信号 { }
class 继续信号 { }
class 抛出信号 { value: Zy值; constructor(v: Zy值) { this.value = v; } }

// ---------- 运行选项 ----------
export interface 运行选项 {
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
  return false;
}

// ---------- 解释器 ----------
export class 解释器 {
  private global: 环境;
  private 输出: (文本: string) => void;
  private 输入: () => string;
  private cwd: string;
  private loopDepth = 0;
  private tryDepth = 0;

  constructor(opts: 运行选项 = {}) {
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
  }

  /** 运行整个程序 */
  运行(程序: 程序): Zy值 {
    const env = new 环境(this.global);
    try {
      for (const st of 程序.statements) this.执行语句(st, env);
    } catch (e) {
      if (e instanceof 返回信号 || e instanceof 跳出信号 || e instanceof 继续信号) {
        throw 运行时错误('「返回/跳出/继续」出现在函数或循环之外', '', 0, 0);
      }
      if (e instanceof 抛出信号) {
        throw 运行时错误('未捕获的抛出：' + 转为文本(e.value), '', 0, 0);
      }
      throw e;
    }
    return null;
  }

  // ---------- 语句 ----------
  private 执行语句(st: 语句, env: 环境): void {
    switch (st.kind) {
      case '表达式语句': this.求值(st.expr, env); break;
      case '变量定义': env.define(st.name, st.init ? this.求值(st.init, env) : null); break;
      case '赋值': env.set(st.name, this.求值(st.value, env)); break;
      case '赋值目标': {
        const v = this.求值(st.value, env);
        this.赋值到目标(st.target, v, env);
        break;
      }
      case '返回': throw new 返回信号(st.value ? this.求值(st.value, env) : null);
      case '跳出': {
        if (this.loopDepth === 0) throw 运行时错误('「跳出」只能用于循环内', '', st.line, st.col);
        throw new 跳出信号();
      }
      case '继续': {
        if (this.loopDepth === 0) throw 运行时错误('「继续」只能用于循环内', '', st.line, st.col);
        throw new 继续信号();
      }
      case '抛出': throw new 抛出信号(st.value ? this.求值(st.value, env) : null);
      case '如果': {
        for (const br of st.branches) {
          if (真值(this.求值(br.cond, env))) { this.执行块(br.body, env); return; }
        }
        if (st.elseBody) this.执行块(st.elseBody, env);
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
      case '函数定义': {
        const f = new Zy函数(st.name, st.params, st.body, env);
        env.define(st.name, f);
        break;
      }
      case '尝试': {
        this.tryDepth++;
        try {
          this.执行块(st.body, env);
        } catch (e) {
          if (e instanceof 抛出信号) {
            let 处理 = false;
            for (const h of st.handlers) {
              const 内层 = new 环境(env);
              内层.define(h.name, e.value);
              this.执行块(h.body, 内层);
              处理 = true;
              break;
            }
            if (!处理) throw e;
          } else if (e instanceof 中语错误) {
            // 运行时错误也可被捕获（如 未定义变量）
            let 处理 = false;
            for (const h of st.handlers) {
              const 内层 = new 环境(env);
              内层.define(h.name, e.message);
              this.执行块(h.body, 内层);
              处理 = true;
              break;
            }
            if (!处理) throw e;
          } else {
            throw e;
          }
        } finally {
          this.tryDepth--;
          if (st.finallyBody) this.执行块(st.finallyBody, env);
        }
        break;
      }
      case '导入语句': {
        // M4 里程碑实现导入；当前给出明确错误
        throw 运行时错误('导入功能将在后续版本支持', '先去掉导入语句', st.line, st.col);
      }
      case '类定义': {
        // M4 里程碑实现类；当前给出明确错误
        throw 运行时错误('类定义将在后续版本支持', '先去掉类定义', st.line, st.col);
      }
      default: {
        const never: never = st as never;
        throw 运行时错误('不支持的语句种类：' + String((never as { kind?: string }).kind), '', st.line, st.col);
      }
    }
  }

  private 执行块(块: 语句[], env: 环境): void {
    for (const s of 块) this.执行语句(s, env);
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
      if (obj instanceof ZyDict) { obj.map.set(target.name, v); return; }
      throw 运行时错误('属性赋值目标必须支持属性', '', target.line, target.col);
    }
    throw 运行时错误('不支持的赋值目标', '', target.line, target.col);
  }

  // ---------- 表达式 ----------
  private 求值(e: 表达式, env: 环境): Zy值 {
    switch (e.kind) {
      case '整数': return e.value;
      case '小数': return e.value;
      case '文本': return e.value;
      case '真': return true;
      case '假': return false;
      case '空': return null;
      case '自我': throw 运行时错误('「自我」只能在类方法中使用', '', e.line, e.col);
      case '标识符': {
        const v = env.get(e.name);
        if (v instanceof Zy函数) return v;
        return v;
      }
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
        if (callee instanceof Zy函数) return this.调用函数(callee, 实参, e.line, e.col);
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
        if (obj instanceof ZyDict && obj.map.has(e.name)) return obj.map.get(e.name)!;
        throw 运行时错误('对象没有属性「' + e.name + '」', '', e.line, e.col);
      }
      case '一元': {
        const v = this.求值(e.operand, env);
        if (e.op === '取负') {
          if (!是数字(v)) throw 运行时错误('取负只支持数字', '', e.line, e.col);
          return -v;
        }
        return !真值(v);
      }
      case '二元': return this.二元(e, env);
      default: {
        const never: never = e as never;
        throw 运行时错误('不支持的表达式种类：' + String((never as { kind?: string }).kind), '', e.line, e.col);
      }
    }
  }

  private 二元(e: { op: string; left: 表达式; right: 表达式; line: number; col: number }, env: 环境): Zy值 {
    const l = this.求值(e.left, env);
    const r = this.求值(e.right, env);
    switch (e.op) {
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
      default: throw 运行时错误('未知运算符：' + e.op, '', e.line, e.col);
    }
  }

  private 调用函数(f: Zy函数, 实参: Zy值[], line: number, col: number): Zy值 {
    const env = new 环境(f.closure);
    let i = 0;
    for (const p of f.params) {
      if (p.variadic) {
        env.define(p.name, 实参.slice(i));
        i = 实参.length;
        continue;
      }
      if (i < 实参.length) { env.define(p.name, 实参[i]); i++; }
      else if (p.hasDefault) { env.define(p.name, p.default ? this.求值(p.default, env) : null); }
      else {
        // 查看后续是否有可变参数兜底
        const 后面有变参 = f.params.some((x, j) => x.variadic && j > f.params.indexOf(p));
        if (后面有变参) env.define(p.name, null);
        else throw 运行时错误('函数「' + f.name + '」缺少参数「' + p.name + '」', '', line, col);
      }
    }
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
  return new 解释器(opts).运行(程序);
}
