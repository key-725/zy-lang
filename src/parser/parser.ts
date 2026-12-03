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

  /** 名称位置接受「标识符」或「关键字」：中文关键字常被用作方法/参数名（如 初始化）。 */
  private eat名字(说明 = '名称'): Token {
    const t = this.cur;
    if (t.kind === '标识符') return this.adv();
    if (t.kind === '关键字') return this.adv();
    this.err('期望' + 说明 + '，却遇到 ' + (t.kind === '文件结束' ? '文件结束' : (t.value != null ? '「' + t.value + '」' : t.kind)), '请补上合法的名称', t);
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
    return {
      statements,
      sourcePath: this.path,
      导出列表: this.导出名.length > 0 ? this.导出名 : null,
    };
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
  /** 本模块「导出 …」汇总的名字（0.5 模块化） */
  private 导出名: string[] = [];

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

  /** 能开启语句块的关键字（探测内层块时需要把它们的 结束 排除）。 */
  private static 块开启关键字 = new Set([
    '如果', '否则如果', '除非', '当', '遍历', '循环', '对于', '重复',
    '选择', '函数', '类', '尝试', '导入', '导出', '计数循环',
  ]);

  /**
   * 预扫描：本块是以「结束」闭合，还是旧式缩进闭合。
   *
   * 计数规则：\`缩进\` 进入更深层级；遇到「块开启关键字」时记一层，
   * 其自身的 \`结束\` 只抵消这一层，不归属本块；
   * 只有当 \`块开启层\` 归零、且 \`反缩进\` 回到父层（深度 0）时仍见 \`结束\`，
   * 才认定本块是显式闭合。
   */
  private 块使用结束(): boolean {
    let 深度 = 0;
    let 块层 = 0;
    for (let i = this.pos; i < this.toks.length; i++) {
      const t = this.toks[i];
      if (t.kind === '缩进') { 深度++; continue; }
      if (t.kind === '反缩进') {
        深度--;
        /* 缩进层级归零 = 已回到父层，说明本块由缩进闭合（旧式），
         * 其后的 结束 属于开启本块的语句本身，不能算作体的闭合。 */
        if (深度 === 0) return false;
        continue;
      }
      if (t.kind === '文件结束') return false;
      if (t.kind === '关键字' && t.value === '结束') {
        if (块层 > 0) { 块层--; continue; }   // 关闭的是内层块
        return true;                          // 本层的结束
      }
      if (t.kind === '关键字' && Parser.块开启关键字.has(String(t.value))) {
        块层++;
      }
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
        const nameTok = this.eat名字('属性名');
        e = { kind: '属性', obj: e, name: String(nameTok.value), line: e.line, col: e.col };
        continue;
      }
      break;
    }
    return e;
  }

  private parseStatement(): 语句 {
    const t = this.cur;
    /* 自我.字段 = 值 / 自我.方法() 这类以 自我 开头的语句，按赋值目标或表达式处理。 */
    if (t.kind === '关键字' && t.value === '自我') {
      const 目标 = this.parseAssignTarget();
      if (this.is('赋值等号')) {
        this.adv();
        const value = this.parseExpression();
        this.eatLineEnd();
        return { kind: '赋值目标', target: 目标, value, line: t.line, col: t.col };
      }
      /* 也可以是复合赋值 自我.x += 1 */
      if (this.is('复合赋值')) {
        const opTok = this.adv();
        const value = this.parseExpression();
        this.eatLineEnd();
        /* 脱糖：自我.x = 自我.x op 值 */
        const 重读 = { ...目标 } as typeof 目标;
        const 二元: 表达式 = { kind: '二元', op: String(opTok.value), left: 重读, right: value, line: t.line, col: t.col };
        return { kind: '赋值目标', target: 目标, value: 二元, line: t.line, col: t.col };
      }
      /* 既非赋值也非复合赋值：按完整表达式语句处理（可含方法调用链）。 */
      const expr = this.parsePostfixFrom(目标);
      this.eatLineEnd();
      return { kind: '表达式语句', expr, line: t.line, col: t.col };
    }
    switch (t.kind) {
      case '关键字': return this.parseKeywordStatement(t);
      default: break;
    }
    // 0.5 模块化：导出 标记（标识符形式，避免占用关键字表）
    if (this.识别导出标记()) return this.parseExportStatement();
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
        this.吃结束();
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
        this.吃结束();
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
        this.吃结束();
        return { kind: '对于', init, cond, update, body, line, col };
      }
      case '重复': {
        // 重复： … 直到 条件
        this.adv();
        this.eat('标点', ':');
        const body = this.parseBlock(false);
        this.块后跳过空白();
        this.吃结束();
        this.eat('关键字', '直到');
        const until = this.parseExpression();
        this.eatLineEnd();
        this.吃结束();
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
        this.吃结束();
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
        this.吃结束();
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
        this.吃结束();
        return { kind: '遍历', item, iterable, body, line, col };
      }
      case '函数': {
        this.adv();
        const nameTok = this.eat名字('函数名');
        const name = String(nameTok.value);
        this.eat('标点', '(');
        const params: 参数定义[] = [];
        if (!this.is('标点', ')')) {
          for (;;) {
            const variadic = this.match('运算符', '乘');
            const pname = this.eat名字('参数名');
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
        this.吃结束();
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
        const handlers: { name: string; body: 语句[]; typeName: string | null }[] = [];
        let finallyBody: 语句[] | null = null;
        for (;;) {
          this.块后跳过空白();
          if (this.is('关键字', '捕获')) {
            this.adv();
            /* 0.5：支持可选错误类型过滤  捕获 类型错误 e：
             * 写法识别：捕获 <类型名> <变量名>：  两个标识符 → 前者为类型。
             * 兼容：捕获 e： 只有一个标识符 → 捕获全部。 */
            let typeName: string | null = null;
            let nameTok = this.eat('标识符');
            if (this.is('标识符')) {
              typeName = String(nameTok.value);
              nameTok = this.eat('标识符');
            }
            this.eat('标点', ':');
            const hb = this.parseBlock(false);
            this.块后跳过空白();
            handlers.push({ name: String(nameTok.value), body: hb, typeName });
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
        /* 显式块：本层 尝试 的闭合符，必须在此消费，避免泄漏给外层语句流。 */
        if (this.is('关键字', '结束')) this.adv();
        return { kind: '尝试', body, handlers, finallyBody, line, col };
      }
      case '导入': {
        this.adv();
        const pathTok = this.eat('文本');
        let alias: string | null = null;
        if (this.match('关键字', '为')) {
          alias = String(this.eat('标识符').value);
        }
        /* 0.5：显式导出列表  导入 "工具.zy" 导出 a, b */
        let exports: string[] | null = null;
        if (this.识别导出标记()) {
          this.adv();                    // 消费「导出」标记
          exports = this.parseExportNameList();
        }
        this.eatLineEnd();
        return { kind: '导入语句', path: String(pathTok.value), alias, exports, line, col };
      }
      case '类': {
        /* 类体只允许方法（函数定义），每行一个。
         * 继承写法：类 子 继承 父：。「继承」按上下文识别（不是保留关键字），
         * 因此它仍可作为普通标识符/变量名使用。 */
        this.adv();
        const nameTok = this.eat('标识符');
        const name = String(nameTok.value);
        let parent: string | null = null;
        if (this.cur.kind === '标识符' && String(this.cur.value) === '继承') {
          this.adv();
          parent = String(this.eat('标识符').value);
        }
        this.eat('标点', ':');
        const body = this.parseBlock(false);
        this.吃反缩进();
        this.吃结束();
        return { kind: '类定义', name, parent, body, line, col };
      }
      default:
        this.err('无法识别的关键字「' + kw + '」', '请检查关键字拼写', t);
    }
  }

  /**
   * 若当前是块结束的反缩进则消费（块语句收尾统一用）。
   *
   * 只消费**一个**反缩进：连续多个反缩进代表多层块同时结束，多吞会
   * 越过外层块边界（典型症状：类体把类后面的语句也吃进类里）。
   * 显式闭合（结束）块内没有语义意义的前导缩进 token，先跳过。
   */
  private 吃反缩进() {
    while (this.is('缩进')) this.adv();
    if (this.is('反缩进')) this.adv();
  }

  /** 消费块语句的显式闭合符 结束（体用缩进闭合、语句用 结束 闭合时也适用）。 */
  private 吃结束() {
    if (this.is('关键字', '结束')) this.adv();
  }

  /**
   * 识别「导出」标记（模块化增强）。
   *
   * 「导出」不是保留关键字（不进入 KEYWORDS，避免破坏旧程序里叫「导出」的变量），
   * 因此这里按「标识符 导出 + 后随标识符/函数/变量/类」的模式识别：
   *   导出 函数 f(...)：…     导出 变量 x = 1     导出 名字, 名字2
   */
  private 识别导出标记(): boolean {
    const t = this.cur;
    if (t.kind !== '标识符' || t.value !== '导出') return false;
    const n = this.peek(1);
    if (!n) return false;
    if (n.kind === '标识符') return true;
    if (n.kind === '关键字' && (n.value === '函数' || n.value === '变量' || n.value === '类')) return true;
    return false;
  }

  /** 解析导出名单：a, b, c */
  private parseExportNameList(): string[] {
    const 名: string[] = [];
    for (;;) {
      名.push(String(this.eat('标识符').value));
      if (this.match('标点', ',')) continue;
      break;
    }
    return 名;
  }

  /** 解析「导出 …」语句（模块化增强） */
  private parseExportStatement(): 语句 {
    const t = this.cur;              // 「导出」标识符
    const line = t.line, col = t.col;
    this.adv();
    const 下一 = this.cur;
    /* 导出 函数/变量/类 … → 内联声明并导出 */
    if (下一.kind === '关键字' && (下一.value === '函数' || 下一.value === '变量' || 下一.value === '类')) {
      const 声明 = this.parseKeywordStatement(下一);
      const 名 = (声明 as { name?: string }).name;
      const 名单 = typeof 名 === 'string' && 名 ? [名] : null;
      if (名单) for (const n of 名单) this.导出名.push(n);
      this.吃结束();
      return { kind: '导出语句', names: 名单, declaration: 声明, line, col };
    }
    /* 导出 名字, 名字2 → 只标记可见性 */
    const 名单 = this.parseExportNameList();
    for (const n of 名单) this.导出名.push(n);
    this.eatLineEnd();
    this.吃结束();
    return { kind: '导出语句', names: 名单, declaration: null, line, col };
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
    return this.parsePostfixFrom(this.parsePrimary());
  }

  /** 从已有表达式继续解析后缀链（调用/索引/属性），供自我语句复用。 */
  private parsePostfixFrom(e: 表达式): 表达式 {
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
