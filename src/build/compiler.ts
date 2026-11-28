/**
 * 中语编译器：把 .zy 编译为独立 exe。
 *
 * 两种模式：
 *
 *   静态编译（static）
 *     复制「中语.exe」（内嵌完整解释器）+ 尾部追加源码包。
 *     产物完全自包含：拷到任何机器/目录都能直接运行，不需要 中语.exe。
 *     体积约 89 MB（与 中语.exe 相同）。
 *
 *   动态编译（dynamic）
 *     使用 tiny 启动器（约 50 KB，C 编写）+ 尾部追加源码包。
 *     运行时由启动器找到「中语.exe」并调用它执行内嵌源码。
 *     体积小、启动快，但运行机器上必须有 中语.exe。
 *
 * 共同点：源码都以「尾部追加包」的形式嵌在 exe 末尾（见 pkg.ts）。
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { 写包, 读包, 安全目录偏移 } from './pkg.ts';
import type { 编译模式 } from './pkg.ts';
import { 解析签名配置, 签名exe } from './sign.ts';
import { tokenize } from '../lexer/lexer.ts';
import { parseProgram } from '../parser/parser.ts';

export interface 编译选项 {
  源文件: string;
  输出文件: string;
  模式: 编译模式;
  宿主exe: string;
  启动器exe?: string;
  /** 产出后是否自动重签（默认 false；CLI --sign 或默认证书存在时启用） */
  自动签名?: boolean;
}

export interface 编译结果 {
  ok: boolean;
  输出?: string;
  字节数?: number;
  模式?: 编译模式;
  错误?: string;
  /** 是否完成签名（undefined 表示未尝试） */
  已签名?: boolean;
}

/** 编译前先做词法+语法检查，语法错误不产出 exe */
function 预检查(源码: string, 文件: string): string | null {
  try {
    const toks = tokenize(源码, 文件);
    parseProgram(toks, 文件);
    return null;
  } catch (e) {
    const 有格式 = e && typeof (e as { format?: unknown }).format === 'function';
    if (有格式) return (e as { format: () => string }).format();
    return String((e as Error)?.message ?? e);
  }
}

export function 编译为exe(选项: 编译选项): 编译结果 {
  const { 源文件, 输出文件, 模式, 宿主exe, 启动器exe } = 选项;

  let 源码: string;
  try {
    源码 = fs.readFileSync(源文件, 'utf8');
  } catch {
    return { ok: false, 错误: '无法读取源文件「' + 源文件 + '」' };
  }

  const 语法错误 = 预检查(源码, 源文件);
  if (语法错误) return { ok: false, 错误: 语法错误 };

  /* 选择基础 exe：静态用完整解释器，动态用 tiny 启动器 */
  const 基础 = 模式 === 'dynamic' ? 启动器exe : 宿主exe;
  if (!基础 || !fs.existsSync(基础)) {
    const 缺失 = 模式 === 'dynamic'
      ? '找不到启动器「' + (基础 ?? '未指定') + '」，请先运行 node tools/build-launcher.mjs'
      : '找不到宿主编译器「' + (宿主exe ?? '未指定') + '」';
    return { ok: false, 错误: 缺失 };
  }

  try {
    const 输出目录 = path.dirname(输出文件);
    if (输出目录) fs.mkdirSync(输出目录, { recursive: true });
    fs.copyFileSync(基础, 输出文件);

    /* 宿主可能已带签名或旧包：两者都追加在文件末尾，必须先剥掉，
     * 否则新写包的索引会被遮挡，exe 读不到源码。
     *
     * 剥法：取「旧包偏移」与「证书表偏移」中较小的那个截断。 */
    {
      const buf = fs.readFileSync(输出文件);
      const 候选: number[] = [buf.length];
      const 旧包 = 读包(输出文件);
      if (旧包.ok) 候选.push(旧包.偏移);
      const 证书偏移 = 安全目录偏移(buf);
      if (证书偏移 > 0) 候选.push(证书偏移);
      const 截断到 = Math.min(...候选);
      if (process.env.ZY_SIGN_DEBUG === '1') {
        console.error('[compile] 大小=' + buf.length + ' 候选=' + JSON.stringify(候选) + ' 截断到=' + 截断到);
      }
      if (截断到 < buf.length) fs.truncateSync(输出文件, 截断到);
      /* 截断后必须清零 PE 安全目录，否则签名器认为仍有残留签名数据 */
      {
        const 新buf = fs.readFileSync(输出文件);
        try {
          const peOff = 新buf.readUInt32LE(0x3c);
          const optOff = peOff + 24;
          const magic = 新buf.readUInt16LE(optOff);
          const dataDirOff = magic === 0x20b ? optOff + 112 : optOff + 96;
          const secOff = dataDirOff + 32;
          if (新buf.readUInt32LE(secOff) !== 0 || 新buf.readUInt32LE(secOff + 4) !== 0) {
            const 修 = Buffer.from(新buf);
            修.writeUInt32LE(0, secOff);
            修.writeUInt32LE(0, secOff + 4);
            fs.writeFileSync(输出文件, 修);
            if (process.env.ZY_SIGN_DEBUG === '1') console.error('[compile] 已清零安全目录');
          }
        } catch { /* 忽略 */ }
      }
    }

    写包(输出文件, 源码, 模式);
  } catch (e) {
    return { ok: false, 错误: '写入失败：' + String((e as Error)?.message ?? e) };
  }

  /* 可选：产出后重签（追加源码会让宿主签名失效） */
  let 已签名: boolean | undefined;
  if (选项.自动签名) {
    const 配置 = 解析签名配置([
      path.dirname(宿主exe ?? ''),
      path.dirname(输出文件),
      path.dirname(process.execPath),
    ]);
    if (配置) {
      const 签 = 签名exe(输出文件, 配置);
      已签名 = 签.ok;
    }
  }

  return {
    ok: true,
    输出: 输出文件,
    字节数: fs.statSync(输出文件).size,
    模式,
    已签名,
  };
}

/** 默认输出路径：源文件同名 .exe */
export function 默认输出(源文件: string): string {
  const 目录 = path.dirname(源文件);
  const 主名 = path.basename(源文件, path.extname(源文件));
  return path.join(目录, 主名 + '.exe');
}

/** 查找宿主 中语.exe */
export function 找宿主exe(当前exe: string): string | null {
  const 当前目录 = path.dirname(当前exe);
  const 候选 = [
    path.join(当前目录, '中语.exe'),
    path.join(当前目录, '..', 'dist', '中语.exe'),
    path.join(process.cwd(), 'dist', '中语.exe'),
    path.join(process.cwd(), '中语.exe'),
  ];
  for (const c of 候选) {
    try {
      if (fs.existsSync(c)) return c;
    } catch { /* 忽略 */ }
  }
  return null;
}

/** 查找动态启动器 exe */
export function 找启动器(当前exe: string): string | null {
  const 当前目录 = path.dirname(当前exe);
  const 候选 = [
    path.join(当前目录, '中语启动器.exe'),
    path.join(当前目录, '..', 'dist', '中语启动器.exe'),
    path.join(process.cwd(), 'dist', '中语启动器.exe'),
  ];
  for (const c of 候选) {
    try {
      if (fs.existsSync(c)) return c;
    } catch { /* 忽略 */ }
  }
  return null;
}
