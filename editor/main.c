/* 中语编辑器 —— C 语言内核 + Win32 GUI 编辑器
 * 功能：编辑 .zy 文件；F5 调用「中语.exe」运行；Ctrl+F5 语法检查。
 * 构建：tools/build-editor.mjs（MSVC cl）。
 */
#define UNICODE
#define _UNICODE
#define _CRT_SECURE_NO_WARNINGS
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <commdlg.h>
#include <shellapi.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>

#define APP_NAME  L"中语编辑器"
#define APP_VER   L"0.4.0"
#define APP_VER_A "0.4.0"
#define WM_APP_RUN_DONE (WM_APP + 1)
#define OUT_CAP 131072

/* 菜单命令 */
#define ID_FILE_NEW       1001
#define ID_FILE_OPEN      1002
#define ID_FILE_SAVE      1003
#define ID_FILE_SAVEAS    1004
#define ID_FILE_EXIT      1005
#define ID_RUN_RUN        2001
#define ID_RUN_CHECK      2002
#define ID_RUN_SELECT     2003
#define ID_RUN_ABOUT      2004
#define ID_EDIT_UNDO      3001
#define ID_EDIT_CUT       3002
#define ID_EDIT_COPY      3003
#define ID_EDIT_PASTE     3004
#define ID_EDIT_SELECTALL 3005
#define ID_CTL_EDIT       4001
#define ID_CTL_OUT        4002
#define ID_CTL_STATUS     4003

static HWND      g_hMain = NULL;
static HWND      g_hEdit = NULL;
static HWND      g_hOut = NULL;
static HWND      g_hStatus = NULL;
static HINSTANCE g_hInst = NULL;
static HFONT     g_hFont = NULL;
static HFONT     g_hFontUI = NULL;
static HACCEL    g_hAccel = NULL;
static WCHAR     g_szFile[MAX_PATH] = L"";
static WCHAR     g_szZyExe[MAX_PATH] = L"";
static WCHAR     g_szRunCmd[4096] = L"";
static WCHAR     g_szOutput[OUT_CAP] = L"";
static int       g_iExitCode = 0;
static BOOL      g_bDirty = FALSE;
static BOOL      g_bRunning = FALSE;
static char      g_szReport[8192] = "";

/* ---------------- 基础工具 ---------------- */

static void AppendStr(WCHAR *dst, int cap, const WCHAR *s)
{
    int n = (int)wcslen(dst);
    int m = (int)wcslen(s);
    if (n + m < cap) wcscat(dst, s);
}

static BOOL FileExists(const WCHAR *p)
{
    return p && p[0] && GetFileAttributesW(p) != INVALID_FILE_ATTRIBUTES;
}

/* ---------------- UTF-8 / UTF-16 ---------------- */

static WCHAR *U82W(const char *u)
{
    int n;
    WCHAR *w;
    if (!u) return NULL;
    n = MultiByteToWideChar(CP_UTF8, 0, u, -1, NULL, 0);
    if (n <= 0) return NULL;
    w = (WCHAR *)malloc((size_t)n * sizeof(WCHAR));
    if (!w) return NULL;
    MultiByteToWideChar(CP_UTF8, 0, u, -1, w, n);
    return w;
}

static char *W2U8(const WCHAR *w)
{
    int n;
    char *u;
    if (!w) return NULL;
    n = WideCharToMultiByte(CP_UTF8, 0, w, -1, NULL, 0, NULL, NULL);
    if (n <= 0) return NULL;
    u = (char *)malloc((size_t)n);
    if (!u) return NULL;
    WideCharToMultiByte(CP_UTF8, 0, w, -1, u, n, NULL, NULL);
    return u;
}

/* ---------------- 文件读写（UTF-8） ---------------- */

static BOOL LoadFileUtf8(const WCHAR *path, WCHAR **out)
{
    FILE *f;
    long sz;
    char *buf;
    WCHAR *w;

    if (!path || !out) return FALSE;
    f = _wfopen(path, L"rb");
    if (!f) return FALSE;
    if (fseek(f, 0, SEEK_END) != 0) { fclose(f); return FALSE; }
    sz = ftell(f);
    if (sz < 0) { fclose(f); return FALSE; }
    if (fseek(f, 0, SEEK_SET) != 0) { fclose(f); return FALSE; }
    buf = (char *)malloc((size_t)sz + 1);
    if (!buf) { fclose(f); return FALSE; }
    if (sz > 0 && fread(buf, 1, (size_t)sz, f) != (size_t)sz) {
        free(buf);
        fclose(f);
        return FALSE;
    }
    buf[sz] = 0;
    fclose(f);

    if (sz >= 3 && (unsigned char)buf[0] == 0xEF &&
        (unsigned char)buf[1] == 0xBB && (unsigned char)buf[2] == 0xBF) {
        w = U82W(buf + 3);
    } else {
        w = U82W(buf);
    }
    free(buf);
    if (!w) return FALSE;
    *out = w;
    return TRUE;
}

