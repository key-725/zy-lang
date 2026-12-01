/**
 * 中语递归下降解析器。
 * 输入：token 流（含 换行/缩进/反缩进）；输出：AST 程序。
 * 语句以换行为界；块由缩进定义；表达式按 OPERATOR_PRECEDENCE。
 */
import type { Token } from '../lexer/lexer.ts';
import type { 程序, 语句, 表达式, 参数定义 } from '../ast/ast.ts';
import { OPERATOR_PRECEDENCE } from '../langdef/tokens.ts';
import { 语法错误 } from '../errors.ts';

/** 块结束 token 集合 */

export function parseProgram(tokens: Token[], sourcePath: string | null = null): 程序 {
  const p = new Parser(tokens, sourcePath);
  return p.parse();
}

/**
 * 解析单个表达式（插值内部用）。
 * token 流末尾无换行/反缩进/文件结束，需显式校验消费完整。
 */
export function parseSingleExpression(tokens: Token[], sourcePath: string | null = null): 表达式 {
  const p = new Parser(tokens, sourcePath);
  const e = p.parseExpression();
  if (!p.is('文件结束')) {
    p.err('插值内容必须是单个表达式', '把插值里的多语句改成单个表达式', p.cur);
  }
  return e;
}

class Parser {
  private toks: Token[];
  private pos = 0;
  private path: string | null;

  constructor(toks: Token[], path: string | null) {
    this.toks = toks;
    this.path = path;
  }

  private peek(off = 0): Token {
    const i = Math.min(this.pos + off, this.toks.length - 1);
    return this.toks[i];
  }
  private get cur(): Token { return this.peek(); }

  private adv(): Token {
    const t = this.toks[this.pos];
    if (this.pos < this.toks.length - 1) this.pos++;
    return t;
  }

  private err(msg: string, fix: string, t: Token): never {
    throw 语法错误(msg, t.line, t.col, fix, this.lineText(t.line), this.path);
  }

  /** 获取某行源码文本（错误格式用）——解析器没有源码，统一返回空 */
  private lineText(_line: number): string {
    return '';
  }

  private is(kind: string, value?: string | number | null): boolean {
    const t = this.cur;
    if (t.kind !== kind) return false;
    if (value !== undefined && t.value !== value) return false;
    return true;
  }

  private eat(kind: string, value?: string | number | null): Token {
    const t = this.cur;
    if (!this.is(kind, value)) {
      this.err(
        '期望 ' + (value !== undefined ? '「' + value + '」' : kind + ' token') +
        '，却遇到 ' + (t.kind === '文件结束' ? '文件结束' : (t.value != null ? '「' + t.value + '」' : t.kind)),
        '请按语法补全或修正此处',
        t
      );
    }
    return this.adv();
  }

  private match(kind: string, value?: string | number | null): boolean {
    if (this.is(kind, value)) { this.adv(); return true; }
    return false;
  }

  parse(): 程序 {
    const statements = this.parseBlock(true);
    return { statements, sourcePath: this.path };
  }

  /** 解析一段语句，直到文件结束或反缩进。
   *  同行块：调用时 cur 不是 换行/反缩进/文件结束 → 冒号后同行已有内容，
   *  则只解析一条语句（块到行尾结束）。 */
  /**
   * 解析一段语句。
   *
   * 0.4 起块有两种等价写法：
   *   1) 显式闭合：`如果 条件： … 结束`  —— 缩进完全不影响语义，可随意排版；
   *   2) 兼容旧式：冒号后换行 + 更深缩进，遇到反缩进即块结束（v0.3 及更早写法）。
   * 只要出现 `结束` 就按显式闭合处理，因此新代码无需任何缩进。
   */
  /** 当前处于几个「显式闭合（结束）」块内；>0 时缩进 token 一律跳过。 */
  private 显式深度 = 0;

