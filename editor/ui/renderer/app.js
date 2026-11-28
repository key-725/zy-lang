'use strict';

/* ---------- 元素与状态 ---------- */

const $ = (id) => document.getElementById(id);

const state = {
  path: null,
  name: '未命名.zy',
  dirty: false,
  running: false,
  compiler: null,
  compileMode: 'static',
  langdef: { keywords: [], builtins: [] },
};

const codeEl = $('code');
const highlightEl = $('highlight');
const highlightCodeEl = $('highlightCode');
const gutterInner = $('gutterInner');
const outputEl = $('output');
const exitBadge = $('exitBadge');
const statusMsg = $('statusMsg');
const statusPos = $('statusPos');
const statusFile = $('statusFile');
const titleFile = $('titleFile');
const compilerName = $('compilerName');
const compilerDot = $('compilerDot');
const btnRun = $('btnRun');
const btnCheck = $('btnCheck');
const btnStop = $('btnStop');
const workspace = $('workspace');
const splitter = $('splitter');
const modal = $('modal');
const toastEl = $('toast');

let KW_SORTED = [];
let lastLineCount = -1;
let toastTimer = null;
let initDone = false;
let pendingOpenPath = null;

/* 尽早注册：主进程可能在初始化 await 期间就发送打开文件事件 */
window.zy.onOpenFile((p) => {
  if (initDone) openPathNow(p);
  else pendingOpenPath = p;
});

/* ---------- 高亮 ---------- */

function esc(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function isIdentStart(ch) {
  return /[A-Za-z_$\u4e00-\u9fff]/.test(ch);
}

function isIdent(ch) {
  return /[A-Za-z0-9_$\u4e00-\u9fff]/.test(ch);
}

function highlight(text) {
  const kw = KW_SORTED;
  const bi = new Set(state.langdef.builtins || []);
  let out = '';
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    /* 行注释 */
    if (ch === '/' && text[i + 1] === '/') {
      const nl = text.indexOf('\n', i);
      const stop = nl < 0 ? text.length : nl;
      out += '<span class="tok-comment">' + esc(text.slice(i, stop)) + '</span>';
      i = stop;
      continue;
    }

    /* 字符串 */
    if (ch === '"') {
      let j = i + 1;
      while (j < text.length) {
        if (text[j] === '\\') { j += 2; continue; }
        if (text[j] === '"') { j++; break; }
        j++;
      }
      out += '<span class="tok-string">' + esc(text.slice(i, j)) + '</span>';
      i = j;
      continue;
    }

    /* 数字 */
    if (ch >= '0' && ch <= '9') {
      const prev = i > 0 ? text[i - 1] : '';
      if (!isIdent(prev)) {
        let j = i;
        while (j < text.length && /[0-9._]/.test(text[j])) j++;
        out += '<span class="tok-number">' + esc(text.slice(i, j)) + '</span>';
        i = j;
        continue;
      }
    }

    /* 关键字（长词优先：否则如果 先于 否则） */
    let matched = false;
    for (let k = 0; k < kw.length; k++) {
      const w = kw[k];
      if (text.startsWith(w, i)) {
        out += '<span class="tok-kw">' + esc(w) + '</span>';
        i += w.length;
        matched = true;
        break;
      }
    }
    if (matched) continue;

    /* 标识符 / 内建函数 */
    if (isIdentStart(ch)) {
      let j = i;
      while (j < text.length && isIdent(text[j])) j++;
      const word = text.slice(i, j);
      if (bi.has(word)) out += '<span class="tok-builtin">' + esc(word) + '</span>';
      else out += esc(word);
      i = j;
      continue;
    }

    out += esc(ch);
    i++;
  }

  return out;
}

function updateHighlight() {
  highlightCodeEl.innerHTML = highlight(codeEl.value) + '\n';
}

/* ---------- 行号与滚动 ---------- */

function updateGutter() {
  const lines = codeEl.value.split('\n').length;
  if (lines === lastLineCount) return;
  lastLineCount = lines;
  const arr = new Array(lines);
  for (let i = 0; i < lines; i++) arr[i] = String(i + 1);
  gutterInner.textContent = arr.join('\n');
}

function syncScroll() {
  const st = codeEl.scrollTop;
  highlightEl.scrollTop = st;
  highlightEl.scrollLeft = codeEl.scrollLeft;
  gutterInner.style.transform = 'translateY(' + (-st) + 'px)';
}

