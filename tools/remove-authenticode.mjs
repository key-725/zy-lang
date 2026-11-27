/**
 * 移除 Windows PE 文件的 Authenticode 签名（供 Node SEA postject 注入用）。
 * 原理：读取 PE Optional Header 的 Security data directory（证书表），
 *       置零其 8 字节描述并把文件截断到证书表偏移处。
 * 用法：node tools/remove-authenticode.mjs <输入.exe> <输出.exe>
 */
import * as fs from 'node:fs';

function 剥离签名(路径) {
  const buf = fs.readFileSync(路径);
  if (buf.length < 0x40) throw new Error('不是有效 PE 文件（过短）');
  const eLfanew = buf.readUInt32LE(0x3c);
  if (buf.toString('ascii', eLfanew, eLfanew + 4) !== 'PE\0\0') throw new Error('不是有效 PE 文件（无 PE 签名）');
  const magic = buf.readUInt16LE(eLfanew + 24);
  if (magic !== 0x20b && magic !== 0x10b) throw new Error('未知 PE 可选头 magic: 0x' + magic.toString(16));
  const dataDirStart = magic === 0x20b ? eLfanew + 24 + 112 : eLfanew + 24 + 96; // PE32+ / PE32
  const secOffset = dataDirStart + 4 * 8; // IMAGE_DIRECTORY_ENTRY_SECURITY = 4
  const certRva = buf.readUInt32LE(secOffset);
  const certSize = buf.readUInt32LE(secOffset + 4);
  if (certRva === 0 || certSize === 0) return { removed: false, note: '无 Authenticode 签名' };
  buf.writeUInt32LE(0, secOffset);
  buf.writeUInt32LE(0, secOffset + 4);
  const cut = buf.subarray(0, certRva);
  return { removed: true, note: '已移除证书表：偏移 ' + certRva + '，大小 ' + certSize + ' 字节', data: cut };
}

const [,, 输入, 输出] = process.argv;
if (!输入 || !输出) { console.error('用法：node tools/remove-authenticode.mjs <输入.exe> <输出.exe>'); process.exit(2); }
const r = 剥离签名(输入);
console.log(r.note);
if (r.removed) { fs.writeFileSync(输出, r.data); console.log('已写出: ' + 输出 + '（' + r.data.length + ' 字节）'); }
else { fs.copyFileSync(输入, 输出); console.log('无需剥离，已原样复制: ' + 输出); }