  /**
   * 解析一段语句。
   *
   * 0.4 起块支持两种写法：
   *   1) 显式闭合：`如果 条件： … 结束` —— 缩进不影响语义，可任意排版；
   *   2) 兼容旧式：冒号后换行 + 更深缩进，遇反缩进即块结束（v0.3 及更早写法）。
   */
  private parseBlock(topLevel: boolean): 语句[] {
    const stmts: 语句[] = [];
    if (topLevel) {
      for (;;) {
        while (this.is('换行')) this.adv();
        if (this.is('文件结束')) break;
        if (this.is('关键字', '结束')) {
          this.err('多余的「结束」：没有需要闭合的块', '请删除多余的 结束，或检查块结构是否配对', this.cur);
        }
        /* 顶层不消费缩进 token：它们属于内层块的边界，必须留给 parseBlock 判断。 */
        stmts.push(this.parseStatement());
      }
      return stmts;
    }

    // 同行块：冒号后同行还有内容
    if (!this.is('换行') && !this.is('缩进') && !this.is('反缩进') && !this.is('关键字', '结束') && !this.is('文件结束')) {
      stmts.push(this.parseStatement());
      return stmts;
    }

    while (this.is('换行')) this.adv();

    // 先探测本块是否使用「结束」显式闭合：向后找同层第一个块终止符。
    const 用显式 = this.块使用结束();

    if (用显式) {
      this.显式深度++;
      try {
        for (;;) {
          while (this.is('换行') || this.is('缩进') || this.is('反缩进')) this.adv();
          if (this.is('文件结束')) break;
          if (this.is('关键字', '结束')) { this.adv(); break; }
          stmts.push(this.parseStatement());
        }
      } finally {
        this.显式深度--;
      }
      return stmts;
    }

    // 兼容模式：旧式缩进块
    if (this.is('缩进')) this.adv();
    for (;;) {
      while (this.is('换行')) this.adv();
      if (this.is('文件结束')) break;
      if (this.is('反缩进')) break;
      if (this.is('关键字', '结束')) { this.adv(); break; }
      stmts.push(this.parseStatement());
    }
    return stmts;
  }

  /**
   * 预扫描：本块是以「结束」闭合，还是旧式缩进闭合。
   *
   * 只判断**本块自身层级**：进入内层缩进后整段跳过（内层的 结束 属于内层），
   * 遇到「同层的 结束」即显式块；遇到「反缩进回到父层」或文件结束即旧式块。
   * 这样 0.3 及更早的纯缩进文件不会被误判。
   */
  private 块使用结束(): boolean {
    let 深度 = 0;
    for (let i = this.pos; i < this.toks.length; i++) {
      const t = this.toks[i];
      if (t.kind === '缩进') { 深度++; continue; }
      if (t.kind === '反缩进') {
        if (深度 === 0) return false;   // 回到父层：本块已由缩进闭合
        深度--;
        continue;
      }
      if (t.kind === '文件结束') return false;
      // 只有本层（深度 0）的 结束 才是本块的闭合符
      if (深度 === 0 && t.kind === '关键字' && t.value === '结束') return true;
    }
    return false;
  }

  /** 预扫描：当前是否是以「标识符」开头的赋值目标链 + 赋值等号 */
  private looksLikeAssign(): boolean {
    const t = this.toks[this.pos];
    if (!t || t.kind !== '标识符') return false;
    let i = this.pos + 1;
    for (;;) {
      const n = this.toks[i];
      if (!n) return false;
      if (n.kind === '赋值等号') return true;
      if (n.kind === '标点' && n.value === '.') {
        const nx = this.toks[i + 1];
        if (!nx || nx.kind !== '标识符') return false;
        i += 2;
        continue;
      }
      if (n.kind === '标点' && n.value === '[') {
        let depth = 0;
        for (;;) {
          const m = this.toks[i];
          if (!m || m.kind === '文件结束') return false;
          if (m.kind === '标点' && m.value === '[') depth++;
          else if (m.kind === '标点' && m.value === ']') {
            depth--;
            if (depth === 0) { i++; break; }
          }
          i++;
        }
        continue;
      }
      return false;
    }
  }

