/**
 * 中语原生编译后端：AST → C → MSVC → 原生 exe。
 * 产物：约 100 KB，零依赖（静态链接 CRT，不依赖 中语.exe）。
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { 生成C程序 } from './gen.ts';

export interface 原生编译结果 {
  ok: boolean;
  输出?: string;
  字节数?: number;
  错误?: string;
  源码?: string;
}

export function 找Vcvars() {
  const roots = ['C:/Program Files/Microsoft Visual Studio', 'C:/Program Files (x86)/Microsoft Visual Studio'];
  const 找到 = [];
  for (const r of roots) {
    let years;
    try { years = fs.readdirSync(r); } catch { continue; }
    for (const y of years) {
      for (const ed of ['Community', 'Professional', 'Enterprise', 'BuildTools']) {
        const p = path.join(r, y, ed, 'VC', 'Auxiliary', 'Build', 'vcvars64.bat');
        if (fs.existsSync(p)) 找到.push({ year: y, p });
      }
    }
  }
  if (!找到.length) return null;
  找到.sort((a, b) => (parseInt(b.year, 10) || 0) - (parseInt(a.year, 10) || 0));
  return 找到[0] ? 找到[0].p : null;
}

export function 找运行时头() {
  const 候选 = [];
  /* 优先使用模块目录的源文件；发行副本仅在无源码时使用。 */
  try {
    const here = path.dirname(fileURLToPath(import.meta.url));
    候选.push(path.join(here, 'zy_rt.h'));
  } catch (e) {}
  候选.push(path.join(process.cwd(), 'src', 'build', 'native', 'zy_rt.h'));
  候选.push(path.join(path.dirname(process.execPath), 'zy_rt.h'));
  for (const c of 候选) {
    try { if (fs.existsSync(c)) return c; } catch (e) {}
  }
  return null;
}

export function 编译原生(程序对象, 输出文件, 选项) {
  const opt = 选项 || {};
  const vcvars = 找Vcvars();
  if (!vcvars) {
    return { ok: false, 错误: '本机未安装 MSVC，无法原生编译（需 Visual Studio 的 C++ 桌面开发组件）' };
  }

  let 源码;
  try {
    源码 = 生成C程序(程序对象, { 名称: opt.名称 });
  } catch (e) {
    return { ok: false, 错误: '代码生成失败：' + String((e && e.message) || e) };
  }

  /* 编译工作目录：优先输出文件所在目录（通常可写），避免系统 TEMP 的权限限制 */
  const 候选工作 = [opt.工作目录, path.dirname(path.resolve(输出文件)), process.cwd()];
  let 工作 = 候选工作[0] || process.cwd();
  for (const w of 候选工作) {
    if (!w) continue;
    try {
      fs.mkdirSync(w, { recursive: true });
      const 探针 = path.join(w, '.zy_write_probe');
      fs.writeFileSync(探针, 'x');
      fs.rmSync(探针, { force: true });
      工作 = w;
      break;
    } catch { /* 试下一个 */ }
  }
  /* 工作目录必须是绝对路径：bat 以该目录为 cwd 执行，若再拼相对目录会重复叠加。 */
  工作 = path.resolve(工作);
  fs.mkdirSync(工作, { recursive: true });

  const 头文件 = 找运行时头();
  if (!头文件) return { ok: false, 错误: '找不到运行时头文件 zy_rt.h', 源码: 源码 };

  const 标记 = String(Date.now());
  /* 中间产物一律用 ASCII 名：cmd 对含中文的路径会按 GBK 解析而失败 */
  const 中间exe = path.join(工作, 'zy_out_' + 标记 + '.exe');
  const c文件 = path.join(工作, 'zy_gen_' + 标记 + '.c');
  const bat = path.join(工作, 'zy_gen_' + 标记 + '.bat');
  const log = path.join(工作, 'zy_gen_' + 标记 + '.log');

  try {
    fs.writeFileSync(c文件, 源码, 'utf8');

    const 命令行 = [
      '@echo off',
      'call "' + vcvars + '" >nul 2>&1',
      'cl /nologo /utf-8 /std:c17 /MT /O2 /W3 /I"' + path.dirname(头文件) + '" /Fo:"' + path.join(工作, 'zy_gen.obj') + '" /Fe:"' + 中间exe + '" "' + c文件 + '" /link Advapi32.lib Shell32.lib >"' + log + '" 2>&1',
      'echo CL_EXIT:%ERRORLEVEL% >>"' + log + '"',
    ].join(String.fromCharCode(13, 10));
    fs.writeFileSync(bat, 命令行, 'latin1');  /* bat 用 ASCII 兼容编码写，避免 cmd 误解 */

    const 子目录 = path.join(工作, '.zy_build');
    try { fs.mkdirSync(子目录, { recursive: true }); } catch { /* 忽略 */ }
    const 子环境 = { ...process.env, TMP: 子目录, TEMP: 子目录 };
    spawnSync('cmd.exe', ['/c', bat], { encoding: 'utf8', timeout: 180000, cwd: 工作, env: 子环境 });

    /* 清理构建中间目录 */
    try { fs.rmSync(子目录, { recursive: true, force: true }); } catch { /* 忽略 */ }

    const 日志 = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';

    if (!fs.existsSync(中间exe)) {
      /* 失败时保留中间产物与日志，便于定位 MSVC 错误 */
      return { ok: false, 错误: '编译失败：' + 日志.slice(-2000), 源码: 源码, 工作目录: 工作, 中间产物: 中间exe };
    }

    /* 成功才清理构建中间产物 */
    try { fs.rmSync(c文件, { force: true }); } catch (e) {}
    try { fs.rmSync(bat, { force: true }); } catch (e) {}
    try { fs.rmSync(log, { force: true }); } catch (e) {}
    try { fs.rmSync(path.join(工作, 'zy_gen.obj'), { force: true }); } catch (e) {}

    /* 挪到最终路径（用 Node 的 rename，正确处理 Unicode 路径） */
    try {
      fs.rmSync(输出文件, { force: true });
      fs.renameSync(中间exe, 输出文件);
    } catch (e) {
      return { ok: false, 错误: '无法写入输出文件：' + String((e && e.message) || e), 源码: 源码 };
    }

    return { ok: true, 输出: 输出文件, 字节数: fs.statSync(输出文件).size, 源码: 源码 };
  } catch (e) {
    return { ok: false, 错误: '原生编译失败：' + String((e && e.message) || e), 源码: 源码 };
  }
}