static BOOL SaveFileUtf8(const WCHAR *path, const WCHAR *text)
{
    FILE *f;
    char *u;
    size_t n;

    if (!path || !text) return FALSE;
    u = W2U8(text);
    if (!u) return FALSE;
    f = _wfopen(path, L"wb");
    if (!f) { free(u); return FALSE; }
    n = strlen(u);
    if (n > 0 && fwrite(u, 1, n, f) != n) { fclose(f); free(u); return FALSE; }
    fclose(f);
    free(u);
    return TRUE;
}

/* ---------------- 定位中语编译器 ---------------- */

static BOOL FindZyExe(WCHAR *out, int cap)
{
    WCHAR buf[MAX_PATH];
    WCHAR cand[MAX_PATH];
    WCHAR *p;

    if (FileExists(g_szZyExe)) {
        wcsncpy(out, g_szZyExe, (size_t)cap - 1);
        out[cap - 1] = 0;
        return TRUE;
    }

    /* 1. 编辑器所在目录（通常与 中语.exe 同在 dist/） */
    if (GetModuleFileNameW(NULL, buf, MAX_PATH) > 0) {
        p = wcsrchr(buf, L'\\');
        if (p) {
            *p = 0;
            wcsncpy(cand, buf, MAX_PATH - 1);
            cand[MAX_PATH - 1] = 0;
            AppendStr(cand, MAX_PATH, L"\\中语.exe");
            if (FileExists(cand)) {
                wcsncpy(out, cand, (size_t)cap - 1);
                out[cap - 1] = 0;
                return TRUE;
            }
        }
    }

    /* 2. 当前工作目录 */
    if (GetCurrentDirectoryW(MAX_PATH, buf) > 0) {
        wcsncpy(cand, buf, MAX_PATH - 1);
        cand[MAX_PATH - 1] = 0;
        AppendStr(cand, MAX_PATH, L"\\中语.exe");
        if (FileExists(cand)) {
            wcsncpy(out, cand, (size_t)cap - 1);
            out[cap - 1] = 0;
            return TRUE;
        }
    }

    /* 3. 上级目录的 dist/（开发时从 editor 构建目录启动） */
    if (GetModuleFileNameW(NULL, buf, MAX_PATH) > 0) {
        p = wcsrchr(buf, L'\\');
        if (p) {
            *p = 0;
            wcsncpy(cand, buf, MAX_PATH - 1);
            cand[MAX_PATH - 1] = 0;
            AppendStr(cand, MAX_PATH, L"\\..\\dist\\中语.exe");
            if (FileExists(cand)) {
                wcsncpy(out, cand, (size_t)cap - 1);
                out[cap - 1] = 0;
                return TRUE;
            }
        }
    }

    /* 4. 环境变量 ZY_EXE */
    if (GetEnvironmentVariableW(L"ZY_EXE", buf, MAX_PATH) > 0 && FileExists(buf)) {
        wcsncpy(out, buf, (size_t)cap - 1);
        out[cap - 1] = 0;
        return TRUE;
    }

    return FALSE;
}

/* ---------------- 启动子进程并捕获输出（UTF-8 → UTF-16） ---------------- */

static BOOL RunAndCapture(const WCHAR *cmdline, WCHAR *out, int cap)
{
    SECURITY_ATTRIBUTES sa;
    STARTUPINFOW si;
    PROCESS_INFORMATION pi;
    HANDLE hRead = NULL;
    HANDLE hWrite = NULL;
    WCHAR *cmd;
    DWORD n;
    DWORD code = 0;
    char chunk[4096];
    char *acc = NULL;
    size_t accLen = 0;
    size_t accCap = 0;
    BOOL ok = FALSE;

    if (!cmdline || !out || cap <= 0) return FALSE;
    out[0] = 0;

    cmd = _wcsdup(cmdline);
    if (!cmd) return FALSE;

    ZeroMemory(&sa, sizeof(sa));
    sa.nLength = sizeof(sa);
    sa.bInheritHandle = TRUE;
    if (!CreatePipe(&hRead, &hWrite, &sa, 0)) { free(cmd); return FALSE; }
    SetHandleInformation(hRead, HANDLE_FLAG_INHERIT, 0);

    ZeroMemory(&si, sizeof(si));
    si.cb = sizeof(si);
    si.dwFlags = STARTF_USESTDHANDLES;
    si.hStdOutput = hWrite;
    si.hStdError = hWrite;
    si.hStdInput = NULL;

    ZeroMemory(&pi, sizeof(pi));
    if (CreateProcessW(NULL, cmd, NULL, NULL, TRUE, CREATE_NO_WINDOW, NULL, NULL, &si, &pi)) {
        CloseHandle(hWrite);
        hWrite = NULL;
        for (;;) {
            if (!ReadFile(hRead, chunk, sizeof(chunk), &n, NULL) || n == 0) break;
            if (accLen + n + 1 > accCap) {
                size_t nc = (accCap > 0) ? accCap * 2 : 8192;
                char *na;
                while (nc < accLen + n + 1) nc *= 2;
                na = (char *)realloc(acc, nc);
                if (!na) break;
                acc = na;
                accCap = nc;
            }
            memcpy(acc + accLen, chunk, n);
            accLen += n;
        }
        WaitForSingleObject(pi.hProcess, INFINITE);
        GetExitCodeProcess(pi.hProcess, &code);
        CloseHandle(pi.hProcess);
        CloseHandle(pi.hThread);

        if (acc) {
            WCHAR *w;
            acc[accLen] = 0;
            w = U82W(acc);
            if (w) {
                wcsncpy(out, w, (size_t)cap - 1);
                out[cap - 1] = 0;
                free(w);
                ok = TRUE;
            }
        } else {
            out[0] = 0;
            ok = TRUE;
        }
        g_iExitCode = (int)code;
    }

    if (hWrite) CloseHandle(hWrite);
    if (hRead) CloseHandle(hRead);
    free(acc);
    free(cmd);
    return ok;
}


