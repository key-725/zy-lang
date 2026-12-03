/**
 * 中语 REPL：逐行读取、解析、求值，结果打印。
 */
import * as readline from 'node:readline';
import { tokenize } from '../lexer/lexer.ts';
import { parseProgram } from '../parser/parser.ts';
import { 解释器 } from '../interp/interp.ts';
import { 中语错误 } from '../errors.ts';

export function 启动REPL(): void {
  const 解释 = new 解释器();
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: '中语> ' });
  console.log('中语 REPL v0.5.0 —— 输入 exit 退出');
  rl.prompt();
  rl.on('line', (line) => {
    const 文本 = line.trim();
    if (文本 === '' ) { rl.prompt(); return; }
    if (文本 === 'exit' || 文本 === '退出') { rl.close(); return; }
    try {
      const toks = tokenize(文本, '<repl>');
      const 程序 = parseProgram(toks, '<repl>');
      解释.运行(程序);
    } catch (e) {
      if (e instanceof 中语错误) console.error(e.format());
      else console.error('中语：' + String(e));
    }
    rl.prompt();
  });
  rl.on('close', () => { console.log('再见！'); process.exit(0); });
}
