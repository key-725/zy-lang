/**
 * 中语词法分析器。
 * 特性：全角标点归一化（字符串/注释内容豁免）、中文标识符（Unicode ID_Start/Continue）、
 *       运算符符号+中文别名、字符串插值拆分、Python 式缩进 token、全中文错误。
 */
import { KEYWORDS, OPERATORS, PUNCTUATION, TRUE_KW, FALSE_KW, NULL_KW, COMPOUND_ASSIGN, INCDEC } from '../langdef/tokens.ts';
import { 中语错误 } from '../errors.ts';

export type TokenKind =
  | '标识符' | '整数' | '小数' | '文本' | '插值文本'
  | '关键字' | '运算符' | '赋值等号' | '标点'
  | '复合赋值' | '自增自减' | '问号'
  | '换行' | '缩进' | '反缩进' | '文档注释' | '文件结束';

export interface Token {
  kind: TokenKind;
  /** 关键字原文 / 运算符规范名 / 标点字符 / 数值 / 文本值 */
  value: string | number | null;
  /** 插值文本的分段：string=文本片段；Token[]=内嵌表达式 */
  parts?: (string | Token[])[] | null;
  line: number;
  col: number;
}

/** 全角→半角（单个字符） */
function 半角(ch: string): string {
  const c = ch.codePointAt(0)!;
  if (c >= 0xff01 && c <= 0xff5e) return String.fromCodePoint(c - 0xfee0);
  if (c === 0x3000) return ' ';
  return ch;
}

const ID_START = /[\p{L}_]/u;
const ID_CONT = /[\p{L}\p{N}_]/u;
const DIGIT = /[0-9]/;

const KW_SET = new Set<string>(KEYWORDS);
/** 中文运算符别名词表：词法层整词匹配（最长标识符整体判定） */
const CN_OP_WORDS = new Set<string>(Object.values(OPERATORS));
/** 中文复合赋值与自增自减词表（整词匹配，优先于标识符） */
const CN_COMPOUND_WORDS = new Set<string>(Object.keys(COMPOUND_ASSIGN).filter((k) => !/^[+\-*/%]=$/.test(k)));
const CN_INCDEC_WORDS = new Set<string>(Object.keys(INCDEC).filter((k) => !/^(\+\+|--)$/.test(k)));

interface 行时分片 {
  tokens: Token[];
  lines: string[];
}

/**
 * 把源码切成 token 流。
 * 提供 tokenize(spec, path) 顶层函数；内部类带两个模式：
 *  程序   —— 处理缩进/换行/注释（源文件）
 *  表达式 —— 处理插值内部的子表达式（单行，无缩进）
 */
export function tokenize(src: string, sourcePath: string | null = null): Token[] {
  return new Lexer(src, sourcePath, '程序').run();
}

/** 表达式片段的词法（插值内部用），输入为纯单行文本 */
export function tokenizeExpr(src: string, baseLine: number, baseCol: number, sourcePath: string | null): Token[] {
  return new Lexer(src, sourcePath, '表达式', baseLine, baseCol).runExpr();
}

class Lexer {
  private src: string;
  private pos = 0;
  private line: number;
  private col: number;
  private path: string | null;
  private mode: '程序' | '表达式';
  private tokens: Token[] = [];
  private indentStack: number[] = [0];
  private blockIndent: number | null = null;
  private lines: string[];

  constructor(src: string, path: string | null, mode: '程序' | '表达式', baseLine = 1, baseCol = 1) {
    this.src = src;
    this.path = path;
    this.mode = mode;
    this.line = baseLine;
    this.col = baseCol;
    this.lines = src.split('\n');
  }

  private err(msg: string, fix: string, line = this.line, col = this.col): never {
    throw new 中语错误({
      kind: '词法错误', message: msg, line, col, fix,
      lineText: this.lines[line - 1] ?? '',
      sourcePath: this.path,
    });
  }

  private get ch(): string | null {
    return this.pos < this.src.length ? this.src[this.pos] : null;
  }
  private get next(): string | null {
    return this.pos + 1 < this.src.length ? this.src[this.pos + 1] : null;
  }
  private adv(): string {
    const c = this.src[this.pos];
    if (c === '\n') { this.line++; this.col = 1; } else { this.col++; }
    this.pos++;
    return c;
  }