/* ---------- 状态 ---------- */

function updatePos() {
  const pos = codeEl.selectionStart || 0;
  const before = codeEl.value.slice(0, pos);
  const line = (before.match(/\n/g) || []).length + 1;
  const lastNl = before.lastIndexOf('\n');
  const col = pos - lastNl;
  statusPos.textContent = '行 ' + line + '，列 ' + col;
}

function setStatus(msg, kind) {
  statusMsg.textContent = msg;
  statusMsg.className = 'status-msg' + (kind ? ' ' + kind : '');
}

function setBadge(text, kind) {
  exitBadge.textContent = text;
  exitBadge.className = 'badge' + (kind ? ' ' + kind : '');
}

function setDirty(v) {
  state.dirty = !!v;
  titleFile.classList.toggle('dirty', state.dirty);
  window.zy.setDirty(state.dirty);
}

function updateTitle() {
  titleFile.textContent = state.name;
  statusFile.textContent = state.path || '未命名';
  document.title = state.name + ' — 中语编辑器';
}

function toast(msg, isErr) {
  toastEl.textContent = msg;
  toastEl.className = 'toast' + (isErr ? ' err' : '');
  toastEl.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2600);
}

/* ---------- 输出 ---------- */

function appendOutput(text, kind) {
  const span = document.createElement('span');
  span.className = kind === 'err' ? 'ln-err' : 'ln-out';
  span.textContent = text;
  outputEl.appendChild(span);
  outputEl.scrollTop = outputEl.scrollHeight;
}

function appendMeta(text) {
  const span = document.createElement('span');
  span.className = 'ln-meta';
  span.textContent = text;
  outputEl.appendChild(span);
  outputEl.scrollTop = outputEl.scrollHeight;
}

function clearOutput() {
  outputEl.textContent = '';
}

/* ---------- 文件 ---------- */

function applyFile(r) {
  if (!r) return;
  if (r.error) { toast('打开失败：' + r.error, true); return; }
  state.path = r.path;
  state.name = r.name;
  codeEl.value = r.content;
  setDirty(false);
  updateTitle();
  updateHighlight();
  updateGutter();
  updatePos();
  clearOutput();
  setBadge('就绪', '');
  setStatus('已打开 ' + r.name);
  lastLineCount = -1;
  updateGutter();
  codeEl.setSelectionRange(0, 0);
  syncScroll();
  codeEl.focus();
}

function applyNew() {
  state.path = null;
  state.name = '未命名.zy';
  codeEl.value = '';
  setDirty(false);
  updateTitle();
  updateHighlight();
  updateGutter();
  updatePos();
  clearOutput();
  setBadge('就绪', '');
  setStatus('新建');
  codeEl.focus();
}

async function openPathNow(p) {
  const r = await window.zy.openPath(p);
  applyFile(r);
}

async function openFile() {
  const r = await window.zy.openDialog();
  if (r) applyFile(r);
}

async function newFile() {
  if (state.dirty) {
    showModal('new', async (action) => {
      if (action === 'cancel') return;
      if (action === 'save') {
        const ok = await saveNow(false);
        if (!ok) return;
      }
      applyNew();
    });
    return;
  }
  applyNew();
}

async function saveNow(saveAs) {
  if (!saveAs && state.path) {
    const r = await window.zy.save(state.path, codeEl.value);
    if (!r || !r.ok) {
      toast('保存失败：' + ((r && r.error) || '未知错误'), true);
      return false;
    }
  } else {
    const r = await window.zy.saveAs(codeEl.value, state.name);
    if (!r) return false;
    if (r.error) {
      toast('保存失败：' + r.error, true);
      return false;
    }
    state.path = r.path;
    state.name = r.name;
  }
  setDirty(false);
  updateTitle();
  setStatus('已保存');
  return true;
}

async function ensureSaved() {
  if (!state.path) return saveNow(true);
  if (state.dirty) return saveNow(false);
  return true;
}

/* ---------- 运行 ---------- */

function setRunning(v) {
  state.running = !!v;
  btnRun.disabled = state.running;
  btnCheck.disabled = state.running;
  btnStop.hidden = !state.running;
}

