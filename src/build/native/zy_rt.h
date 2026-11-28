/* 中语原生运行时（单头文件，编译进产物，无外部依赖）
 *
 * 值模型：动态类型 + 引用计数省略（小程序用 arena 分配，进程结束统一释放）。
 * 用途：中语 --native 编译产物的运行时库。 */
#ifndef ZY_RT_H
#define ZY_RT_H

#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <io.h>
#include <fcntl.h>
#include <setjmp.h>

/* ---------- 值类型 ---------- */

typedef enum {
    ZY_NULL = 0,
    ZY_BOOL,
    ZY_NUM,
    ZY_STR,
    ZY_LIST,
    ZY_DICT,
    ZY_FUNC
} ZyType;

typedef struct ZyVal ZyVal;
typedef struct ZyList ZyList;
typedef struct ZyDict ZyDict;

struct ZyList {
    ZyVal *items;
    int count;
    int cap;
};

typedef struct ZyEntry {
    char *key;
    ZyVal *val;
    struct ZyEntry *next;
} ZyEntry;

struct ZyDict {
    ZyEntry **buckets;
    int nbuckets;
    int count;
    ZyEntry **order;   /* 插入顺序，用于稳定输出 */
    int orderCap;
};

struct ZyVal {
    ZyType t;
    union {
        int b;
        double n;
        char *s;
        ZyList *list;
        ZyDict *dict;
        void *fn;
    } as;
};

/* ---------- 内存 ---------- */

static void zy_oom(void) {
    fputs("内存不足\n", stderr);
    exit(70);
}

static void *zy_alloc(size_t n) {
    void *p = malloc(n);
    if (!p) zy_oom();
    return p;
}

static void *zy_realloc(void *old, size_t n) {
    void *p = realloc(old, n);
    if (!p) zy_oom();
    return p;
}

static char *zy_strdup(const char *s) {
    size_t n = strlen(s) + 1;
    char *p = (char *)zy_alloc(n);
    memcpy(p, s, n);
    return p;
}

/* ---------- 构造 ---------- */

static ZyVal zy_null(void) { ZyVal v; v.t = ZY_NULL; v.as.n = 0; return v; }
static ZyVal zy_bool(int b) { ZyVal v; v.t = ZY_BOOL; v.as.b = b ? 1 : 0; return v; }
static ZyVal zy_num(double n) { ZyVal v; v.t = ZY_NUM; v.as.n = n; return v; }
static ZyVal zy_str(const char *s) { ZyVal v; v.t = ZY_STR; v.as.s = zy_strdup(s); return v; }
static ZyVal zy_str_own(char *s) { ZyVal v; v.t = ZY_STR; v.as.s = s; return v; }

static ZyList *zy_list_new(void) {
    ZyList *l = (ZyList *)zy_alloc(sizeof(ZyList));
    l->cap = 8;
    l->count = 0;
    l->items = (ZyVal *)zy_alloc(sizeof(ZyVal) * (size_t)l->cap);
    return l;
}

static void zy_list_push(ZyList *l, ZyVal v) {
    if (l->count >= l->cap) {
        l->cap *= 2;
        l->items = (ZyVal *)zy_realloc(l->items, sizeof(ZyVal) * (size_t)l->cap);
    }
    l->items[l->count++] = v;
}

static ZyVal zy_list_val(ZyList *l) { ZyVal v; v.t = ZY_LIST; v.as.list = l; return v; }

/* ---------- 字典（简单链式哈希） ---------- */

static unsigned zy_hash(const char *s) {
    unsigned h = 2166136261u;
    while (*s) { h ^= (unsigned char)*s++; h *= 16777619u; }
    return h;
}

static ZyDict *zy_dict_new(void) {
    ZyDict *d = (ZyDict *)zy_alloc(sizeof(ZyDict));
    d->nbuckets = 32;
    d->count = 0;
    d->buckets = (ZyEntry **)zy_alloc(sizeof(ZyEntry *) * (size_t)d->nbuckets);
    memset(d->buckets, 0, sizeof(ZyEntry *) * (size_t)d->nbuckets);
    d->orderCap = 8;
    d->order = (ZyEntry **)zy_alloc(sizeof(ZyEntry *) * (size_t)d->orderCap);
    return d;
}

