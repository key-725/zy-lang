'use strict';

const { app, BrowserWindow, ipcMain, dialog, Menu } = require('electron');

/* ---------- 沙箱兼容：必要时带 --no-sandbox 重启自身 ---------- */
/* Chromium 沙箱初始化早于主进程脚本执行，因此 appendSwitch 来不及生效。
 * 受限环境（AppContainer、受限令牌、某些远程会话）里沙箱无法创建，
 * 进程会直接崩溃且没有任何日志。这里在检测到「未带 --no-sandbox」时，
 * 用带该参数的命令行重新拉起自己，然后退出当前实例。 */
function 确保无沙箱启动() {
  const args = process.argv.slice(1);
  if (args.some((a) => a === "--no-sandbox" || a === "--disable-sandbox")) return true;
  try {
    const { spawn } = require("node:child_process");
    const 子 = spawn(process.execPath, [...args, "--no-sandbox"], {
      detached: true,
      stdio: "ignore",
      windowsHide: false,
    });
    子.unref();
    return false;
  } catch (e) {
    /* 重启失败就继续当前进程，至少 appendSwitch 能兜住一部分环境 */
    return true;
  }
}

if (!确保无沙箱启动()) {
  app.exit(0);
}

/* ---------- 启动开关（必须在 app ready 之前设置） ---------- */
/* 这些环境禁用 Chromium 沙箱，否则进程会在初始化阶段直接崩溃：
 *   · 受限账户 / AppContainer 容器（如企业管控、远程会话）
 *   · 无法创建沙箱所需的受限访问令牌
 * 表现为：双击无反应、退出码 0x80000003 / 0xFFFF0003、无任何日志。
 * 禁用沙箱后功能不受影响（编辑器不加载远程内容，且已启用 contextIsolation）。 */
app.commandLine.appendSwitch("no-sandbox");
app.commandLine.appendSwitch("disable-gpu-sandbox");
/* 崩溃上报在受限网络下会刷错误日志，一并关闭 */
app.commandLine.appendSwitch("disable-crash-reporter");
app.commandLine.appendSwitch("disable-breakpad");

/* 编辑器不加载网络资源，禁用磁盘缓存可避免：
 *   "Unable to move the cache: 拒绝访问" —— 某些环境下 Chromium
 *   无法重命名/移动缓存目录，导致启动卡顿或失败。 */
app.commandLine.appendSwitch("disable-http-cache");
app.commandLine.appendSwitch("disk-cache-size", "1048576");
app.commandLine.appendSwitch("disable-gpu-shader-disk-cache");
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

const APP_VERSION = '0.5.0';

let win = null;
let dirty = false;
let forceClose = false;
let runProc = null;
let pendingOpenFile = null;
let chosenCompiler = null;

/* ---------- 便携模式：用户数据放在 exe 同目录 ---------- */
/* 默认 userData 在 %APPDATA%\中语编辑器，某些环境（受限账户/漫游配置）不可写，
 * 会导致 Electron 启动时崩溃。改为优先使用 exe 同目录的 userdata 文件夹，
 * 不可写时再退回系统默认位置。 */
function 设置便携数据目录() {
  const 命令行目录 = process.argv.find((a) => typeof a === 'string' && a.startsWith('--user-data-dir='));
  if (命令行目录) {
    const 指定 = 命令行目录.slice('--user-data-dir='.length);
    app.setPath('userData', 指定);
    app.setPath('sessionData', 指定);
    app.setPath('cache', path.join(指定, 'Cache'));
    return;
  }
  let 便携 = null;
  try {
    const exeDir = path.dirname(app.getPath("exe"));
    便携 = path.join(exeDir, "userdata");

    /* 若上次异常退出留下锁/损坏的缓存目录，Chromium 会报
     * "Unable to move the cache: 拒绝访问"，进而无法启动。
     * 这里检测并清理：删除 Local State 与各 Cache 目录。 */
    const 可疑 = [
      path.join(便携, "SingletonLock"),
      path.join(便携, "SingletonCookie"),
      path.join(便携, "SingletonSocket"),
    ];
    const 缓存目录 = ["Cache", "GPUCache", "Code Cache", "DawnGraphiteCache", "DawnWebGPUCache", "GrShaderCache", "GPUPersistentCache"];

    const 需要清理 = 可疑.some((f) => { try { return fs.existsSync(f); } catch { return false; } });
    if (需要清理) {
      try {
        for (const f of 可疑) fs.rmSync(f, { force: true });
        for (const d of 缓存目录) fs.rmSync(path.join(便携, d), { recursive: true, force: true });
        console.log("[zy] 已清理上次残留的锁与缓存");
      } catch { /* 忽略 */ }
    }

    fs.mkdirSync(便携, { recursive: true });
    /* 探测可写性 */
    const probe = path.join(便携, ".probe");
    fs.writeFileSync(probe, "x");
    fs.rmSync(probe, { force: true });

    app.setPath("userData", 便携);
    app.setPath("sessionData", 便携);
    app.setPath("cache", path.join(便携, "Cache"));
    console.log("[zy] userData ->", 便携);
  } catch (e) {
    /* 便携目录不可用：退回系统默认位置 */
    console.error("[zy] 便携数据目录不可用，退回默认：", String((e && e.message) || e));
    try {
      if (便携) fs.rmSync(便携, { recursive: true, force: true });
    } catch { /* 忽略 */ }
  }
}

