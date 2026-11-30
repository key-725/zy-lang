/* 中语原生系统 API（Windows）
 *
 * 依赖 zy_rt.h 的值模型；全部直接调用 Win32 API，
 * 不回退到解释器/Node，因此「中语 compile --native」产物仍是编译型原生程序。
 * 失败语义：文本接口返回空；布尔接口返回假；数字接口返回 -1。
 */
#ifndef ZY_SYS_H
#define ZY_SYS_H

#include "zy_rt.h"
#include <wchar.h>
#include <shellapi.h>

/* ---------- UTF-8 / UTF-16 ---------- */

static WCHAR *zy_sys_to_w(const ZyVal v) {
    if (v.t != ZY_STR || !v.as.s) return NULL;
    int n = MultiByteToWideChar(CP_UTF8, 0, v.as.s, -1, NULL, 0);
    if (n <= 0) return NULL;
    WCHAR *w = (WCHAR *)zy_alloc((size_t)n * sizeof(WCHAR));
    if (!w) return NULL;
    MultiByteToWideChar(CP_UTF8, 0, v.as.s, -1, w, n);
    return w;
}

static char *zy_sys_w_to_u8(const WCHAR *w) {
    if (!w) return zy_strdup("");
    int n = WideCharToMultiByte(CP_UTF8, 0, w, -1, NULL, 0, NULL, NULL);
    if (n <= 0) return zy_strdup("");
    char *p = (char *)zy_alloc((size_t)n);
    if (!p) return zy_strdup("");
    WideCharToMultiByte(CP_UTF8, 0, w, -1, p, n, NULL, NULL);
    return p;
}

static const char *zy_sys_arg(const ZyVal *argv, int argc, int i) {
    return (argc > i && argv[i].t == ZY_STR && argv[i].as.s) ? argv[i].as.s : "";
}

static int zy_sys_bool(const ZyVal v) { return zy_truthy(v); }

static void zy_sys_free_w(WCHAR *w) { if (w) free(w); }

/* ---------- 环境变量 ---------- */

static ZyVal zy_sys_env_get(int argc, ZyVal *argv) {
    WCHAR *k = zy_sys_to_w(argv[0]);
    if (!k) return zy_null();
    WCHAR val[32768];
    DWORD n = GetEnvironmentVariableW(k, val, 32767);
    zy_sys_free_w(k);
    if (n == 0 || n >= 32767) return zy_null();
    return zy_str_own(zy_sys_w_to_u8(val));
}

static ZyVal zy_sys_env_set(int argc, ZyVal *argv) {
    WCHAR *k = zy_sys_to_w(argv[0]);
    WCHAR *v = zy_sys_to_w(argv[1]);
    BOOL ok = k && v && SetEnvironmentVariableW(k, v);
    zy_sys_free_w(k); zy_sys_free_w(v);
    return zy_bool(ok);
}

static ZyVal zy_sys_env_del(int argc, ZyVal *argv) {
    WCHAR *k = zy_sys_to_w(argv[0]);
    BOOL ok = k && SetEnvironmentVariableW(k, NULL);
    zy_sys_free_w(k);
    return zy_bool(ok);
}

/* ---------- 当前目录 ---------- */

static ZyVal zy_sys_cwd(int argc, ZyVal *argv) {
    (void)argc; (void)argv;
    WCHAR dir[MAX_PATH];
    DWORD n = GetCurrentDirectoryW(MAX_PATH, dir);
    if (!n || n >= MAX_PATH) return zy_null();
    return zy_str_own(zy_sys_w_to_u8(dir));
}

static ZyVal zy_sys_set_cwd(int argc, ZyVal *argv) {
    WCHAR *p = zy_sys_to_w(argv[0]);
    BOOL ok = p && SetCurrentDirectoryW(p);
    zy_sys_free_w(p);
    return zy_bool(ok);
}

/* ---------- 文件系统 ---------- */

static ZyVal zy_sys_file_exists(int argc, ZyVal *argv) {
    WCHAR *p = zy_sys_to_w(argv[0]);
    DWORD a = p ? GetFileAttributesW(p) : INVALID_FILE_ATTRIBUTES;
    zy_sys_free_w(p);
    return zy_bool(a != INVALID_FILE_ATTRIBUTES && !(a & FILE_ATTRIBUTE_DIRECTORY));
}

static ZyVal zy_sys_dir_exists(int argc, ZyVal *argv) {
    WCHAR *p = zy_sys_to_w(argv[0]);
    DWORD a = p ? GetFileAttributesW(p) : INVALID_FILE_ATTRIBUTES;
    zy_sys_free_w(p);
    return zy_bool(a != INVALID_FILE_ATTRIBUTES && (a & FILE_ATTRIBUTE_DIRECTORY));
}

