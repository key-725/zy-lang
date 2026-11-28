/**
 * 中语 → C 代码生成器（原生编译后端）。
 *
 * 把 AST 翻译成 C 源码，配合 zy_rt.h 运行时，用 MSVC 编译成原生 exe。
 * 产物特点：体积约 100 KB、零依赖、启动快（无解释器）。
 */

import type { 程序, 语句, 表达式, 参数定义 } from '../../ast/ast.ts';
import { KEYWORDS } from '../../langdef/tokens.ts';

export interface 生成选项 {
  /** 程序名（用于日志） */
  名称?: string;
}

/** C 标识符转义：中语标识符直接可用（UTF-8），但需避开 C 关键字 */
const C关键字 = new Set([
  'auto','break','case','char','const','continue','default','do','double','else','enum',
  'extern','float','for','goto','if','inline','int','long','register','restrict','return',
  'short','signed','sizeof','static','struct','switch','typedef','union','unsigned','void',
  'volatile','while','bool','true','false','NULL',
]);

let 临时计数 = 0;
let 函数表: Map<string, 参数定义[]> = new Map();
let 需要代码: string[] = [];

/** 生成唯一临时变量名 */
function 新临时(前缀 = "t"): string {
  return "zy_" + 前缀 + "_" + (临时计数++);
}

/** 中语标识符 → C 标识符 */
function C名(名字: string): string {
  if (C关键字.has(名字)) return "zy_" + 名字 + "_";
  return 名字;
}

/** C 字符串字面量转义 */
function C串(s: string): string {
  const 部件: string[] = [];
  for (const ch of s) {
    const 码 = ch.codePointAt(0)!;
    if (ch === "\\") 部件.push("\\\\");
    else if (ch === '"') 部件.push('\\"');
    else if (ch === "\n") 部件.push("\\n");
    else if (ch === "\r") 部件.push("\\r");
    else if (ch === "\t") 部件.push("\\t");
    else if (码 < 0x20) 部件.push("\\x" + 码.toString(16).padStart(2, "0"));
    else 部件.push(ch);
  }
  return '"' + 部件.join("") + '"';
}

/** 生成 C 表达式（返回 C 代码字符串，值类型为 ZyVal） */
function 生成表达式(e: 表达式): string {
  switch (e.kind) {
    case "整数": return "zy_num(" + e.value + ".0)";
    case "小数": return "zy_num(" + e.value + ")";
    case "文本": return "zy_str(" + C串(e.value) + ")";
    case "真": return "zy_bool(1)";
    case "假": return "zy_bool(0)";
    case "空": return "zy_null()";
    case "标识符": return C名(e.name);
    case "自我": return "zy_self";

    case "插值": {
      const 部件: string[] = [];
      for (const p of e.parts) {
        if (typeof p === "string") 部件.push("zy_str(" + C串(p) + ")");
        else 部件.push(生成表达式(p));
      }
      if (部件.length === 0) return "zy_str(\"\")";
      let 累 = 部件[0];
      for (let i = 1; i < 部件.length; i++) 累 = "zy_add(" + 累 + ", " + 部件[i] + ")";
      return 累;
    }

    case "列表": {
      if (e.elements.length === 0) return "zy_list_val(zy_list_new())";
      const 项 = e.elements.map(生成表达式).join(", ");
      return "zy_list_of(" + e.elements.length + ", (ZyVal[]){" + 项 + "})";
    }

    case "字典": {
      if (e.entries.length === 0) return "zy_dict_val(zy_dict_new())";
      const 部分: string[] = [];
      for (const kv of e.entries) {
        部分.push("zy_dict_set(__d, zy_to_text(" + 生成表达式(kv.key) + "), " + 生成表达式(kv.value) + ")");
      }
      return "zy_dict_of(" + e.entries.length + ", (ZyVal[]){" + 部分.map(x => "zy_null()").join(", ") + "})";
    }

    case "一元":
      if (e.op === "取负") return "zy_neg(" + 生成表达式(e.operand) + ")";
      return "zy_not(" + 生成表达式(e.operand) + ")";

    case "二元": {
      const 左 = 生成表达式(e.left);
      const 右 = 生成表达式(e.right);
      switch (e.op) {
        case "加": return "zy_add(" + 左 + ", " + 右 + ")";
        case "减": return "zy_sub(" + 左 + ", " + 右 + ")";
        case "乘": return "zy_mul(" + 左 + ", " + 右 + ")";
        case "除": return "zy_div(" + 左 + ", " + 右 + ")";
        case "取余": return "zy_mod(" + 左 + ", " + 右 + ")";
        case "等于": return "zy_bool(zy_eq(" + 左 + ", " + 右 + "))";
        case "不等于": return "zy_bool(!zy_eq(" + 左 + ", " + 右 + "))";
        case "小于": return "zy_bool(zy_cmp(" + 左 + ", " + 右 + ", \"lt\") < 0)";
        case "大于": return "zy_bool(zy_cmp(" + 左 + ", " + 右 + ", \"gt\") > 0)";
        case "小于等于": return "zy_bool(zy_cmp(" + 左 + ", " + 右 + ", \"le\") <= 0)";
        case "大于等于": return "zy_bool(zy_cmp(" + 左 + ", " + 右 + ", \"ge\") >= 0)";
        case "且": return "zy_bool(zy_truthy(" + 左 + ") && zy_truthy(" + 右 + "))";
        case "或": return "zy_bool(zy_truthy(" + 左 + ") || zy_truthy(" + 右 + "))";
      }
      return "zy_null()";
    }

    case "索引":
      return "zy_index(" + 生成表达式(e.obj) + ", " + 生成表达式(e.index) + ", " + e.line + ")";

    case "属性":
      return "zy_null()"; /* 属性访问暂不支持 */

    case "调用":
      return 生成调用(e);
  }
  return "zy_null()";
}

