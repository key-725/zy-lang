/* 中语动态编译启动器（小巧，约 50 KB）
 *
 * 作用：读取自身尾部由「中语 compile --dynamic」追加的源码包，
 * 找到 中语.exe，把源码写入临时文件后调用它运行。
 *
 * 包格式见 src/build/pkg.ts：
 *   [exe 数据][源码 UTF-8][20 字节索引]
 * 索引：[0..8) "ZYEXEPKG" | [8..12) 源码长度 u32 | [12..16) 模式 u32 | [16..20) "ZYEXEEND"
 */
#define UNICODE
#define _UNICODE
#define _CRT_SECURE_NO_WARNINGS
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdarg.h>

#define IDX_SIZE 24
#define PKG_MAGIC "ZYEXEPKG"
#define PKG_END   "ZYEXEEND"

/* 调试输出（设置 ZY_DEBUG=1 开启），只用窄字符，避免 %ls 兼容问题 */
static void dbgW(const char *tag, const WCHAR *w)
{
    char buf[1024];
    if (!getenv("ZY_DEBUG")) return;
    if (w) {
        WideCharToMultiByte(CP_UTF8, 0, w, -1, buf, sizeof(buf) - 1, NULL, NULL);
        buf[sizeof(buf) - 1] = 0;
        fprintf(stderr, "[launcher] %s=%s\n", tag, buf);
    } else {
        fprintf(stderr, "[launcher] %s=(null)\n", tag);
    }
}

static void dbg(const char *msg)
{
    if (!getenv("ZY_DEBUG")) return;
    fprintf(stderr, "[launcher] %s\n", msg);
}

static void dbgN(const char *tag, long v)
{
    if (!getenv("ZY_DEBUG")) return;
    fprintf(stderr, "[launcher] %s=%ld\n", tag, v);
}

static void 显示错误(const WCHAR *msg)
{
    WCHAR buf[2048];
    wcscpy(buf, L"中语启动器");
    wcscat(buf, L"\n\n");
    size_t n = wcslen(buf);
    size_t m = wcslen(msg);
    if (n + m + 1 < 2048) wcscat(buf, msg);
    MessageBoxW(NULL, buf, L"中语", MB_ICONERROR | MB_OK);
}

/* 从 exe 尾部读包；成功返回源码（UTF-8，需 free），失败返回 NULL */
/* 在「有效数据末尾」附近搜索包索引（兼容 Authenticode 签名追加） */
static char *读包(const WCHAR *exe, DWORD *outLen)
{
    HANDLE h;
    LARGE_INTEGER size;
    LARGE_INTEGER pos;
    DWORD got = 0;
    unsigned char *全buf = NULL;
    DWORD 读入 = 0;
    DWORD 有效末尾;
    DWORD 搜索下限;
    DWORD i;
    long 索引尾 = -1;
    DWORD len;
    DWORD 偏移;
    char *src;

    h = CreateFileW(exe, GENERIC_READ, FILE_SHARE_READ, NULL, OPEN_EXISTING,
                    FILE_ATTRIBUTE_NORMAL, NULL);
    if (h == INVALID_HANDLE_VALUE) return NULL;

    if (!GetFileSizeEx(h, &size) || size.QuadPart <= IDX_SIZE) { CloseHandle(h); return NULL; }
    if (size.QuadPart > 0x7FFFFFF0) { CloseHandle(h); return NULL; }

    /* 只读尾部 64 KB（索引与源码包通常在此范围内） */
    {
        DWORD 尾长 = (DWORD)(size.QuadPart > 262144 ? 262144 : size.QuadPart);
        pos.QuadPart = size.QuadPart - 尾长;
        if (!SetFilePointerEx(h, pos, NULL, FILE_BEGIN)) { CloseHandle(h); return NULL; }
        全buf = (unsigned char *)malloc(尾长);
        if (!全buf) { CloseHandle(h); return NULL; }
        if (!ReadFile(h, 全buf, 尾长, &读入, NULL) || 读入 != 尾长) {
            free(全buf); CloseHandle(h); return NULL;
        }
        有效末尾 = 尾长; /* 用尾部窗口的末尾作为搜索上界 */
        搜索下限 = (尾长 > 131072) ? 尾长 - 131072 : 0;

        /* 在窗口内从后往前找 ZYEXEEND，并校验前 16 字节处是 magic */
        {
            long i2;
            long 下界 = (long)搜索下限;
            for (i2 = (long)有效末尾 - 8; i2 > 下界; i2--) {
                if (memcmp(全buf + i2, PKG_END, 8) == 0) {
                    long 起 = i2 - 16;
                    if (起 >= 0 && memcmp(全buf + 起, PKG_MAGIC, 8) == 0) { 索引尾 = (long)(i2 + 8); break; }
                }
            }
        }
        if (索引尾 < 0) { free(全buf); CloseHandle(h); return NULL; }

        {
            const unsigned char *起 = 全buf + 索引尾 - IDX_SIZE;
            len = (DWORD)起[8] | ((DWORD)起[9] << 8) | ((DWORD)起[10] << 16) | ((DWORD)起[11] << 24);
            偏移 = (DWORD)(索引尾 - IDX_SIZE - len);
        }

        if (len == 0 || 偏移 + len > 尾长) { free(全buf); CloseHandle(h); return NULL; }

        src = (char *)malloc((size_t)len + 1);
        if (!src) { free(全buf); CloseHandle(h); return NULL; }
        memcpy(src, 全buf + 偏移, len);
        src[len] = 0;
        free(全buf);
        CloseHandle(h);
        *outLen = len;
        return src;
    }
}