  /** 解析赋值目标（标识符[..].名 链，不解析赋值等号右侧） */
  private parseAssignTarget(): 表达式 {
    let e = this.parsePrimary();
    for (;;) {
      if (this.is('标点', '[')) {
        this.adv();
        const index = this.parseExpression();
        this.eat('标点', ']');
        e = { kind: '索引', obj: e, index, line: e.line, col: e.col };
        continue;
      }
      if (this.is('标点', '.')) {
        this.adv();
        const nameTok = this.eat('标识符');
        e = { kind: '属性', obj: e, name: String(nameTok.value), line: e.line, col: e.col };
        continue;
      }
      break;
    }
    return e;
  }

  private parseStatement(): 语句 {
    const t = this.cur;
    switch (t.kind) {
      case '关键字': return this.parseKeywordStatement(t);
      default: break;
    }
    // 0.2：复合赋值 a += 2 / a 加等 2
    if (t.kind === '标识符' && this.peek(1).kind === '复合赋值') {
      this.adv();                       // 标识符
      const opTok = this.adv();         // 复合赋值
      const value = this.parseExpression();
      this.eatLineEnd();
      return { kind: '复合赋值', name: String(t.value), op: String(opTok.value), value, line: t.line, col: t.col };
    }
    // 0.2：自增自减 a++ / a-- / a 自增 / a 自减
    if (t.kind === '标识符' && this.peek(1).kind === '自增自减') {
      this.adv();                       // 标识符
      const incTok = this.adv();        // 自增自减
      this.eatLineEnd();
      const delta = (Number(incTok.value) === -1 ? -1 : 1) as 1 | -1;
      return { kind: '自增自减', name: String(t.value), delta, line: t.line, col: t.col };
    }
    // 裸赋值：目标链（标识符[..].名）后跟 赋值等号 → 赋值语句
    if (t.kind === '标识符' && this.looksLikeAssign()) {
      const target = this.parseAssignTarget();
      this.eat('赋值等号');
      const value = this.parseExpression();
      this.eatLineEnd();
      if (target.kind === '标识符') {
        return { kind: '赋值', name: (target as { name: string }).name, value, line: t.line, col: t.col };
      }
      return { kind: '赋值目标', target, value, line: t.line, col: t.col };
    }
    // 表达式语句
    const expr = this.parseExpression();
    if (!this.is('换行') && !this.is('文件结束') && !this.is('反缩进')) {
      this.err('表达式后有多余内容', '请检查是否缺少运算符或换行', this.cur);
    }
    return { kind: '表达式语句', expr, line: t.line, col: t.col };
  }