/** 生成函数调用 */
function 生成调用(e: { callee: 表达式; args: 表达式[] }): string {
  /* 直接调用内建函数 */
  if (e.callee.kind === "标识符") {
    const 名 = e.callee.name;
    const 实参 = e.args.map(生成表达式);
    const n = 实参.length;
    const 实参串 = n > 0 ? "(ZyVal[]){" + 实参.join(", ") + "}" : "NULL";
    switch (名) {
      case "打印": return "zy_print(" + n + ", " + 实参串 + ")";
      case "长度": return "zy_len(" + n + ", " + 实参串 + ")";
      case "范围": return "zy_range(" + n + ", " + 实参串 + ")";
      case "文本": return "zy_text(" + n + ", " + 实参串 + ")";
      case "类型": return "zy_typeof(" + n + ", " + 实参串 + ")";
      case "最大值": return "zy_max(" + n + ", " + 实参串 + ")";
      case "最小值": return "zy_min(" + n + ", " + 实参串 + ")";
      case "绝对值": return "zy_abs(" + n + ", " + 实参串 + ")";
      case "数字": return "zy_numof(" + n + ", " + 实参串 + ")";
      case "读取文本": return "zy_read_text(" + n + ", " + 实参串 + ")";
      case "写入文本": return "zy_write_text(" + n + ", " + 实参串 + ")";
    }
    /* 用户函数 */
    if (函数表.has(名)) {
      return C名(名) + "(" + (n > 0 ? 实参串 : "NULL") + ", " + n + ")";
    }
  }
  /* 表达式调用（不支持） */
  return "zy_null()";
}

/** 生成语句列表 */
function 生成语句列表(语句表, 缩进) {
  const 输出 = [];
  for (const st of 语句表) {
    for (const line of 生成语句(st, 缩进)) 输出.push(line);
  }
  return 输出;
}

