/**
 * 中语可执行包格式（exe 尾部追加源码）。
 *
 * 布局（未签名）：
 *   [宿主 exe 数据][源码 UTF-8][24 字节索引]
 *
 * 索引（固定 24 字节，小端）：
 *   [0..8)   magic   "ZYEXEPKG"
 *   [8..12)  uint32  源码字节数
 *   [12..16) uint32  模式（0=静态 1=动态）
 *   [16..24) 结尾   "ZYEXEEND"
 *
 * 【签名情况】Authenticode 签名是追加在文件末尾的（PE 安全目录指向它）。
 * 若先写包再签名，签名数据会盖在索引之后，导致「尾部 24 字节」不再是索引。
 * 因此读包时先用 PE 头解析出安全目录，把签名区排除，再从签名区之前读索引。
 *
 * 之所以追加在尾部：Windows PE 加载器只认头部 DOS/NT 头，
 * 尾部附加数据不影响 exe 正常运行；Node SEA 也按自己的偏移读 blob。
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

/**
 * 解析 PE 安全目录，返回证书表起始偏移（无签名返回 -1）。
 * 安全目录位于可选头末尾，数据目录第 4 项（IMAGE_DIRECTORY_ENTRY_SECURITY）。
 */
export function 安全目录偏移(buf: Buffer): number {
  try {
    if (buf.length < 0x40) return -1;
    if (buf.readUInt16LE(0) !== 0x5a4d) return -1; /* MZ */

    const peOff = buf.readUInt32LE(0x3c);
    if (peOff + 24 > buf.length) return -1;
    if (buf.readUInt32LE(peOff) !== 0x00004550) return -1; /* PE\0\0 */

    const optOff = peOff + 24;
    const magic = buf.readUInt16LE(optOff);
    let dataDirOff: number;
    if (magic === 0x20b) dataDirOff = optOff + 112;      /* PE32+ */
    else if (magic === 0x10b) dataDirOff = optOff + 96;  /* PE32 */
    else return -1;

    const secOff = dataDirOff + 4 * 8; /* 第 4 个数据目录 */
    if (secOff + 8 > buf.length) return -1;

    const certOffset = buf.readUInt32LE(secOff);
    const certSize = buf.readUInt32LE(secOff + 4);
    if (certSize === 0 || certOffset === 0) return -1;
    if (certOffset >= buf.length) return -1;

    return certOffset;
  } catch {
    return -1;
  }
}

/** 计算「有效数据末尾」：若有签名则排除签名区，否则返回文件大小 */
function 有效末尾(buf: Buffer): number {
  const 签名开始 = 安全目录偏移(buf);
  if (签名开始 >= 0 && 签名开始 < buf.length) return 签名开始;
  return buf.length;
}

/** 从缓冲区解析包（自动跳过 Authenticode 签名区） */
export function 从缓冲读包(buf: Buffer): 包信息 {
  const 空: 包信息 = { ok: false, 源码: '', 模式: 'static', 偏移: -1, 长度: 0 };

  /* 索引可能紧贴签名区之前，也可能在文件末尾；在该范围内搜索 ZYEXEEND */
  const 末尾 = 有效末尾(buf);
  const 搜索下限 = Math.max(0, 末尾 - 4096);
  const endBuf = Buffer.from(PKG_END, 'latin1');

  let 索引尾 = -1;
  let pos = 末尾;
  while (pos > 搜索下限) {
    const found = buf.lastIndexOf(endBuf, pos - 1);
    if (found < 0 || found < 搜索下限) break;
    const 索引起 = found - 16; /* 索引共 24 字节，end 从第 16 字节开始 */
    if (索引起 >= 0) {
      const magic = buf.toString('latin1', 索引起, 索引起 + 8);
      if (magic === PKG_MAGIC) { 索引尾 = found + 8; break; }
    }
    pos = found;
  }
  if (索引尾 < 0) return 空;

  const 索引起 = 索引尾 - PKG_INDEX_SIZE;
  const 长度 = buf.readUInt32LE(索引起 + 8);
  const 模式码 = buf.readUInt32LE(索引起 + 12);
  const 偏移 = 索引起 - 长度;
  if (偏移 < 0 || 长度 === 0) return 空;

  return {
    ok: true,
    源码: buf.subarray(偏移, 偏移 + 长度).toString('utf8'),
    模式: 模式码 === 1 ? 'dynamic' : 'static',
    偏移,
    长度,
  };
}
/** 读取文件中的包 */
export function 读包(exe路径: string): 包信息 {
  const 空: 包信息 = { ok: false, 源码: '', 模式: 'static', 偏移: -1, 长度: 0 };
  let buf: Buffer;
  try {
    buf = fs.readFileSync(exe路径);
  } catch {
    return 空;
  }
  return 从缓冲读包(buf);
}

/** 把源码包追加到目标 exe 尾部（目标须已存在） */
export function 写包(exe路径: string, 源码: string, 模式: 编译模式): void {
  const 源码缓冲 = Buffer.from(源码, 'utf8');
  const 索引 = Buffer.alloc(PKG_INDEX_SIZE);
  索引.write(PKG_MAGIC, 0, 'latin1');
  索引.writeUInt32LE(源码缓冲.length, 8);
  索引.writeUInt32LE(模式 === 'dynamic' ? 1 : 0, 12);
  索引.write(PKG_END, 16, 'latin1');
  fs.appendFileSync(exe路径, Buffer.concat([源码缓冲, 索引]));
}

/** 去掉尾部包与签名，还原宿主 exe */
export function 剥包(exe路径: string): boolean {
  let buf: Buffer;
  try {
    buf = fs.readFileSync(exe路径);
  } catch {
    return false;
  }
  const 信息 = 从缓冲读包(buf);
  if (!信息.ok) return false;
  fs.truncateSync(exe路径, 信息.偏移);
  return true;
}