  private parseKeywordStatement(t: Token): 语句 {
    const kw = String(t.value);
    const line = t.line, col = t.col;
    switch (kw) {
      case '变量': {
        this.adv();
        const nameTok = this.eat('标识符');
        const name = String(nameTok.value);
        let init: 表达式 | null = null;
        if (this.match('赋值等号')) {
          init = this.parseExpression();
        }
        this.eatLineEnd();
        return { kind: '变量定义', name, init, line, col };
      }
      case '赋值': {
        this.adv();
        const nameTok = this.eat('标识符');
        const name = String(nameTok.value);
        this.eat('赋值等号');
        const value = this.parseExpression();
        this.eatLineEnd();
        return { kind: '赋值', name, value, line, col };
      }
      case '如果': {
        this.adv();
        const cond = this.parseExpression();
        this.eat('标点', ':');
        const body = this.parseBlock(false);
        // 消费块结束标记，以便看到同层级的 否则/否则如果
        this.块后跳过空白();
        const branches = [{ cond, body }];
        let elseBody: 语句[] | null = null;
        for (;;) {
          this.块后跳过空白();
          if (this.is('关键字', '否则如果')) {
            this.adv();
            const c2 = this.parseExpression();
            this.eat('标点', ':');
            const b2 = this.parseBlock(false);
            this.块后跳过空白();
            branches.push({ cond: c2, body: b2 });
            continue;
          }
          if (this.is('关键字', '否则')) {
            this.adv();
            if (this.is('关键字', '如果')) {
              this.adv();
              const c2 = this.parseExpression();
              this.eat('标点', ':');
              const b2 = this.parseBlock(false);
              this.块后跳过空白();
              branches.push({ cond: c2, body: b2 });
              continue;
            }
            this.eat('标点', ':');
            elseBody = this.parseBlock(false);
            this.块后跳过空白();
            break;
          }
          break;
        }
        return { kind: '如果', branches, elseBody, line, col };
      }
      case '除非': {
        // 除非 条件：…  ≡  如果 非 条件：…
        this.adv();
        const cond = this.parseExpression();
        this.eat('标点', ':');
        const body = this.parseBlock(false);
        this.块后跳过空白();
        const branches = [{ cond: { kind: '一元', op: '非', operand: cond, line, col } as 表达式, body }];
        let elseBody: 语句[] | null = null;
        for (;;) {
          this.块后跳过空白();
          if (this.is('关键字', '否则')) {
            this.adv();
            this.eat('标点', ':');
            elseBody = this.parseBlock(false);
            this.吃反缩进();
            break;
          }
          break;
        }
        return { kind: '如果', branches, elseBody, line, col };
      }
      case '对于': {
        // 对于 i = 起 至 止 [步长 s]：
        this.adv();
        const nameTok = this.eat('标识符');
        const name = String(nameTok.value);
        this.eat('赋值等号');
        const 起值 = this.parseExpression();
        this.eat('关键字', '至');
        const 止值 = this.parseExpression();
        let 步长值: 表达式 | null = null;
        if (this.match('关键字', '步长')) {
          步长值 = this.parseExpression();
        }
        this.eat('标点', ':');
        const body = this.parseBlock(false);
        this.吃反缩进();

        const init: 语句 = { kind: '变量定义', name, init: 起值, line, col };
        // 「至」为闭区间（含终点）：正步长用「小于等于」，负步长用「大于等于」
        const 负步长 = 步长值 && 步长值.kind === '一元' && 步长值.op === '取负';
        const 比较op = 负步长 ? '大于等于' : '小于等于';
        const cond: 表达式 = {
          kind: '二元', op: 比较op,
          left: { kind: '标识符', name, line, col },
          right: 止值, line, col,
        };
        const update: 语句 = 步长值
          ? { kind: '复合赋值', name, op: '加', value: 步长值, line, col }
          : { kind: '自增自减', name, delta: 1, line, col };
        return { kind: '对于', init, cond, update, body, line, col };
      }
      case '重复': {
        // 重复： … 直到 条件
        this.adv();
        this.eat('标点', ':');
        const body = this.parseBlock(false);
        this.块后跳过空白();
        this.eat('关键字', '直到');
        const until = this.parseExpression();
        this.eatLineEnd();
        return { kind: '重复', body, until, line, col };
      }
      case '选择': {
        // 选择 值：
        //   情况 值1： … 结束
        //   默认：    … 结束
        // 每个分支各自用「结束」闭合（与旧式缩进写法兼容）。
        this.adv();
        const value = this.parseExpression();
        this.eat('标点', ':');
        this.块后跳过空白();
        const cases: { value: 表达式; body: 语句[] }[] = [];
        let defaultBody: 语句[] | null = null;
        for (;;) {
          this.块后跳过空白();
          if (this.is('关键字', '结束')) { this.adv(); break; }
          if (this.is('关键字', '情况')) {
            this.adv();
            const cv = this.parseExpression();
            this.eat('标点', ':');
            const cb = this.parseBlock(false);
            this.块后跳过空白();
            cases.push({ value: cv, body: cb });
            continue;
          }
          if (this.is('关键字', '默认')) {
            this.adv();
            this.eat('标点', ':');
            defaultBody = this.parseBlock(false);
            this.块后跳过空白();
            continue;
          }
          break;
        }
        return { kind: '选择', value, cases, defaultBody, line, col };
      }
      case '断言': {
        this.adv();
        const cond = this.parseExpression();
        let message: 表达式 | null = null;
        if (this.match('标点', ',')) message = this.parseExpression();
        this.eatLineEnd();
        return { kind: '断言', cond, message, line, col };
      }
      case '当': {
        this.adv();
        const cond = this.parseExpression();
        this.eat('标点', ':');
        const body = this.parseBlock(false);
        this.吃反缩进();
        return { kind: '当', cond, body, line, col };
      }
      case '循环': {
        this.adv();
        const times = this.parseExpression();
        this.match('关键字', '次'); // 可选：循环 3 次
        this.eat('标点', ':');
        const body = this.parseBlock(false);
        this.吃反缩进();
        return { kind: '计数循环', times, body, line, col };
      }
      case '遍历': {
        this.adv();
        const itemTok = this.eat('标识符');
        const item = String(itemTok.value);
        this.eat('关键字', '于');
        const iterable = this.parseExpression();
        this.eat('标点', ':');
        const body = this.parseBlock(false);
        this.吃反缩进();
        return { kind: '遍历', item, iterable, body, line, col };
      }
      case '函数': {
        this.adv();
        const nameTok = this.eat('标识符');
        const name = String(nameTok.value);
        this.eat('标点', '(');
        const params: 参数定义[] = [];
        if (!this.is('标点', ')')) {
          for (;;) {
            const variadic = this.match('运算符', '乘');
            const pname = this.eat('标识符');
            let hasDefault = false;
            let def: 表达式 | null = null;
            if (this.match('赋值等号')) {
              hasDefault = true;
              def = this.parseExpression();
            }
            params.push({ name: String(pname.value), hasDefault, default: def, variadic });
            if (this.match('标点', ',')) continue;
            break;
          }
        }
        this.eat('标点', ')');
        this.eat('标点', ':');
        const body = this.parseBlock(false);
        this.吃反缩进();
        return { kind: '函数定义', name, params, body, doc: null, line, col };
      }
      case '返回': {
        this.adv();
        let value: 表达式 | null = null;
        if (!this.is('换行') && !this.is('文件结束') && !this.is('反缩进')) {
          value = this.parseExpression();
        }
        this.eatLineEnd();
        return { kind: '返回', value, line, col };
      }
      case '跳出': {
        this.adv();
        this.eatLineEnd();
        return { kind: '跳出', line, col };
      }
      case '继续': {
        this.adv();
        this.eatLineEnd();
        return { kind: '继续', line, col };
      }
      case '抛出': {
        this.adv();
        const value = this.parseExpression();
        this.eatLineEnd();
        return { kind: '抛出', value, line, col };
      }
      case '尝试': {
        this.adv();
        this.eat('标点', ':');
        const body = this.parseBlock(false);
        this.块后跳过空白();
        const handlers: { name: string; body: 语句[] }[] = [];
        let finallyBody: 语句[] | null = null;
        for (;;) {
          this.块后跳过空白();
          if (this.is('关键字', '捕获')) {
            this.adv();
            const nameTok = this.eat('标识符');
            this.eat('标点', ':');
            const hb = this.parseBlock(false);
            this.块后跳过空白();
            handlers.push({ name: String(nameTok.value), body: hb });
            continue;
          }
          if (this.is('关键字', '最后')) {
            this.adv();
            this.eat('标点', ':');
            finallyBody = this.parseBlock(false);
            this.块后跳过空白();
            break;
          }
          break;
        }
        return { kind: '尝试', body, handlers, finallyBody, line, col };
      }
      case '导入': {
        this.adv();
        const pathTok = this.eat('文本');
        let alias: string | null = null;
        if (this.match('关键字', '为')) {
          alias = String(this.eat('标识符').value);
        }
        this.eatLineEnd();
        return { kind: '导入语句', path: String(pathTok.value), alias, line, col };
      }
      case '类': {
        this.adv();
        const nameTok = this.eat('标识符');
        this.eat('标点', ':');
        const body = this.parseBlock(false);
        this.吃反缩进();
        return { kind: '类定义', name: String(nameTok.value), body, line, col };
      }
      default:
        this.err('无法识别的关键字「' + kw + '」', '请检查关键字拼写', t);
    }
  }

