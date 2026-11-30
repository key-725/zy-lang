/**
 * AST 打印：以缩进树形式输出，供 --dump-ast / ast 命令人工检查。
 */
import type { 程序, 语句, 表达式, 参数定义 } from './ast.ts';

export function dumpAST(程序对象: 程序): string {
  const lines: string[] = [];
  for (const st of 程序对象.statements) {
    dump语句(st, 0, lines);
  }
  return lines.join('\n');
}

function out(lines: string[], depth: number, msg: string) {
  lines.push('  '.repeat(depth) + msg);
}

function dump语句(st: 语句, depth: number, lines: string[]) {
  switch (st.kind) {
    case '表达式语句': out(lines, depth, '表达式语句'); dump表达式(st.expr, depth + 1, lines); break;
    case '变量定义':
      out(lines, depth, '变量定义 ' + st.name + (st.col ? '' : ''));
      if (st.init) dump表达式(st.init, depth + 1, lines);
      break;
    case '赋值': out(lines, depth, '赋值 ' + st.name); dump表达式(st.value, depth + 1, lines); break;
    case '赋值目标': {
      out(lines, depth, '赋值目标');
      dump表达式(st.target, depth + 1, lines);
      dump表达式(st.value, depth + 1, lines);
      break;
    }
    case '如果': {
      out(lines, depth, '如果');
      for (const br of st.branches) {
        out(lines, depth + 1, '分支 条件:');
        dump表达式(br.cond, depth + 2, lines);
        out(lines, depth + 1, '分支 体:');
        for (const s of br.body) dump语句(s, depth + 2, lines);
      }
      if (st.elseBody) {
        out(lines, depth + 1, '否则:');
        for (const s of st.elseBody) dump语句(s, depth + 2, lines);
      }
      break;
    }
    case '当': {
      out(lines, depth, '当');
      dump表达式(st.cond, depth + 1, lines);
      out(lines, depth + 1, '体:');
      for (const s of st.body) dump语句(s, depth + 2, lines);
      break;
    }
    case '遍历': {
      out(lines, depth, '遍历 ' + st.item);
      dump表达式(st.iterable, depth + 1, lines);
      out(lines, depth + 1, '体:');
      for (const s of st.body) dump语句(s, depth + 2, lines);
      break;
    }
    case '计数循环': {
      out(lines, depth, '计数循环');
      dump表达式(st.times, depth + 1, lines);
      out(lines, depth + 1, '体:');
      for (const s of st.body) dump语句(s, depth + 2, lines);
      break;
    }
    case '函数定义': {
      out(lines, depth, '函数定义 ' + st.name + '[' + st.params.map(参数串).join(', ') + ']' + (st.doc ? ' 文档:' + st.doc : ''));
      out(lines, depth + 1, '体:');
      for (const s of st.body) dump语句(s, depth + 2, lines);
      break;
    }
    case '返回': out(lines, depth, '返回'); if (st.value) dump表达式(st.value, depth + 1, lines); break;
    case '跳出': out(lines, depth, '跳出'); break;
    case '继续': out(lines, depth, '继续'); break;
    case '抛出': out(lines, depth, '抛出'); dump表达式(st.value, depth + 1, lines); break;
    case '导入语句': out(lines, depth, '导入 ' + st.path + (st.alias ? ' 为 ' + st.alias : '')); break;
    case '类定义': {
      out(lines, depth, '类定义 ' + st.name);
      for (const s of st.body) dump语句(s, depth + 1, lines);
      break;
    }
    /* ---------------- 0.2 新增 ---------------- */
    case '复合赋值': {
      out(lines, depth, '复合赋值 ' + st.name + ' ' + st.op + '=');
      dump表达式(st.value, depth + 1, lines);
      break;
    }
    case '自增自减': {
      out(lines, depth, '自增自减 ' + st.name + (st.delta > 0 ? '++' : '--'));
      break;
    }
    case '对于': {
      out(lines, depth, '对于');
      out(lines, depth + 1, '初始化:');
      if (st.init) dump语句(st.init, depth + 2, lines);
      out(lines, depth + 1, '条件:');
      if (st.cond) dump表达式(st.cond, depth + 2, lines);
      out(lines, depth + 1, '体:');
      for (const s of st.body) dump语句(s, depth + 2, lines);
      out(lines, depth + 1, '更新:');
      if (st.update) dump语句(st.update, depth + 2, lines);
      break;
    }
    case '重复': {
      out(lines, depth, '重复');
      out(lines, depth + 1, '体:');
      for (const s of st.body) dump语句(s, depth + 2, lines);
      out(lines, depth + 1, '直到:');
      dump表达式(st.until, depth + 2, lines);
      break;
    }
    case '选择': {
      out(lines, depth, '选择');
      dump表达式(st.value, depth + 1, lines);
      for (const cs of st.cases) {
        out(lines, depth + 1, '情况:');
        dump表达式(cs.value, depth + 2, lines);
        for (const s of cs.body) dump语句(s, depth + 2, lines);
      }
      if (st.defaultBody) {
        out(lines, depth + 1, '默认:');
        for (const s of st.defaultBody) dump语句(s, depth + 2, lines);
      }
      break;
    }
    case '断言': {
      out(lines, depth, '断言');
      dump表达式(st.cond, depth + 1, lines);
      if (st.message) dump表达式(st.message, depth + 1, lines);
      break;
    }
    case '尝试': {
      out(lines, depth, '尝试');
      for (const s of st.body) dump语句(s, depth + 1, lines);
      for (const h of st.handlers) {
        out(lines, depth, '捕获 ' + h.name);
        for (const s of h.body) dump语句(s, depth + 1, lines);
      }
      if (st.finallyBody) {
        out(lines, depth, '最后');
        for (const s of st.finallyBody) dump语句(s, depth + 1, lines);
      }
      break;
    }
  }
}