/* 必须在 app ready 之前调用 */
设置便携数据目录();

/* ---------- 定位 中语.exe ---------- */

function compilerCandidates() {
  const list = [];
  if (process.env.ZY_EXE) list.push(process.env.ZY_EXE);
  const exeDir = path.dirname(app.getPath('exe'));
  list.push(path.join(exeDir, '中语.exe'));
  list.push(path.join(exeDir, '..', '中语.exe'));
  list.push(path.join(process.cwd(), '中语.exe'));
  /* 开发模式：editor/ui → 仓库根/dist */
  list.push(path.resolve(__dirname, '..', '..', 'dist', '中语.exe'));
  list.push(path.resolve(__dirname, '..', '..', '..', 'dist', '中语.exe'));
  return list;
}

function findCompiler() {
  if (chosenCompiler && fs.existsSync(chosenCompiler)) return chosenCompiler;
  for (const p of compilerCandidates()) {
    try {
      if (p && fs.existsSync(p)) return p;
    } catch (_e) { /* ignore */ }
  }
  return null;
}

/* ---------- 文件读写 ---------- */

function readSource(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    return { path: filePath, name: path.basename(filePath), content };
  } catch (e) {
    return { error: String((e && e.message) || e) };
  }
}

/* ---------- 无头自测（--selftest=<json 路径>） ---------- */

function selftestSample() {
  const cands = [
    path.join(path.dirname(app.getPath('exe')), 'examples', '快速排序.zy'),
    path.join(path.dirname(app.getPath('exe')), '..', 'dist', 'examples', '快速排序.zy'),
    path.resolve(__dirname, '..', '..', 'dist', 'examples', '快速排序.zy'),
    path.resolve(__dirname, '..', '..', '..', 'dist', 'examples', '快速排序.zy'),
    path.join(process.cwd(), 'dist', 'examples', '快速排序.zy'),
    path.join(process.cwd(), 'examples', '快速排序.zy'),
  ];
  for (const p of cands) {
    try {
      if (fs.existsSync(p)) return p;
    } catch (_e) { /* ignore */ }
  }
  return null;
}

async function execJs(code) {
  return win.webContents.executeJavaScript(code, true);
}

async function uiSelftest(reportPath) {
  const checks = [];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const add = (name, ok, extra) => {
    checks.push({ name: name, ok: !!ok, extra: String(extra || '') });
  };

  let fail = 0;

  try {
    await sleep(700);

    let kw = -1;
    let bi = -1;
    try {
      kw = await execJs('window.__zyTest.keywordCount()');
      bi = await execJs('window.__zyTest.builtinCount()');
    } catch (_e) { /* ignore */ }
    add('langdef 已加载（关键字 37 / 内建 ' + bi + '）', kw === 37 && bi >= 90, 'kw=' + kw + ' bi=' + bi);

    let compileStaticOk = false;
    let compileDynOk = false;
    const sample = selftestSample();
    add('找到示例文件', !!sample, sample || '未找到');

    if (sample) {
      await execJs('window.__zyTest.openPath(' + JSON.stringify(sample) + ')');
      await sleep(500);
      const title = await execJs('window.__zyTest.title()');
      add('打开文件并设置标题', title.indexOf('快速排序') >= 0, title);

      await execJs('window.__zyTest.run()');
      let badge = '';
      for (let i = 0; i < 80; i++) {
        await sleep(250);
        badge = await execJs('window.__zyTest.badge()');
        if (badge !== '运行中') break;
      }
      const out = await execJs('window.__zyTest.output()');
      add('运行成功（徽章=成功）', badge === '成功', badge);
      add('运行输出正确', out.indexOf('[1, 2, 3, 5, 7, 8, 9]') >= 0, out.slice(0, 120));

      await execJs('window.__zyTest.runCheck()');
      let badge2 = '';
      for (let i = 0; i < 80; i++) {
        await sleep(250);
        badge2 = await execJs('window.__zyTest.badge()');
        if (badge2 !== '运行中') break;
      }
      const out2 = await execJs('window.__zyTest.output()');
      add('语法检查成功', badge2 === '成功' && out2.indexOf('语法正确') >= 0, badge2 + ' / ' + out2.slice(0, 80));

      /* 动态编译（快，体积小） */
      await execJs('window.__zyTest.compile(\'dynamic\')');
      let badge3 = '';
      for (let i = 0; i < 120; i++) {
        await sleep(250);
        badge3 = await execJs('window.__zyTest.badge()');
        if (badge3 !== '编译中') break;
      }
      const out3 = await execJs('window.__zyTest.output()');
      compileDynOk = badge3 === '成功' && out3.indexOf('动态编译') >= 0;
      add('动态编译成功', compileDynOk, badge3 + ' / ' + out3.slice(0, 100));
    }
  } catch (e) {
    add('自测过程无异常', false, String((e && e.message) || e));
  }

  fail = checks.filter((c) => !c.ok).length;
  const report = {
    pass: checks.length - fail,
    fail: fail,
    checks: checks,
  };
  try {
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
  } catch (_e) { /* ignore */ }

  forceClose = true;
  if (win) win.close();
  app.exit(fail === 0 ? 0 : 1);
}