/* 查找 中语.exe：自身目录 → 上级 dist/ → 当前目录 → 环境变量 */
static BOOL 拼路径(WCHAR *out, const WCHAR *dir, const WCHAR *suffix)
{
    size_t a = wcslen(dir);
    size_t b = wcslen(suffix);
    if (a + b + 1 > MAX_PATH) return FALSE;
    wcscpy(out, dir);
    wcscat(out, suffix);
    return TRUE;
}

static BOOL 找编译器(WCHAR *out, DWORD cap)
{
    WCHAR self[MAX_PATH];
    WCHAR dir[MAX_PATH];
    WCHAR *p;
    WCHAR cand[MAX_PATH];
    WCHAR env[MAX_PATH];

    dbg("-> find compiler");

    if (GetModuleFileNameW(NULL, self, MAX_PATH) > 0) {
        wcscpy(dir, self);
        p = wcsrchr(dir, L'\\');
        if (p) {
            *p = 0;
            dbgW("  dir", dir);

            if (拼路径(cand, dir, L"\\中语.exe")) {
                dbgW("  cand1", cand);
                if (GetFileAttributesW(cand) != INVALID_FILE_ATTRIBUTES) {
                    wcscpy(out, cand);
                    return TRUE;
                }
            }
            if (拼路径(cand, dir, L"\\..\\dist\\中语.exe")) {
                dbgW("  cand2", cand);
                if (GetFileAttributesW(cand) != INVALID_FILE_ATTRIBUTES) {
                    wcscpy(out, cand);
                    return TRUE;
                }
            }
        }
    }

    if (GetCurrentDirectoryW(MAX_PATH, dir) > 0) {
        dbgW("  cwd", dir);
        if (拼路径(cand, dir, L"\\中语.exe")) {
            dbgW("  cand3", cand);
            if (GetFileAttributesW(cand) != INVALID_FILE_ATTRIBUTES) {
                wcscpy(out, cand);
                return TRUE;
            }
        }
        if (拼路径(cand, dir, L"\\dist\\中语.exe")) {
            dbgW("  cand4", cand);
            if (GetFileAttributesW(cand) != INVALID_FILE_ATTRIBUTES) {
                wcscpy(out, cand);
                return TRUE;
            }
        }
    }

    if (GetEnvironmentVariableW(L"ZY_EXE", env, MAX_PATH) > 0) {
        dbgW("  ZY_EXE", env);
        if (GetFileAttributesW(env) != INVALID_FILE_ATTRIBUTES) {
            wcscpy(out, env);
            return TRUE;
        }
    }

    dbg("  no hit");
    (void)cap;
    return FALSE;
}

/* UTF-8 → UTF-16 */
static WCHAR *U82W(const char *u)
{
    int n = MultiByteToWideChar(CP_UTF8, 0, u, -1, NULL, 0);
    WCHAR *w;
    if (n <= 0) return NULL;
    w = (WCHAR *)malloc((size_t)n * sizeof(WCHAR));
    if (!w) return NULL;
    MultiByteToWideChar(CP_UTF8, 0, u, -1, w, n);
    return w;
}