static ZyVal zy_sys_file_size(int argc, ZyVal *argv) {
    WCHAR *p = zy_sys_to_w(argv[0]);
    LARGE_INTEGER sz;
    BOOL ok = p && GetFileSizeEx(p, &sz);
    zy_sys_free_w(p);
    return zy_num(ok ? (double)sz.QuadPart : -1.0);
}

static int zy_sys_mkdir_recursive(WCHAR *path) {
    WCHAR *q = path;
    while (*q) {
        WCHAR *slash = wcschr(q, L'\\');
        if (slash) *slash = 0;
        if (!CreateDirectoryW(path, NULL)) {
            DWORD e = GetLastError();
            if (e != ERROR_ALREADY_EXISTS) {
                if (slash) *slash = L'\\';
                return 0;
            }
        }
        if (!slash) break;
        *slash = L'\\';
        q = slash + 1;
        if (*q == 0) break;
    }
    return 1;
}

static ZyVal zy_sys_mkdir(int argc, ZyVal *argv) {
    WCHAR *p = zy_sys_to_w(argv[0]);
    BOOL ok = p && zy_sys_mkdir_recursive(p);
    zy_sys_free_w(p);
    return zy_bool(ok);
}

static ZyVal zy_sys_delete_file(int argc, ZyVal *argv) {
    WCHAR *p = zy_sys_to_w(argv[0]);
    BOOL ok = p && DeleteFileW(p);
    zy_sys_free_w(p);
    return zy_bool(ok);
}

static ZyVal zy_sys_delete_dir(int argc, ZyVal *argv) {
    WCHAR *p = zy_sys_to_w(argv[0]);
    BOOL ok = p && RemoveDirectoryW(p);
    zy_sys_free_w(p);
    return zy_bool(ok);
}

static ZyVal zy_sys_copy_file(int argc, ZyVal *argv) {
    WCHAR *a = zy_sys_to_w(argv[0]);
    WCHAR *b = zy_sys_to_w(argv[1]);
    BOOL overwrite = argc > 2 && zy_sys_bool(argv[2]);
    BOOL ok = a && b && CopyFileW(a, b, overwrite);
    zy_sys_free_w(a); zy_sys_free_w(b);
    return zy_bool(ok);
}

static ZyVal zy_sys_move_file(int argc, ZyVal *argv) {
    WCHAR *a = zy_sys_to_w(argv[0]);
    WCHAR *b = zy_sys_to_w(argv[1]);
    BOOL overwrite = argc > 2 && zy_sys_bool(argv[2]);
    BOOL ok = a && b && MoveFileW(a, b);
    /* MoveFileW 无覆盖参数，使用 MOVEFILE_COPY_ALLOWED 保证目标已存在时尝试替换 */
    zy_sys_free_w(a); zy_sys_free_w(b);
    if (!ok && overwrite) {
        a = zy_sys_to_w(argv[0]);
        b = zy_sys_to_w(argv[1]);
        ok = a && b && MoveFileExW(a, b, MOVEFILE_REPLACE_EXISTING);
        zy_sys_free_w(a); zy_sys_free_w(b);
    }
    return zy_bool(ok);
}

static ZyVal zy_sys_dir_list(int argc, ZyVal *argv) {
    WCHAR *dir = zy_sys_to_w(argv[0]);
    if (!dir) return zy_null();
    WCHAR absdir[MAX_PATH];
    WCHAR pat[MAX_PATH];
    if (!GetFullPathNameW(dir, MAX_PATH, absdir, NULL)) { zy_sys_free_w(dir); return zy_null(); }
    if (wcslen(absdir) + 4 >= MAX_PATH) { zy_sys_free_w(dir); return zy_null(); }
    wcscpy(pat, absdir); wcscat(pat, L"\\*");
    WIN32_FIND_DATAW fd;
    HANDLE h = FindFirstFileW(pat, &fd);
    ZyList *out;
    if (h == INVALID_HANDLE_VALUE) { zy_sys_free_w(dir); return zy_null(); }
    out = zy_list_new();
    do {
        WCHAR fullw[MAX_PATH];
        ULARGE_INTEGER ft;
        char *name, *full;
        ZyDict *d;
        if (wcscmp(fd.cFileName, L".") == 0 || wcscmp(fd.cFileName, L"..") == 0) continue;
        wcscpy(fullw, absdir);
        wcscat(fullw, L"\\");
        wcscat(fullw, fd.cFileName);
        name = zy_sys_w_to_u8(fd.cFileName);
        full = zy_sys_w_to_u8(fullw);
        ft.LowPart = fd.ftLastWriteTime.dwLowDateTime;
        ft.HighPart = fd.ftLastWriteTime.dwHighDateTime;
        d = zy_dict_new();
        zy_dict_set(d, "名称", zy_str_own(name));
        zy_dict_set(d, "路径", zy_str_own(full));
        zy_dict_set(d, "是否目录", zy_bool((fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) != 0));
        zy_dict_set(d, "大小", zy_num((double)(((unsigned long long)fd.nFileSizeHigh << 32) | fd.nFileSizeLow)));
        zy_dict_set(d, "修改时间", zy_num(((double)ft.QuadPart - 116444736000000000.0) / 10000.0));
        zy_list_push(out, zy_dict_val(d));
    } while (FindNextFileW(h, &fd));
    FindClose(h);
    zy_sys_free_w(dir);
    return zy_list_val(out);
}