static void zy_dict_set(ZyDict *d, const char *key, ZyVal val) {
    unsigned h = zy_hash(key) % (unsigned)d->nbuckets;
    ZyEntry *e = d->buckets[h];
    while (e) {
        if (strcmp(e->key, key) == 0) { *e->val = val; return; }
        e = e->next;
    }
    e = (ZyEntry *)zy_alloc(sizeof(ZyEntry));
    e->key = zy_strdup(key);
    e->val = (ZyVal *)zy_alloc(sizeof(ZyVal));
    *e->val = val;
    e->next = d->buckets[h];
    d->buckets[h] = e;
    if (d->count >= d->orderCap) {
        d->orderCap *= 2;
        d->order = (ZyEntry **)zy_realloc(d->order, sizeof(ZyEntry *) * (size_t)d->orderCap);
    }
    d->order[d->count] = e;
    d->count++;
}

static ZyVal *zy_dict_get(ZyDict *d, const char *key) {
    unsigned h = zy_hash(key) % (unsigned)d->nbuckets;
    ZyEntry *e = d->buckets[h];
    while (e) {
        if (strcmp(e->key, key) == 0) return e->val;
        e = e->next;
    }
    return NULL;
}

static ZyVal zy_dict_val(ZyDict *d) { ZyVal v; v.t = ZY_DICT; v.as.dict = d; return v; }

/* ---------- 类型判断 ---------- */

static int zy_is_num(ZyVal v) { return v.t == ZY_NUM || v.t == ZY_BOOL; }
static double zy_as_num(ZyVal v) { return v.t == ZY_BOOL ? (v.as.b ? 1.0 : 0.0) : v.as.n; }
static int zy_truthy(ZyVal v);

/* ---------- 转文本 ---------- */

typedef struct { char *buf; size_t len; size_t cap; } ZyBuf;

static void zy_buf_init(ZyBuf *b) { b->cap = 64; b->len = 0; b->buf = (char *)zy_alloc(b->cap); b->buf[0] = 0; }

static void zy_buf_add(ZyBuf *b, const char *s, size_t n) {
    if (b->len + n + 1 > b->cap) {
        while (b->len + n + 1 > b->cap) b->cap *= 2;
        b->buf = (char *)zy_realloc(b->buf, b->cap);
    }
    memcpy(b->buf + b->len, s, n);
    b->len += n;
    b->buf[b->len] = 0;
}

static void zy_buf_str(ZyBuf *b, const char *s) { zy_buf_add(b, s, strlen(s)); }

static void zy_fmt_num(ZyBuf *b, double n) {
    char tmp[64];
    if (n == floor(n) && fabs(n) < 1e15) {
        snprintf(tmp, sizeof(tmp), "%.0f", n);
    } else {
        snprintf(tmp, sizeof(tmp), "%.15g", n);
    }
    zy_buf_str(b, tmp);
}

static void zy_to_text_buf(ZyBuf *b, ZyVal v) {
    switch (v.t) {
    case ZY_NULL: zy_buf_str(b, "空"); break;
    case ZY_BOOL: zy_buf_str(b, v.as.b ? "真" : "假"); break;
    case ZY_NUM: zy_fmt_num(b, v.as.n); break;
    case ZY_STR: zy_buf_str(b, v.as.s); break;
    case ZY_LIST: {
        int i;
        zy_buf_str(b, "[");
        for (i = 0; i < v.as.list->count; i++) {
            if (i) zy_buf_str(b, ", ");
            zy_to_text_buf(b, v.as.list->items[i]);
        }
        zy_buf_str(b, "]");
        break;
    }
    case ZY_DICT: {
        int i;
        zy_buf_str(b, "[");
        for (i = 0; i < v.as.dict->count; i++) {
            ZyEntry *e = v.as.dict->order[i];
            if (i) zy_buf_str(b, ", ");
            zy_buf_str(b, e->key);
            zy_buf_str(b, ": ");
            zy_to_text_buf(b, *e->val);
        }
        zy_buf_str(b, "]");
        break;
    }
    case ZY_FUNC: zy_buf_str(b, "<函数>"); break;
    }
}

static char *zy_to_text(ZyVal v) {
    ZyBuf b;
    zy_buf_init(&b);
    zy_to_text_buf(&b, v);
    return b.buf;
}

/* ---------- 真值 ---------- */

static int zy_truthy(ZyVal v) {
    switch (v.t) {
    case ZY_NULL: return 0;
    case ZY_BOOL: return v.as.b != 0;
    case ZY_NUM: return v.as.n != 0.0;
    case ZY_STR: return v.as.s && v.as.s[0] != 0;
    case ZY_LIST: return v.as.list->count > 0;
    case ZY_DICT: return v.as.dict->count > 0;
    default: return 1;
    }
}

