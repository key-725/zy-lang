/**
 * 中语错误体系（全中文）。
 * 统一格式：文件:行:列 错误类型：消息
 *            N | 出错的源码行内容
 *              |    ^ 指示位置
 *            修复建议：……
 */
export type 错误种类 = '词法错误' | '语法错误' | '语义错误' | '运行时错误';

export class 中语错误 extends Error {
  kind: 错误种类;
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
    fix: string;
    lineText?: string;
    sourcePath?: string | null;
  }) {
    super(opts.message);
    this.name = '中语错误';
    this.kind = opts.kind;
    this.line = opts.line;
    this.col = opts.col;
    this.fix = opts.fix;
    this.lineText = opts.lineText ?? '';
    this.sourcePath = opts.sourcePath ?? null;
  }

  /** 完整中文错误文本 */
  format(): string {
    const loc = (this.sourcePath ?? '<无文件>') + ':' + this.line + ':' + this.col;
    const lines = [loc + ' ' + this.kind + '：' + this.message];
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
export const 词法错误 = (msg: string, line: number, col: number, fix: string, lineText = '', sourcePath: string | null = null) =>
  new 中语错误({ kind: '词法错误', message: msg, line, col, fix, lineText, sourcePath });
export const 语法错误 = (msg: string, line: number, col: number, fix: string, lineText = '', sourcePath: string | null = null) =>
  new 中语错误({ kind: '语法错误', message: msg, line, col, fix, lineText, sourcePath });
/** 便利构造：语义错误 */
export const 语义错误 = (msg: string, line: number, col: number, fix: string, lineText = '', sourcePath: string | null = null) =>
  new 中语错误({ kind: '语义错误', message: msg, line, col, fix, lineText, sourcePath });
/** 便利构造：运行时错误 */
export const 运行时错误 = (msg: string, fix: string, line = 0, col = 0, lineText = '', sourcePath: string | null = null) =>
  new 中语错误({ kind: '运行时错误', message: msg, line, col, fix, lineText, sourcePath });