  run(): Token[] {
    while (this.pos < this.src.length) {
      this.scanStatementStart();
      if (this.pos >= this.src.length) break;
      this.scanUntilLineEnd();
    }
    // 文件尾：反缩进至栈底 + EOF
    while (this.indentStack.length > 1) {
      this.indentStack.pop();
      this.push('反缩进', null, this.line, this.col);
    }
    this.push('文件结束', null, this.line, this.col);
    return this.tokens;
  }

  /** 表达式模式：不处理缩进/换行，直接扫到结尾 */
  runExpr(): Token[] {
    while (this.pos < this.src.length) {
      this.skipBlankAndComments();
      if (this.pos >= this.src.length) break;
      this.scanToken();
    }
    return this.tokens;
  }

  private push(kind: TokenKind, value: string | number | null, line: number, col: number, parts?: (string | Token[])[] | null) {
    this.tokens.push({ kind, value, parts: parts ?? null, line, col });
  }

  /** 行首：处理注释行/空行、缩进 */
  private scanStatementStart() {
    // 测量本行前导空白
    let indent = 0;
    let onlyWs = true;
    let wsChar: string | null = null;
    while (this.pos < this.src.length) {
      const raw = this.ch!;
      const c = 半角(raw);
      if (c === ' ' || c === '\t' || raw === '\r') {
        if (c === ' ' || c === '\t') {
          if (wsChar === null) wsChar = c;
          else if (wsChar !== c && indent > 0) this.err('缩进错误：同一行的前导空白混用了空格与制表符', '请统一使用空格缩进（推荐 4 个空格）');
          indent += c === '\t' ? 4 : 1;
        }
        this.adv();
      } else if (raw === '\n') {
        // 空行：直接跳过（不产 token）
        this.adv();
        onlyWs = true; indent = 0; wsChar = null;
        continue;
      } else if (raw === '/') {
        if (this.next === '/') {
          // 注释行（含文档注释），跳过整行
          this.skipLineComment();
          onlyWs = true; indent = 0; wsChar = null;
          continue;
        }
        onlyWs = false;
        break;
      } else {
        onlyWs = false;
        break;
      }
    }
    if (this.pos >= this.src.length) return;
    if (onlyWs) return;

    // 决定缩进层级
    if (this.mode === '程序') {
      if (indent === 0) {
        while (this.indentStack.length > 1) {
          this.indentStack.pop();
          this.push('反缩进', null, this.line, this.col);
        }
      } else {
        const top = this.indentStack[this.indentStack.length - 1];
        if (indent > top) {
          // 仅当出现未定义的缩进层级（步长不一致）时报错；
          // 嵌套块（如 4 -> 8 空格）是合法更深层级。
          if (this.blockIndent === null) this.blockIndent = indent;
          if ((indent - top) % this.blockIndent !== 0) {
            this.err(
              '缩进错误：缩进步长不一致（本文件统一 ' + this.blockIndent + ' 空格，此处从 ' + top + ' 跳至 ' + indent + '）',
              '请使缩进步长与文件内统一宽度一致'
            );
          }
          this.indentStack.push(indent);
          this.push('缩进', null, this.line, this.col);
        } else if (indent < top) {
          while (this.indentStack.length > 1 && this.indentStack[this.indentStack.length - 1] > indent) {
            this.indentStack.pop();
            this.push('反缩进', null, this.line, this.col);
          }
          if (this.indentStack[this.indentStack.length - 1] !== indent) {
            this.err('缩进错误：缩进层级不匹配（' + indent + ' 不在已定义的缩进序列中）', '请检查本行缩进与其所属代码块一致');
          }
        }
      }
    }
  }

  private skipLineComment() {
    // 当前位置是 '//'；跳过到行尾（含换行符本体，保证换行被消费）
    while (this.pos < this.src.length && this.ch !== '\n') this.adv();
  }