/* ---------------- 文档操作 ---------------- */

static void UpdateTitle(void)
{
    WCHAR title[MAX_PATH + 160];
    wsprintfW(title, L"%s%s — %s v%s",
              g_szFile[0] ? g_szFile : L"(未命名)",
              g_bDirty ? L" *" : L"",
              APP_NAME, APP_VER);
    SetWindowTextW(g_hMain, title);
}

static void UpdateStatus(void)
{
    WCHAR buf[512];
    LRESULT sel;
    int start;
    int lineIdx;
    int lineStart;
    int col;

    if (!g_hEdit || !g_hStatus) return;
    sel = SendMessageW(g_hEdit, EM_GETSEL, 0, 0);
    start = (int)(sel & 0xFFFF);
    lineIdx = (int)SendMessageW(g_hEdit, EM_LINEFROMCHAR, (WPARAM)start, 0);
    lineStart = (int)SendMessageW(g_hEdit, EM_LINEINDEX, (WPARAM)lineIdx, 0);
    col = start - lineStart + 1;
    wsprintfW(buf, L"第 %d 行，第 %d 列    |    中语 v%s    |    F5 运行   Ctrl+F5 语法检查",
              lineIdx + 1, col, APP_VER);
    SetWindowTextW(g_hStatus, buf);
}

static void SetDirty(BOOL d)
{
    if (g_bDirty != d) {
        g_bDirty = d;
        UpdateTitle();
    }
}

static BOOL SaveToPath(const WCHAR *path)
{
    int n;
    WCHAR *buf;
    BOOL ok;

    if (!path || !path[0]) return FALSE;
    n = GetWindowTextLengthW(g_hEdit);
    buf = (WCHAR *)malloc(((size_t)n + 1) * sizeof(WCHAR));
    if (!buf) return FALSE;
    if (n > 0) GetWindowTextW(g_hEdit, buf, n + 1);
    else buf[0] = 0;

    ok = SaveFileUtf8(path, buf);
    free(buf);

    if (ok) {
        wcsncpy(g_szFile, path, MAX_PATH - 1);
        g_szFile[MAX_PATH - 1] = 0;
        SetDirty(FALSE);
        UpdateStatus();
    } else {
        MessageBoxW(g_hMain, L"保存失败，请检查路径与写入权限。", APP_NAME,
                    MB_ICONERROR | MB_OK);
    }
    return ok;
}

static BOOL SaveFile(BOOL saveAs)
{
    WCHAR path[MAX_PATH];
    OPENFILENAMEW ofn;

    if (g_szFile[0] && !saveAs) {
        wcscpy(path, g_szFile);
    } else {
        ZeroMemory(&ofn, sizeof(ofn));
        path[0] = 0;
        ofn.lStructSize = sizeof(ofn);
        ofn.hwndOwner = g_hMain;
        ofn.lpstrFilter = L"中语源文件 (*.zy)\0*.zy\0所有文件 (*.*)\0*.*\0";
        ofn.lpstrFile = path;
        ofn.nMaxFile = MAX_PATH;
        ofn.lpstrDefExt = L"zy";
        ofn.Flags = OFN_OVERWRITEPROMPT | OFN_PATHMUSTEXIST;
        if (!GetSaveFileNameW(&ofn)) return FALSE;
    }
    return SaveToPath(path);
}

static BOOL OpenPath(const WCHAR *path)
{
    WCHAR *text = NULL;

    if (!LoadFileUtf8(path, &text)) {
        MessageBoxW(g_hMain, L"无法打开文件（需 UTF-8 文本）。", APP_NAME,
                    MB_ICONERROR | MB_OK);
        return FALSE;
    }
    SetWindowTextW(g_hEdit, text);
    free(text);
    wcsncpy(g_szFile, path, MAX_PATH - 1);
    g_szFile[MAX_PATH - 1] = 0;
    SetDirty(FALSE);
    SetWindowTextW(g_hOut, L"");
    UpdateStatus();
    return TRUE;
}

