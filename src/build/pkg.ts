/**
 * 中语可执行包格式（exe 尾部追加源码）。
 *
 * 布局：
 *   [宿主 exe 数据][源码 UTF-8][20 字节索引]
 *
 * 索引（固定 24 字节，小端）：
 *   [0..8)   magic   "ZYEXEPKG"
 *   [8..12)  uint32  源码字节数
 *   [12..16) uint32  模式（0=静态 1=动态）
 *   [16..24) 结尾   "ZYEXEEND"
 *
 * 之所以追加在尾部：Windows PE 加载器只认头部 DOS/NT 头，
 * 尾部附加数据不影响 exe 正常运行；Node SEA 也按自己的偏移读 blob，
 * 因此「内嵌解释器的 exe + 尾部源码」即可自包含运行。
 */

import * as fs from 'node:fs';

export const PKG_MAGIC = 'ZYEXEPKG';
export const PKG_END = 'ZYEXEEND';
export const PKG_INDEX_SIZE = 24;

export type 编译模式 = 'static' | 'dynamic';

export interface 包信息 {
  ok: boolean;
  源码: string;
  模式: 编译模式;
  偏移: number;
  长度: number;
}

/** 读取文件末尾的包索引；非中语包返回 ok:false */
export function 读包(exe路径: string): 包信息 {
  const 空: 包信息 = { ok: false, 源码: '', 模式: 'static', 偏移: -1, 长度: 0 };
  let fd: number;
  try {
    fd = fs.openSync(exe路径, 'r');
  } catch {
    return 空;
  }
  try {
    const 大小 = fs.fstatSync(fd).size;
    if (大小 <= PKG_INDEX_SIZE) return 空;

    const 索引 = Buffer.alloc(PKG_INDEX_SIZE);
    fs.readSync(fd, 索引, 0, PKG_INDEX_SIZE, 大小 - PKG_INDEX_SIZE);

    if (索引.toString('latin1', 0, 8) !== PKG_MAGIC) return 空;
    if (索引.toString('latin1', 16, 24) !== 'ZYEXEEND') return 空;

    const 长度 = 索引.readUInt32LE(8);
    const 模式码 = 索引.readUInt32LE(12);
    const 偏移 = 大小 - PKG_INDEX_SIZE - 长度;
    if (偏移 < 0) return 空;

    const 缓冲 = Buffer.alloc(长度);
    fs.readSync(fd, 缓冲, 0, 长度, 偏移);

    return {
      ok: true,
      源码: 缓冲.toString('utf8'),
      模式: 模式码 === 1 ? 'dynamic' : 'static',
      偏移,
      长度,
    };
  } catch {
    return 空;
  } finally {
    try { fs.closeSync(fd); } catch { /* 忽略 */ }
  }
}

/** 把源码包追加到目标 exe 尾部（目标须已存在） */
export function 写包(exe路径: string, 源码: string, 模式: 编译模式): void {
  const 源码缓冲 = Buffer.from(源码, 'utf8');
  const 索引 = Buffer.alloc(PKG_INDEX_SIZE);
  索引.write(PKG_MAGIC, 0, 'latin1');
  索引.writeUInt32LE(源码缓冲.length, 8);
  索引.writeUInt32LE(模式 === 'dynamic' ? 1 : 0, 12);
  索引.write('ZYEXEEND', 16, 'latin1');
  fs.appendFileSync(exe路径, Buffer.concat([源码缓冲, 索引]));
}

/** 去掉尾部包，还原宿主 exe（用于重建/覆盖） */
export function 剥包(exe路径: string): boolean {
  const 信息 = 读包(exe路径);
  if (!信息.ok) return false;
  fs.truncateSync(exe路径, 信息.偏移);
  return true;
}