  /** 注释行整体跳过（供 scanStatementStart/runExpr 使用） */
  private skipBlankAndComments() {
    for (;;) {
      const raw = this.ch;
      if (raw === null) return;
      const c = 半角(raw);
      if (c === ' ' || c === '\t' || raw === '\r') { this.adv(); continue; }
      if (raw === '\n') { this.adv(); continue; }
      if (raw === '/' && this.next === '/') { this.skipLineComment(); continue; }
      return;
    }
  }

  /** 一条语句直到行尾 */
  private scanUntilLineEnd() {
    let emitted = false;
    for (;;) {
      if (this.pos >= this.src.length) break;
      const raw = this.ch!;
      if (raw === '\n') { this.adv(); break; }
      const c = 半角(raw);
      if (c === ' ' || c === '\t' || raw === '\r') { this.adv(); continue; }
      if (raw === '/' && this.next === '/') {
        // 行尾注释：跳过其余（不产 token）
        this.skipLineComment();
        // 注释后再无内容，结束本行（换行已消费）
        break;
      }
      // 语句结束符 ';'：产出标点并让外层 scanStatementStart 处理下一段
      if (c === ';') {
        this.adv();
        this.push('标点', ';', this.line, this.col);
        return; // 不调用 scanStatementStart，避免重复走缩进；直接结束该行
      }
      this.scanToken();
      emitted = true;
    }
    if (this.mode === '程序' && emitted) {
      this.push('换行', null, this.line, this.col);
      // 换行后 lexer 外层会处理下一行列首
    }
  }

  /** 扫描一个 token */
  private scanToken() {
    const line = this.line;
    const col = this.col;
    const c = 半角(this.ch!);

    if (DIGIT.test(c)) { this.scanNumber(line, col); return; }
    if (ID_START.test(c)) { this.scanWord(line, col); return; }
    if (c === '"' || c === "'") { this.scanString(c, line, col); return; }

    // 运算符/标点/赋值等号
    const two = c + (this.next !== null ? 半角(this.next) : '');
    if (two in OPERATORS) {
      this.adv(); this.adv();
      this.push('运算符', OPERATORS[two], line, col);
      return;
    }
    /* ---- 0.2：复合赋值、自增自减 ---- */
    if (two === '+=' || two === '-=' || two === '*=' || two === '/=' || two === '%=') {
      this.adv(); this.adv();
      this.push('复合赋值', COMPOUND_ASSIGN[two], line, col);
      return;
    }
    if (two === '++' || two === '--') {
      this.adv(); this.adv();
      this.push('自增自减', INCDEC[two], line, col);
      return;
    }
    /* ---- 0.2：三元问号 ---- */
    if (c === '?') {
      this.adv();
      this.push('问号', '?', line, col);
      return;
    }
    if (c === '=') {
      this.adv();
      this.push('赋值等号', '=', line, col);
      return;
    }
    if (c === '!') {
      this.adv();
      this.push('运算符', '非', line, col);
      return;
    }
    if (c in OPERATORS) {
      this.adv();
      this.push('运算符', OPERATORS[c], line, col);
      return;
    }
    if (PUNCTUATION.has(c)) {
      this.adv();
      this.push('标点', c, line, col);
      return;
    }
    this.err('无法识别的字符「' + c + '」（U+' + c.codePointAt(0)!.toString(16).toUpperCase() + '）', '请检查是否输入了不受支持的符号');
  }

  private scanNumber(line: number, col: number) {
    let s = '';
    while (this.ch !== null && DIGIT.test(this.ch)) { s += this.adv(); }
    if (this.ch === '.' && this.next !== null && DIGIT.test(this.next)) {
      s += this.adv();
      while (this.ch !== null && DIGIT.test(this.ch)) { s += this.adv(); }
      this.push('小数', parseFloat(s), line, col);
    } else {
      this.push('整数', parseInt(s, 10), line, col);
    }
    // 数字后紧跟标识符字符 → 疑似拼写错误（读完整词便于提示）
    if (this.ch !== null && ID_START.test(半角(this.ch))) {
      let rest = '';
      while (this.ch !== null && ID_CONT.test(半角(this.ch))) rest += this.adv();
      this.err('数字后紧跟标识符「' + s + rest + '」，疑似缺少运算符或空格', '在数字与标识符之间补上运算符或空格', line, col);
    }
  }