/* ---------- 运算 ---------- */

static ZyVal zy_add(ZyVal a, ZyVal b) {
    /* 文本拼接 */
    if (a.t == ZY_STR || b.t == ZY_STR) {
        ZyBuf buf;
        zy_buf_init(&buf);
        zy_to_text_buf(&buf, a);
        zy_to_text_buf(&buf, b);
        return zy_str_own(buf.buf);
    }
    /* 列表拼接 */
    if (a.t == ZY_LIST && b.t == ZY_LIST) {
        ZyList *l = zy_list_new();
        int i;
        for (i = 0; i < a.as.list->count; i++) zy_list_push(l, a.as.list->items[i]);
        for (i = 0; i < b.as.list->count; i++) zy_list_push(l, b.as.list->items[i]);
        return zy_list_val(l);
    }
    if (zy_is_num(a) && zy_is_num(b)) return zy_num(zy_as_num(a) + zy_as_num(b));
    {
        ZyBuf buf;
        zy_buf_init(&buf);
        zy_to_text_buf(&buf, a);
        zy_to_text_buf(&buf, b);
        return zy_str_own(buf.buf);
    }
}

static double zy_need_num(ZyVal v, const char *what) {
    if (!zy_is_num(v)) {
        char msg[256];
        snprintf(msg, sizeof(msg), "运行时错误：%s 需要数字", what);
        fputs(msg, stderr);
        fputc(10, stderr);
        exit(1);
    }
    return zy_as_num(v);
}

static ZyVal zy_sub(ZyVal a, ZyVal b) { return zy_num(zy_need_num(a, "减法") - zy_need_num(b, "减法")); }
static ZyVal zy_mul(ZyVal a, ZyVal b) { return zy_num(zy_need_num(a, "乘法") * zy_need_num(b, "乘法")); }
static ZyVal zy_div(ZyVal a, ZyVal b) {
    double x = zy_need_num(a, "除法"), y = zy_need_num(b, "除法");
    if (y == 0.0) { fputs("运行时错误：除数为零\n", stderr); exit(1); }
    return zy_num(x / y);
}
static ZyVal zy_mod(ZyVal a, ZyVal b) {
    double x = zy_need_num(a, "取余"), y = zy_need_num(b, "取余");
    if (y == 0.0) { fputs("运行时错误：取余的除数为零\n", stderr); exit(1); }
    return zy_num(fmod(x, y));
}
static ZyVal zy_neg(ZyVal a) { return zy_num(-zy_need_num(a, "取负")); }
static ZyVal zy_not(ZyVal a) { return zy_bool(!zy_truthy(a)); }

static int zy_eq(ZyVal a, ZyVal b) {
    if (a.t == ZY_NULL && b.t == ZY_NULL) return 1;
    if (zy_is_num(a) && zy_is_num(b)) return zy_as_num(a) == zy_as_num(b);
    if (a.t == ZY_STR && b.t == ZY_STR) return strcmp(a.as.s, b.as.s) == 0;
    if (a.t != b.t) return 0;
    if (a.t == ZY_LIST) {
        int i;
        if (a.as.list->count != b.as.list->count) return 0;
        for (i = 0; i < a.as.list->count; i++) {
            if (!zy_eq(a.as.list->items[i], b.as.list->items[i])) return 0;
        }
        return 1;
    }
    return a.as.fn == b.as.fn;
}

static int zy_cmp(ZyVal a, ZyVal b, const char *what) {
    if (zy_is_num(a) && zy_is_num(b)) {
        double x = zy_as_num(a), y = zy_as_num(b);
        return x < y ? -1 : (x > y ? 1 : 0);
    }
    if (a.t == ZY_STR && b.t == ZY_STR) return strcmp(a.as.s, b.as.s);
    {
        char msg[256];
        snprintf(msg, sizeof(msg), "运行时错误：%s 需要数字或文本", what);
        fputs(msg, stderr);
        fputc(10, stderr);
        exit(1);
    }
}

/* ---------- 异常（setjmp/longjmp 实现的简单 try/catch） ---------- */

static jmp_buf zy_try_buf;
static int zy_try_active = 0;
static ZyVal zy_thrown;

/* ---------- 便捷构造 ---------- */

static ZyVal zy_list_of(int n, ZyVal *items) {
    ZyList *l = zy_list_new();
    int i;
    for (i = 0; i < n; i++) zy_list_push(l, items[i]);
    return zy_list_val(l);
}

