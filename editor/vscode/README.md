# 中语（Zy）VS Code 扩展

中语编程语言（`.zy`）的官方编辑器扩展。

## 功能

- **语法高亮**：关键字、运算符、字符串、注释、数字、函数名。
- **智能补全**：关键字（含中文算子）与内建函数，带参数占位与文档。
- **一键运行**：命令面板（Ctrl+Shift+P）→「中语：运行当前文件」，输出渲染到 Output 面板。
- **括号配对 / 自动闭合 / 缩进规则**。

> 高亮与补全均由 `tools/gen-vscode.mjs` 从编译器单一数据源 `src/langdef/tokens.ts` + `src/langdef/builtins.ts` **自动生成**，不再手工维护第二份列表。

## 安装（源码方式 / F5 调试）

1. 确保已安装 VS Code 与 Node.js ≥ 24。
2. 打开本目录 `editor/vscode/` 为 VS Code 工作区。
3. 按 `F5` 启动「扩展开发宿主」，用新窗口打开 `examples/` 下的 `.zy` 文件。

## 重新生成高亮与补全

```bash
node tools/gen-vscode.mjs --out editor/vscode
```