/* ---------- 路径 ---------- */

static ZyVal zy_sys_abs_path(int argc, ZyVal *argv) {
    WCHAR *p = zy_sys_to_w(argv[0]);
    if (!p) return zy_null();
    WCHAR out[MAX_PATH];
    DWORD n = GetFullPathNameW(p, MAX_PATH, out, NULL);
    zy_sys_free_w(p);
    if (!n || n >= MAX_PATH) return zy_null();
    return zy_str_own(zy_sys_w_to_u8(out));
}

static ZyVal zy_sys_path_join(int argc, ZyVal *argv) {
    ZyBuf b;
    int i;
    zy_buf_init(&b);
    for (i = 0; i < argc; i++) {
        const char *s = zy_sys_arg(argv, argc, i);
        if (!s || !*s) continue;
        size_t n = strlen(s);
        int reset = 0;
        if (n >= 2 && (((s[0] >= 'A' && s[0] <= 'Z') || (s[0] >= 'a' && s[0] <= 'z')) && s[1] == ':')) reset = 1;
        else if (s[0] == '\\' || s[0] == '/') reset = 1;
        if (reset) {
            b.len = 0; b.buf[0] = 0;
        } else if (b.len && b.buf[b.len - 1] != '\\') {
            zy_buf_str(&b, "\\");
        }
        zy_buf_add(&b, s, n);
    }
    return zy_str_own(b.buf);
}

static ZyVal zy_sys_temp_dir(int argc, ZyVal *argv) {
    (void)argc; (void)argv;
    WCHAR p[MAX_PATH];
    DWORD n = GetTempPathW(MAX_PATH, p);
    if (!n || n >= MAX_PATH) return zy_null();
    return zy_str_own(zy_sys_w_to_u8(p));
}

/* ---------- 进程 ---------- */

static ZyVal zy_sys_pid(int argc, ZyVal *argv) {
    (void)argc; (void)argv;
    return zy_num((double)GetCurrentProcessId());
}

static ZyVal zy_sys_exec_path(int argc, ZyVal *argv) {
    (void)argc; (void)argv;
    WCHAR p[MAX_PATH];
    DWORD n = GetModuleFileNameW(NULL, p, MAX_PATH);
    if (!n || n >= MAX_PATH) return zy_null();
    return zy_str_own(zy_sys_w_to_u8(p));
}

static ZyVal zy_sys_args(int argc, ZyVal *argv) {
    (void)argc; (void)argv;
    int n = 0;
    WCHAR **w = CommandLineToArgvW(GetCommandLineW(), &n);
    if (!w || n <= 1) { if (w) LocalFree(w); return zy_list_val(zy_list_new()); }
    ZyList *out = zy_list_new();
    int i;
    for (i = 1; i < n; i++) {
        char *s = zy_sys_w_to_u8(w[i]);
        zy_list_push(out, zy_str_own(s));
        free(s);
    }
    LocalFree(w);
    return zy_list_val(out);
}

#if 0
/* 旧版实现保留作对照；其中转义字面量在 MSVC 下不合法。 */
static WCHAR *zy_sys_quote(const char *s) {
    size_t n = strlen(s);
    WCHAR *out = (WCHAR *)zy_alloc(sizeof(WCHAR) * (n + 3));
    size_t k = 0;
    int quote = n > 0 && (strpbrk(s, " \\ \"") != NULL);
    if (quote) out[k++] = L'\\"';
    for (size_t i = 0; i < n; i++) {
        if (s[i] == '\\"' || s[i] == '\\') {
            out[k++] = L'\\';
            out[k++] = (WCHAR)(unsigned char)s[i];
        } else {
            out[k++] = (WCHAR)(unsigned char)s[i];
        }
    }
    if (quote) out[k++] = L'\\"';
    out[k] = 0;
    return out;
}