  /** 若当前是块结束的反缩进则消费（块语句收尾统一用） */
  private 吃反缩进() {
    if (this.is('反缩进')) this.adv();
    // 显式闭合块内缩进不参与语义，一并跳过
    while (this.is('缩进') || this.is('反缩进')) this.adv();
  }

  /**
   * 块结束后的衔接清理：跳过换行与（显式块内的）缩进 token，
   * 使 否则/否则如果/捕获/最后/直到/情况/默认 等子句能被正常识别。
   */
  private 块后跳过空白() {
    /* 只跳过换行与「块自身收尾」的一个反缩进，绝不越过父层边界。 */
    let 已吃反缩进 = false;
    for (;;) {
      if (this.is('换行')) { this.adv(); continue; }
      if (this.is('缩进')) { this.adv(); continue; }
      if (this.is('反缩进')) {
        if (已吃反缩进) break;
        已吃反缩进 = true;
        this.adv();
        continue;
      }
      break;
    }
  }

  private eatLineEnd() {
    // 显式块内缩进 token 无意义，先跳过
    if (this.显式深度 > 0) while (this.is('缩进') || this.is('反缩进')) this.adv();
    if (this.is('换行')) { this.adv(); return; }
    if (this.is('文件结束')) return;
    if (this.is('反缩进')) return;
    if (this.is('关键字', '结束')) return;
    this.err('语句结束处有多余内容', '请检查是否缺少换行或分号', this.cur);
  }

