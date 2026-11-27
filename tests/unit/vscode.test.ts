import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { PassThrough } from 'node:stream';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { KEYWORDS } from '../../src/langdef/tokens.ts';
import { BUILTINS } from '../../src/langdef/builtins.ts';

const 这里 = path.dirname(fileURLToPath(import.meta.url));
const 仓库 = path.resolve(这里, '..', '..');

test('生成脚本从 langdef 产出合法的高亮文件', () => {
  const outDir = path.join(os.tmpdir(), 'zy-gen-test-' + Date.now());
  // 沙箱限制：子进程 spawn 须 stdio inherit，不能捕获 stdout，故用退出码 + 读生成文件验证
  const r = spawnSync(process.execPath, ['tools/gen-vscode.mjs', '--out', outDir], {
    cwd: 仓库, stdio: 'inherit',
  });
  assert.equal(r.status, 0, '生成脚本应成功退出');
  const tmPath = path.join(outDir, 'syntaxes', 'zy.tmLanguage.json');
  const json = JSON.parse(fs.readFileSync(tmPath, 'utf8'));
  assert.equal(json.scopeName, 'source.zy');
  assert.equal(json.fileTypes[0], 'zy');
  assert.ok(json.repository.keywords, '应有关键词语法规则');
  assert.ok(json.repository.strings, '应有字符串语法规则');
  // 守护：所有 TextMate 正则应可编译（防止规则被静默丢弃或转义出错）
  const 正则字段 = [];
  (function walk(n) {
    if (n == null) return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (typeof n === 'object') { for (const v of Object.values(n)) walk(v); return; }
    if (typeof n === 'string' && n.length > 0 && (/[\\^$.*+?()[\]{}|]/.test(n) || n.startsWith('\\'))) 正则字段.push(n);
  })(json);
  for (const re of 正则字段) {
    assert.doesNotThrow(() => new RegExp(re, 'u'), '正则应可编译：' + re);
  }
  assert.ok(正则字段.length > 10, '应有足够多的语法规则被守护');

  const compPath = path.join(outDir, 'completions.json');
  const comp = JSON.parse(fs.readFileSync(compPath, 'utf8'));
  assert.ok(Array.isArray(comp.keywords) && comp.keywords.length > 0);
  assert.ok(Array.isArray(comp.builtins) && comp.builtins.length > 0);
  fs.rmSync(outDir, { recursive: true, force: true });
});

test('语法规则命中示例源码（tokenization 冒烟）', () => {
  const json = JSON.parse(fs.readFileSync(path.join(仓库, 'editor', 'vscode', 'syntaxes', 'zy.tmLanguage.json'), 'utf8'));
  const rep = json.repository;
  const 斐 = '斐波那契';
  // 关键字：控制关键字命中「如果/遍历」
  const 控制 = new RegExp(rep.keywords.patterns[2].match, 'u');
  assert.ok(控制.test('如果'), '「如果」应命中控制关键字');
  assert.ok(控制.test('遍历'), '「遍历」应命中控制关键字');
  // 中文运算符：词界区分 小于(运算符) 与 小于号(标识符)
  const 中文运 = new RegExp(rep.operators.patterns[1].match, 'u');
  assert.ok(中文运.test('小于'), '「小于」应命中中文运算符');
  assert.ok(!中文运.test('小于号'), '「小于号」不应误命中');
  // 注释：/// 文档注释 与 // 行注释
  assert.ok(new RegExp(rep.comments.patterns[0].match, 'u').test('/// 函数说明（文档注释）'));
  assert.ok(new RegExp(rep.comments.patterns[1].match, 'u').test('// 中语示例：递归求斐波那契数列'));
  // 数字
  assert.ok(new RegExp(rep.numbers.patterns[0].match, 'u').test('10'));
  // 整数
  assert.ok(new RegExp(rep.numbers.patterns[0].match, 'u').test('0'));
  // 小数
  assert.ok(new RegExp(rep.numbers.patterns[0].match, 'u').test('0.1'));
  // doc-function：命中「函数 斐波那契」并捕获函数名
  const df = new RegExp(rep['doc-function'].patterns[0].match, 'u');
  const m = df.exec('函数 斐波那契(n)：');
  assert.ok(m, '「函数 斐波那契」应命中函数定义规则');
  assert.equal(m[2], 斐, '应捕获函数名');
  // 标识符
  assert.ok(new RegExp(rep.identifiers.patterns[0].match, 'u').test(斐));
  // 字符串 begin + 插值 begin：
  const s = '打印("你好，${名字}！")';
  const 串begin = new RegExp(rep.strings.patterns[0].begin, 'u');
  const 插begin = new RegExp(rep.interpolation.patterns[0].begin, 'u');
  assert.ok(串begin.test(s), '字符串起始应命中');
  assert.ok(插begin.test(s), '插值 ${ 应命中');
  // 转义序列正则应匹配 \n
  const 转义 = rep.strings.patterns[0].patterns[1].match;
  assert.ok(new RegExp(转义, 'u').test('\\n'), '转义序列正则应匹配 \\n');
});

