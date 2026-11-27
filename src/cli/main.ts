#!/usr/bin/env node
/**
 * 中语命令行工具。
 * 用法：
 *   中语 run <文件.zy>     运行程序（执行器在 M3 里程碑交付）
 *   中语 check <文件.zy>   语法检查
 *   中语 ast <文件.zy>     打印 AST 树（肉眼检查）
 *   中语 repl              交互式解释器（M3 交付）
 *   中语 --version         版本号
 * 退出码：0 成功 / 1 程序或文件错误 / 2 用法错误
 */
import * as fs from 'node:fs';
import { tokenize } from '../lexer/lexer.ts';
import { parseProgram } from '../parser/parser.ts';
import { dumpAST } from '../ast/dump.ts';
import { 中语错误 } from '../errors.ts';
import { 解释器 } from '../interp/interp.ts';
import { 启动REPL } from './repl.ts';

const VERSION = '0.1.0';

function 读文件(p: string): string {
  try {
    return fs.readFileSync(p, 'utf8');
  } catch {
    throw new 中语错误({ kind: '运行时错误', message: '无法读取文件「' + p + '」', line: 0, col: 0, fix: '请确认路径存在且是 UTF-8 编码的 .zy 文件' });
  }
}

function 打印错误(e: unknown): void {
  if (e instanceof 中语错误) {
    console.error(e.format());
  } else if (e instanceof Error) {
    console.error('中语：' + e.message);
  } else {
    console.error('中语：' + String(e));
  }
}

function usage(): void {
  console.error('用法：中语 <命令> [文件.zy]');
  console.error('命令：');
  console.error('  run <文件>      运行程序');
  console.error('  check <文件>    语法检查');
  console.error('  ast <文件>      打印 AST 树');
  console.error('  repl            交互式解释器');
  console.error('  --version       显示版本');
}

function main(argv: string[]): number {
  const cmd = argv[0];
  if (cmd === '--version' || cmd === '-v') {
    console.log('中语 v' + VERSION);
    return 0;
  }
  if (cmd === 'repl') {
    启动REPL();
    return 0;
  }
  if (!cmd || !['run', 'check', 'ast'].includes(cmd)) {
    usage();
    return 2;
  }
  const file = argv[1];
  if (!file) {
    console.error('中语：缺少文件参数');
    usage();
    return 2;
  }
  let src: string;
  try {
    src = 读文件(file);
  } catch (e) {
    打印错误(e);
    return 1;
  }
  try {
    const toks = tokenize(src, file);
    const 程序 = parseProgram(toks, file);
    if (cmd === 'check') {
      console.log('语法正确：' + file);
      return 0;
    }
    if (cmd === 'ast') {
      console.log(dumpAST(程序));
      return 0;
    }
    if (cmd === 'run') {
      new 解释器({ 工作目录: process.cwd() }).运行(程序);
      return 0;
    }
    return 1;
  } catch (e) {
    打印错误(e);
    return 1;
  }
}

// SEA（单文件可执行）兼容：注入后 process.argv 首位是 node.exe，
// 其后依次是 .zy 文件路径与原参数；系统 node 下退回标准行为。
const 参数 = new Set(['--version', '-v', 'repl', 'run', 'check', 'ast']);
let argv: string[];
if (process.argv.length >= 3 && 参数.has(process.argv[1])) argv = process.argv.slice(1);
else if (process.argv.length >= 3 && 参数.has(process.argv[2])) argv = process.argv.slice(2);
else argv = process.argv.slice(2);
process.exit(main(argv));

