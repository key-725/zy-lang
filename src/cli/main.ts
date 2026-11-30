#!/usr/bin/env node
/**
 * 中语命令行工具。
 * 用法：
 *   中语 run <文件.zy>     运行程序（执行器在 M3 里程碑交付）
 *   中语 check <文件.zy>   语法检查
 *   中语 ast <文件.zy>     打印 AST 树（肉眼检查）
 *   中语 repl              交互式解释器（M3 交付）
 *   中语 compile <文件.zy> 编译为独立 exe（--dynamic 生成小体积启动器版）
 *   中语 --version         版本号
 * 退出码：0 成功 / 1 程序或文件错误 / 2 用法错误
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { tokenize } from '../lexer/lexer.ts';
import { parseProgram } from '../parser/parser.ts';
import { dumpAST } from '../ast/dump.ts';
import { 中语错误 } from '../errors.ts';
import { 解释器 } from '../interp/interp.ts';
import { 启动REPL } from './repl.ts';
import { 编译为exe, 默认输出, 找宿主exe, 找启动器 } from '../build/compiler.ts';
import { 读包 } from '../build/pkg.ts';
import { 编译原生 } from '../build/native/native.ts';

const VERSION = '0.2.0';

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
  console.error('  compile <文件>  编译为独立 exe');
  console.error('                  --dynamic  动态链接（小体积，需 中语.exe）');
  console.error('                  --static   静态链接（自包含，默认）');
  console.error('                  --native   原生编译（AST→C→机器码，约 150 KB，零依赖）');
  console.error('                  --no-sign  不自动重签产物');
  console.error('  repl            交互式解释器');
  console.error('  --version       显示版本');
}

/** 中语 compile <文件> [--dynamic|--static] [-o 输出.exe] */
function 编译命令(argv: string[]): number {
  const 文件 = argv.find((a) => !a.startsWith('-'));
  if (!文件) {
    console.error('中语：compile 需要源文件参数');
    usage();
    return 2;
  }

  const 原生 = argv.includes('--native');
  const 模式 = argv.includes('--dynamic') ? 'dynamic' : 'static';
  const 自动签名 = !argv.includes('--no-sign');
  const oIdx = argv.findIndex((a) => a === '-o' || a === '--out');
  const 输出 = oIdx >= 0 && argv[oIdx + 1] ? argv[oIdx + 1] : 默认输出(文件);

  if (!fs.existsSync(文件)) {
    console.error('中语：找不到源文件「' + 文件 + '」');
    return 1;
  }

  const 宿主 = 找宿主exe(process.execPath);
  const 启动器 = 找启动器(process.execPath);

  /* 原生编译：AST → C → MSVC → 原生 exe（零依赖，约 150 KB） */
  if (原生) {
    let 源码文本: string;
    try {
      源码文本 = fs.readFileSync(文件, 'utf8');
    } catch {
      console.error('中语：无法读取「' + 文件 + '」');
      return 1;
    }
    let 程序对象;
    try {
      const toks = tokenize(源码文本, 文件);
      程序对象 = parseProgram(toks, 文件);
    } catch (e) {
      打印错误(e);
      return 1;
    }
    const 原生结果 = 编译原生(程序对象, 输出, { 名称: 文件, 工作目录: path.dirname(path.resolve(输出)) });
    if (!原生结果.ok) {
      console.error('中语：' + (原生结果.错误 ?? '原生编译失败'));
      return 1;
    }
    const kb = ((原生结果.字节数 ?? 0) / 1024).toFixed(1);
    console.log('编译成功：' + 原生结果.输出);
    console.log('  模式：原生编译（AST → C → 机器码）');
    console.log('  体积：' + kb + ' KB');
    console.log('  依赖：无（静态链接 CRT）');
    return 0;
  }

  const 结果 = 编译为exe({ 源文件: 文件, 输出文件: 输出, 模式, 宿主exe: 宿主 ?? '', 启动器exe: 启动器 ?? undefined, 自动签名 });
  if (!结果.ok) {
    打印错误(new 中语错误({ kind: '运行时错误', message: 结果.错误 ?? '编译失败', line: 0, col: 0 }));
    return 1;
  }

  const 大小MB = ((结果.字节数 ?? 0) / 1048576).toFixed(2);
  console.log('编译成功：' + 结果.输出);
  console.log('  模式：' + (结果.模式 === 'dynamic' ? '动态编译（依赖 中语.exe）' : '静态编译（完全自包含）'));
  console.log('  体积：' + 大小MB + ' MB');
  if (结果.已签名 === true) console.log('  签名：已重新签名（Authenticode）');
  else if (结果.已签名 === false) console.log('  签名：重签失败（可手动运行 tools/sign-exes.mjs）');
  if (结果.模式 === 'dynamic') {
    console.log('  注意：运行时需要 中语.exe 在同一目录（或设置 ZY_EXE）');
  }
  return 0;
}

/** 若当前 exe 内嵌了中语源码（由 compile 生成），直接运行它 */
function 尝试内嵌源码(argv: string[]): number | null {
  let 信息;
  try {
    信息 = 读包(process.execPath);
  } catch {
    return null;
  }
  if (!信息.ok) return null;

  /* 内嵌程序：直接把源码当作源文件运行，忽略编译子命令 */
  if (argv[0] === 'compile' || argv[0] === 'check' || argv[0] === 'ast') return null;

  try {
    const toks = tokenize(信息.源码, '<内嵌>');
    const 程序 = parseProgram(toks, '<内嵌>');
    if (argv[0] === 'ast') {
      console.log(dumpAST(程序));
      return 0;
    }
    new 解释器({ 工作目录: process.cwd() }).运行(程序);
    return 0;
  } catch (e) {
    打印错误(e);
    return 1;
  }
}

function main(argv: string[]): number {
  const 内嵌结果 = 尝试内嵌源码(argv);
  if (内嵌结果 !== null) return 内嵌结果;

  const cmd = argv[0];
  if (cmd === '--version' || cmd === '-v') {
    console.log('中语 v' + VERSION);
    return 0;
  }
  if (cmd === 'repl') {
    启动REPL();
    return 0;
  }
  if (cmd === 'compile') return 编译命令(argv.slice(1));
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
      new 解释器({ 工作目录: process.cwd(), sourcePath: file }).运行(程序);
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
const 参数 = new Set(['--version', '-v', 'repl', 'run', 'check', 'ast', 'compile']);
let argv: string[];
if (process.argv.length >= 3 && 参数.has(process.argv[1])) argv = process.argv.slice(1);
else if (process.argv.length >= 3 && 参数.has(process.argv[2])) argv = process.argv.slice(2);
else argv = process.argv.slice(2);
process.exit(main(argv));

