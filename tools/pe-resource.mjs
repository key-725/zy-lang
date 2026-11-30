/**
 * 给 PE 文件添加/替换资源节（图标 + 版本 + 清单）。
 *
 * 为什么不用 rcedit：Node 24 的 node.exe 里 .rsrc 后紧跟 .reloc，
 * 没有原地扩展空间，rcedit 报 "Unable to commit changes"。
 *
 * 做法：
 *   1. rc.exe 把 .rc 编译成 .res；
 *   2. 解析 .res；
 *   3. 构造标准 PE 资源目录树（四层：类型 → 名称 → 语言 → 数据）；
 *   4. 作为新节 .zyrsrc 追加到文件末尾，更新数据目录与 SizeOfImage。
 *
 * 用法：node tools/pe-resource.mjs <目标.exe> <资源.res> <输出.exe>
 */
import * as fs from 'node:fs';

/* ---------- RES 解析 ---------- */
export function 解析Res(buf) {
  const 项 = [];
  let pos = 0;
  while (pos + 8 <= buf.length) {
    const dataSize = buf.readUInt32LE(pos);
    const headerSize = buf.readUInt32LE(pos + 4);
    if (dataSize === 0 && headerSize === 0) break;
    if (headerSize < 8 || pos + headerSize > buf.length) break;

    let p = pos + 8;
    const 读类型或名 = () => {
      const first = buf.readUInt16LE(p);
      if (first === 0xFFFF) {
        const v = buf.readUInt16LE(p + 2);
        p += 4;
        return { 值: v, 是字符串: false };
      }
      const len = first;
      const 串 = buf.toString("utf16le", p + 2, p + 2 + len * 2);
      p += 2 + len * 2;
      return { 值: 串, 是字符串: true };
    };
    const type = 读类型或名();
    const name = 读类型或名();

    /* Type/Name 之后按 DWORD 对齐 */
    p = (p + 3) & ~3;
    p += 4;  /* DataVersion */
    p += 2;  /* MemoryFlags */
    const languageId = buf.readUInt16LE(p); p += 2;
    p += 4;  /* Version */
    p += 4;  /* Characteristics */

    const 数据开始 = pos + headerSize;
    if (数据开始 + dataSize > buf.length) break;

    项.push({ type, name, languageId, data: buf.subarray(数据开始, 数据开始 + dataSize) });

    pos = (数据开始 + dataSize + 3) & ~3;
  }
  return 项;
}

/* ---------- 资源目录树构建（四层） ---------- */
const 目录头大小 = 16;
const 条目大小 = 8;
const 叶子大小 = 16;

function 类型值(t) { return t.是字符串 ? null : t.值; }

/** 构建资源节；节RVA 用于计算叶子里的数据 RVA */
export function 构建资源节(项, 节RVA) {
  /* 按 type → name → language 分组（保持稳定顺序） */
  const 类型Map = new Map();
  for (const it of 项) {
    const tv = 类型值(it.type);
    if (tv === null) continue;  /* 跳过字符串类型（本项目不用） */
    if (!类型Map.has(tv)) 类型Map.set(tv, new Map());
    const 名Map = 类型Map.get(tv);
    const nv = it.name.是字符串 ? it.name.值 : it.name.值;
    if (!名Map.has(nv)) 名Map.set(nv, []);
    名Map.get(nv).push(it);
  }

  const 类型列表 = [...类型Map.keys()].sort((a, b) => a - b);

  /* 偏移规划：根目录 → 类型目录 → 名称目录 → 叶子 → 数据 */
  let 游标 = 目录头大小 + 类型列表.length * 条目大小;
  const 类型目录偏移 = new Map();
  for (const tv of 类型列表) {
    类型目录偏移.set(tv, 游标);
    游标 += 目录头大小 + 类型Map.get(tv).size * 条目大小;
  }

  const 名称目录偏移 = new Map();  /* key: type:name */
  let 叶子数 = 0;
  for (const tv of 类型列表) {
    const 名Map = 类型Map.get(tv);
    for (const nv of [...名Map.keys()]) {
      const 组 = 名Map.get(nv);
      名称目录偏移.set(tv + ":" + nv, 游标);
      游标 += 目录头大小 + 组.length * 条目大小;
      叶子数 += 组.length;
    }
  }

  const 叶子起始 = 游标;
  const 数据起始 = 叶子起始 + 叶子数 * 叶子大小;

  /* 数据区（4 字节对齐） */
  const 数据段落 = [];
  const 数据信息 = new Map();  /* 项 → {off,len} */
  let 数据游标 = 0;
  for (const it of 项) {
    const tv = 类型值(it.type);
    if (tv === null) continue;
    const pad = (4 - (数据游标 % 4)) % 4;
    数据游标 += pad;
    if (pad) 数据段落.push(Buffer.alloc(pad));
    数据信息.set(it, { off: 数据游标, len: it.data.length });
    数据段落.push(it.data);
    数据游标 += it.data.length;
  }

  const 总长 = 数据起始 + 数据游标;
  const out = Buffer.alloc(总长);

  const 写目录头 = (off, 命名, 编号) => {
    out.writeUInt32LE(0, off);
    out.writeUInt32LE(0, off + 4);
    out.writeUInt16LE(0, off + 8);
    out.writeUInt16LE(0, off + 10);
    out.writeUInt16LE(命名, off + 12);
    out.writeUInt16LE(编号, off + 14);
  };

  /* 根目录 */
  写目录头(0, 0, 类型列表.length);
  类型列表.forEach((tv, i) => {
    const e = 目录头大小 + i * 条目大小;
    out.writeUInt32LE(tv >>> 0, e);
    out.writeUInt32LE((0x80000000 | 类型目录偏移.get(tv)) >>> 0, e + 4);
  });

  /* 类型目录 + 名称目录 + 叶子 */
  let 叶子游标 = 叶子起始;
  for (const tv of 类型列表) {
    const 名Map = 类型Map.get(tv);
    const 基 = 类型目录偏移.get(tv);
    const 名列表 = [...名Map.keys()];
    写目录头(基, 0, 名列表.length);

    名列表.forEach((nv, j) => {
      const e = 基 + 目录头大小 + j * 条目大小;
      out.writeUInt32LE(nv >>> 0, e);
      out.writeUInt32LE((0x80000000 | 名称目录偏移.get(tv + ":" + nv)) >>> 0, e + 4);
    });

    for (const nv of 名列表) {
      const 组 = 名Map.get(nv);
      const 名基 = 名称目录偏移.get(tv + ":" + nv);
      写目录头(名基, 0, 组.length);

      组.forEach((it, k) => {
        const e = 名基 + 目录头大小 + k * 条目大小;
        out.writeUInt32LE(it.languageId >>> 0, e);
        out.writeUInt32LE(叶子游标, e + 4);

        const 信 = 数据信息.get(it);
        out.writeUInt32LE(节RVA + 数据起始 + 信.off, 叶子游标);
        out.writeUInt32LE(信.len, 叶子游标 + 4);
        out.writeUInt32LE(0, 叶子游标 + 8);
        out.writeUInt32LE(0, 叶子游标 + 12);
        叶子游标 += 叶子大小;
      });
    }
  }

  /* 写数据 */
  let p = 数据起始;
  for (const seg of 数据段落) {
    seg.copy(out, p);
    p += seg.length;
  }

  return out;
}