static WCHAR *zy_sys_build_command(const char *exe, int argc, ZyVal *argv) {
    WCHAR *q = zy_sys_quote(exe);
    ZyBuf b;
    zy_buf_init(&b);
    /* 这里用 UTF-8 临时缓冲，最后统一转 UTF-16 */
    char *esc = (char *)zy_alloc(sizeof(char) * (strlen(exe) * 4 + 3));
    size_t k = 0;
    if (strpbrk(exe, " \\ \"") != NULL) esc[k++] = '\\"';
    for (const char *p = exe; *p; p++) {
        if (*p == '\\"' || *p == '\\') { esc[k++] = '\\'; esc[k++] = *p; }
        else esc[k++] = *p;
    }
    if (strpbrk(exe, " \\ \"") != NULL) esc[k++] = '\\"';
    esc[k] = 0;
    zy_buf_str(&b, esc);
    free(esc);
    for (int i = 0; i < argc; i++) {
        const char *a = zy_sys_arg(argv, argc, i);
        if (!a || !*a) continue;
        char *esc2 = (char *)zy_alloc(sizeof(char) * (strlen(a) * 4 + 3));
        size_t k2 = 0;
        if (strpbrk(a, " \\ \"") != NULL) esc2[k2++] = '\\"';
        for (const char *p = a; *p; p++) {
            if (*p == '\\"' || *p == '\\') { esc2[k2++] = '\\'; esc2[k2++] = *p; }
            else esc2[k2++] = *p;
        }
        if (strpbrk(a, " \\ \"") != NULL) esc2[k2++] = '\\"';
        esc2[k2] = 0;
        zy_buf_str(&b, " "); zy_buf_str(&b, esc2);
        free(esc2);
    }
    WCHAR *w = MultiByteToWideChar ? NULL : NULL;
    int n = MultiByteToWideChar(CP_UTF8, 0, b.buf, -1, NULL, 0);
    if (n > 0) {
        w = (WCHAR *)zy_alloc(sizeof(WCHAR) * (size_t)n);
        MultiByteToWideChar(CP_UTF8, 0, b.buf, -1, w, n);
    }
    free(b.buf); free(q);
    return w;
}

#endif

static void zy_sys_add_quoted(ZyBuf *b, const char *s) {
    int need = (!s || !*s || strpbrk(s, " \t\"") != NULL);
    if (need) zy_buf_str(b, "\"");
    if (s) {
        for (const char *p = s; *p; p++) {
            if (*p == '"' || *p == '\\') zy_buf_str(b, "\\");
            zy_buf_add(b, p, 1);
        }
    }
    if (need) zy_buf_str(b, "\"");
}

static WCHAR *zy_sys_build_command2(const char *exe, int argc, ZyVal *argv) {
    ZyBuf b;
    WCHAR *w = NULL;
    int n;
    zy_buf_init(&b);
    zy_sys_add_quoted(&b, exe);
    for (int i = 0; i < argc; i++) {
        zy_buf_str(&b, " ");
        zy_sys_add_quoted(&b, zy_sys_arg(argv, argc, i));
    }
    n = MultiByteToWideChar(CP_UTF8, 0, b.buf, -1, NULL, 0);
    if (n > 0) {
        w = (WCHAR *)zy_alloc(sizeof(WCHAR) * (size_t)n);
        MultiByteToWideChar(CP_UTF8, 0, b.buf, -1, w, n);
    }
    free(b.buf);
    return w;
}

static ZyVal zy_sys_start_process(int argc, ZyVal *argv) {
    WCHAR *work = NULL;
    if (argc > 2) work = zy_sys_to_w(argv[2]);
    WCHAR *cmd = zy_sys_build_command2(zy_sys_arg(argv, argc, 0), argc > 1 ? argc - 1 : 0, argv + 1);
    STARTUPINFOW si;
    PROCESS_INFORMATION pi;
    ZeroMemory(&si, sizeof(si)); si.cb = sizeof(si);
    si.dwFlags = STARTF_USESHOWWINDOW;
    si.wShowWindow = SW_HIDE;
    HANDLE 空 = CreateFileW(L"NUL", GENERIC_READ | GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, NULL, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, NULL);
    si.hStdOutput = 空; si.hStdError = 空; si.hStdInput = 空;
    ZeroMemory(&pi, sizeof(pi));
    BOOL ok = cmd && CreateProcessW(NULL, cmd, NULL, NULL, FALSE, CREATE_NO_WINDOW, NULL, work, &si, &pi);
    if (空 != INVALID_HANDLE_VALUE) CloseHandle(空);
    free(cmd); zy_sys_free_w(work);
    if (!ok) return zy_num(-1.0);
    {
        DWORD pid = GetProcessId(pi.hProcess);
        CloseHandle(pi.hThread);
        CloseHandle(pi.hProcess);
        return zy_num((double)pid);
    }
}