  private scanWord(line: number, col: number) {
    let w = '';
    while (this.ch !== null && ID_CONT.test(半角(this.ch))) { w += this.adv(); }
    if (KW_SET.has(w)) {
      this.push('关键字', w, line, col);
      return;
    }
    if (CN_COMPOUND_WORDS.has(w)) {
      this.push('复合赋值', COMPOUND_ASSIGN[w], line, col);
      return;
    }
    if (CN_INCDEC_WORDS.has(w)) {
      this.push('自增自减', INCDEC[w], line, col);
      return;
    }
    if (CN_OP_WORDS.has(w)) {
      this.push('运算符', w, line, col);
      return;
    }
    this.push('标识符', w, line, col);
  }

  private scanString(quote: string, line: number, col: number) {
    this.adv(); // 打开引号
    let parts: (string | Token[])[] | null = null;
    let buf = '';
    let hasInterp = false;
    for (;;) {
      if (this.pos >= this.src.length) this.err('字符串未闭合（缺少 ' + quote + '）', '在行尾补上闭合引号 ' + quote, line, col);
      const raw = this.ch!;
      const c = 半角(raw);
      if (c === quote) { this.adv(); break; }
      if (raw === '\n') this.err('字符串未闭合：缺少闭合引号 ' + quote + '（字符串不能跨行）', '补上闭合引号 ' + quote + '，并把字符串写在一行内', this.line, this.col);
      if (raw === '\\') {
        this.adv();
        const esc = this.ch;
        if (esc === null) this.err('转义序列不完整', '补全转义字符', this.line, this.col);
        if (esc === 'n' || esc === 't' || esc === '\\' || esc === '"' || esc === "'") {
          buf += esc === 'n' ? '\n' : esc === 't' ? '\t' : esc;
          this.adv();
        } else {
          this.err('不支持的转义序列 \\' + esc, '中语支持 \\ \" \' \n \t', this.line, this.col);
        }
        continue;
      }
      if (raw === '$' && this.next === '{') {
        // 插值开始
        hasInterp = true;
        if (parts === null) parts = [];
        parts.push(buf);
        buf = '';
        this.adv(); this.adv(); // 吃掉 ${ 的 $ 和 {
        const inner = this.scanInterpExpr();
        // 给内嵌表达式做词法（表达式模式）
        const innerTokens = tokenizeExpr(inner, this.line, this.col, this.path);
        parts.push(innerTokens);
        continue;
      }
      buf += raw;
      this.adv();
    }
    if (hasInterp) {
      if (parts === null) parts = [buf]; else parts.push(buf);
      this.push('插值文本', null, line, col, parts);
    } else {
      this.push('文本', buf, line, col);
    }
  }

  /** 扫描插值表达式内容直到配平的 }；返回内部文本（不含外层 {}） */
  private scanInterpExpr(): string {
    let depth = 1;
    let buf = '';
    for (;;) {
      if (this.pos >= this.src.length) this.err('插值表达式未闭合（缺少 }）', '在字符串中补上右花括号 } 结束插值', this.line, this.col);
      const raw = this.ch!;
      const c = 半角(raw);
      if (raw === '\n') this.err('插值表达式不能跨行', '把插值表达式写在一行内', this.line, this.col);
      if (c === '{') { depth++; }
      else if (c === '}') {
        depth--;
        if (depth === 0) {
          this.adv();
          return buf;
        }
      }
      if (c === '"' || c === "'") {
        // 插值内字符串原样保留；仅配平时忽略其中的花括号。
        const q = c;
        buf += this.adv();
        for (;;) {
          if (this.pos >= this.src.length || this.ch === '\n') break;
          const rc = 半角(this.ch!);
          buf += this.adv();
          if (rc === q) break;
          if (rc === '\\' && this.ch !== null) buf += this.adv();
        }
        continue;
      }
      buf += raw;
      this.adv();
    }
  }
}