async function run(mode) {
  if (state.running) return;
  const ok = await ensureSaved();
  if (!ok) return;

  clearOutput();
  setBadge('运行中', 'busy');
  setStatus(mode === 'check' ? '正在检查语法……' : '正在运行……');
  setRunning(true);

  const r = await window.zy.run(state.path, mode);
  if (!r || !r.ok) {
    setRunning(false);
    setBadge('启动失败', 'bad');
    appendOutput((r && r.error) || '无法启动编译器', 'err');
    setStatus('启动失败', 'err');
  }
}

async function compileTo(mode) {
  if (state.running) return;
  const ok = await ensureSaved();
  if (!ok) return;

  clearOutput();
  setBadge('编译中', 'busy');
  setStatus(mode === 'dynamic' ? '正在动态编译……' : '正在静态编译（约 89 MB）……');
  setRunning(true);

  const r = await window.zy.compile(state.path, mode);
  if (!r || !r.ok) {
    setRunning(false);
    setBadge('编译失败', 'bad');
    appendOutput((r && r.error) || '无法启动编译器', 'err');
    setStatus('编译失败', 'err');
    return;
  }
  state.lastOutPath = r.outPath;
}

function handleDone(d) {
  setRunning(false);
  if (!d) return;
  if (d.error) {
    appendOutput(d.error, 'err');
    setBadge('失败', 'bad');
    setStatus('运行失败', 'err');
    return;
  }
  if (d.outPath) {
    appendMeta('\n[产物] ' + d.outPath);
  }
  if (typeof d.code === 'number') {
    if (d.code === 0) {
      setBadge('成功', 'ok');
      setStatus('完成', 'ok');
    } else {
      setBadge('退出码 ' + d.code, 'bad');
      setStatus('退出码 ' + d.code, 'err');
    }
    appendMeta('\n[退出码 ' + d.code + ']');
  }
}

/* ---------- 模态 ---------- */

let modalAction = null;

function showModal(kind, cb) {
  modalAction = cb;
  $('modalTitle').textContent = kind === 'new' ? '新建前是否保存？' : '当前文件尚未保存';
  $('modalSave').textContent = kind === 'new' ? '保存并新建' : '保存并关闭';
  modal.hidden = false;
}

function hideModal() {
  modal.hidden = true;
  modalAction = null;
}

function modalAnswer(action) {
  const cb = modalAction;
  hideModal();
  if (cb) cb(action);
}

/* ---------- 初始化 ---------- */

async function refreshCompiler() {
  const info = await window.zy.info();
  state.compiler = info.compiler;
  $('brandVersion').textContent = 'v' + info.version;
  if (info.compiler) {
    compilerName.textContent = '中语.exe';
    compilerDot.className = 'dot ok';
    $('compilerChip').title = info.compiler;
  } else {
    compilerName.textContent = '未找到中语.exe';
    compilerDot.className = 'dot bad';
    $('compilerChip').title = '点击选择 中语.exe';
  }
}