static ZyVal zy_sys_run_process(int argc, ZyVal *argv) {
    WCHAR *work = NULL;
    if (argc > 2) work = zy_sys_to_w(argv[2]);
    WCHAR *cmd = zy_sys_build_command2(zy_sys_arg(argv, argc, 0), argc > 1 ? argc - 1 : 0, argv + 1);
    STARTUPINFOW si;
    PROCESS_INFORMATION pi;
    ZeroMemory(&si, sizeof(si)); si.cb = sizeof(si);
    si.dwFlags = STARTF_USESHOWWINDOW;
    si.wShowWindow = SW_HIDE;
    HANDLE 空 = CreateFileW(L"NUL", GENERIC_READ | GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, NULL, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, NULL);
    si.hStdOutput = 空; si.hStdError = 空; si.hStdInput = 空;
    ZeroMemory(&pi, sizeof(pi));
    BOOL ok = cmd && CreateProcessW(NULL, cmd, NULL, NULL, FALSE, CREATE_NO_WINDOW, NULL, work, &si, &pi);
    if (空 != INVALID_HANDLE_VALUE) CloseHandle(空);
    free(cmd); zy_sys_free_w(work);
    if (!ok) return zy_null();
    DWORD pid = GetProcessId(pi.hProcess);
    DWORD wait = argc > 3 ? (DWORD)zy_need_num(argv[3], "运行进程等待时间") : 0;
    if (wait <= 0) {
        CloseHandle(pi.hProcess); CloseHandle(pi.hThread);
        ZyDict *d = zy_dict_new();
        zy_dict_set(d, "进程号", zy_num((double)pid));
        zy_dict_set(d, "退出码", zy_num(-1.0));
        zy_dict_set(d, "已超时", zy_bool(0));
        return zy_dict_val(d);
    }
    DWORD state = WaitForSingleObject(pi.hProcess, wait);
    ZyDict *d = zy_dict_new();
    zy_dict_set(d, "进程号", zy_num((double)pid));
    if (state == WAIT_TIMEOUT) {
        CloseHandle(pi.hProcess); CloseHandle(pi.hThread);
        zy_dict_set(d, "退出码", zy_num(-1.0));
        zy_dict_set(d, "已超时", zy_bool(1));
        return zy_dict_val(d);
    }
    DWORD code = 0;
    GetExitCodeProcess(pi.hProcess, &code);
    CloseHandle(pi.hProcess); CloseHandle(pi.hThread);
    zy_dict_set(d, "退出码", zy_num((double)code));
    zy_dict_set(d, "已超时", zy_bool(0));
    return zy_dict_val(d);
}

static ZyVal zy_sys_end_process(int argc, ZyVal *argv) {
    DWORD pid = (DWORD)zy_need_num(argv[0], "结束进程");
    DWORD code = argc > 1 ? (DWORD)zy_need_num(argv[1], "结束进程") : 1;
    HANDLE h = OpenProcess(PROCESS_TERMINATE, FALSE, pid);
    if (!h) return zy_bool(0);
    BOOL ok = TerminateProcess(h, code);
    CloseHandle(h);
    return zy_bool(ok);
}

static ZyVal zy_sys_process_exists(int argc, ZyVal *argv) {
    DWORD pid = (DWORD)zy_need_num(argv[0], "进程存在");
    HANDLE h = OpenProcess(SYNCHRONIZE, FALSE, pid);
    if (!h) return zy_bool(0);
    CloseHandle(h);
    return zy_bool(1);
}

static ZyVal zy_sys_sleep(int argc, ZyVal *argv) {
    (void)argc;
    Sleep((DWORD)zy_need_num(argv[0], "睡眠"));
    return zy_null();
}

/* ---------- 系统信息 ---------- */

static ZyVal zy_sys_computer_name(int argc, ZyVal *argv) {
    (void)argc; (void)argv;
    WCHAR n[MAX_PATH];
    DWORD len = MAX_PATH;
    if (!GetComputerNameW(n, &len) || len >= MAX_PATH) return zy_null();
    return zy_str_own(zy_sys_w_to_u8(n));
}

static ZyVal zy_sys_user_name(int argc, ZyVal *argv) {
    (void)argc; (void)argv;
    WCHAR n[256];
    DWORD len = 256;
    if (!GetUserNameW(n, &len) || len >= 256) return zy_null();
    return zy_str_own(zy_sys_w_to_u8(n));
}

