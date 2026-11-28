/**
 * 签名辅助：让编译器在产出 exe 后自动重签。
 *
 * 背景：静态编译是「复制宿主 exe + 尾部追加源码」，追加动作会让原有
 * Authenticode 签名失效（签名覆盖整个文件）。因此若环境提供了证书，
 * 编译器应在写包完成后重新签名。
 *
 * 证书查找顺序：
 *   1. 环境变量 ZY_SIGN_PFX + ZY_SIGN_PASSWORD
 *   2. 候选根目录下的 tools/certs/zy-codesign.pfx（默认开发证书）
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';

export interface 签名配置 {
  pfx: string;
  密码: string;
  signtool: string;
  /** 证书指纹（已安装到当前用户证书存储时优先使用，绕开 PFX 密钥容器冲突） */
  指纹?: string;
}

/** 查找 signtool.exe（优先 x64，其次较新版本） */
export function 找Signtool(): string | null {
  const base = "C:/Program Files (x86)/Windows Kits/10/bin";
  if (!fs.existsSync(base)) return null;
  const 列表: string[] = [];
  for (const ver of fs.readdirSync(base)) {
    for (const arch of ["x64", "x86"]) {
      const p = path.join(base, ver, arch, "signtool.exe");
      if (fs.existsSync(p)) 列表.push(p);
    }
  }
  if (!列表.length) return null;
  列表.sort((a, b) => {
    const ax = a.indexOf("\\x64\\") >= 0 ? 1 : 0;
    const bx = b.indexOf("\\x64\\") >= 0 ? 1 : 0;
    if (ax !== bx) return bx - ax;
    return b.localeCompare(a, undefined, { numeric: true });
  });
  return 列表[0] ?? null;
}

/** 解析可用签名配置；无证书或无工具时返回 null */
export function 解析签名配置(候选根: string[] = []): 签名配置 | null {
  const signtool = 找Signtool();
  if (!signtool) return null;

  const 环境pfx = process.env.ZY_SIGN_PFX;
  if (环境pfx && fs.existsSync(环境pfx)) {
    return { pfx: 环境pfx, 密码: process.env.ZY_SIGN_PASSWORD ?? "", signtool };
  }

  for (const 根 of [...候选根, process.cwd()]) {
    if (!根) continue;
    for (const 相对 of ["tools/certs", "../tools/certs", "../../tools/certs"]) {
      const pfx = path.resolve(根, 相对, "zy-codesign.pfx");
      if (fs.existsSync(pfx)) {
        const 指纹文件 = path.join(path.dirname(pfx), "thumbprint.txt");
        let 指纹: string | undefined;
        try {
          if (fs.existsSync(指纹文件)) 指纹 = fs.readFileSync(指纹文件, "utf8").trim() || undefined;
        } catch { /* 忽略 */ }
        return { pfx, 密码: "zy-lang-2026", signtool, 指纹 };
      }
    }
  }
  return null;
}

export interface 签名结果 {
  ok: boolean;
  跳过?: boolean;
  错误?: string;
}

/** 对单个 exe 签名：先带时间戳，失败则退回无时间戳 */
export function 签名exe(exe路径: string, 配置: 签名配置): 签名结果 {
  if (!fs.existsSync(exe路径)) return { ok: false, 错误: "文件不存在" };

  const 尝试: string[][] = [];

  /* 首选：证书存储中的证书（PFX 在 SEA 进程里会因密钥容器冲突失败） */
  if (配置.指纹) {
    尝试.push(["sign", "/fd", "sha256", "/sha1", 配置.指纹,
      "/tr", "http://timestamp.digicert.com", "/td", "sha256", exe路径]);
    尝试.push(["sign", "/fd", "sha256", "/sha1", 配置.指纹, exe路径]);
  }

  /* 兜底：PFX 文件 */
  const 基础 = ["sign", "/fd", "sha256", "/f", 配置.pfx, "/p", 配置.密码];
  尝试.push([...基础, "/tr", "http://timestamp.digicert.com", "/td", "sha256", exePath()]);
  尝试.push([...基础, exePath()]);

  function exePath(): string { return exe路径; }

  let 最后错误 = "";
  for (const 参数 of 尝试) {
    const r = spawnSync(配置.signtool, 参数, {
      encoding: "utf8", timeout: 240000, windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    最后错误 = ((r.stderr || "") + (r.stdout || "")).trim();
    if (process.env.ZY_SIGN_DEBUG === "1") {
      console.error("[sign] exit=" + r.status + " err=" + (r.error ? r.error.message : "无"));
      if (最后错误) console.error("[sign] " + 最后错误.slice(0, 300));
    }
    if (r.status === 0) return { ok: true };
  }

  return { ok: false, 错误: 最后错误 };
}