static void OpenFileDlg(void)
{
    WCHAR path[MAX_PATH];
    OPENFILENAMEW ofn;

    ZeroMemory(&ofn, sizeof(ofn));
    path[0] = 0;
    ofn.lStructSize = sizeof(ofn);
    ofn.hwndOwner = g_hMain;
    ofn.lpstrFilter = L"中语源文件 (*.zy)\0*.zy\0所有文件 (*.*)\0*.*\0";
    ofn.lpstrFile = path;
    ofn.nMaxFile = MAX_PATH;
    ofn.Flags = OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST;
    if (GetOpenFileNameW(&ofn)) OpenPath(path);
}

static void NewFile(void)
{
    if (g_bDirty) {
        int r = MessageBoxW(g_hMain, L"当前文件尚未保存，是否保存？", APP_NAME,
                            MB_YESNOCANCEL | MB_ICONQUESTION);
        if (r == IDCANCEL) return;
        if (r == IDYES && !SaveFile(FALSE)) return;
    }
    SetWindowTextW(g_hEdit, L"");
    g_szFile[0] = 0;
    SetDirty(FALSE);
    SetWindowTextW(g_hOut, L"");
    UpdateStatus();
}

/* ---------------- 运行中语编译器 ---------------- */

static void AppendOut(const WCHAR *s)
{
    int n = GetWindowTextLengthW(g_hOut);
    SendMessageW(g_hOut, EM_SETSEL, (WPARAM)n, (LPARAM)n);
    SendMessageW(g_hOut, EM_REPLACESEL, FALSE, (LPARAM)s);
}

static DWORD WINAPI RunThread(LPVOID p)
{
    (void)p;
    RunAndCapture(g_szRunCmd, g_szOutput, OUT_CAP);
    PostMessageW(g_hMain, WM_APP_RUN_DONE, 0, 0);
    return 0;
}

static void StartRun(BOOL checkOnly)
{
    WCHAR exe[MAX_PATH];
    WCHAR path[MAX_PATH];

    if (g_bRunning) return;
    if (!FindZyExe(exe, MAX_PATH)) {
        MessageBoxW(g_hMain,
                    L"找不到「中语.exe」。\n\n请把编辑器与 中语.exe 放在同一目录，"
                    L"或用「运行 → 选择中语.exe」手动指定。",
                    APP_NAME, MB_ICONWARNING | MB_OK);
        return;
    }
    if (!g_szFile[0]) {
        if (!SaveFile(TRUE)) return;
    } else if (g_bDirty) {
        if (!SaveToPath(g_szFile)) return;
    }

    wcsncpy(path, g_szFile, MAX_PATH - 1);
    path[MAX_PATH - 1] = 0;
    wsprintfW(g_szRunCmd, L"\"%s\" %s \"%s\"", exe,
              checkOnly ? L"check" : L"run", path);
    g_szRunCmd[4095] = 0;

    SetWindowTextW(g_hOut, checkOnly ? L"正在检查语法……" : L"正在运行……");
    g_bRunning = TRUE;
    if (CreateThread(NULL, 0, RunThread, NULL, 0, NULL) == NULL) {
        g_bRunning = FALSE;
        SetWindowTextW(g_hOut, L"无法启动编译进程。");
    }
}

/* ---------------- 界面 ---------------- */