  // ============ 表达式 ============

  private parseExpression(): 表达式 {
    const cond = this.parseBinary(1);
    // 0.2：三元表达式  条件 ? 真值 : 假值
    if (this.is('问号')) {
      this.adv();
      const then = this.parseExpression();
      this.eat('标点', ':');
      const els = this.parseExpression();
      return { kind: '三元', cond, then, else: els, line: cond.line, col: cond.col };
    }
    return cond;
  }

  private parseBinary(minPrec: number): 表达式 {
    let left = this.parseUnary();
    for (;;) {
      const t = this.cur;
      if (t.kind === '运算符') {
        const op = String(t.value);
        const prec = OPERATOR_PRECEDENCE[op];
        if (prec !== undefined && prec >= minPrec) {
          // 一元非 已在 parseUnary 处理，这里只处理二元
          this.adv();
          const right = this.parseBinary(prec + 1);
          if (op === '不属于') {
            const member: 表达式 = { kind: '二元', op: '属于', left, right, line: left.line, col: left.col };
            left = { kind: '一元', op: '非', operand: member, line: t.line, col: t.col };
          } else {
            left = { kind: '二元', op, left, right, line: left.line, col: left.col };
          }
          continue;
        }
      }
      break;
    }
    return left;
  }

  private parseUnary(): 表达式 {
    const t = this.cur;
    if (t.kind === '运算符' && t.value === '减') {
      this.adv();
      const operand = this.parseUnary();
      return { kind: '一元', op: '取负', operand, line: t.line, col: t.col };
    }
    if (t.kind === '运算符' && t.value === '非') {
      this.adv();
      const operand = this.parseUnary();
      return { kind: '一元', op: '非', operand, line: t.line, col: t.col };
    }
    if (t.kind === '运算符' && t.value === '位非') {
      this.adv();
      const operand = this.parseUnary();
      return { kind: '一元', op: '位非', operand, line: t.line, col: t.col };
    }
    return this.parsePower();
  }

  /** 乘方高于一元取负/非，且右结合；右侧递归一元以支持 2 ** -1。 */
  private parsePower(): 表达式 {
    const left = this.parsePostfix();
    if (this.is('运算符', '乘方')) {
      const t = this.adv();
      const right = this.parseUnary();
      const callee: 表达式 = { kind: '标识符', name: '次方', line: t.line, col: t.col };
      return { kind: '调用', callee, args: [left, right], line: left.line, col: left.col };
    }
    return left;
  }

