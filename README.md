# 中语（Zy）—— 用中文写代码

一门从零实现的**中文脚本语言**：中文关键字 + 中文运算符别名 + 全角标点容错 + 全中文错误信息，附官方 VS Code 扩展与在线编辑器。

- 文件后缀：`.zy`　版本：0.1.0（进行中）
- 实现：TypeScript，**零第三方依赖**，Node 24 原生运行 `.ts`
- 风格：类 Python 缩进式；类型系统：动态类型（v0.1）

## 快速开始

```text
npm test                一键跑全部测试（当前里程碑全绿）
node src/cli/main.ts ast examples/01_你好世界.zy     解析并打印 AST
node src/cli/main.ts run examples/01_你好世界.zy     运行（M3 起可用）
```

## 目录结构

```text
zy-lang/
├─ src/
│  ├─ langdef/   语言定义单一数据源（关键字/运算符/内建函数）※ 编辑器共享
│  ├─ lexer/     词法分析（全角归一化、中文标识符、字符串插值）
│  ├─ parser/    递归下降解析器
│  ├─ ast/       AST 类型与打印
│  ├─ checker/   语义检查（M4）
│  ├─ interp/    树遍历解释器（M3）
│  └─ cli/       命令行（run/check/ast/repl/--version）
├─ tests/        单元 + 端到端 golden 测试
├─ examples/     示例（11 个，随里程碑逐批跑通）
├─ docs/         语言规范 / ADR / 教程
├─ editor/vscode VS Code 扩展（M6）
└─ editor/      C 语言内核的图形化编辑器（中语.exe 为编译器）
```

## 文档

- [docs/语言规范.md](docs/语言规范.md) —— v0.1 冻结版规范
- [docs/ADR.md](docs/ADR.md) —— 架构决策记录
- [PROGRESS.md](PROGRESS.md) —— 开发进度（断点续跑手册）

## 编译为 exe（静态 / 动态）

```powershell
.\中语.exe compile 程序.zy              # 静态编译：~89 MB，完全自包含
.\中语.exe compile 程序.zy --dynamic    # 动态编译：~150 KB，需 中语.exe 同目录
.\中语.exe compile 程序.zy --native     # 原生编译：~145 KB，零依赖 ★推荐
```

编译前自动做语法检查，有错不产出 exe。详见 [docs/编译为exe.md](docs/编译为exe.md)。

## 软件签名

4 个 exe 均使用 Authenticode 签名（SHA-256 + RFC3161 时间戳）：

```powershell
node tools/sign-exes.mjs            # 签名
node tools/sign-exes.mjs --verify   # 验证
```

详见 [docs/软件签名.md](docs/软件签名.md)。

## 图形化编辑器（C 语言内核）

`editor/main.c` 用纯 C（Win32 API）实现了一个图形化编辑器，
编辑 `.zy` 后按 **F5** 即调用同目录的 **`中语.exe`** 编译运行，
输出与错误显示在窗口下方。

```powershell
node tools/build-editor.mjs     # 需要 MSVC（VS 或 Build Tools）→ dist/编辑器.exe
node tools/verify-editor.mjs    # 产物级验证（7 项）
```

单文件 exe（静态链接 CRT），与 `dist/中语.exe` 放在同一目录即可使用。