static ZyVal zy_dict_of(int n, ZyVal *items) {
    (void)n; (void)items;
    return zy_dict_val(zy_dict_new());
}

static void zy_throw(ZyVal v) {
    zy_thrown = v;
    if (zy_try_active) {
        zy_try_active = 0;
        longjmp(zy_try_buf, 1);
    }
    {
        char *msg = zy_to_text(v);
        fputs("运行时错误：未捕获的抛出：", stderr);
        fputs(msg, stderr);
        fputc(10, stderr);
        free(msg);
        exit(1);
    }
}

/* ---------- 内建函数 ---------- */

static ZyVal zy_print(int argc, ZyVal *argv) {
    int i;
    ZyBuf b;
    zy_buf_init(&b);
    for (i = 0; i < argc; i++) {
        if (i) zy_buf_str(&b, " ");
        zy_to_text_buf(&b, argv[i]);
    }
    fputs(b.buf, stdout);
    fputc(10, stdout);
    free(b.buf);
    return zy_null();
}

static ZyVal zy_len(int argc, ZyVal *argv) {
    ZyVal v = argc > 0 ? argv[0] : zy_null();
    if (v.t == ZY_STR) return zy_num((double)strlen(v.as.s));
    if (v.t == ZY_LIST) return zy_num((double)v.as.list->count);
    if (v.t == ZY_DICT) return zy_num((double)v.as.dict->count);
    return zy_num(0);
}

static ZyVal zy_range(int argc, ZyVal *argv) {
    double a = 0, b = 0, step = 1;
    ZyList *l = zy_list_new();
    if (argc == 1) { b = zy_need_num(argv[0], "范围"); }
    else {
        a = zy_need_num(argv[0], "范围");
        b = zy_need_num(argv[1], "范围");
        if (argc > 2) step = zy_need_num(argv[2], "范围");
    }
    if (step == 0) step = 1;
    if (step > 0) { double i; for (i = a; i < b; i += step) zy_list_push(l, zy_num(i)); }
    else { double i; for (i = a; i > b; i += step) zy_list_push(l, zy_num(i)); }
    return zy_list_val(l);
}

static ZyVal zy_text(int argc, ZyVal *argv) {
    if (argc == 0) return zy_str("");
    return zy_str_own(zy_to_text(argv[0]));
}

static ZyVal zy_typeof(int argc, ZyVal *argv) {
    ZyVal v = argc > 0 ? argv[0] : zy_null();
    switch (v.t) {
    case ZY_NULL: return zy_str("空");
    case ZY_BOOL: return zy_str("布尔");
    case ZY_NUM: return zy_str(v.as.n == floor(v.as.n) ? "整数" : "小数");
    case ZY_STR: return zy_str("文本");
    case ZY_LIST: return zy_str("列表");
    case ZY_DICT: return zy_str("字典");
    case ZY_FUNC: return zy_str("函数");
    }
    return zy_str("未知");
}

static ZyVal zy_minmax(int argc, ZyVal *argv, int wantMax) {
    double best;
    int i, start = 0;
    if (argc == 1 && argv[0].t == ZY_LIST) {
        if (argv[0].as.list->count == 0) return zy_null();
        best = zy_need_num(argv[0].as.list->items[0], "最大值/最小值");
        for (i = 1; i < argv[0].as.list->count; i++) {
            double x = zy_need_num(argv[0].as.list->items[i], "最大值/最小值");
            if (wantMax ? (x > best) : (x < best)) best = x;
        }
        return zy_num(best);
    }
    if (argc == 0) return zy_null();
    best = zy_need_num(argv[0], "最大值/最小值");
    start = 1;
    for (i = start; i < argc; i++) {
        double x = zy_need_num(argv[i], "最大值/最小值");
        if (wantMax ? (x > best) : (x < best)) best = x;
    }
    return zy_num(best);
}

static ZyVal zy_max(int argc, ZyVal *argv) { return zy_minmax(argc, argv, 1); }
static ZyVal zy_min(int argc, ZyVal *argv) { return zy_minmax(argc, argv, 0); }
static ZyVal zy_abs(int argc, ZyVal *argv) { return zy_num(fabs(zy_need_num(argv[0], "绝对值"))); }
static ZyVal zy_numof(int argc, ZyVal *argv) {
    ZyVal v = argc > 0 ? argv[0] : zy_null();
    if (zy_is_num(v)) return zy_num(zy_as_num(v));
    if (v.t == ZY_STR) return zy_num(atof(v.as.s));
    if (v.t == ZY_BOOL) return zy_num(v.as.b ? 1 : 0);
    return zy_num(0);
}