/** 生成单条语句 */
function 生成语句(st, 缩进) {
  const pad = '    '.repeat(缩进);
  switch (st.kind) {
    case '表达式语句':
      return [pad + '(void)' + 生成表达式(st.expr) + ';'];

    case '变量定义': {
      const 名 = C名(st.name);
      if (st.init) return [pad + 'ZyVal ' + 名 + ' = ' + 生成表达式(st.init) + ';'];
      return [pad + 'ZyVal ' + 名 + ' = zy_null();'];
    }

    case '赋值':
      return [pad + C名(st.name) + ' = ' + 生成表达式(st.value) + ';'];

    case '赋值目标': {
      const t = st.target;
      if (t.kind === '索引') {
        return [pad + 'zy_index_set(' + 生成表达式(t.obj) + ', ' + 生成表达式(t.index) + ', ' + 生成表达式(st.value) + ');'];
      }
      if (t.kind === '标识符') {
        return [pad + C名(t.name) + ' = ' + 生成表达式(st.value) + ';'];
      }
      return [pad + '(void)0;'];
    }

    case '如果': {
      const 行 = [];
      st.branches.forEach((br, i) => {
        const 头 = i === 0 ? 'if (' : '} else if (';
        行.push(pad + 头 + 'zy_truthy(' + 生成表达式(br.cond) + ')) {');
        for (const s of br.body) { for (const l of 生成语句(s, 缩进 + 1)) 行.push(l); }
      });
      if (st.elseBody) {
        行.push(pad + '} else {');
        for (const s of st.elseBody) { for (const l of 生成语句(s, 缩进 + 1)) 行.push(l); }
      }
      行.push(pad + '}');
      return 行;
    }

    case '当': {
      const 行 = [];
      行.push(pad + 'while (zy_truthy(' + 生成表达式(st.cond) + ')) {');
      for (const s of st.body) { for (const l of 生成语句(s, 缩进 + 1)) 行.push(l); }
      行.push(pad + '}');
      return 行;
    }

    case '遍历': {
      const 行 = [];
      const 集合 = 新临时('coll');
      const 下标 = 新临时('i');
      const 项 = C名(st.item);
      行.push(pad + '{');
      行.push(pad + '    ZyVal ' + 集合 + ' = ' + 生成表达式(st.iterable) + ';');
      行.push(pad + '    if (' + 集合 + '.t == ZY_LIST) {');
      行.push(pad + '        int ' + 下标 + ';');
      行.push(pad + '        for (' + 下标 + ' = 0; ' + 下标 + ' < ' + 集合 + '.as.list->count; ' + 下标 + '++) {');
      行.push(pad + '            ZyVal ' + 项 + ' = ' + 集合 + '.as.list->items[' + 下标 + '];');
      for (const s of st.body) { for (const l of 生成语句(s, 缩进 + 3)) 行.push(l); }
      行.push(pad + '        }');
      行.push(pad + '    } else if (' + 集合 + '.t == ZY_STR) {');
      行.push(pad + '        int ' + 下标 + ';');
      行.push(pad + '        for (' + 下标 + ' = 0; ' + 集合 + '.as.s[' + 下标 + ']; ' + 下标 + '++) {');
      行.push(pad + '            char ' + 下标 + '_b[2]; ' + 下标 + '_b[0] = ' + 集合 + '.as.s[' + 下标 + ']; ' + 下标 + '_b[1] = 0;');
      行.push(pad + '            ZyVal ' + 项 + ' = zy_str(' + 下标 + '_b);');
      for (const s of st.body) { for (const l of 生成语句(s, 缩进 + 3)) 行.push(l); }
      行.push(pad + '        }');
      行.push(pad + '    }');
      行.push(pad + '}');
      return 行;
    }

    case '计数循环': {
      const 行 = [];
      const 次数 = 新临时('n');
      行.push(pad + '{');
      行.push(pad + '    double ' + 次数 + ' = zy_need_num(' + 生成表达式(st.times) + ', "循环次数");');
      行.push(pad + '    double ' + 次数 + '_i;');
      行.push(pad + '    for (' + 次数 + '_i = 0; ' + 次数 + '_i < ' + 次数 + '; ' + 次数 + '_i++) {');
      for (const s of st.body) { for (const l of 生成语句(s, 缩进 + 2)) 行.push(l); }
      行.push(pad + '    }');
      行.push(pad + '}');
      return 行;
    }

    case '函数定义': return [];

    case '返回': {
      if (st.value) return [pad + 'return ' + 生成表达式(st.value) + ';'];
      return [pad + 'return zy_null();'];
    }

    case '跳出': return [pad + 'break;'];
    case '继续': return [pad + 'continue;'];
    case '抛出': return [pad + 'zy_throw(' + 生成表达式(st.value) + ');'];
    case '尝试': {
      const 行 = [];
      const 状态 = 新临时('st');
      行.push(pad + '{');
      行.push(pad + '    int ' + 状态 + ';');
      行.push(pad + '    zy_try_active = 1;');
      行.push(pad + '    ' + 状态 + ' = setjmp(zy_try_buf);');
      行.push(pad + '    if (' + 状态 + ' == 0) {');
      for (const s of st.body) { for (const l of 生成语句(s, 缩进 + 2)) 行.push(l); }
      行.push(pad + '        zy_try_active = 0;');
      行.push(pad + '    }');
      for (const h of st.handlers) {
        行.push(pad + '    else {');
        行.push(pad + '        ZyVal ' + C名(h.name) + ' = zy_thrown;');
        for (const s of h.body) { for (const l of 生成语句(s, 缩进 + 2)) 行.push(l); }
        行.push(pad + '    }');
      }
      if (st.finallyBody) {
        for (const s of st.finallyBody) { for (const l of 生成语句(s, 缩进 + 1)) 行.push(l); }
      }
      行.push(pad + '}');
      return 行;
    }
    case '导入语句': return [pad + '/* 导入暂不支持 */'];
    case '类定义': return [pad + '/* 类定义暂不支持 */'];
  }
  return [pad + '/* 未支持语句 */'];
}