static ZyVal zy_sys_system_dir(int argc, ZyVal *argv) {
    (void)argc; (void)argv;
    WCHAR p[MAX_PATH];
    if (!GetSystemDirectoryW(p, MAX_PATH)) return zy_null();
    return zy_str_own(zy_sys_w_to_u8(p));
}

static ZyVal zy_sys_windows_dir(int argc, ZyVal *argv) {
    (void)argc; (void)argv;
    WCHAR p[MAX_PATH];
    if (!GetWindowsDirectoryW(p, MAX_PATH)) return zy_null();
    return zy_str_own(zy_sys_w_to_u8(p));
}

static ZyVal zy_sys_system_info(int argc, ZyVal *argv) {
    (void)argc; (void)argv;
    OSVERSIONINFOW vi;
    ZeroMemory(&vi, sizeof(vi)); vi.dwOSVersionInfoSize = sizeof(vi);
    {
        typedef LONG (WINAPI *zy_RtlGetVersion_t)(OSVERSIONINFOW *);
        HMODULE nt = GetModuleHandleW(L"ntdll.dll");
        zy_RtlGetVersion_t fn = nt ? (zy_RtlGetVersion_t)GetProcAddress(nt, "RtlGetVersion") : NULL;
        if (fn) fn(&vi); else GetVersionExW(&vi);
    }
    SYSTEM_INFO si;
    GetNativeSystemInfo(&si);
    WCHAR computer[MAX_PATH]; WCHAR user[256];
    DWORD cl = MAX_PATH, ul = 256;
    GetComputerNameW(computer, &cl);
    GetUserNameW(user, &ul);
    ZyDict *d = zy_dict_new();
    zy_dict_set(d, "系统版本", zy_str("Windows"));
    zy_dict_set(d, "版本号", zy_num((double)vi.dwMajorVersion * 100 + vi.dwMinorVersion));
    zy_dict_set(d, "构建号", zy_num((double)vi.dwBuildNumber));
    zy_dict_set(d, "处理器数", zy_num((double)si.dwNumberOfProcessors));
    zy_dict_set(d, "架构", zy_str(si.wProcessorArchitecture == PROCESSOR_ARCHITECTURE_AMD64 ? "x64" : (si.wProcessorArchitecture == PROCESSOR_ARCHITECTURE_INTEL ? "x86" : "未知")));
    zy_dict_set(d, "电脑名", zy_str_own(zy_sys_w_to_u8(computer)));
    zy_dict_set(d, "用户名", zy_str_own(zy_sys_w_to_u8(user)));
    return zy_dict_val(d);
}

static ZyVal zy_sys_memory_info(int argc, ZyVal *argv) {
    (void)argc; (void)argv;
    MEMORYSTATUSEX m;
    ZeroMemory(&m, sizeof(m)); m.dwLength = sizeof(m);
    if (!GlobalMemoryStatusEx(&m)) return zy_null();
    ZyDict *d = zy_dict_new();
    zy_dict_set(d, "物理总量", zy_num((double)m.ullTotalPhys));
    zy_dict_set(d, "物理可用", zy_num((double)m.ullAvailPhys));
    zy_dict_set(d, "虚拟总量", zy_num((double)m.ullTotalVirtual));
    zy_dict_set(d, "虚拟可用", zy_num((double)m.ullAvailVirtual));
    return zy_dict_val(d);
}

static ZyVal zy_sys_disk_space(int argc, ZyVal *argv) {
    WCHAR *p = zy_sys_to_w(argv[0]);
    if (!p) return zy_null();
    ULARGE_INTEGER total, free, avail;
    BOOL ok = GetDiskFreeSpaceExW(p, &avail, &total, &free);
    zy_sys_free_w(p);
    if (!ok) return zy_null();
    ZyDict *d = zy_dict_new();
    zy_dict_set(d, "总字节", zy_num((double)total.QuadPart));
    zy_dict_set(d, "可用字节", zy_num((double)avail.QuadPart));
    zy_dict_set(d, "剩余字节", zy_num((double)free.QuadPart));
    return zy_dict_val(d);
}

static ZyVal zy_sys_time(int argc, ZyVal *argv) {
    (void)argc; (void)argv;
    SYSTEMTIME t;
    GetLocalTime(&t);
    ZyDict *d = zy_dict_new();
    zy_dict_set(d, "年", zy_num((double)t.wYear));
    zy_dict_set(d, "月", zy_num((double)t.wMonth));
    zy_dict_set(d, "日", zy_num((double)t.wDay));
    zy_dict_set(d, "时", zy_num((double)t.wHour));
    zy_dict_set(d, "分", zy_num((double)t.wMinute));
    zy_dict_set(d, "秒", zy_num((double)t.wSecond));
    zy_dict_set(d, "毫秒", zy_num((double)t.wMilliseconds));
    zy_dict_set(d, "星期", zy_num((double)t.wDayOfWeek));
    return zy_dict_val(d);
}

