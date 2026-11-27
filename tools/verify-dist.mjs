/**
 * 验证 dist/中语.exe（SEA 单文件可执行）在系统临时目录运行正常。
 * 用法：node tools/verify-dist.mjs
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exe = path.join(root, 'dist', '中语.exe');
const exm = path.join(root, 'examples');
const tmp = fs.mkdtempSync(path.join(root, 'tmp', 'verify-'));

let 通过 = 0, 失败 = 0;
function 跑(args, opts) { return spawnSync(exe, args, Object.assign({ encoding: 'utf8', cwd: tmp, timeout: 20000 }, opts || {})); }
function 断言(名, 条件, 附加) { if (条件) { 通过++; console.log('PASS ' + 名); } else { 失败++; console.log('FAIL ' + 名 + (附加 ? ' -- ' + 附加 : '')); } }

// 1) --version
let r = 跑(['--version']);
断言('--version 退出码 0', r.status === 0, 'status=' + r.status);
断言('--version 输出中语 v0.1.0', r.stdout.indexOf('中语 v0.1.0') >= 0, 'stdout=' + JSON.stringify(r.stdout));

// 2) check 全部 11 个示例
for (const f of fs.readdirSync(exm).filter(x => x.endsWith('.zy')).sort()) {
  r = 跑(['check', path.join(exm, f)]);
  断言('check ' + f, r.status === 0 && r.stdout.indexOf('语法正确') >= 0, 'status=' + r.status);
}

// 3) run 全部 11 个示例
const 期望 = {
  '你好世界.zy': '你好，世界！',
  '斐波那契递归.zy': '34',
  '斐波那契迭代.zy': '55',
  '阶乘.zy': '720',
  'FizzBuzz.zy': 'Fizz',
  '快速排序.zy': '[1, 2, 3, 5, 7, 8, 9]',
  '冒泡排序.zy': '1, 2, 3',
  '字典计数.zy': '1: 3',
  '字符串处理.zy': '中语',
  '文件读写.zy': '你好，文件',
  '错误处理.zy': '捕获',
};
for (const f of Object.keys(期望)) {
  const t = path.join(exm, f);
  fs.mkdirSync(path.join(tmp, 'tmp'), { recursive: true });
  r = 跑(['run', t]);
  断言('run ' + f, r.status === 0 && r.stdout.indexOf(期望[f]) >= 0, 'status=' + r.status + ' stdout=' + JSON.stringify(r.stdout).slice(0, 140));
}

// 4) ast 输出
r = 跑(['ast', path.join(exm, '你好世界.zy')]);
断言('ast 含 调用', r.status === 0 && r.stdout.indexOf('调用') >= 0, 'status=' + r.status);

// 5) 退出码：无参应 2；坏文件应 1
r = 跑([]);
断言('无参数退出码 2', r.status === 2, 'status=' + r.status);
r = 跑(['run', path.join(tmp, '不存在.zy')]);
断言('坏文件退出码 1', r.status === 1, 'status=' + r.status);

console.log('===== 验证汇总：通过 ' + 通过 + ' / 失败 ' + 失败 + ' =====');
process.exit(失败 === 0 ? 0 : 1);