async function init() {
  try {
    const res = await fetch('langdef.json');
    state.langdef = await res.json();
    KW_SORTED = (state.langdef.keywords || []).slice().sort((a, b) => b.length - a.length);
  } catch (e) {
    KW_SORTED = [];
  }

  await refreshCompiler();

  /* 窗口按钮 */
  $('winMin').addEventListener('click', () => window.zy.minimize());
  $('winMax').addEventListener('click', () => window.zy.maximize());
  $('winClose').addEventListener('click', () => window.zy.close());

  /* 工具栏 */
  $('btnNew').addEventListener('click', newFile);
  $('btnOpen').addEventListener('click', openFile);
  $('btnSave').addEventListener('click', () => saveNow(false));
  btnRun.addEventListener('click', () => run('run'));
  btnCheck.addEventListener('click', () => run('check'));
  btnStop.addEventListener('click', () => window.zy.stop());
  $('btnCompile').addEventListener('click', (e) => {
    compileTo(e.shiftKey ? 'dynamic' : state.compileMode);
  });
  $('btnClearOut').addEventListener('click', clearOutput);

  $('compilerChip').addEventListener('click', async () => {
    const p = await window.zy.chooseCompiler();
    if (!p) return;
    state.compiler = p;
    compilerName.textContent = '中语.exe';
    compilerDot.className = 'dot ok';
    $('compilerChip').title = p;
    toast('已选择编译器');
  });

  /* 模态按钮 */
  $('modalCancel').addEventListener('click', () => modalAnswer('cancel'));
  $('modalDiscard').addEventListener('click', () => modalAnswer('discard'));
  $('modalSave').addEventListener('click', () => modalAnswer('save'));

  /* 编辑器事件 */
  codeEl.addEventListener('input', () => {
    setDirty(true);
    updateHighlight();
    updateGutter();
    updatePos();
  });
  codeEl.addEventListener('scroll', syncScroll);
  codeEl.addEventListener('keyup', updatePos);
  codeEl.addEventListener('click', updatePos);
  codeEl.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const s = codeEl.selectionStart;
      const t = codeEl.selectionEnd;
      const v = codeEl.value;
      codeEl.value = v.slice(0, s) + '    ' + v.slice(t);
      codeEl.selectionStart = s + 4;
      codeEl.selectionEnd = s + 4;
      setDirty(true);
      updateHighlight();
      updateGutter();
      updatePos();
    }
  });

  /* 全局快捷键 */
  window.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    const key = (e.key || '').toLowerCase();
    if (e.key === 'F5' && mod) { e.preventDefault(); run('check'); return; }
    if (e.key === 'F5') { e.preventDefault(); run('run'); return; }
    if (mod && key === 's' && e.shiftKey) { e.preventDefault(); saveNow(true); return; }
    if (mod && key === 's') { e.preventDefault(); saveNow(false); return; }
    if (mod && key === 'o') { e.preventDefault(); openFile(); return; }
    if (mod && key === 'n') { e.preventDefault(); newFile(); return; }
    if (mod && key === 'b') { e.preventDefault(); compileTo(e.shiftKey ? 'dynamic' : state.compileMode); return; }
  });

  /* 主进程消息 */
  window.zy.onAutorun(() => {
    if (state.path && !state.dirty) run('run');
  });

  window.zy.onChunk((d) => {
    appendOutput(d.text || '', d.stream === 'err' ? 'err' : 'out');
  });
  window.zy.onDone(handleDone);
  window.zy.onRequestClose(() => {
    showModal('close', async (action) => {
      if (action === 'cancel') return;
      if (action === 'save') {
        const ok = await saveNow(false);
        if (!ok) return;
      }
      window.zy.closeConfirm();
    });
  });

  /* 拖放打开 */
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    const files = e.dataTransfer && e.dataTransfer.files;
    if (!files || !files.length) return;
    let p = null;
    try {
      p = window.zy.pathForFile ? window.zy.pathForFile(files[0]) : files[0].path;
    } catch (err) {
      p = null;
    }
    if (!p) { toast('无法读取拖入的文件路径', true); return; }
    const r = await window.zy.openPath(p);
    applyFile(r);
  });

  /* 分隔条拖动 */
  let dragging = false;
  splitter.addEventListener('mousedown', (e) => {
    dragging = true;
    splitter.classList.add('active');
    e.preventDefault();
  });
  window.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const rect = workspace.getBoundingClientRect();
    let h = rect.bottom - e.clientY;
    const min = 90;
    const max = Math.max(min, rect.height - 130);
    h = Math.max(min, Math.min(max, h));
    document.documentElement.style.setProperty('--out-h', h + 'px');
    syncScroll();
  });
  window.addEventListener('mouseup', () => {
    if (!dragging) return;
    dragging = false;
    splitter.classList.remove('active');
  });

  updateTitle();
  updateHighlight();
  updateGutter();
  updatePos();
  clearOutput();
  setBadge('就绪', '');
  setStatus('就绪');
  codeEl.focus();

  initDone = true;
  if (pendingOpenPath) {
    const pending = pendingOpenPath;
    pendingOpenPath = null;
    await openPathNow(pending);
  }
}

/* 自动化测试钩子（仅在页面上下文中暴露，供 Electron 主进程自测调用） */
window.__zyTest = {
  keywordCount: () => KW_SORTED.length,
  builtinCount: () => (state.langdef.builtins || []).length,
  openPath: (p) => openPathNow(p),
  title: () => state.name,
  output: () => outputEl.textContent,
  badge: () => exitBadge.textContent,
  run: () => run('run'),
  runCheck: () => run('check'),
  compile: (mode) => compileTo(mode),
  state: () => ({ path: state.path, dirty: state.dirty }),
};

init();
