/**
 * 从 src/langdef（单一数据源）生成编辑器 UI 的高亮数据。
 * 用法：node tools/gen-editor-ui.mjs
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { KEYWORDS } from '../src/langdef/tokens.ts';
import { BUILTINS } from '../src/langdef/builtins.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'editor', 'ui', 'renderer', 'langdef.json');
const data = {
  keywords: KEYWORDS,
  builtins: BUILTINS.map((b) => b.name),
};
fs.writeFileSync(out, JSON.stringify(data, null, 2) + '\n', 'utf8');
console.log('✔ ' + path.relative(root, out) + '：关键字 ' + data.keywords.length + ' 个，内建函数 ' + data.builtins.length + ' 个');
