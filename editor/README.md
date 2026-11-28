# 中语编辑器（Electron + HTML/CSS/SVG）

用 **C 语言（纯 Win32 API）** 实现的图形化编辑器，作为「中语」语言的官方配套编辑器。
编辑 `.zy` 源码，按 `F5` 时调用同目录的 **`中语.exe`**（词法/语法/解释器）编译运行，
输出与错误显示在窗口下方。构建产物：`dist/编辑器.exe`（静态链接 CRT，单文件）。

## 架构

```
editor/main.c          C 内核 + Win32 GUI（约 900 行，无第三方库）
  ├─ 编码层            UTF-8 ⇄ UTF-16（文件读写用 UTF-8，Win32 用 UTF-16）
  ├─ 文档层            打开/保存/新建/脏标记/标题/行列状态
  ├─ 编译层            FindZyExe 定位编译器 → CreateProcessW 运行
  │                    → 管道捕获 stdout/stderr → UTF-8 转 UTF-16 显示
  ├─ 界面层            菜单/加速键/编辑区/输出区/状态栏（EDIT 控件）
  └─ 自测              --selftest（编码/文件/定位/调用，共 5 项）
```

## 构建

```powershell
node tools/build-editor.mjs
```

依赖 MSVC（Visual Studio 或 Build Tools 的 `cl.exe` + `vcvars64.bat`）。
脚本自动搜索 `vcvars64.bat`，用 `cl /utf-8 /std:c17 /MT /O2` 编译，
产物写到 `dist/编辑器.exe`，并生成 `dist/使用说明-编辑器.txt`。

## 验证

```powershell
node tools/verify-editor.mjs        # 产物级验证
node tools/run-tests.mjs editor     # 仅跑编辑器测试
```

## 快捷键

| 按键 | 功能 |
| --- | --- |
| F5 | 运行当前程序（调用 中语.exe run） |
| Ctrl+F5 | 语法检查（中语.exe check） |
| Ctrl+N / O / S | 新建 / 打开 / 保存 |
| Ctrl+Shift+S | 另存为 |
| Ctrl+Z / X / C / V / A | 撤销 / 剪切 / 复制 / 粘贴 / 全选 |

## 与中语编译器的关系

编辑器**不内嵌**编译器：运行时调用独立的 `中语.exe`；
查找顺序为「同目录 → 当前目录 → 上级 dist/ → 环境变量 ZY_EXE」，
也可在「运行 → 选择中语.exe」中手动指定。

## Electron 版（当前）

UI 已迁移到 **HTML + CSS + SVG + Electron**，位于 [`ui/`](ui/)：

```
editor/ui/
├─ main.js              主进程（窗口/文件/子进程/IPC）
├─ preload.js           安全桥（contextIsolation）
└─ renderer/
   ├─ index.html       结构（SVG 图标全内联）
   ├─ styles.css       深色主题
   ├─ app.js           高亮/行号/交互/编译运行
   └─ langdef.json     从 src/langdef 生成（关键字/内建）
```

### 运行

```powershell
node tools/gen-editor-ui.mjs     # 生成 langdef.json
node tools/dev-editor.mjs        # 启动开发版
```

### 快捷键

| 按键 | 功能 |
| --- | --- |
| F5 | 运行（调用 中语.exe run） |
| Ctrl+F5 | 语法检查 |
| Ctrl+B | 静态编译为 exe |
| Ctrl+Shift+B | 动态编译为 exe |
| Ctrl+N/O/S | 新建 / 打开 / 保存 |

### 自测

```powershell
node tools/verify-editor-ui.mjs   # 无头自测（7 项）
```

## Win32 版（初版，保留）

第一版用纯 C + Win32 API 实现，源码在 [`main.c`](main.c)，
构建：`node tools/build-editor.mjs` → `dist/编辑器.exe`。