test('补全列表与 langdef 单一数据源一致', () => {
  const comp = JSON.parse(fs.readFileSync(path.join(仓库, 'editor', 'vscode', 'completions.json'), 'utf8'));
  assert.equal(comp.keywords.length, KEYWORDS.length, '关键字补全数量应等于 KEYWORDS');
  assert.equal(comp.builtins.length, BUILTINS.length, '内建函数补全数量应等于 BUILTINS');
  for (const k of KEYWORDS) assert.ok(comp.keywords.some((x) => x.label === k), '缺少关键字补全：' + k);
  for (const b of BUILTINS) assert.ok(comp.builtins.some((x) => x.label === b.name), '缺少内建补全：' + b.name);
});

test('一键运行 runZyFile：构造命令并把输出渲染到 channel（注入 fake spawn）', async () => {
  const lib = await import('../../editor/vscode/lib.js');
  const mod = lib.default || lib;
  let 记录 = null;
  let 子进程 = null;
  const fakeSpawn = (cmd, argv, opts) => {
    记录 = { cmd, argv, opts };
    const events = {};
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    子进程 = {
      stdout, stderr,
      on(ev, cb) { (events[ev] = events[ev] || []).push(cb); return this; },
      emit(ev, ...args) { for (const cb of events[ev] || []) cb(...args); },
    };
    return 子进程;
  };
  const out = [];
  const channel = { append: (t) => out.push(String(t)), appendLine: (t) => out.push(String(t) + '\n'), clear() {}, show() {} };
  const 文件 = path.join(仓库, 'examples', '你好世界.zy');
  const cliMain = path.join(仓库, 'src', 'cli', 'main.ts');
  const 任务 = mod.runZyFile(文件, { node: 'node', cliMain, cwd: 仓库, channel, spawnFn: fakeSpawn });
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(记录, '应调用一次 spawn');
  assert.equal(记录.cmd, 'node');
  assert.deepEqual(记录.argv, [cliMain, 'run', 文件]);
  子进程.stdout.write('你好，世界！');
  子进程.stdout.end();
  子进程.emit('close', 0);
  const { code } = await 任务;
  assert.equal(code, 0);
  assert.ok(out.join('').includes('你好，世界！'), 'channel 应收到的输出，实际：' + JSON.stringify(out.join('')));
});

test('extension.js 含激活钩子与命令接线', () => {
  const src = fs.readFileSync(path.join(仓库, 'editor', 'vscode', 'extension.js'), 'utf8');
  assert.ok(src.includes('module.exports = { activate, deactivate }'));
  assert.ok(src.includes('zy.runFile'));
  assert.ok(src.includes('registerCompletionItemProvider'));
  assert.ok(src.includes('createOutputChannel'));
  const pkg = JSON.parse(fs.readFileSync(path.join(仓库, 'editor', 'vscode', 'package.json'), 'utf8'));
  assert.equal(pkg.main, './extension.js');
  assert.ok(pkg.contributes.grammars[0].path.includes('zy.tmLanguage.json'));
});
