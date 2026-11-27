'use strict';
/**
 * 中语 VS Code 扩展核心逻辑（纯 Node，不依赖 vscode API，便于单元测试）。
 */
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

const COMPLETIONS_PATH = path.join(__dirname, 'completions.json');
const CLI_MAIN = path.join(__dirname, '..', '..', 'src', 'cli', 'main.ts');

/** 读取补全列表（由 tools/gen-vscode.mjs 生成） */
function loadCompletions() {
  try { return JSON.parse(fs.readFileSync(COMPLETIONS_PATH, 'utf8')); }
  catch { return { keywords: [], builtins: [] }; }
}

/**
 * 运行一个 .zy 文件，把输出渲染到 channel。
 * 依赖注入：node/cwd/channel/cliMain 可覆盖（测试用）。
 */
function runZyFile(filePath, opts = {}) {
  const nodeCmd = opts.node || process.env.ZY_NODE || 'node';
  const cliMain = opts.cliMain || CLI_MAIN;
  const cwd = opts.cwd || path.dirname(filePath);
  const channel = opts.channel || { append() {}, appendLine() {}, clear() {}, show() {} };
  return new Promise((resolve) => {
    const argv = [cliMain, 'run', filePath];
    const spawnFn = opts.spawnFn || spawn;
    let child;
    try {
      child = spawnFn(nodeCmd, argv, { cwd, env: process.env, shell: false });
    } catch (e) {
      channel.appendLine('中语：无法启动 Node（' + (e && e.message || e) + '）');
      resolve({ code: 1 });
      return;
    }
    child.stdout.on('data', (d) => channel.append(String(d)));
    child.stderr.on('data', (d) => channel.append(String(d)));
    child.on('error', (e) => {
      channel.appendLine('中语：无法启动 Node（' + (e && e.message || e) + '），请确认已安装 Node.js。');
      resolve({ code: 1 });
    });
    child.on('close', (code) => resolve({ code: code == null ? 1 : code }));
  });
}

module.exports = { loadCompletions, runZyFile, CLI_MAIN };
