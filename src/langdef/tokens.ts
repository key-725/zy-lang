/**
 * 语言定义单一数据源：关键字、运算符（符号+中文别名）、标点。
 *
 * 重要：编辑器（VS Code 扩展 / Monaco）、补全、高亮均从此文件生成，
 * 不允许在别处另行手工维护第二份关键字/运算符列表。
 */

/** 全部关键字（冻结自 docs/语言规范.md §2.5） */
export const KEYWORDS = [
  '变量', '赋值', '如果', '否则', '否则如果', '当', '遍历', '于', '循环', '次',
  '函数', '返回', '类', '初始化', '自我', '真', '假', '空',
  '尝试', '捕获', '最后', '抛出', '跳出', '继续', '导入', '为',
] as const;

/** 布尔字面量与空值的关键字子集（解析器用） */
export const TRUE_KW = '真';
export const FALSE_KW = '假';
export const NULL_KW = '空';

/**
 * 运算符：符号与中文别名完全等价，统一归一为规范名（kind）。
 * 例：'+' 与 '加' 都归一为 '加'。
 */
export const OPERATORS: Record<string, string> = {
  '+': '加', '加': '加',
  '-': '减', '减': '减',
  '*': '乘', '乘': '乘',
  '/': '除', '除': '除',
  '%': '取余', '取余': '取余',
  '==': '等于', '等于': '等于',
  '!=': '不等于', '不等于': '不等于',
  '<': '小于', '小于': '小于',
  '>': '大于', '大于': '大于',
  '<=': '小于等于', '小于等于': '小于等于',
  '>=': '大于等于', '大于等于': '大于等于',
  '&&': '且', '且': '且',
  '||': '或', '或': '或',
  '!': '非', '非': '非',
};

/** 运算符优先级（数字越大越先结合），供解析器使用 */
export const OPERATOR_PRECEDENCE: Record<string, number> = {
  '或': 1,
  '且': 2,
  '等于': 3, '不等于': 3,
  '小于': 4, '大于': 4, '小于等于': 4, '大于等于': 4,
  '加': 5, '减': 5,
  '乘': 6, '除': 6, '取余': 6,
};

/** 二元运算符集合 */
export const BINARY_OPERATORS = new Set(Object.keys(OPERATOR_PRECEDENCE));

/** 一元运算符集合（'取负' 是 '-' 单独用作一元时的规范名；'非' 逻辑非） */
export const UNARY_OPERATORS = new Set(['非', '取负']);

/** 单字符标点 */
export const PUNCT_LPAREN = '(';
export const PUNCT_RPAREN = ')';
export const PUNCT_LBRACKET = '[';
export const PUNCT_RBRACKET = ']';
export const PUNCT_LBRACE = '{';
export const PUNCT_RBRACE = '}';
export const PUNCT_COMMA = ',';
export const PUNCT_COLON = ':';
export const PUNCT_DOT = '.';
export const PUNCT_SEMI = ';';

/** 标点集合（词法器用） */
export const PUNCTUATION = new Set([
  PUNCT_LPAREN, PUNCT_RPAREN, PUNCT_LBRACKET, PUNCT_RBRACKET,
  PUNCT_LBRACE, PUNCT_RBRACE, PUNCT_COMMA, PUNCT_COLON, PUNCT_DOT, PUNCT_SEMI,
]);

/** 全角→半角归一化的基本全角区间（U+FF01–U+FF5E），加全角空格 U+3000 */
export const FULLWIDTH_START = 0xff01;
export const FULLWIDTH_END = 0xff5e;
export const FULLWIDTH_SPACE = 0x3000;