/* ---------- 窗口 ---------- */

function createWindow() {
  Menu.setApplicationMenu(null);

  win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 920,
    minHeight: 560,
    frame: false,
    show: false,
    backgroundColor: '#0e1117',
    title: '中语编辑器',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      sandbox: false,
    },
  });

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  /* 调试：--screenshot=<png 路径> 截取窗口后退出（用于自动化验证 UI） */
  const shotArg = process.argv.find((a) => typeof a === 'string' && a.indexOf('--screenshot=') === 0);
  if (shotArg) {
    const shotPath = shotArg.slice('--screenshot='.length);
    win.webContents.once('did-finish-load', () => {
      const delayArg = process.argv.find((a) => typeof a === 'string' && a.indexOf('--screenshot-delay=') === 0);
      const delay = delayArg ? parseInt(delayArg.slice('--screenshot-delay='.length), 10) || 1200 : 1200;
      setTimeout(async () => {
        try {
          const img = await win.webContents.capturePage();
          fs.writeFileSync(shotPath, img.toPNG());
        } catch (_e) { /* ignore */ }
        forceClose = true;
        if (win) win.close();
        app.quit();
      }, delay);
    });
  }

  win.once('ready-to-show', () => { win.show(); });

  if (process.env.ZY_DEBUG) {
    win.webContents.on('console-message', (_e, level, message, line, source) => {
      console.error('[renderer]', message, '(' + source + ':' + line + ')');
    });
    win.webContents.on('render-process-gone', (_e, d) => {
      console.error('[renderer-gone]', JSON.stringify(d));
    });
    win.webContents.on('did-fail-load', (_e, code, desc) => {
      console.error('[load-fail]', code, desc);
    });
  }

  win.webContents.on('did-finish-load', () => {
    if (pendingOpenFile) {
      win.webContents.send('app:open-file', pendingOpenFile);
      pendingOpenFile = null;
    }
    const selftestArg = process.argv.find((a) => typeof a === 'string' && a.indexOf('--selftest=') === 0);
    if (selftestArg) {
      uiSelftest(selftestArg.slice('--selftest='.length));
    }
    if (process.argv.indexOf('--autorun') >= 0) {
      setTimeout(() => {
        if (win && !win.isDestroyed()) win.webContents.send('app:autorun');
      }, 800);
    }
  });

  win.on('close', (e) => {
    if (forceClose) return;
    if (!dirty) return;
    e.preventDefault();
    win.webContents.send('app:request-close');
  });

  win.on('closed', () => { win = null; });
}

/* ---------- IPC ---------- */

ipcMain.handle('app:info', () => ({
  version: APP_VERSION,
  compiler: findCompiler(),
  platform: process.platform,
}));

ipcMain.handle('dialog:open', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: '打开中语源文件',
    filters: [
      { name: '中语源文件', extensions: ['zy'] },
      { name: '所有文件', extensions: ['*'] },
    ],
    properties: ['openFile'],
  });
  if (!r || r.canceled || !r.filePaths.length) return null;
  return readSource(r.filePaths[0]);
});

ipcMain.handle('file:open-path', (_e, filePath) => {
  if (!filePath) return null;
  return readSource(filePath);
});

ipcMain.handle('file:save', (_e, arg) => {
  try {
    fs.writeFileSync(arg.path, arg.content, 'utf8');
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
});

ipcMain.handle('dialog:save-as', async (_e, arg) => {
  const r = await dialog.showSaveDialog(win, {
    title: '另存为',
    defaultPath: arg.suggested || '未命名.zy',
    filters: [
      { name: '中语源文件', extensions: ['zy'] },
      { name: '所有文件', extensions: ['*'] },
    ],
  });
  if (!r || r.canceled || !r.filePath) return null;
  try {
    fs.writeFileSync(r.filePath, arg.content, 'utf8');
    return { path: r.filePath, name: path.basename(r.filePath) };
  } catch (e) {
    return { error: String((e && e.message) || e) };
  }
});

ipcMain.handle('compiler:choose', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: '选择 中语.exe（编译器）',
    filters: [{ name: '可执行文件', extensions: ['exe'] }],
    properties: ['openFile'],
  });
  if (!r || r.canceled || !r.filePaths.length) return null;
  chosenCompiler = r.filePaths[0];
  return chosenCompiler;
});