/* 文件 IO */
static ZyVal zy_read_text(int argc, ZyVal *argv) {
    const char *path;
    FILE *f;
    long sz;
    char *buf;
    if (argc < 1 || argv[0].t != ZY_STR) { fputs("运行时错误：读取文本 需要路径\n", stderr); exit(1); }
    path = argv[0].as.s;
    f = fopen(path, "rb");
    if (!f) { fputs("运行时错误：无法读取文件\n", stderr); exit(1); }
    fseek(f, 0, SEEK_END);
    sz = ftell(f);
    fseek(f, 0, SEEK_SET);
    if (sz < 0) sz = 0;
    buf = (char *)zy_alloc((size_t)sz + 1);
    if (sz > 0) fread(buf, 1, (size_t)sz, f);
    buf[sz] = 0;
    fclose(f);
    { ZyVal v; v.t = ZY_STR; v.as.s = buf; return v; }
}

static ZyVal zy_write_text(int argc, ZyVal *argv) {
    const char *path;
    char *content;
    size_t n;
    FILE *f;
    if (argc < 1 || argv[0].t != ZY_STR) { fputs("运行时错误：写入文本 需要路径\n", stderr); exit(1); }
    path = argv[0].as.s;
    content = (argc > 1) ? zy_to_text(argv[1]) : zy_strdup("");
    n = strlen(content);
    f = fopen(path, "wb");
    if (!f) { fputs("运行时错误：无法写入文件\n", stderr); exit(1); }
    fwrite(content, 1, n, f);
    fclose(f);
    free(content);
    return zy_num((double)n);
}

/* 索引访问 */
static ZyVal zy_index(ZyVal obj, ZyVal idx, int line) {
    if (obj.t == ZY_LIST) {
        int i = (int)zy_need_num(idx, "列表下标");
        int n = obj.as.list->count;
        if (i < 0) i += n;
        if (i < 0 || i >= n) {
            char msg[128];
            snprintf(msg, sizeof(msg), "运行时错误：列表下标 %d 越界（长度 %d）", i, n);
            fputs(msg, stderr);
            fputc(10, stderr);
            exit(1);
        }
        return obj.as.list->items[i];
    }
    if (obj.t == ZY_STR) {
        int i = (int)zy_need_num(idx, "文本下标");
        int n = (int)strlen(obj.as.s);
        if (i < 0) i += n;
        if (i < 0 || i >= n) {
            fputs("运行时错误：文本下标越界\n", stderr);
            exit(1);
        }
        {
            char tmp[2];
            tmp[0] = obj.as.s[i];
            tmp[1] = 0;
            return zy_str(tmp);
        }
    }
    if (obj.t == ZY_DICT) {
        char *key = zy_to_text(idx);
        ZyVal *p = zy_dict_get(obj.as.dict, key);
        free(key);
        return p ? *p : zy_null();
    }
    (void)line;
    fputs("运行时错误：该值不支持下标访问\n", stderr);
    exit(1);
}

static void zy_index_set(ZyVal obj, ZyVal idx, ZyVal val) {
    if (obj.t == ZY_LIST) {
        int i = (int)zy_need_num(idx, "列表下标");
        int n = obj.as.list->count;
        if (i < 0) i += n;
        if (i < 0 || i >= n) {
            fputs("运行时错误：列表下标越界\n", stderr);
            exit(1);
        }
        obj.as.list->items[i] = val;
        return;
    }
    if (obj.t == ZY_DICT) {
        char *key = zy_to_text(idx);
        zy_dict_set(obj.as.dict, key, val);
        free(key);
        return;
    }
    fputs("运行时错误：该值不支持下标赋值\n", stderr);
    exit(1);
}

static void zy_list_append(ZyVal list, ZyVal v) {
    if (list.t != ZY_LIST) { fputs("运行时错误：追加需要列表\n", stderr); exit(1); }
    zy_list_push(list.as.list, v);
}

/* ---------- 入口辅助 ---------- */

static void zy_init(void) {
    SetConsoleOutputCP(65001);
    /* 文本模式下 stdout 会把 \n 转成 \r\n，与解释器输出不一致；设为二进制 */
    _setmode(_fileno(stdout), _O_BINARY);
}

#endif /* ZY_RT_H */