/* ---------- 注册表 ---------- */

static HKEY zy_sys_root(const char *name) {
    if (!name) return NULL;
    if (strcmp(name, "HKLM") == 0 || strcmp(name, "HKEY_LOCAL_MACHINE") == 0) return HKEY_LOCAL_MACHINE;
    if (strcmp(name, "HKCU") == 0 || strcmp(name, "HKEY_CURRENT_USER") == 0) return HKEY_CURRENT_USER;
    if (strcmp(name, "HKCR") == 0 || strcmp(name, "HKEY_CLASSES_ROOT") == 0) return HKEY_CLASSES_ROOT;
    if (strcmp(name, "HKU") == 0 || strcmp(name, "HKEY_USERS") == 0) return HKEY_USERS;
    return NULL;
}

static ZyVal zy_sys_reg_read(int argc, ZyVal *argv) {
    HKEY root = zy_sys_root(zy_sys_arg(argv, argc, 0));
    WCHAR *sub = zy_sys_to_w(argv[1]);
    WCHAR *name = zy_sys_to_w(argv[2]);
    HKEY key = NULL;
    ZyVal out = zy_null();
    if (root && sub && RegOpenKeyExW(root, sub, 0, KEY_QUERY_VALUE, &key) == ERROR_SUCCESS) {
        DWORD type = 0;
        DWORD size = 0;
        if (RegQueryValueExW(key, name, NULL, &type, NULL, &size) == ERROR_SUCCESS && size > 0) {
            BYTE *data = (BYTE *)zy_alloc(size);
            if (RegQueryValueExW(key, name, NULL, &type, data, &size) == ERROR_SUCCESS) {
                if (type == REG_SZ || type == REG_EXPAND_SZ) {
                    WCHAR *w = (WCHAR *)zy_alloc(size);
                    wcscpy(w, (WCHAR *)data);
                    char *u = zy_sys_w_to_u8(w);
                    if (type == REG_EXPAND_SZ) {
                        WCHAR *exp = (WCHAR *)zy_alloc(size * 4);
                        ExpandEnvironmentStringsW(w, exp, size * 4);
                        free(u); u = zy_sys_w_to_u8(exp); free(exp);
                    }
                    out = zy_str_own(u); free(u);
                } else if (type == REG_DWORD) {
                    out = zy_num((double)*(DWORD *)data);
                } else if (type == REG_MULTI_SZ) {
                    ZyList *l = zy_list_new();
                    WCHAR *p = (WCHAR *)data;
                    while (*p) {
                        char *u = zy_sys_w_to_u8(p);
                        zy_list_push(l, zy_str_own(u)); free(u);
                        p += wcslen(p) + 1;
                    }
                    out = zy_list_val(l);
                }
            } else free(data);
        }
        RegCloseKey(key);
    }
    zy_sys_free_w(sub); zy_sys_free_w(name);
    return out;
}

static ZyVal zy_sys_reg_write(int argc, ZyVal *argv) {
    HKEY root = zy_sys_root(zy_sys_arg(argv, argc, 0));
    WCHAR *sub = zy_sys_to_w(argv[1]);
    WCHAR *name = zy_sys_to_w(argv[2]);
    BOOL ok = 0;
    if (root && sub && name) {
        HKEY key;
        if (RegCreateKeyExW(root, sub, 0, NULL, REG_OPTION_NON_VOLATILE, KEY_SET_VALUE, NULL, &key, NULL) == ERROR_SUCCESS) {
            if (argv[3].t == ZY_NUM) {
                DWORD v = (DWORD)argv[3].as.n;
                ok = RegSetValueExW(key, name, 0, REG_DWORD, (BYTE *)&v, sizeof(v)) == ERROR_SUCCESS;
            } else {
                WCHAR *w = zy_sys_to_w(argv[3]);
                if (w) {
                    ok = RegSetValueExW(key, name, 0, REG_SZ, (BYTE *)w, (DWORD)(wcslen(w) + 1) * sizeof(WCHAR)) == ERROR_SUCCESS;
                    zy_sys_free_w(w);
                }
            }
            RegCloseKey(key);
        }
    }
    zy_sys_free_w(sub); zy_sys_free_w(name);
    return zy_bool(ok);
}