/* ---------- PE 修改 ---------- */
export function 替换资源(pe路径, res路径, 输出路径) {
  const pe = fs.readFileSync(pe路径);
  const res = 解析Res(fs.readFileSync(res路径));
  if (!res.length) throw new Error("资源文件为空");

  const peOff = pe.readUInt32LE(0x3c);
  const numSections = pe.readUInt16LE(peOff + 6);
  const optSize = pe.readUInt16LE(peOff + 20);
  const optOff = peOff + 24;
  const sectOff = optOff + optSize;
  const sectAlign = pe.readUInt32LE(optOff + 32);
  const fileAlign = pe.readUInt32LE(optOff + 36);
  const sizeOfHeaders = pe.readUInt32LE(optOff + 60);
  const dataDirOff = optOff + (pe.readUInt16LE(optOff) === 0x20b ? 112 : 96);

  let 最大VA = 0;
  for (let i = 0; i < numSections; i++) {
    const off = sectOff + i * 40;
    const vsize = pe.readUInt32LE(off + 8);
    const vaddr = pe.readUInt32LE(off + 12);
    const rawSize = pe.readUInt32LE(off + 16);
    const end = vaddr + Math.max(vsize, rawSize);
    if (end > 最大VA) 最大VA = end;
  }

  const 新RVA = (最大VA + sectAlign - 1) & ~(sectAlign - 1);
  const 节数据 = 构建资源节(res, 新RVA);
  const 对齐大小 = (节数据.length + fileAlign - 1) & ~(fileAlign - 1);

  const 尾部填充 = (fileAlign - (pe.length % fileAlign)) % fileAlign;
  const 新节偏移 = pe.length + 尾部填充;
  const out = Buffer.concat([pe, Buffer.alloc(尾部填充), 节数据, Buffer.alloc(对齐大小 - 节数据.length)]);

  /* 节表必须放得下新项 */
  const 节表末尾 = sectOff + numSections * 40;
  if (节表末尾 + 40 > sizeOfHeaders) {
    throw new Error("节表空间不足");
  }

  const 项 = 节表末尾;
  out.write(".rsrc\0\0\0", 项, "latin1");
  out.writeUInt32LE(节数据.length, 项 + 8);
  out.writeUInt32LE(新RVA, 项 + 12);
  out.writeUInt32LE(对齐大小, 项 + 16);
  out.writeUInt32LE(新节偏移, 项 + 20);
  out.writeUInt32LE(0, 项 + 24);
  out.writeUInt32LE(0, 项 + 28);
  out.writeUInt16LE(0, 项 + 32);
  out.writeUInt16LE(0, 项 + 34);
  out.writeUInt32LE(0x40000040, 项 + 36);

  out.writeUInt16LE(numSections + 1, peOff + 6);

  /* 资源数据目录 → 新节 */
  out.writeUInt32LE(新RVA, dataDirOff + 2 * 8);
  out.writeUInt32LE(节数据.length, dataDirOff + 2 * 8 + 4);

  /* SizeOfImage */
  const 新Image = (新RVA + 节数据.length + sectAlign - 1) & ~(sectAlign - 1);
  out.writeUInt32LE(新Image, optOff + 56);

  fs.writeFileSync(输出路径, out);
  return { 大小: out.length, 资源项: res.length, 节RVA: 新RVA, 节大小: 节数据.length };
}