static HMENU BuildMenu(void)
{
    HMENU hMenu = CreateMenu();
    HMENU hFile = CreatePopupMenu();
    HMENU hEdit = CreatePopupMenu();
    HMENU hRun = CreatePopupMenu();
    HMENU hHelp = CreatePopupMenu();

    AppendMenuW(hFile, MF_STRING, ID_FILE_NEW, L"新建(&N)\tCtrl+N");
    AppendMenuW(hFile, MF_STRING, ID_FILE_OPEN, L"打开(&O)...\tCtrl+O");
    AppendMenuW(hFile, MF_STRING, ID_FILE_SAVE, L"保存(&S)\tCtrl+S");
    AppendMenuW(hFile, MF_STRING, ID_FILE_SAVEAS, L"另存为(&A)...\tCtrl+Shift+S");
    AppendMenuW(hFile, MF_SEPARATOR, 0, NULL);
    AppendMenuW(hFile, MF_STRING, ID_FILE_EXIT, L"退出(&X)");
    AppendMenuW(hMenu, MF_POPUP, (UINT_PTR)hFile, L"文件(&F)");

    AppendMenuW(hEdit, MF_STRING, ID_EDIT_UNDO, L"撤销(&U)\tCtrl+Z");
    AppendMenuW(hEdit, MF_SEPARATOR, 0, NULL);
    AppendMenuW(hEdit, MF_STRING, ID_EDIT_CUT, L"剪切(&T)\tCtrl+X");
    AppendMenuW(hEdit, MF_STRING, ID_EDIT_COPY, L"复制(&C)\tCtrl+C");
    AppendMenuW(hEdit, MF_STRING, ID_EDIT_PASTE, L"粘贴(&P)\tCtrl+V");
    AppendMenuW(hEdit, MF_SEPARATOR, 0, NULL);
    AppendMenuW(hEdit, MF_STRING, ID_EDIT_SELECTALL, L"全选(&A)\tCtrl+A");
    AppendMenuW(hMenu, MF_POPUP, (UINT_PTR)hEdit, L"编辑(&E)");

    AppendMenuW(hRun, MF_STRING, ID_RUN_RUN, L"运行(&R)\tF5");
    AppendMenuW(hRun, MF_STRING, ID_RUN_CHECK, L"语法检查(&C)\tCtrl+F5");
    AppendMenuW(hRun, MF_SEPARATOR, 0, NULL);
    AppendMenuW(hRun, MF_STRING, ID_RUN_SELECT, L"选择中语.exe(&S)...");
    AppendMenuW(hMenu, MF_POPUP, (UINT_PTR)hRun, L"运行(&U)");

    AppendMenuW(hHelp, MF_STRING, ID_RUN_ABOUT, L"关于(&A)");
    AppendMenuW(hMenu, MF_POPUP, (UINT_PTR)hHelp, L"帮助(&H)");

    return hMenu;
}

static HACCEL BuildAccel(void)
{
    ACCEL a[6];
    int n = 0;

    a[n].fVirt = FVIRTKEY | FCONTROL; a[n].key = 'N'; a[n].cmd = ID_FILE_NEW; n++;
    a[n].fVirt = FVIRTKEY | FCONTROL; a[n].key = 'O'; a[n].cmd = ID_FILE_OPEN; n++;
    a[n].fVirt = FVIRTKEY | FCONTROL; a[n].key = 'S'; a[n].cmd = ID_FILE_SAVE; n++;
    a[n].fVirt = FVIRTKEY | FCONTROL | FSHIFT; a[n].key = 'S'; a[n].cmd = ID_FILE_SAVEAS; n++;
    a[n].fVirt = FVIRTKEY; a[n].key = VK_F5; a[n].cmd = ID_RUN_RUN; n++;
    a[n].fVirt = FVIRTKEY | FCONTROL; a[n].key = VK_F5; a[n].cmd = ID_RUN_CHECK; n++;

    return CreateAcceleratorTableW(a, n);
}

static void CreateControls(HWND hwnd)
{
    LOGFONTW lf;

    ZeroMemory(&lf, sizeof(lf));
    lf.lfHeight = -16;
    lf.lfWeight = FW_NORMAL;
    lf.lfCharSet = DEFAULT_CHARSET;
    lf.lfQuality = CLEARTYPE_QUALITY;
    wcscpy(lf.lfFaceName, L"Consolas");
    g_hFont = CreateFontIndirectW(&lf);

    ZeroMemory(&lf, sizeof(lf));
    lf.lfHeight = -14;
    lf.lfWeight = FW_NORMAL;
    lf.lfCharSet = DEFAULT_CHARSET;
    wcscpy(lf.lfFaceName, L"Microsoft YaHei UI");
    g_hFontUI = CreateFontIndirectW(&lf);

    g_hEdit = CreateWindowExW(WS_EX_CLIENTEDGE, L"EDIT", L"",
        WS_CHILD | WS_VISIBLE | WS_VSCROLL | WS_HSCROLL | ES_MULTILINE |
        ES_AUTOVSCROLL | ES_AUTOHSCROLL | ES_WANTRETURN | ES_NOHIDESEL,
        0, 0, 100, 100, hwnd, (HMENU)(INT_PTR)ID_CTL_EDIT, g_hInst, NULL);

    g_hOut = CreateWindowExW(WS_EX_CLIENTEDGE, L"EDIT", L"",
        WS_CHILD | WS_VISIBLE | WS_VSCROLL | ES_MULTILINE | ES_READONLY,
        0, 0, 100, 100, hwnd, (HMENU)(INT_PTR)ID_CTL_OUT, g_hInst, NULL);

    g_hStatus = CreateWindowExW(0, L"STATIC", L"",
        WS_CHILD | WS_VISIBLE | SS_LEFTNOWORDWRAP,
        0, 0, 100, 20, hwnd, (HMENU)(INT_PTR)ID_CTL_STATUS, g_hInst, NULL);

    SendMessageW(g_hEdit, WM_SETFONT, (WPARAM)g_hFont, TRUE);
    SendMessageW(g_hOut, WM_SETFONT, (WPARAM)g_hFont, TRUE);
    SendMessageW(g_hStatus, WM_SETFONT, (WPARAM)g_hFontUI, TRUE);
}