ipcMain.handle('run:start', (_e, arg) => {
  if (runProc) return { ok: false, error: '已有运行中的进程，请先停止。' };

  const compiler = findCompiler();
  if (!compiler) {
    return { ok: false, error: '未找到 中语.exe，请点击右上角选择编译器。' };
  }

  const args = arg.mode === 'check' ? ['check', arg.filePath] : ['run', arg.filePath];
  let proc;
  try {
    proc = spawn(compiler, args, {
      cwd: path.dirname(arg.filePath),
      windowsHide: true,
    });
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }

  runProc = proc;

  proc.stdout.on('data', (d) => {
    if (win && !win.isDestroyed()) {
      win.webContents.send('run:chunk', { stream: 'out', text: d.toString('utf8') });
    }
  });

  proc.stderr.on('data', (d) => {
    if (win && !win.isDestroyed()) {
      win.webContents.send('run:chunk', { stream: 'err', text: d.toString('utf8') });
    }
  });

  proc.on('error', (e) => {
    runProc = null;
    if (win && !win.isDestroyed()) {
      win.webContents.send('run:done', { code: -1, error: String((e && e.message) || e) });
    }
  });

  proc.on('close', (code) => {
    runProc = null;
    if (win && !win.isDestroyed()) {
      win.webContents.send('run:done', { code: typeof code === 'number' ? code : -1 });
    }
  });

  return { ok: true, compiler };
});

ipcMain.handle('compile:start', (_e, arg) => {
  if (runProc) return { ok: false, error: '已有运行中的进程，请先停止。' };

  const compiler = findCompiler();
  if (!compiler) {
    return { ok: false, error: '未找到 中语.exe，请点击右上角选择编译器。' };
  }

  const outPath = arg.filePath.replace(/\.zy$/i, '.exe');
  const args = ['compile', arg.filePath, '-o', outPath];
  if (arg.mode === 'dynamic') args.push('--dynamic');

  let proc;
  try {
    proc = spawn(compiler, args, { cwd: path.dirname(arg.filePath), windowsHide: true });
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }

  runProc = proc;
  proc.stdout.on('data', (d) => {
    if (win && !win.isDestroyed()) {
      win.webContents.send('run:chunk', { stream: 'out', text: d.toString('utf8') });
    }
  });
  proc.stderr.on('data', (d) => {
    if (win && !win.isDestroyed()) {
      win.webContents.send('run:chunk', { stream: 'err', text: d.toString('utf8') });
    }
  });
  proc.on('error', (e) => {
    runProc = null;
    if (win && !win.isDestroyed()) {
      win.webContents.send('run:done', { code: -1, error: String((e && e.message) || e) });
    }
  });
  proc.on('close', (code) => {
    runProc = null;
    if (win && !win.isDestroyed()) {
      win.webContents.send('run:done', { code: typeof code === 'number' ? code : -1, outPath });
    }
  });

  return { ok: true, outPath };
});

ipcMain.handle('run:stop', () => {
  if (runProc) {
    try { runProc.kill(); } catch (_e) { /* ignore */ }
  }
  return true;
});

ipcMain.on('window:minimize', () => { if (win) win.minimize(); });
ipcMain.on('window:maximize', () => {
  if (!win) return;
  if (win.isMaximized()) win.unmaximize();
  else win.maximize();
});
ipcMain.on('window:close', () => { if (win) win.close(); });
ipcMain.on('app:dirty', (_e, v) => { dirty = !!v; if (process.env.ZY_DEBUG) console.error('[dirty]', dirty); });
ipcMain.on('app:close-confirm', () => {
  forceClose = true;
  if (win) win.close();
});

/* ---------- 启动 ---------- */

function findZyArg(argv) {
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (typeof a === 'string' && /\.zy$/i.test(a)) {
      try {
        if (fs.existsSync(a)) return path.resolve(a);
      } catch (_e) { /* ignore */ }
    }
  }
  return null;
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    const f = findZyArg(argv);
    if (f) win.webContents.send('app:open-file', f);
  });

  app.whenReady().then(() => {
    try {
      pendingOpenFile = findZyArg(process.argv);
    } catch (_e) {
      pendingOpenFile = null;
    }
    createWindow();
  });

  app.on('window-all-closed', () => { app.quit(); });
}
