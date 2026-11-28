/**
 * 中语编译器：把 .zy 编译为独立 exe。
 *
 * 两种模式：
 *
 *   静态编译（static）
 *     复制「中语.exe」（内嵌完整解释器）+ 尾部追加源码包。
 *     产物完全自包含：拷到任何机器/目录都能直接运行，不需要 中语.exe。
 *     体积约 89 MB（与 中语.exe 相同）。
 *
 *   动态编译（dynamic）
 *     使用 tiny 启动器（约 50 KB，C 编写）+ 尾部追加源码包。
 *     运行时由启动器找到「中语.exe」并调用它执行内嵌源码。
 *     体积小、启动快，但运行机器上必须有 中语.exe。
 *
 * 共同点：源码都以「尾部追加包」的形式嵌在 exe 末尾（见 pkg.ts）。
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { 写包 } from './pkg.ts';
import type { 编译模式 } from './pkg.ts';
import { tokenize } from '../lexer/lexer.ts';
import { parseProgram } from '../parser/parser.ts';

export interface 编译选项 {
  源文件: string;
  输出文件: string;
  模式: 编译模式;
  宿主exe: string;
  启动器exe?: string;
}

export interface 编译结果 {
  ok: boolean;
  输出?: string;
  字节数?: number;
  模式?: 编译模式;
  错误?: string;
}

/** 编译前先做词法+语法检查，语法错误不产出 exe */
function 预检查(源码: string, 文件: string): string | null {
  try {
    const toks = tokenize(源码, 文件);
    parseProgram(toks, 文件);
    return null;
  } catch (e) {
    const 有格式 = e && typeof (e as { format?: unknown }).format === 'function';
    if (有格式) return (e as { format: () => string }).format();
    return String((e as Error)?.message ?? e);
  }
}

export function 编译为exe(选项: 编译选项): 编译结果 {
  const { 源文件, 输出文件, 模式, 宿主exe, 启动器exe } = 选项;

  let 源码: string;
  try {
    源码 = fs.readFileSync(源文件, 'utf8');
  } catch {
    return { ok: false, 错误: '无法读取源文件「' + 源文件 + '」' };
  }

  const 语法错误 = 预检查(源码, 源文件);
  if (语法错误) return { ok: false, 错误: 语法错误 };

  /* 选择基础 exe：静态用完整解释器，动态用 tiny 启动器 */
  const 基础 = 模式 === 'dynamic' ? 启动器exe : 宿主exe;
  if (!基础 || !fs.existsSync(基础)) {
    const 缺失 = 模式 === 'dynamic'
      ? '找不到启动器「' + (基础 ?? '未指定') + '」，请先运行 node tools/build-launcher.mjs'
      : '找不到宿主编译器「' + (宿主exe ?? '未指定') + '」';
    return { ok: false, 错误: 缺失 };
  }

  try {
    const 输出目录 = path.dirname(输出文件);
    if (输出目录) fs.mkdirSync(输出目录, { recursive: true });
    fs.copyFileSync(基础, 输出文件);
    写包(输出文件, 源码, 模式);
  } catch (e) {
    return { ok: false, 错误: '写入失败：' + String((e as Error)?.message ?? e) };
  }

  return {
    ok: true,
    输出: 输出文件,
    字节数: fs.statSync(输出文件).size,
    模式,
  };
}

/** 默认输出路径：源文件同名 .exe */
export function 默认输出(源文件: string): string {
  const 目录 = path.dirname(源文件);
  const 主名 = path.basename(源文件, path.extname(源文件));
  return path.join(目录, 主名 + '.exe');
}

/** 查找宿主 中语.exe */
export function 找宿主exe(当前exe: string): string | null {
  const 当前目录 = path.dirname(当前exe);
  const 候选 = [
    path.join(当前目录, '中语.exe'),
    path.join(当前目录, '..', 'dist', '中语.exe'),
    path.join(process.cwd(), 'dist', '中语.exe'),
    path.join(process.cwd(), '中语.exe'),
  ];
  for (const c of 候选) {
    try {
      if (fs.existsSync(c)) return c;
    } catch { /* 忽略 */ }
  }
  return null;
}

/** 查找动态启动器 exe */
export function 找启动器(当前exe: string): string | null {
  const 当前目录 = path.dirname(当前exe);
  const 候选 = [
    path.join(当前目录, '中语启动器.exe'),
    path.join(当前目录, '..', 'dist', '中语启动器.exe'),
    path.join(process.cwd(), 'dist', '中语启动器.exe'),
  ];
  for (const c of 候选) {
    try {
      if (fs.existsSync(c)) return c;
    } catch { /* 忽略 */ }
  }
  return null;
}