static void Layout(HWND hwnd)
{
    RECT rc;
    int w;
    int h;
    int statusH = 24;
    int gap = 5;
    int editH;

    GetClientRect(hwnd, &rc);
    w = rc.right - rc.left;
    h = rc.bottom - rc.top;
    if (w < 100) w = 100;
    if (h < 100) h = 100;

    editH = (h - statusH - gap * 2) * 2 / 3;
    if (editH < 60) editH = 60;
    if (editH > h - statusH - gap * 2 - 40) editH = h - statusH - gap * 2 - 40;
    if (editH < 30) editH = 30;

    MoveWindow(g_hEdit, 0, 0, w, editH, TRUE);
    MoveWindow(g_hOut, 0, editH + gap, w, h - statusH - editH - gap * 2, TRUE);
    MoveWindow(g_hStatus, 0, h - statusH, w, statusH, TRUE);
}


/* ---------------- 窗口过程 ---------------- */

static LRESULT CALLBACK WndProc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp)
{
    switch (msg) {
    case WM_CREATE:
        CreateControls(hwnd);
        Layout(hwnd);
        UpdateTitle();
        UpdateStatus();
        return 0;

    case WM_SIZE:
        Layout(hwnd);
        return 0;

    case WM_SETFOCUS:
        SetFocus(g_hEdit);
        return 0;

    case WM_NOTIFY:
        if (((LPNMHDR)lp)->idFrom == ID_CTL_EDIT) {
            if (((LPNMHDR)lp)->code == EN_CHANGE) {
                SetDirty(TRUE);
                UpdateStatus();
            } else if (((LPNMHDR)lp)->code == EN_SETFOCUS ||
                       ((LPNMHDR)lp)->code == EN_KILLFOCUS) {
                UpdateStatus();
            }
        }
        return 0;

    case WM_COMMAND:
        switch (LOWORD(wp)) {
        case ID_FILE_NEW:
            NewFile();
            return 0;
        case ID_FILE_OPEN:
            OpenFileDlg();
            return 0;
        case ID_FILE_SAVE:
            SaveFile(FALSE);
            return 0;
        case ID_FILE_SAVEAS:
            SaveFile(TRUE);
            return 0;
        case ID_FILE_EXIT:
            SendMessageW(hwnd, WM_CLOSE, 0, 0);
            return 0;
        case ID_RUN_RUN:
            StartRun(FALSE);
            return 0;
        case ID_RUN_CHECK:
            StartRun(TRUE);
            return 0;
        case ID_RUN_SELECT:
        {
            WCHAR path[MAX_PATH];
            OPENFILENAMEW ofn;
            ZeroMemory(&ofn, sizeof(ofn));
            path[0] = 0;
            ofn.lStructSize = sizeof(ofn);
            ofn.hwndOwner = hwnd;
            ofn.lpstrFilter = L"中语编译器 (中语.exe)\0中语.exe\0可执行文件 (*.exe)\0*.exe\0所有文件 (*.*)\0*.*\0";
            ofn.lpstrFile = path;
            ofn.nMaxFile = MAX_PATH;
            ofn.Flags = OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST;
            if (GetOpenFileNameW(&ofn)) {
                wcsncpy(g_szZyExe, path, MAX_PATH - 1);
                g_szZyExe[MAX_PATH - 1] = 0;
                SetWindowTextW(g_hStatus, L"已指定中语编译器");
            }
            return 0;
        }
        case ID_RUN_ABOUT:
            MessageBoxW(hwnd,
                L"中语编辑器 v" APP_VER L"\n\n"
                L"C 语言内核（Win32 API）\n"
                L"编译器：调用 中语.exe（词法/语法/解释器）\n\n"
                L"F5 运行 · Ctrl+F5 语法检查 · 输出显示在下方窗格",
                APP_NAME, MB_ICONINFORMATION | MB_OK);
            return 0;
        case ID_EDIT_UNDO:
            SendMessageW(g_hEdit, WM_UNDO, 0, 0);
            return 0;
        case ID_EDIT_CUT:
            SendMessageW(g_hEdit, WM_CUT, 0, 0);
            return 0;
        case ID_EDIT_COPY:
            SendMessageW(g_hEdit, WM_COPY, 0, 0);
            return 0;
        case ID_EDIT_PASTE:
            SendMessageW(g_hEdit, WM_PASTE, 0, 0);
            return 0;
        case ID_EDIT_SELECTALL:
            SendMessageW(g_hEdit, EM_SETSEL, 0, -1);
            return 0;
        }
        return 0;

    case WM_APP_RUN_DONE:
    {
        WCHAR tail[128];
        g_bRunning = FALSE;
        if (g_szOutput[0]) SetWindowTextW(g_hOut, g_szOutput);
        else SetWindowTextW(g_hOut, L"(无输出)");
        if (g_iExitCode != 0) {
            wsprintfW(tail, L"\r\n[退出码 %d]", g_iExitCode);
            AppendOut(tail);
        }
        return 0;
    }

    case WM_CLOSE:
        if (g_bDirty) {
            int r = MessageBoxW(hwnd, L"文件尚未保存，是否保存？", APP_NAME,
                                MB_YESNOCANCEL | MB_ICONQUESTION);
            if (r == IDCANCEL) return 0;
            if (r == IDYES && !SaveFile(FALSE)) return 0;
        }
        DestroyWindow(hwnd);
        return 0;

    case WM_DESTROY:
        PostQuitMessage(0);
        return 0;
    }
    return DefWindowProcW(hwnd, msg, wp, lp);
}

