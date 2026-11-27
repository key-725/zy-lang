/**
 * 内建函数单一数据源：说明、参数表、返回类型。
 * 编辑器补全/悬停文档、解释器注册均从此生成。
 */

export interface BuiltinParam {
  name: string;
  optional?: boolean;
  variadic?: boolean;
}

export interface BuiltinInfo {
  name: string;
  params: BuiltinParam[];
  ret: string;
  doc: string;
}

export const BUILTINS: BuiltinInfo[] = [
  { name: '打印', params: [{ name: '内容', variadic: true }], ret: '空', doc: '输出参数（多参数用空格分隔）到标准输出。' },
  { name: '输入', params: [{ name: '提示', optional: true }], ret: '文本', doc: '读取一行输入，返回文本；可先输出提示。' },
  { name: '长度', params: [{ name: '对象' }], ret: '整数', doc: '文本/列表/字典的元素个数。' },
  { name: '范围', params: [{ name: '起点', optional: true }, { name: '终点' }, { name: '步长', optional: true }], ret: '列表', doc: '生成从起点到终点（开区间）的整数序列，可选步长。' },
  { name: '数字', params: [{ name: '值' }], ret: '数值', doc: '把文本或数值转为数值（整数/小数），失败抛数值错误。' },
  { name: '文本', params: [{ name: '值' }], ret: '文本', doc: '把任意值转为文本。' },
  { name: '类型', params: [{ name: '值' }], ret: '文本', doc: '返回值的类型名（整数/小数/文本/布尔/空/列表/字典/函数/对象/异常）。' },
  { name: '最大值', params: [{ name: '参数', variadic: true }], ret: '数值', doc: '返回参数中的最大值。' },
  { name: '最小值', params: [{ name: '参数', variadic: true }], ret: '数值', doc: '返回参数中的最小值。' },
  { name: '绝对值', params: [{ name: '数值' }], ret: '数值', doc: '返回数值的绝对值。' },
  { name: '读取文本', params: [{ name: '路径' }], ret: '文本', doc: '读取文件全部内容（UTF-8），失败抛输入输出错误。' },
  { name: '写入文本', params: [{ name: '路径' }, { name: '内容' }], ret: '空', doc: '覆写文件（UTF-8），失败抛输入输出错误。' },
];

/** 内建函数名集合（解析/checker 用） */
export const BUILTIN_NAMES = new Set(BUILTINS.map((b) => b.name));