function 参数串(p: 参数定义): string {
  return (p.variadic ? '*' : '') + p.name + (p.hasDefault ? '=值' : '');
}

function dump表达式(e: 表达式, depth: number, lines: string[]) {
  switch (e.kind) {
    case '整数': out(lines, depth, '整数 ' + e.value); break;
    case '小数': out(lines, depth, '小数 ' + e.value); break;
    case '文本': out(lines, depth, '文本 ' + JSON.stringify(e.value)); break;
    case '真': out(lines, depth, '真'); break;
    case '假': out(lines, depth, '假'); break;
    case '空': out(lines, depth, '空'); break;
    case '标识符': out(lines, depth, '标识符 ' + e.name); break;
    case '自我': out(lines, depth, '自我'); break;
    case '列表': {
      out(lines, depth, '列表');
      for (const el of e.elements) dump表达式(el, depth + 1, lines);
      break;
    }
    case '字典': {
      out(lines, depth, '字典');
      for (const en of e.entries) {
        out(lines, depth + 1, '键:');
        dump表达式(en.key, depth + 2, lines);
        out(lines, depth + 1, '值:');
        dump表达式(en.value, depth + 2, lines);
      }
      break;
    }
    case '插值': {
      out(lines, depth, '插值文本');
      for (const part of e.parts) {
        if (typeof part === 'string') out(lines, depth + 1, '片段 ' + JSON.stringify(part));
        else { out(lines, depth + 1, '片段表达式:'); dump表达式(part, depth + 2, lines); }
      }
      break;
    }
    case '调用': {
      out(lines, depth, '调用');
      dump表达式(e.callee, depth + 1, lines);
      out(lines, depth + 1, '实参:');
      for (const a of e.args) dump表达式(a, depth + 2, lines);
      break;
    }
    case '索引': {
      out(lines, depth, '索引');
      dump表达式(e.obj, depth + 1, lines);
      dump表达式(e.index, depth + 1, lines);
      break;
    }
    case '属性': {
      out(lines, depth, '属性 .' + e.name);
      dump表达式(e.obj, depth + 1, lines);
      break;
    }
    case '一元': {
      out(lines, depth, e.op);
      dump表达式(e.operand, depth + 1, lines);
      break;
    }
    case '三元': {
      out(lines, depth, '三元');
      out(lines, depth + 1, '条件:');
      dump表达式(e.cond, depth + 2, lines);
      out(lines, depth + 1, '真值:');
      dump表达式(e.then, depth + 2, lines);
      out(lines, depth + 1, '假值:');
      dump表达式(e.else, depth + 2, lines);
      break;
    }
    case '二元': {
      out(lines, depth, '二元 ' + e.op);
      dump表达式(e.left, depth + 1, lines);
      dump表达式(e.right, depth + 1, lines);
      break;
    }
  }
}