int wmain(int argc, WCHAR **argv)
{
    WCHAR self[MAX_PATH];
    WCHAR compiler[MAX_PATH];
    WCHAR tmpDir[MAX_PATH];
    WCHAR tmpFile[MAX_PATH];
    DWORD len = 0;
    char *src;
    PROCESS_INFORMATION pi;
    DWORD code = 0;
    (void)argc;
    (void)argv;

    if (!GetModuleFileNameW(NULL, self, MAX_PATH)) {
        显示错误(L"无法获取自身路径。");
        return 1;
    }

    dbgW("self", self);
    src = 读包(self, &len);
    dbgN("pkg-len", (long)len);
    if (!src) {
        显示错误(L"这个程序里没有内嵌中语源码。\n请用「中语 compile」重新生成。");
        return 1;
    }

    {
        BOOL found = 找编译器(compiler, MAX_PATH);
        dbgN("compiler-found", (long)found); if (found) dbgW("compiler-path", compiler);
        if (!found) {
        MessageBoxW(NULL,
            L"中语启动器\n\n找不到「中语.exe」。\n\n"
            L"动态编译的程序需要 中语.exe 才能运行：\n"
            L"请把它放在本程序同目录，或设置环境变量 ZY_EXE。",
            L"中语", MB_ICONERROR | MB_OK);
        free(src);
        return 1;
        }
    }

    /* 选择可写位置：exe 所在目录 → 当前目录 → TEMP */
    {
        WCHAR base[MAX_PATH];
        WCHAR *q;
        BOOL ok = FALSE;
        int attempt;

        for (attempt = 0; attempt < 3 && !ok; attempt++) {
            if (attempt == 0) {
                if (GetModuleFileNameW(NULL, base, MAX_PATH) <= 0) continue;
                q = wcsrchr(base, L'\\');
                if (!q) continue;
                *q = 0;
            } else if (attempt == 1) {
                if (GetCurrentDirectoryW(MAX_PATH, base) <= 0) continue;
            } else {
                if (GetTempPathW(MAX_PATH, base) <= 0) continue;
                {
                    size_t L = wcslen(base);
                    while (L > 0 && base[L - 1] == L'\\') base[--L] = 0;
                }
            }

            wcscpy(tmpFile, base);
            wcscat(tmpFile, L"\\zy-run-");
            {
                WCHAR 数字[32];
                int k = 0;
                unsigned long pid = (unsigned long)GetCurrentProcessId();
                if (pid == 0) { 数字[k++] = L'0'; }
                while (pid > 0 && k < 30) { 数字[k++] = (WCHAR)(L'0' + (pid % 10)); pid /= 10; }
                数字[k] = 0;
                {
                    int a = 0, b = k - 1;
                    while (a < b) { WCHAR t = 数字[a]; 数字[a] = 数字[b]; 数字[b] = t; a++; b--; }
                }
                wcscat(tmpFile, 数字);
            }
            wcscat(tmpFile, L".zy");

            {
                HANDLE hf = CreateFileW(tmpFile, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS,
                                        FILE_ATTRIBUTE_NORMAL, NULL);
                DWORD wrote = 0;
                if (hf == INVALID_HANDLE_VALUE) continue;
                if (!WriteFile(hf, src, len, &wrote, NULL) || wrote != len) {
                    CloseHandle(hf);
                    DeleteFileW(tmpFile);
                    continue;
                }
                CloseHandle(hf);
                ok = TRUE;
                dbgW("tmp-file", tmpFile);
            }
        }

        if (!ok) {
            显示错误(L"无法创建临时文件（源目录、当前目录、临时目录均不可写）。");
            free(src);
            return 1;
        }
    }
    free(src);

    /* 构造命令行（宽字符，避免中文路径编码问题） */
    {
        WCHAR wcmd[8192];
        wcscpy(wcmd, L"\"");
        wcscat(wcmd, compiler);
        wcscat(wcmd, L"\" run \"");
        wcscat(wcmd, tmpFile);
        wcscat(wcmd, L"\"");
        dbgW("cmd", wcmd);

        ZeroMemory(&pi, sizeof(pi));

        {
            STARTUPINFOW siw;
            ZeroMemory(&siw, sizeof(siw));
            siw.cb = sizeof(siw);

            /* 不继承测试/调用方的管道句柄；否则子进程结束后管道仍被占用，调用方会超时 */
            if (!CreateProcessW(NULL, wcmd, NULL, NULL, FALSE, 0, NULL, NULL, &siw, &pi)) {
                dbgN("CreateProcess-fail-err", (long)GetLastError());
                DeleteFileW(tmpFile);
                显示错误(L"启动 中语.exe 失败。");
                return 1;
            }
        }
    }

    WaitForSingleObject(pi.hProcess, INFINITE);
    GetExitCodeProcess(pi.hProcess, &code);
    CloseHandle(pi.hProcess);
    CloseHandle(pi.hThread);

    DeleteFileW(tmpFile);
    return (int)code;
}