static ZyVal zy_sys_reg_delete_value(int argc, ZyVal *argv) {
    HKEY root = zy_sys_root(zy_sys_arg(argv, argc, 0));
    WCHAR *sub = zy_sys_to_w(argv[1]);
    WCHAR *name = zy_sys_to_w(argv[2]);
    BOOL ok = 0;
    if (root && sub && name) {
        HKEY key;
        if (RegOpenKeyExW(root, sub, 0, KEY_SET_VALUE, &key) == ERROR_SUCCESS) {
            ok = RegDeleteValueW(key, name) == ERROR_SUCCESS;
            RegCloseKey(key);
        }
    }
    zy_sys_free_w(sub); zy_sys_free_w(name);
    return zy_bool(ok);
}

static ZyVal zy_sys_reg_delete_key(int argc, ZyVal *argv) {
    HKEY root = zy_sys_root(zy_sys_arg(argv, argc, 0));
    WCHAR *sub = zy_sys_to_w(argv[1]);
    BOOL ok = root && sub && *sub && RegDeleteKeyW(root, sub) == ERROR_SUCCESS;
    zy_sys_free_w(sub);
    return zy_bool(ok);
}

static ZyVal zy_sys_reg_keys(int argc, ZyVal *argv) {
    HKEY root = zy_sys_root(zy_sys_arg(argv, argc, 0));
    WCHAR *sub = zy_sys_to_w(argv[1]);
    HKEY key = NULL;
    ZyList *out = zy_list_new();
    if (root && sub && RegOpenKeyExW(root, sub, 0, KEY_ENUMERATE_SUB_KEYS, &key) == ERROR_SUCCESS) {
        WCHAR name[256];
        for (DWORD i = 0; ; i++) {
            DWORD nl = 256;
            if (RegEnumKeyExW(key, i, name, &nl, NULL, NULL, NULL, NULL) != ERROR_SUCCESS) break;
            char *u = zy_sys_w_to_u8(name);
            zy_list_push(out, zy_str_own(u)); free(u);
        }
        RegCloseKey(key);
    }
    zy_sys_free_w(sub);
    return zy_list_val(out);
}

static ZyVal zy_sys_reg_values(int argc, ZyVal *argv) {
    HKEY root = zy_sys_root(zy_sys_arg(argv, argc, 0));
    WCHAR *sub = zy_sys_to_w(argv[1]);
    HKEY key = NULL;
    ZyDict *out = zy_dict_new();
    if (root && sub && RegOpenKeyExW(root, sub, 0, KEY_QUERY_VALUE, &key) == ERROR_SUCCESS) {
        for (DWORD i = 0; ; i++) {
            WCHAR name[256];
            DWORD nl = 256;
            DWORD type = 0;
            DWORD size = 0;
            if (RegEnumValueW(key, i, name, &nl, NULL, &type, NULL, &size) != ERROR_SUCCESS) break;
            BYTE *data = NULL;
            ZyVal val = zy_null();
            if (size > 0) {
                data = (BYTE *)zy_alloc(size);
                if (RegEnumValueW(key, i, name, &nl, NULL, &type, data, &size) == ERROR_SUCCESS) {
                    if (type == REG_SZ || type == REG_EXPAND_SZ) {
                        WCHAR *w = (WCHAR *)zy_alloc(size);
                        wcscpy(w, (WCHAR *)data);
                        char *u = zy_sys_w_to_u8(w);
                        val = zy_str_own(u); free(u); free(w);
                    } else if (type == REG_DWORD) {
                        val = zy_num((double)*(DWORD *)data);
                    }
                } else free(data);
            }
            char *kn = zy_sys_w_to_u8(name);
            zy_dict_set(out, kn, val); free(kn);
            free(data);
        }
        RegCloseKey(key);
    }
    zy_sys_free_w(sub);
    return zy_dict_val(out);
}

/* ---------- 错误信息 ---------- */

static ZyVal zy_sys_error_code(int argc, ZyVal *argv) {
    (void)argc; (void)argv;
    return zy_num((double)GetLastError());
}

static ZyVal zy_sys_error_message(int argc, ZyVal *argv) {
    DWORD code = argc > 0 ? (DWORD)zy_need_num(argv[0], "系统错误信息") : GetLastError();
    LPWSTR buf = NULL;
    DWORD n = FormatMessageW(FORMAT_MESSAGE_ALLOCATE_BUFFER | FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_IGNORE_INSERTS,
                             NULL, code, MAKELANGID(LANG_NEUTRAL, SUBLANG_DEFAULT), (LPWSTR)&buf, 0, NULL);
    if (!n || !buf) return zy_str("");
    char *u = zy_sys_w_to_u8(buf);
    LocalFree(buf);
    size_t len = strlen(u);
    while (len && (u[len - 1] == '\r' || u[len - 1] == '\n' || u[len - 1] == ' ')) u[--len] = 0;
    ZyVal v = zy_str_own(u); free(u);
    return v;
}

#endif /* ZY_SYS_H */
