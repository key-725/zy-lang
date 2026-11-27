# PROGRESS.md —— 中语（Zy）开发进度

> 断点续跑手册：任何一轮中断后，从这里看「下一步」即可继续。

## 当前里程碑

**M3 解释器核心（进行中）**

## 里程碑进度

| 里程碑 | 内容 | 状态 |
| --- | --- | --- |
| M1 | 语言规范 v0.1 + 目录骨架 + 一键测试命令 | ✅ 完成 |
| M2 | 词法分析 + 语法分析 + AST 打印（--dump-ast） | ✅ 完成 |
| M3 | 解释器核心：变量/运算/条件/循环/函数 → 你好世界与斐波那契跑通 | ✅ 完成 | |
| M4 | 完整特性 + 全中文错误信息（含行列与建议） | 待办 |
| M5 | 测试补齐 + 10 个示例全部通过 | 待办 |
| M6 | VS Code 扩展：高亮 + 一键运行 | 待办 |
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

## 已确认的关键决策（详见 docs/ADR.md）

- 实现语言：TypeScript，Node 24 原生 type-stripping 直接运行，零依赖
- 风格：类 Python 缩进式；类型系统：动态；注释 // + ///
- 中文运算符为独立 token；插值 ${}；导入 `导入 "路径" 为 别名`
- 项目位于 zy-lang/ 独立 git 仓库

## 已知问题 / 风险

- （暂无）

## 下一步

1. 实现 src/interp/ 树遍历解释器：变量、四则运算、如果/否则、当循环、函数定义与调用 —— ✅ 已交付
2. 实现 REPL 与 CLI run 命令 —— ✅ 已交付
3. 跑通 examples/你好世界.zy 与 examples/斐波那契递归.zy —— ✅ 已交付
4. M6：从 src/langdef/ 生成 VS Code 语法文件与补全列表；一键运行命令渲染到 OutputChannel