/* 自测报告：同时输出到 stdout 与（若设置了 ZY_SELFTEST_OUT）结果文件 */
static void Rep(const char *fmt, ...)
{
    char line[512];
    va_list ap;
    size_t n;

    va_start(ap, fmt);
    _vsnprintf(line, sizeof(line) - 2, fmt, ap);
    va_end(ap);
    line[sizeof(line) - 2] = 0;
    printf("%s\n", line);

    n = strlen(g_szReport);
    if (n + strlen(line) + 3 < sizeof(g_szReport)) {
        strcat(g_szReport, line);
        strcat(g_szReport, "\r\n");
    }
}

static void SaveReport(void)
{
    WCHAR path[MAX_PATH];
    char *u;
    FILE *f;

    if (GetEnvironmentVariableW(L"ZY_SELFTEST_OUT", path, MAX_PATH) <= 0) return;
    u = W2U8(path);
    if (!u) return;
    f = _wfopen(path, L"wb");
    if (f) {
        fwrite(g_szReport, 1, strlen(g_szReport), f);
        fclose(f);
    }
    free(u);
}

/* ---------------- 自测（--selftest） ---------------- */

static void GetExeDir(WCHAR *out, int cap)
{
    WCHAR buf[MAX_PATH];
    WCHAR *p;
    GetModuleFileNameW(NULL, buf, MAX_PATH);
    p = wcsrchr(buf, L'\\');
    if (p) *p = 0;
    wcsncpy(out, buf, (size_t)cap - 1);
    out[cap - 1] = 0;
}

static int TryFileIO(const WCHAR *dir)
{
    WCHAR path[MAX_PATH];
    WCHAR *readBack = NULL;
    int ok;

    wcsncpy(path, dir, MAX_PATH - 1);
    path[MAX_PATH - 1] = 0;
    AppendStr(path, MAX_PATH, L"\\zy-editor-selftest.zy");
    ok = SaveFileUtf8(path, L"打印(\"自测通过\")\n") &&
         LoadFileUtf8(path, &readBack) &&
         readBack && wcsstr(readBack, L"自测通过");
    free(readBack);
    DeleteFileW(path);
    return ok ? 1 : 0;
}