/** 生成函数定义 */
function 生成函数(fn) {
  const 行 = [];
  const 名 = C名(fn.name);
  const 有可变 = fn.params.some((p) => p.variadic);
  行.push('static ZyVal ' + 名 + '(ZyVal *argv, int argc) {');
  行.push('    (void)argv; (void)argc;');
  let 序号 = 0;
  for (const p of fn.params) {
    const pn = C名(p.name);
    if (p.variadic) {
      行.push('    ZyVal ' + pn + ' = zy_list_val(zy_list_new());');
      行.push('    { int zi; for (zi = ' + 序号 + '; zi < argc; zi++) zy_list_append(' + pn + ', argv[zi]); }');
    } else if (p.hasDefault) {
      行.push('    ZyVal ' + pn + ' = (argc > ' + 序号 + ') ? argv[' + 序号 + '] : ' + 生成表达式(p.default) + ';');
      序号++;
    } else {
      行.push('    ZyVal ' + pn + ' = (argc > ' + 序号 + ') ? argv[' + 序号 + '] : zy_null();');
      序号++;
    }
  }
  for (const s of fn.body) { for (const l of 生成语句(s, 1)) 行.push(l); }
  行.push('    return zy_null();');
  行.push('}');
  return 行;
}

/** 生成完整 C 程序 */
export function 生成C程序(程序对象, 选项) {
  临时计数 = 0;
  函数表 = new Map();
  for (const st of 程序对象.statements) {
    if (st.kind === '函数定义') 函数表.set(st.name, st.params);
  }
  const 行 = [];
  行.push('/* 由中语编译器生成 —— 请勿手工编辑 */');
  行.push('#include "zy_rt.h"');
  行.push('');
  for (const st of 程序对象.statements) {
    if (st.kind === '函数定义') 行.push('static ZyVal ' + C名(st.name) + '(ZyVal *argv, int argc);');
  }
  行.push('');
  for (const st of 程序对象.statements) {
    if (st.kind === '函数定义') {
      for (const l of 生成函数(st)) 行.push(l);
      行.push('');
    }
  }
  行.push('int main(void) {');
  行.push('    zy_init();');
  for (const st of 程序对象.statements) {
    if (st.kind !== '函数定义') { for (const l of 生成语句(st, 1)) 行.push(l); }
  }
  行.push('    return 0;');
  行.push('}');
  行.push('');
  return 行.join('\n');
}