  private parsePostfix(): 表达式 {
    let e = this.parsePrimary();
    for (;;) {
      if (this.is('标点', '(')) {
        this.adv();
        const args: 表达式[] = [];
        if (!this.is('标点', ')')) {
          for (;;) {
            args.push(this.parseExpression());
            if (this.match('标点', ',')) continue;
            break;
          }
        }
        this.eat('标点', ')');
        e = { kind: '调用', callee: e, args, line: e.line, col: e.col };
        continue;
      }
      if (this.is('标点', '[')) {
        this.adv();
        const index = this.parseExpression();
        this.eat('标点', ']');
        e = { kind: '索引', obj: e, index, line: e.line, col: e.col };
        continue;
      }
      if (this.is('标点', '.')) {
        this.adv();
        const nameTok = this.eat('标识符');
        e = { kind: '属性', obj: e, name: String(nameTok.value), line: e.line, col: e.col };
        continue;
      }
      break;
    }
    return e;
  }

  private parsePrimary(): 表达式 {
    const t = this.cur;
    if (t.kind === '整数') { this.adv(); return { kind: '整数', value: Number(t.value), line: t.line, col: t.col }; }
    if (t.kind === '小数') { this.adv(); return { kind: '小数', value: Number(t.value), line: t.line, col: t.col }; }
    if (t.kind === '文本') { this.adv(); return { kind: '文本', value: String(t.value), line: t.line, col: t.col }; }
    if (t.kind === '插值文本') {
      this.adv();
      const parts: (string | 表达式)[] = (t.parts ?? []).map(p => {
        if (typeof p === 'string') return p;
        // 内嵌 Token[] → 补文件结束标记，解析为单个表达式
        const inner: Token[] = [...(p as Token[]), { kind: '文件结束', value: null, parts: null, line: t.line, col: t.col }];
        return parseSingleExpression(inner, this.path);
      });
      return { kind: '插值', parts, line: t.line, col: t.col };
    }
    if (t.kind === '关键字') {
      if (t.value === '真') { this.adv(); return { kind: '真', line: t.line, col: t.col }; }
      if (t.value === '假') { this.adv(); return { kind: '假', line: t.line, col: t.col }; }
      if (t.value === '空') { this.adv(); return { kind: '空', line: t.line, col: t.col }; }
      if (t.value === '自我') { this.adv(); return { kind: '自我', line: t.line, col: t.col }; }
    }
    if (t.kind === '标识符') { this.adv(); return { kind: '标识符', name: String(t.value), line: t.line, col: t.col }; }
    if (t.kind === '标点') {
      if (t.value === '(') {
        this.adv();
        const e = this.parseExpression();
        this.eat('标点', ')');
        return e;
      }
      if (t.value === '[') {
        this.adv();
        const elements: 表达式[] = [];
        if (!this.is('标点', ']')) {
          for (;;) {
            elements.push(this.parseExpression());
            if (this.match('标点', ',')) continue;
            break;
          }
        }
        this.eat('标点', ']');
        return { kind: '列表', elements, line: t.line, col: t.col };
      }
      if (t.value === '{') {
        this.adv();
        const entries: { key: 表达式; value: 表达式 }[] = [];
        if (!this.is('标点', '}')) {
          for (;;) {
            const key = this.parseExpression();
            this.eat('标点', ':');
            const value = this.parseExpression();
            entries.push({ key, value });
            if (this.match('标点', ',')) continue;
            break;
          }
        }
        this.eat('标点', '}');
        return { kind: '字典', entries, line: t.line, col: t.col };
      }
    }
    this.err('期望表达式，却遇到 ' + (t.kind === '文件结束' ? '文件结束' : (t.value != null ? '「' + t.value + '」' : t.kind)), '请在此处写一个表达式', t);
  }
}
