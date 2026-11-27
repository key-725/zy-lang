# PROGRESS.md —— 中语（Zy）开发进度

> 断点续跑手册：任何一轮中断后，从这里看「下一步」即可继续。

## 当前里程碑

**M6 VS Code 扩展（✅ 完成，剩 GUI 实机验证）**

## 里程碑进度

| 里程碑 | 内容 | 状态 |
| --- | --- | --- |
| M1 | 语言规范 v0.1 + 目录骨架 + 一键测试命令 | ✅ 完成 |
| M2 | 词法分析 + 语法分析 + AST 打印（--dump-ast） | ✅ 完成 |
| M3 | 解释器核心：变量/运算/条件/循环/函数 → 你好世界与斐波那契跑通 | ✅ 完成 |
| M4 | 完整特性 + 全中文错误信息（含行列与建议） | 待办 |
| M5 | 测试补齐 + 10 个示例全部通过 | 待办 |
| M6 | VS Code 扩展：高亮 + 一键运行 | ✅ 完成 |
| M7 | LSP 或 Web 编辑器（进阶能力） | 待办 |
| M8 | 文档打磨 + v0.1 打 tag 发布 | 待办 |

## M2 待办

- [x] 目录骨架、package.json、npm test 一键命令（M1 收尾）
- [x] src/langdef/：关键字、运算符、内建函数 单一数据源
- [x] src/lexer/：全角归一化 + 词法分析器（含字符串插值拆分）
- [x] src/parser/：递归下降解析器 + 结构化语法错误
- [x] src/ast/：AST 类型 + dump 打印
- [x] src/cli/：run / check / ast(--dump-ast) / repl / --version 骨架
- [x] examples/ 全部 11 个示例可解析
- [x] 测试：lexer/parser 单测（40 个全过）+ 11 个示例解析验证
- [x] 全部测试通过 → git commit → 汇报

## M6 待办

- [x] tools/gen-vscode.mjs：从 src/langdef/tokens.ts + builtins.ts 自动生成 tmLanguage.json 与 completions.json
- [x] editor/vscode/：package.json（languages/grammars/commands/activationEvents）+ extension.js（补全提供者 + 一键运行）+ lib.js（纯 Node 运行逻辑，可注入测试）+ language-configuration.json + README
- [x] 单测：生成脚本、数据源一致性、一键运行逻辑、扩展接线 + 正则编译守护 + tokenization 冒烟（tests/unit/vscode.test.ts，5 个）
- [ ] 扩展 GUI 验证：F5 调试宿主打开 examples/，高亮与一键运行正常（沙箱无 VS Code，留给用户实机验证；自动化验证已覆盖规则编译与命中、补全一致性、运行接线）
- [ ] 全部测试通过 → git commit → 汇报

## 已确认的关键决策（详见 docs/ADR.md）

- 实现语言：TypeScript，Node 24 原生 type-stripping 直接运行，零依赖
- 风格：类 Python 缩进式；类型系统：动态；注释 // + ///
- 中文运算符为独立 token；插值 ${}；导入 `导入 "路径" 为 别名`
- 项目位于 zy-lang/ 独立 git 仓库

## 已知问题 / 风险

- （暂无）

## 下一步

- M4：完整特性（导入/类/自我 等）与全中文错误信息打磨
- M5：测试补齐 + e2e golden
- M6 遗留：用户实机 F5 安装验证（沙箱无 VS Code）
