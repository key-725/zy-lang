'use strict';
/**
 * 中语 VS Code 扩展入口。
 * - 语法高亮：由 contributes.grammars 加载生成的 tmLanguage。
 * - 智能补全：读取 completions.json（数据源 src/langdef/）。
 * - 一键运行：zy.runFile 命令 → CLI → OutputChannel。
 */

const vscode = require('vscode');
const path = require('node:path');
const lib = require('./lib.js');

/** 激活入口 */
function activate(context) {
  // 补全提供者
  const data = lib.loadCompletions();
  const provider = {
    provideCompletionItems() {
      const 项 = [];
      for (const k of (data.keywords || [])) {
        const it = new vscode.CompletionItem(k.label, vscode.CompletionItemKind.Keyword);
        it.insertText = new vscode.SnippetString(k.insertText || k.label);
        it.detail = k.detail || '';
        项.push(it);
      }
      for (const b of (data.builtins || [])) {
        const it = new vscode.CompletionItem(b.label, vscode.CompletionItemKind.Function);
        it.insertText = new vscode.SnippetString(b.insertText || b.label);
        it.detail = b.detail || '';
        if (b.documentation) it.documentation = new vscode.MarkdownString(b.documentation);
        项.push(it);
      }
      return 项;
    },
  };
  context.subscriptions.push(vscode.languages.registerCompletionItemProvider('zy', provider, '(', ' '));

  // 一键运行命令
  context.subscriptions.push(vscode.commands.registerCommand('zy.runFile', async () => {
    const ed = vscode.window.activeTextEditor;
    if (!ed) { vscode.window.showWarningMessage('中语：请先打开一个 .zy 文件'); return; }
    const doc = ed.document;
    if (doc.languageId !== 'zy') { vscode.window.showWarningMessage('中语：请打开 .zy 文件后使用「运行当前文件」'); return; }
    const channel = vscode.window.createOutputChannel('中语');
    channel.clear();
    channel.show(true);
    channel.appendLine('$ 中语 run ' + doc.fileName);
    const { code } = await lib.runZyFile(doc.fileName, { channel, cwd: path.dirname(doc.fileName) });
    channel.appendLine(code === 0 ? '— 运行结束（退出码 0）—' : '— 运行失败（退出码 ' + code + '）—');
  }));
}

function deactivate() {}

module.exports = { activate, deactivate };