static int SelfTest(void)
{
    int pass = 0;
    int fail = 0;
    int ok;
    int i;
    int nd = 0;
    WCHAR buf[MAX_PATH];
    WCHAR dirs[4][MAX_PATH];
    WCHAR workDir[MAX_PATH];
    WCHAR exe[MAX_PATH];
    WCHAR cmd[2048];
    WCHAR progFile[MAX_PATH];

    workDir[0] = 0;
    g_szReport[0] = 0;
    Rep("zy-editor v%s", APP_VER_A);

    /* 1. UTF-8 往返 */
    ok = 0;
    {
        char *u = W2U8(L"中语编译器");
        WCHAR *w = U82W(u);
        if (u && w && wcscmp(w, L"中语编译器") == 0) ok = 1;
        free(u);
        free(w);
    }
    if (ok) pass++; else fail++;
    Rep("[%s] utf8-roundtrip", ok ? "PASS" : "FAIL");

    /* 收集可写目录候选：环境变量 → 当前目录 → exe 目录 → TEMP */
    if (GetEnvironmentVariableW(L"ZY_SELFTEST_DIR", buf, MAX_PATH) > 0) {
        wcsncpy(dirs[nd++], buf, MAX_PATH - 1);
        dirs[nd - 1][MAX_PATH - 1] = 0;
    }
    if (GetCurrentDirectoryW(MAX_PATH, buf) > 0) {
        wcsncpy(dirs[nd++], buf, MAX_PATH - 1);
        dirs[nd - 1][MAX_PATH - 1] = 0;
    }
    GetExeDir(buf, MAX_PATH);
    wcsncpy(dirs[nd++], buf, MAX_PATH - 1);
    dirs[nd - 1][MAX_PATH - 1] = 0;
    if (GetTempPathW(MAX_PATH, buf) > 0) {
        size_t L = wcslen(buf);
        while (L > 0 && buf[L - 1] == L'\\') buf[--L] = 0;
        wcsncpy(dirs[nd++], buf, MAX_PATH - 1);
        dirs[nd - 1][MAX_PATH - 1] = 0;
    }

    /* 2. 文件读写（试各候选目录） */
    ok = 0;
    for (i = 0; i < nd; i++) {
        if (TryFileIO(dirs[i])) {
            ok = 1;
            wcsncpy(workDir, dirs[i], MAX_PATH - 1);
            workDir[MAX_PATH - 1] = 0;
            break;
        }
    }
    if (ok) pass++; else fail++;
    Rep("[%s] file-io%s", ok ? "PASS" : "FAIL", ok ? "" : " (no writable dir)");

    /* 3. 定位中语编译器 */
    ok = FindZyExe(exe, MAX_PATH);
    if (ok) pass++; else fail++;
    Rep("[%s] find-zy-exe", ok ? "PASS" : "FAIL");

    if (ok) {
        /* 4. 调用 --version */
        wsprintfW(cmd, L"\"%s\" --version", exe);
        ok = RunAndCapture(cmd, g_szOutput, OUT_CAP) &&
             wcsstr(g_szOutput, L"中语 v" APP_VER_A) != NULL;
        if (ok) pass++; else fail++;
        Rep("[%s] run-version", ok ? "PASS" : "FAIL");

        /* 5. 运行一段中语程序 */
        ok = 0;
        if (workDir[0]) {
            wcsncpy(progFile, workDir, MAX_PATH - 1);
            progFile[MAX_PATH - 1] = 0;
            AppendStr(progFile, MAX_PATH, L"\\zy-editor-selftest2.zy");
            if (SaveFileUtf8(progFile, L"打印(\"自测运行通过\")\n")) {
                wsprintfW(cmd, L"\"%s\" run \"%s\"", exe, progFile);
                if (RunAndCapture(cmd, g_szOutput, OUT_CAP) &&
                    wcsstr(g_szOutput, L"自测运行通过")) {
                    ok = 1;
                }
            }
            DeleteFileW(progFile);
        }
        if (ok) pass++; else fail++;
        Rep("[%s] run-program", ok ? "PASS" : "FAIL");
    } else {
        fail += 2;
        Rep("[FAIL] run-version (no zy exe)");
        Rep("[FAIL] run-program (no zy exe)");
    }

    Rep("SELFTEST %s pass=%d fail=%d",
        fail == 0 ? "OK" : "FAIL", pass, fail);
    SaveReport();
    return fail == 0 ? 0 : 1;
}

/* ---------------- 入口 ---------------- */

int APIENTRY wWinMain(HINSTANCE hInstance, HINSTANCE hPrevInstance,
                      LPWSTR lpCmdLine, int nCmdShow)
{
    WNDCLASSEXW wc;
    MSG msg;
    WCHAR startFile[MAX_PATH];
    WCHAR **argv;
    int argc = 0;
    int i;

    (void)hPrevInstance;
    (void)lpCmdLine;
    g_hInst = hInstance;
    startFile[0] = 0;

    argv = CommandLineToArgvW(GetCommandLineW(), &argc);
    if (argv) {
        for (i = 1; i < argc; i++) {
            if (wcscmp(argv[i], L"--selftest") == 0) {
                LocalFree(argv);
                return SelfTest();
            }
            if (wcscmp(argv[i], L"--version") == 0) {
                printf("zy-editor v%s\n", APP_VER_A);
                LocalFree(argv);
                return 0;
            }
            if (argv[i][0] != L'-' && !startFile[0]) {
                wcsncpy(startFile, argv[i], MAX_PATH - 1);
                startFile[MAX_PATH - 1] = 0;
            }
        }
        LocalFree(argv);
    }

    ZeroMemory(&wc, sizeof(wc));
    wc.cbSize = sizeof(wc);
    wc.lpfnWndProc = WndProc;
    wc.hInstance = hInstance;
    wc.hCursor = LoadCursorW(NULL, (LPCWSTR)IDC_ARROW);
    wc.hbrBackground = (HBRUSH)(COLOR_WINDOW + 1);
    wc.lpszClassName = L"ZyEditorWnd";
    wc.hIcon = LoadIconW(NULL, (LPCWSTR)IDI_APPLICATION);
    wc.hIconSm = LoadIconW(NULL, (LPCWSTR)IDI_APPLICATION);
    if (!RegisterClassExW(&wc)) return 1;

    g_hAccel = BuildAccel();
    g_hMain = CreateWindowExW(0, L"ZyEditorWnd", APP_NAME,
        WS_OVERLAPPEDWINDOW,
        CW_USEDEFAULT, CW_USEDEFAULT, 1000, 740,
        NULL, BuildMenu(), hInstance, NULL);
    if (!g_hMain) return 1;

    if (startFile[0]) OpenPath(startFile);

    ShowWindow(g_hMain, nCmdShow);
    UpdateWindow(g_hMain);
    SetFocus(g_hEdit);

    while (GetMessageW(&msg, NULL, 0, 0) > 0) {
        if (!TranslateAcceleratorW(g_hMain, g_hAccel, &msg)) {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    }
    return (int)msg.wParam;
}
