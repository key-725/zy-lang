#!/usr/bin/env node
/**
 * 从编译器单一数据源（src/langdef/tokens.ts + builtins.ts）生成 VS Code 资源：
 *   editor/vscode/syntaxes/zy.tmLanguage.json
 *   editor/vscode/completions.json
 * 用法：node tools/gen-vscode.mjs [--out 目录]
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { KEYWORDS, OPERATORS } from '../src/langdef/tokens.ts';
import { BUILTINS } from '../src/langdef/builtins.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(__dirname, '..');

// ---- 分类关键字 ----
const 控制关键字 = ['如果','否则','否则如果','当','遍历','于','循环','次','返回','跳出','继续','抛出','尝试','捕获','最后'];
const 声明关键字 = ['变量','赋值','函数','类','导入','为','初始化'];
const 字面量 = ['真','假','空'];
const 自我关键字 = ['自我'];
const 其余关键字 = KEYWORDS.filter(k => !控制关键字.includes(k) && !声明关键字.includes(k) && !字面量.includes(k) && !自我关键字.includes(k));

// 词界（前后不能是字母/数字/下划线/中文字符）
const 前置 = '(?<![A-Za-z0-9_\\u4e00-\\u9fff])';
const 后置 = '(?![A-Za-z0-9_\\u4e00-\\u9fff])';
function 词界(list) { return 前置 + '(?:' + list.join('|') + ')' + 后置; }

// 符号运算符（需转义正则元字符）
const 元字符 = '.*+?^${}()|[]\\';
function 转义正则(s) {
  let r = '';
  for (const ch of s) r += 元字符.includes(ch) ? '\\' + ch : ch;
  return r;
}
const 符号运算符 = Object.keys(OPERATORS).filter(k => !/[\u4e00-\u9fff]/.test(k));
const 符号正则 = 符号运算符.map(转义正则).sort((a, b) => b.length - a.length).join('|');
const 中文运算符 = Object.keys(OPERATORS).filter(k => /[\u4e00-\u9fff]/.test(k)).sort((a, b) => b.length - a.length);

// 转义序列正则：匹配 反斜杠 + (n|r|t|'|")。用字符码构造，彻底避开字符串转义歧义。
// 目标正则值（JS 字符串）：\\[nrt'\"]（TextMate 中一个字面反斜杠写作 \\）
const 反斜杠 = String.fromCharCode(92);
const 转义序列正则 = 反斜杠 + 反斜杠 + '[nrt' + String.fromCharCode(39) + String.fromCharCode(34) + ']';
// ---- tmLanguage ----
const tm = {
  '$schema': 'https://raw.githubusercontent.com/martinring/tmgl/master/schema/tmlanguage.schema.json',
  name: '中语',
  scopeName: 'source.zy',
  fileTypes: ['zy'],
  patterns: [
    { include: '#comments' }, { include: '#strings' }, { include: '#doc-function' },
    { include: '#keywords' }, { include: '#operators' }, { include: '#numbers' }, { include: '#identifiers' },
  ],
  repository: {
    comments: { patterns: [
      { match: '///.*$', name: 'comment.line.documentation.zy' },
      { match: '//.*$', name: 'comment.line.zy' },
    ] },
    strings: { patterns: [
      {
        name: 'string.quoted.double.zy',
        begin: '"',
        end: '"(?!")',
        beginCaptures: { 0: { name: 'punctuation.definition.string.begin.zy' } },
        endCaptures: { 0: { name: 'punctuation.definition.string.end.zy' } },
        patterns: [
          { include: '#interpolation' },
          { match: 转义序列正则, name: 'constant.character.escape.zy' },
        ],
      },
    ] },
    interpolation: { patterns: [
      {
        name: 'string.interpolated.zy',
        begin: '\\$\\{',
        end: '\\}',
        patterns: [
          { include: '#keywords' }, { include: '#operators' }, { include: '#numbers' }, { include: '#identifiers' },
        ],
      },
    ] },
    'doc-function': { patterns: [
      {
        match: 前置 + '(函数)' + 后置 + '\\s+([A-Za-z_\\u4e00-\\u9fff][A-Za-z0-9_\\u4e00-\\u9fff]*)',
        captures: { '1': { name: 'keyword.declaration.zy' }, '2': { name: 'entity.name.function.zy' } },
      },
    ] },
    keywords: { patterns: [
      { match: 词界(字面量), name: 'constant.language.zy' },
      { match: 词界(声明关键字), name: 'keyword.declaration.zy' },
      { match: 词界(控制关键字), name: 'keyword.control.zy' },
      { match: 词界(自我关键字), name: 'keyword.other.zy' },
      { match: 词界(其余关键字), name: 'keyword.other.zy' },
    ] },
    operators: { patterns: [
      { match: 前置 + '(?:' + 符号正则 + ')' + 后置, name: 'keyword.operator.zy' },
      { match: 词界(中文运算符), name: 'keyword.operator.zy' },
    ] },
    numbers: { patterns: [
      { match: '\\b(?:\\d+(?:\\.\\d+)?|\\.\\d+)\\b', name: 'constant.numeric.zy' },
    ] },
    identifiers: { patterns: [
      { match: '[A-Za-z_\\u4e00-\\u9fff][A-Za-z0-9_\\u4e00-\\u9fff]*', name: 'variable.other.zy' },
    ] },
  },
};

// ---- 补全 ----
function 关键字补全() {
  return [
    ...字面量.map(k => ({ label: k, kind: 'Constant', detail: '字面量', insertText: k })),
    ...声明关键字.map(k => ({ label: k, kind: 'Keyword', detail: '关键字', insertText: k + ' ' })),
    ...控制关键字.map(k => ({ label: k, kind: 'Keyword', detail: '关键字', insertText: k + ' ' })),
    ...自我关键字.map(k => ({ label: k, kind: 'Keyword', detail: '关键字', insertText: k })),
    ...其余关键字.map(k => ({ label: k, kind: 'Keyword', detail: '关键字', insertText: k + ' ' })),
  ];
}

function 内建补全() {
  const 片段 = (b) => {
    // 用 '${N:名}' 提供 tab 位；字符串拼接避免反引号插值问题
    let s = b.name + '(';
    let i = 0;
    for (const p of b.params) {
      if (i > 0) s += ', ';
      i++;
      s += '${' + String(i) + ':' + p.name + '}';
    }
    return s + ')';
  };
  return BUILTINS.map(b => {
    const 参数 = b.params.map(p => (p.variadic ? '...' : '') + p.name + (p.optional ? '?' : '')).join(', ');
    return { label: b.name, kind: 'Function', detail: b.name + '(' + 参数 + ') → ' + b.ret, documentation: b.doc, insertText: 片段(b) };
  });
}

const 补全 = { keywords: 关键字补全(), builtins: 内建补全() };

// ---- 输出 ----
const args = process.argv.slice(2);
let outDir = path.join(REPO, 'editor', 'vscode');
const outIdx = args.indexOf('--out');
if (outIdx >= 0 && args[outIdx + 1]) outDir = path.resolve(args[outIdx + 1]);
fs.mkdirSync(path.join(outDir, 'syntaxes'), { recursive: true });
fs.writeFileSync(path.join(outDir, 'syntaxes', 'zy.tmLanguage.json'), JSON.stringify(tm, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(outDir, 'completions.json'), JSON.stringify(补全, null, 2) + '\n', 'utf8');
console.log('已生成:');
console.log('  ' + path.join(outDir, 'syntaxes', 'zy.tmLanguage.json'));
console.log('  ' + path.join(outDir, 'completions.json'));
console.log('关键字 ' + KEYWORDS.length + ' 个，内建函数 ' + BUILTINS.length + ' 个');