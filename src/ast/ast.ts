/**
 * 中语 AST（抽象语法树）类型定义。
 * 判别联合 + 每个节点携带行列位置（行/列从 1 起，基于归一化后文本）。
 */

/** 参数定义 */
export interface 参数定义 {
  name: string;
  hasDefault: boolean;
  default: 表达式 | null;   // hasDefault 为真时有效
  variadic: boolean;        // *可变参数
}

export type 表达式 =
  | { kind: '整数'; value: number; line: number; col: number }
  | { kind: '小数'; value: number; line: number; col: number }
  | { kind: '文本'; value: string; line: number; col: number }
  | { kind: '插值'; parts: (string | 表达式)[]; line: number; col: number }
  | { kind: '真'; line: number; col: number }
  | { kind: '假'; line: number; col: number }
  | { kind: '空'; line: number; col: number }
  | { kind: '自我'; line: number; col: number }
  | { kind: '标识符'; name: string; line: number; col: number }
  | { kind: '列表'; elements: 表达式[]; line: number; col: number }
  | { kind: '字典'; entries: { key: 表达式; value: 表达式 }[]; line: number; col: number }
  | { kind: '调用'; callee: 表达式; args: 表达式[]; line: number; col: number }
  | { kind: '索引'; obj: 表达式; index: 表达式; line: number; col: number }
  | { kind: '属性'; obj: 表达式; name: string; line: number; col: number }
  | { kind: '一元'; op: '取负' | '非' | '位非'; operand: 表达式; line: number; col: number }
  | { kind: '二元'; op: string; left: 表达式; right: 表达式; line: number; col: number }
  | { kind: '三元'; cond: 表达式; then: 表达式; else: 表达式; line: number; col: number };

export type 语句 =
  | { kind: '表达式语句'; expr: 表达式; line: number; col: number }
  | { kind: '变量定义'; name: string; init: 表达式 | null; line: number; col: number }
  | { kind: '赋值'; name: string; value: 表达式; line: number; col: number }
  | { kind: '赋值目标'; target: 表达式; value: 表达式; line: number; col: number }
  | { kind: '如果'; branches: { cond: 表达式; body: 语句[] }[]; elseBody: 语句[] | null; line: number; col: number }
  | { kind: '当'; cond: 表达式; body: 语句[]; line: number; col: number }
  | { kind: '遍历'; item: string; iterable: 表达式; body: 语句[]; line: number; col: number }
  | { kind: '计数循环'; times: 表达式; body: 语句[]; line: number; col: number }
  | { kind: '函数定义'; name: string; params: 参数定义[]; body: 语句[]; doc: string | null; line: number; col: number }
  | { kind: '返回'; value: 表达式 | null; line: number; col: number }
  | { kind: '跳出'; line: number; col: number }
  | { kind: '继续'; line: number; col: number }
  | { kind: '抛出'; value: 表达式; line: number; col: number }
  | {
      kind: '尝试';
      body: 语句[];
      /** 捕获子句：可选类型过滤（捕获 类型错误 e：）；typeName 为 null 表示捕获全部 */
      handlers: { name: string; body: 语句[]; typeName: string | null }[];
      finallyBody: 语句[] | null;
      line: number; col: number;
    }
  | {
      kind: '导入语句';
      path: string;
      alias: string | null;
      /** 显式导出列表（导入 "x.zy" 导出 a, b）；null 表示导出模块全部顶层定义 */
      exports: string[] | null;
      line: number; col: number;
    }
  // 0.5：模块级导出声明  `导出 名字, 名字2` 或 `导出 函数 名(...)：… 结束`
  | { kind: '导出语句'; names: string[] | null; declaration: 语句 | null; line: number; col: number }
  | { kind: '类定义'; name: string; parent: string | null; body: 语句[]; line: number; col: number }
  // ---------- 0.2 新增 ----------
  | { kind: '复合赋值'; name: string; op: string; value: 表达式; line: number; col: number }
  | { kind: '自增自减'; name: string; delta: 1 | -1; line: number; col: number }
  | { kind: '对于'; init: 语句 | null; cond: 表达式 | null; update: 语句 | null; body: 语句[]; line: number; col: number }
  | { kind: '重复'; body: 语句[]; until: 表达式; line: number; col: number }
  | { kind: '选择'; value: 表达式; cases: { value: 表达式; body: 语句[] }[]; defaultBody: 语句[] | null; line: number; col: number }
  | { kind: '断言'; cond: 表达式; message: 表达式 | null; line: number; col: number };

export interface 程序 {
  statements: 语句[];
  sourcePath: string | null;
  /**
   * 模块显式导出名列表（0.5）。
   * 由解析阶段的「导出 …」语句汇总统合；null/undefined 表示模块未声明导出，
   * 此时沿用历史行为：模块全部顶层定义对外可见。
   */
  导出列表?: string[] | null;
}
