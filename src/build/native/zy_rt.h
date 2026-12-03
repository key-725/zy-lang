/* 中语原生运行时（单头文件，编译进产物，无外部依赖）
 *
 * 值模型：动态类型 + 引用计数省略（小程序用 arena 分配，进程结束统一释放）。
 * 用途：中语 --native 编译产物的运行时库。 */
#ifndef ZY_RT_H
#define ZY_RT_H

#define _CRT_SECURE_NO_WARNINGS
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
    ZY_FUNC,
    ZY_OBJ          /* 类实例：字段表 + 类标识 */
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

/* 类实例字段（保持插入顺序，便于输出稳定） */
typedef struct ZyField {
    char *name;
    ZyVal *val;
    struct ZyField *next;
} ZyField;

typedef struct ZyObj {
    int cls;         /* 类编号：生成代码里每个类一个唯一编号 */
    ZyField *fields; /* 字段单链表 */
    int count;
} ZyObj;

struct ZyVal {
    ZyType t;
    union {
        int b;
        double n;
        char *s;
        ZyList *list;
        ZyDict *dict;
        ZyObj *obj;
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
static int zy_eq(ZyVal a, ZyVal b);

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
    if (isnan(n)) { zy_buf_str(b, "NaN"); return; }
    if (isinf(n)) { zy_buf_str(b, n < 0 ? "-Infinity" : "Infinity"); return; }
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
    case ZY_OBJ: {
        ZyField *f = v.as.obj->fields;
        zy_buf_str(b, "<实例 ");
        {
            char tmp[32];
            snprintf(tmp, sizeof(tmp), "%d", v.as.obj->cls);
            zy_buf_str(b, tmp);
        }
        zy_buf_str(b, ">");
        (void)f;
        break;
    }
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
static int zy_i32(ZyVal a) { return (int)zy_need_num(a, "位运算"); }
static ZyVal zy_bitnot(ZyVal a) { return zy_num((double)(~zy_i32(a))); }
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

/* 字典字面量：pairs 为 [k1,v1,k2,v2,...] 共 2n 项 */
static ZyVal zy_dict_of_pairs(int n, ZyVal *pairs) {
    ZyDict *d = zy_dict_new();
    int i;
    for (i = 0; i + 1 < n * 2; i += 2) {
        char *key = zy_to_text(pairs[i]);
        zy_dict_set(d, key, pairs[i + 1]);
        free(key);
    }
    return zy_dict_val(d);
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

static int zy_utf8_count(const char *s) {
    int n = 0;
    while (s && *s) {
        if ((((unsigned char)*s) & 0xC0) != 0x80) n++;
        s++;
    }
    return n;
}

static size_t zy_utf8_offset(const char *s, int idx) {
    size_t i = 0;
    int n = 0;
    if (idx <= 0) return 0;
    while (s[i] && n < idx) {
        i++;
        while (s[i] && (((unsigned char)s[i]) & 0xC0) == 0x80) i++;
        n++;
    }
    return i;
}

static int zy_utf8_index_at(const char *s, size_t off) {
    int n = 0;
    size_t i;
    for (i = 0; i < off && s[i]; i++) {
        if ((((unsigned char)s[i]) & 0xC0) != 0x80) n++;
    }
    return n;
}

static const char *zy_utf8_find(const char *s, const char *sub, int start, int *outIndex) {
    int len = zy_utf8_count(s);
    size_t off;
    const char *hit;
    if (start < 0) start = 0;
    if (start > len) return NULL;
    off = zy_utf8_offset(s, start);
    hit = strstr(s + off, sub);
    if (!hit) return NULL;
    if (outIndex) *outIndex = zy_utf8_index_at(s, (size_t)(hit - s));
    return hit;
}

static ZyVal zy_len(int argc, ZyVal *argv) {
    ZyVal v = argc > 0 ? argv[0] : zy_null();
    if (v.t == ZY_STR) return zy_num((double)zy_utf8_count(v.as.s));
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
    case ZY_OBJ: return zy_str("对象");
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


/* ================= 0.2 新增：文本内建 ================= */

static ZyVal zy_split(int argc, ZyVal *argv) {
    ZyList *l = zy_list_new();
    const char *s = (argc > 0 && argv[0].t == ZY_STR) ? argv[0].as.s : "";
    const char *sep = (argc > 1 && argv[1].t == ZY_STR) ? argv[1].as.s : "";
    if (!sep || !*sep) {
        const char *q;
        for (q = s; *q; ) {
            char tmp[2];
            tmp[0] = *q; tmp[1] = 0;
            zy_list_push(l, zy_str(tmp));
            q++;
        }
        return zy_list_val(l);
    }
    {
        const char *start = s;
        const char *hit;
        size_t seplen = strlen(sep);
        while ((hit = strstr(start, sep)) != NULL) {
            size_t n = (size_t)(hit - start);
            char *part = (char *)zy_alloc(n + 1);
            memcpy(part, start, n);
            part[n] = 0;
            zy_list_push(l, zy_str_own(part));
            start = hit + seplen;
        }
        zy_list_push(l, zy_str(start));
    }
    return zy_list_val(l);
}

static ZyVal zy_join(int argc, ZyVal *argv) {
    ZyBuf b;
    int i;
    const char *sep = (argc > 1 && argv[1].t == ZY_STR) ? argv[1].as.s : "";
    zy_buf_init(&b);
    if (argc > 0 && argv[0].t == ZY_LIST) {
        ZyList *l = argv[0].as.list;
        for (i = 0; i < l->count; i++) {
            if (i) zy_buf_str(&b, sep);
            zy_to_text_buf(&b, l->items[i]);
        }
    }
    return zy_str_own(b.buf);
}

static ZyVal zy_replace(int argc, ZyVal *argv) {
    const char *s = (argc > 0 && argv[0].t == ZY_STR) ? argv[0].as.s : "";
    const char *old = (argc > 1 && argv[1].t == ZY_STR) ? argv[1].as.s : "";
    const char *neu = (argc > 2 && argv[2].t == ZY_STR) ? argv[2].as.s : "";
    ZyBuf b;
    size_t oldlen;
    zy_buf_init(&b);
    if (!old || !*old) { zy_buf_str(&b, s); return zy_str_own(b.buf); }
    oldlen = strlen(old);
    {
        const char *start = s;
        const char *hit;
        while ((hit = strstr(start, old)) != NULL) {
            zy_buf_add(&b, start, (size_t)(hit - start));
            zy_buf_str(&b, neu);
            start = hit + oldlen;
        }
        zy_buf_str(&b, start);
    }
    return zy_str_own(b.buf);
}

static ZyVal zy_str_contains(int argc, ZyVal *argv) {
    const char *s = (argc > 0 && argv[0].t == ZY_STR) ? argv[0].as.s : "";
    const char *sub = (argc > 1 && argv[1].t == ZY_STR) ? argv[1].as.s : "";
    return zy_bool(strstr(s, sub) != NULL);
}

static ZyVal zy_starts_with(int argc, ZyVal *argv) {
    const char *s = (argc > 0 && argv[0].t == ZY_STR) ? argv[0].as.s : "";
    const char *pre = (argc > 1 && argv[1].t == ZY_STR) ? argv[1].as.s : "";
    return zy_bool(strncmp(s, pre, strlen(pre)) == 0);
}

static ZyVal zy_ends_with(int argc, ZyVal *argv) {
    const char *s = (argc > 0 && argv[0].t == ZY_STR) ? argv[0].as.s : "";
    const char *suf = (argc > 1 && argv[1].t == ZY_STR) ? argv[1].as.s : "";
    size_t sl = strlen(s), fl = strlen(suf);
    if (fl > sl) return zy_bool(0);
    return zy_bool(strcmp(s + sl - fl, suf) == 0);
}

static ZyVal zy_upper(int argc, ZyVal *argv) {
    const char *s = (argc > 0 && argv[0].t == ZY_STR) ? argv[0].as.s : "";
    char *out = zy_strdup(s);
    char *q;
    for (q = out; *q; q++) { if (*q >= 'a' && *q <= 'z') *q = (char)(*q - 32); }
    { ZyVal v; v.t = ZY_STR; v.as.s = out; return v; }
}

static ZyVal zy_lower(int argc, ZyVal *argv) {
    const char *s = (argc > 0 && argv[0].t == ZY_STR) ? argv[0].as.s : "";
    char *out = zy_strdup(s);
    char *q;
    for (q = out; *q; q++) { if (*q >= 'A' && *q <= 'Z') *q = (char)(*q + 32); }
    { ZyVal v; v.t = ZY_STR; v.as.s = out; return v; }
}

static ZyVal zy_trim(int argc, ZyVal *argv) {
    const char *s = (argc > 0 && argv[0].t == ZY_STR) ? argv[0].as.s : "";
    const char *a = s;
    const char *b = s + strlen(s);
    while (a < b && (*a == ' ' || *a == '\t' || *a == '\r' || *a == '\n')) a++;
    while (b > a && (b[-1] == ' ' || b[-1] == '\t' || b[-1] == '\r' || b[-1] == '\n')) b--;
    {
        size_t n = (size_t)(b - a);
        char *out = (char *)zy_alloc(n + 1);
        memcpy(out, a, n);
        out[n] = 0;
        { ZyVal v; v.t = ZY_STR; v.as.s = out; return v; }
    }
}

static ZyVal zy_substr(int argc, ZyVal *argv) {
    const char *s = (argc > 0 && argv[0].t == ZY_STR) ? argv[0].as.s : "";
    int len = zy_utf8_count(s);
    long a = (argc > 1) ? (long)zy_need_num(argv[1], "子文本") : 0;
    long b = (argc > 2) ? (long)zy_need_num(argv[2], "子文本") : len;
    size_t start, end;
    char *out;
    if (a < 0) a += len;
    if (b < 0) b += len;
    if (a < 0) a = 0;
    if (b > len) b = len;
    if (b < a) b = a;
    start = zy_utf8_offset(s, (int)a);
    end = zy_utf8_offset(s, (int)b);
    out = (char *)zy_alloc(end - start + 1);
    memcpy(out, s + start, end - start);
    out[end - start] = 0;
    { ZyVal v; v.t = ZY_STR; v.as.s = out; return v; }
}

static ZyVal zy_find(int argc, ZyVal *argv) {
    const char *s = (argc > 0 && argv[0].t == ZY_STR) ? argv[0].as.s : "";
    const char *sub = (argc > 1 && argv[1].t == ZY_STR) ? argv[1].as.s : "";
    int start = (argc > 2) ? (int)zy_need_num(argv[2], "查找") : 0;
    int idx = -1;
    if (!zy_utf8_find(s, sub, start, &idx)) return zy_num(-1);
    return zy_num((double)idx);
}

static ZyVal zy_repeat(int argc, ZyVal *argv) {
    const char *s = (argc > 0 && argv[0].t == ZY_STR) ? argv[0].as.s : "";
    long n = (argc > 1) ? (long)zy_need_num(argv[1], "重复文本") : 0;
    ZyBuf b;
    long i;
    zy_buf_init(&b);
    if (n < 0) n = 0;
    for (i = 0; i < n; i++) zy_buf_str(&b, s);
    return zy_str_own(b.buf);
}

static ZyVal zy_pad(int argc, ZyVal *argv) {
    const char *s = (argc > 0 && argv[0].t == ZY_STR) ? argv[0].as.s : "";
    long n = (argc > 1) ? (long)zy_need_num(argv[1], "填充") : 0;
    const char *fill = (argc > 2 && argv[2].t == ZY_STR) ? argv[2].as.s : " ";
    long slen = (long)strlen(s);
    ZyBuf b;
    long i;
    zy_buf_init(&b);
    if (n <= slen) { zy_buf_str(&b, s); return zy_str_own(b.buf); }
    if (!fill || !*fill) fill = " ";
    for (i = 0; i < n - slen; i++) zy_buf_str(&b, fill);
    zy_buf_str(&b, s);
    return zy_str_own(b.buf);
}

static ZyVal zy_chr(int argc, ZyVal *argv) {
    unsigned cp = (argc > 0) ? (unsigned)zy_need_num(argv[0], "字符") : 0;
    char *out;
    int n = 0;
    if (cp < 0x80) { out = (char *)zy_alloc(2); out[n++] = (char)cp; }
    else if (cp < 0x800) {
        out = (char *)zy_alloc(3);
        out[n++] = (char)(0xC0 | (cp >> 6));
        out[n++] = (char)(0x80 | (cp & 0x3F));
    } else if (cp < 0x10000) {
        out = (char *)zy_alloc(4);
        out[n++] = (char)(0xE0 | (cp >> 12));
        out[n++] = (char)(0x80 | ((cp >> 6) & 0x3F));
        out[n++] = (char)(0x80 | (cp & 0x3F));
    } else {
        out = (char *)zy_alloc(5);
        out[n++] = (char)(0xF0 | (cp >> 18));
        out[n++] = (char)(0x80 | ((cp >> 12) & 0x3F));
        out[n++] = (char)(0x80 | ((cp >> 6) & 0x3F));
        out[n++] = (char)(0x80 | (cp & 0x3F));
    }
    out[n] = 0;
    { ZyVal v; v.t = ZY_STR; v.as.s = out; return v; }
}

static ZyVal zy_ord(int argc, ZyVal *argv) {
    const unsigned char *s = (const unsigned char *)((argc > 0 && argv[0].t == ZY_STR) ? argv[0].as.s : "");
    unsigned cp = 0;
    if (!s || !*s) return zy_num(-1);
    if (s[0] < 0x80) cp = s[0];
    else if ((s[0] & 0xE0) == 0xC0) cp = ((unsigned)(s[0] & 0x1F) << 6) | (s[1] & 0x3F);
    else if ((s[0] & 0xF0) == 0xE0) cp = ((unsigned)(s[0] & 0x0F) << 12) | ((unsigned)(s[1] & 0x3F) << 6) | (s[2] & 0x3F);
    else cp = ((unsigned)(s[0] & 0x07) << 18) | ((unsigned)(s[1] & 0x3F) << 12) | ((unsigned)(s[2] & 0x3F) << 6) | (s[3] & 0x3F);
    return zy_num((double)cp);
}


/* ================= 0.2 新增：列表 / 字典 / 数学 ================= */

static ZyList *zy_need_list(ZyVal v, const char *what) {
    if (v.t != ZY_LIST) {
        char msg[160];
        snprintf(msg, sizeof(msg), "运行时错误：%s 需要列表", what);
        fputs(msg, stderr); fputc(10, stderr); exit(1);
    }
    return v.as.list;
}

static ZyVal zy_list_append_multi(int argc, ZyVal *argv) {
    ZyList *l = zy_need_list((argc > 0) ? argv[0] : zy_null(), "追加");
    int i;
    for (i = 1; i < argc; i++) zy_list_push(l, argv[i]);
    return zy_list_val(l);
}

static ZyVal zy_list_insert(int argc, ZyVal *argv) {
    ZyList *l = zy_need_list((argc > 0) ? argv[0] : zy_null(), "插入");
    long pos = (argc > 1) ? (long)zy_need_num(argv[1], "插入") : 0;
    ZyVal v = (argc > 2) ? argv[2] : zy_null();
    int i;
    if (pos < 0) pos = 0;
    if (pos > l->count) pos = l->count;
    zy_list_push(l, zy_null());           /* 先扩容 */
    for (i = l->count - 1; i > pos; i--) l->items[i] = l->items[i - 1];
    l->items[pos] = v;
    return zy_list_val(l);
}

static ZyVal zy_list_remove(int argc, ZyVal *argv) {
    ZyList *l = zy_need_list((argc > 0) ? argv[0] : zy_null(), "移除");
    long pos = (argc > 1) ? (long)zy_need_num(argv[1], "移除") : 0;
    ZyVal out;
    int i;
    if (pos < 0 || pos >= l->count) return zy_null();
    out = l->items[pos];
    for (i = (int)pos; i < l->count - 1; i++) l->items[i] = l->items[i + 1];
    l->count--;
    return out;
}

static int zy_cmp_val(ZyVal a, ZyVal b) {
    if (a.t == ZY_NUM && b.t == ZY_NUM) {
        return (a.as.n < b.as.n) ? -1 : (a.as.n > b.as.n ? 1 : 0);
    }
    if (a.t == ZY_STR && b.t == ZY_STR) return strcmp(a.as.s, b.as.s);
    if (a.t == ZY_NUM && b.t == ZY_STR) return -1;
    if (a.t == ZY_STR && b.t == ZY_NUM) return 1;
    return 0;
}

static int zy_sort_dir = 1;
static int zy_sort_cmp(const void *pa, const void *pb) {
    const ZyVal *a = (const ZyVal *)pa;
    const ZyVal *b = (const ZyVal *)pb;
    return zy_sort_dir * zy_cmp_val(*a, *b);
}

static ZyVal zy_list_sort(int argc, ZyVal *argv) {
    ZyList *l = zy_need_list((argc > 0) ? argv[0] : zy_null(), "排序");
    zy_sort_dir = (argc > 1 && zy_truthy(argv[1])) ? -1 : 1;
    qsort(l->items, (size_t)l->count, sizeof(ZyVal), zy_sort_cmp);
    return zy_list_val(l);
}

static ZyVal zy_list_reverse(int argc, ZyVal *argv) {
    ZyList *l = zy_need_list((argc > 0) ? argv[0] : zy_null(), "反转");
    int i, j;
    for (i = 0, j = l->count - 1; i < j; i++, j--) {
        ZyVal t = l->items[i];
        l->items[i] = l->items[j];
        l->items[j] = t;
    }
    return zy_list_val(l);
}

static ZyVal zy_list_slice(int argc, ZyVal *argv) {
    ZyList *l = zy_need_list((argc > 0) ? argv[0] : zy_null(), "切片");
    long a = (argc > 1 && argv[1].t != ZY_NULL) ? (long)zy_need_num(argv[1], "切片") : 0;
    long b = (argc > 2 && argv[2].t != ZY_NULL) ? (long)zy_need_num(argv[2], "切片") : l->count;
    ZyList *out = zy_list_new();
    long i;
    if (a < 0) a = 0;
    if (b > l->count) b = l->count;
    for (i = a; i < b; i++) zy_list_push(out, l->items[i]);
    return zy_list_val(out);
}

static ZyVal zy_list_index(int argc, ZyVal *argv) {
    ZyList *l = zy_need_list((argc > 0) ? argv[0] : zy_null(), "索引");
    ZyVal target = (argc > 1) ? argv[1] : zy_null();
    int i;
    for (i = 0; i < l->count; i++) {
        if (zy_eq(l->items[i], target)) return zy_num((double)i);
    }
    return zy_num(-1);
}

static ZyVal zy_list_contains(int argc, ZyVal *argv) {
    ZyList *l = zy_need_list((argc > 0) ? argv[0] : zy_null(), "含有");
    ZyVal target = (argc > 1) ? argv[1] : zy_null();
    int i;
    for (i = 0; i < l->count; i++) if (zy_eq(l->items[i], target)) return zy_bool(1);
    return zy_bool(0);
}

static ZyDict *zy_need_dict(ZyVal v, const char *what) {
    if (v.t != ZY_DICT) {
        char msg[160];
        snprintf(msg, sizeof(msg), "运行时错误：%s 需要字典", what);
        fputs(msg, stderr); fputc(10, stderr); exit(1);
    }
    return v.as.dict;
}

static ZyVal zy_dict_keys(int argc, ZyVal *argv) {
    ZyDict *d = zy_need_dict((argc > 0) ? argv[0] : zy_null(), "键");
    ZyList *l = zy_list_new();
    int i;
    for (i = 0; i < d->count; i++) zy_list_push(l, zy_str(d->order[i]->key));
    return zy_list_val(l);
}

static ZyVal zy_dict_values(int argc, ZyVal *argv) {
    ZyDict *d = zy_need_dict((argc > 0) ? argv[0] : zy_null(), "值");
    ZyList *l = zy_list_new();
    int i;
    for (i = 0; i < d->count; i++) zy_list_push(l, *d->order[i]->val);
    return zy_list_val(l);
}

static ZyVal zy_dict_has(int argc, ZyVal *argv) {
    ZyDict *d = zy_need_dict((argc > 0) ? argv[0] : zy_null(), "有键");
    char *key = (argc > 1) ? zy_to_text(argv[1]) : zy_strdup("");
    ZyVal *hit = zy_dict_get(d, key);
    free(key);
    return zy_bool(hit != NULL);
}

static ZyVal zy_dict_del(int argc, ZyVal *argv) {
    ZyDict *d = zy_need_dict((argc > 0) ? argv[0] : zy_null(), "删除键");
    char *key = (argc > 1) ? zy_to_text(argv[1]) : zy_strdup("");
    ZyEntry *e;
    unsigned h = zy_hash(key) % (unsigned)d->nbuckets;
    ZyEntry *prev = NULL;
    int 删了 = 0;
    e = d->buckets[h];
    while (e) {
        if (strcmp(e->key, key) == 0) {
            int i;
            if (prev) prev->next = e->next; else d->buckets[h] = e->next;
            for (i = 0; i < d->count; i++) {
                if (d->order[i] == e) {
                    int j;
                    for (j = i; j < d->count - 1; j++) d->order[j] = d->order[j + 1];
                    break;
                }
            }
            d->count--;
            删了 = 1;
            break;
        }
        prev = e;
        e = e->next;
    }
    free(key);
    return zy_bool(删了);
}

static ZyVal zy_sqrt(int argc, ZyVal *argv) {
    double n = (argc > 0) ? zy_need_num(argv[0], "平方根") : 0;
    if (n < 0) { fputs("运行时错误：平方根 参数不能为负数\n", stderr); exit(1); }
    return zy_num(sqrt(n));
}
static ZyVal zy_pow(int argc, ZyVal *argv) {
    double a = (argc > 0) ? zy_need_num(argv[0], "次方") : 0;
    double b = (argc > 1) ? zy_need_num(argv[1], "次方") : 0;
    return zy_num(pow(a, b));
}
static ZyVal zy_round(int argc, ZyVal *argv) { return zy_num(floor((argc > 0 ? zy_need_num(argv[0], "取整") : 0) + 0.5)); }
static ZyVal zy_floor(int argc, ZyVal *argv) { return zy_num(floor((argc > 0) ? zy_need_num(argv[0], "向下取整") : 0)); }
static ZyVal zy_ceil(int argc, ZyVal *argv) { return zy_num(ceil((argc > 0) ? zy_need_num(argv[0], "向上取整") : 0)); }
static ZyVal zy_random(int argc, ZyVal *argv) {
    (void)argc; (void)argv;
    return zy_num((double)rand() / (double)RAND_MAX);
}
static ZyVal zy_randint(int argc, ZyVal *argv) {
    long a = (argc > 0) ? (long)zy_need_num(argv[0], "随机整数") : 0;
    long b = (argc > 1) ? (long)zy_need_num(argv[1], "随机整数") : 0;
    if (b < a) { long t = a; a = b; b = t; }
    return zy_num((double)(a + rand() % (b - a + 1)));
}
static ZyVal zy_pi(int argc, ZyVal *argv) { (void)argc; (void)argv; return zy_num(3.141592653589793); }
static ZyVal zy_log(int argc, ZyVal *argv) {
    double n = (argc > 0) ? zy_need_num(argv[0], "对数") : 1;
    double base = (argc > 1 && argv[1].t != ZY_NULL) ? zy_need_num(argv[1], "对数") : 2.718281828459045;
    return zy_num(log(n) / log(base));
}
static ZyVal zy_assert(int argc, ZyVal *argv) {
    if (!(argc > 0) || !zy_truthy(argv[0])) {
        if (argc > 1) zy_throw(argv[1]);
        zy_throw(zy_str("断言失败"));
    }
    return zy_null();
}

static ZyVal zy_clone(int argc, ZyVal *argv);
static ZyVal zy_clone_impl(ZyVal v) {
    if (v.t == ZY_LIST) {
        ZyList *src = v.as.list;
        ZyList *out = zy_list_new();
        int i;
        for (i = 0; i < src->count; i++) zy_list_push(out, zy_clone_impl(src->items[i]));
        return zy_list_val(out);
    }
    if (v.t == ZY_DICT) {
        ZyDict *src = v.as.dict;
        ZyDict *out = zy_dict_new();
        int i;
        for (i = 0; i < src->count; i++) zy_dict_set(out, src->order[i]->key, zy_clone_impl(*src->order[i]->val));
        return zy_dict_val(out);
    }
    return v;
}
static ZyVal zy_clone(int argc, ZyVal *argv) {
    return zy_clone_impl((argc > 0) ? argv[0] : zy_null());
}

static ZyVal zy_modpos(int argc, ZyVal *argv) {
    double a = (argc > 0) ? zy_need_num(argv[0], "取模") : 0;
    double b = (argc > 1) ? zy_need_num(argv[1], "取模") : 1;
    double r;
    if (b == 0) { fputs("运行时错误：取模 的模不能为零\n", stderr); exit(1); }
    r = fmod(a, b);
    if (r < 0) r += fabs(b);
    return zy_num(r);
}

static int zy_in(ZyVal v, ZyVal coll) {
    if (coll.t == ZY_LIST) {
        ZyList *l = coll.as.list;
        int i;
        for (i = 0; i < l->count; i++) if (zy_eq(l->items[i], v)) return 1;
        return 0;
    }
    if (coll.t == ZY_DICT) {
        char *key = zy_to_text(v);
        int hit = zy_dict_get(coll.as.dict, key) != NULL;
        free(key);
        return hit;
    }
    if (coll.t == ZY_STR && v.t == ZY_STR) return strstr(coll.as.s, v.as.s) != NULL;
    { fputs("运行时错误：「属于」的右侧必须是列表、字典或文本\n", stderr); exit(1); }
    return 0;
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
            size_t off = zy_utf8_offset(obj.as.s, i);
            size_t nxt = off + 1;
            char *tmp;
            while (obj.as.s[nxt] && (((unsigned char)obj.as.s[nxt]) & 0xC0) == 0x80) nxt++;
            tmp = (char *)zy_alloc(nxt - off + 1);
            memcpy(tmp, obj.as.s + off, nxt - off);
            tmp[nxt - off] = 0;
            return zy_str_own(tmp);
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

/* ================= 类与实例（面向对象） =================
 *
 * 生成代码为每个类分配唯一编号（cls id），并在主程序开头注册
 * 方法表。实例是 ZY_OBJ：字段单链表 + 类编号。
 * 方法本身仍是普通的 C 函数，额外接收 自我 作为第一个参数，
 * 由 zy_obj_call 按「类编号 + 方法名」查表后调用。
 */

/* 方法实现签名：返回 ZyVal，接收 自我 与参数数组 */
typedef ZyVal (*ZyMethodFn)(ZyVal self, ZyVal *argv, int argc);

typedef struct ZyMethod {
    char *name;
    ZyMethodFn fn;
} ZyMethod;

typedef struct ZyClassDef {
    int id;
    int parent;              /* 父类编号；-1 表示无父类 */
    ZyMethod *methods;
    int count;
    int cap;
} ZyClassDef;

#define ZY_MAX_CLASSES 256
static ZyClassDef zy_classes[ZY_MAX_CLASSES];
static int zy_class_count = 0;

static ZyClassDef *zy_class_by_id(int id) {
    int i;
    for (i = 0; i < zy_class_count; i++) {
        if (zy_classes[i].id == id) return &zy_classes[i];
    }
    return NULL;
}

static int zy_class_add(int id, int parent) {
    ZyClassDef *c = &zy_classes[zy_class_count++];
    c->id = id;
    c->parent = parent;
    c->count = 0;
    c->cap = 8;
    c->methods = (ZyMethod *)zy_alloc(sizeof(ZyMethod) * (size_t)c->cap);
    return id;
}

static void zy_class_method(int id, const char *name, ZyMethodFn fn) {
    ZyClassDef *c = zy_class_by_id(id);
    if (!c) { fputs("运行时错误：类未注册\n", stderr); exit(1); }
    if (c->count >= c->cap) {
        c->cap *= 2;
        c->methods = (ZyMethod *)zy_realloc(c->methods, sizeof(ZyMethod) * (size_t)c->cap);
    }
    c->methods[c->count].name = zy_strdup(name);
    c->methods[c->count].fn = fn;
    c->count++;
}

static ZyMethodFn zy_class_find(int id, const char *name) {
    int cur = id;
    while (cur >= 0) {
        ZyClassDef *c = zy_class_by_id(cur);
        int i;
        if (!c) break;
        for (i = 0; i < c->count; i++) {
            if (strcmp(c->methods[i].name, name) == 0) return c->methods[i].fn;
        }
        cur = c->parent;
    }
    return NULL;
}

static ZyVal zy_obj_new(int cls) {
    ZyObj *o = (ZyObj *)zy_alloc(sizeof(ZyObj));
    o->cls = cls;
    o->fields = NULL;
    o->count = 0;
    { ZyVal v; v.t = ZY_OBJ; v.as.obj = o; return v; }
}

static ZyVal *zy_obj_find(ZyObj *o, const char *name) {
    ZyField *f = o->fields;
    while (f) {
        if (strcmp(f->name, name) == 0) return f->val;
        f = f->next;
    }
    return NULL;
}

static void zy_obj_set(ZyVal obj, const char *name, ZyVal val) {
    ZyObj *o;
    ZyVal *slot;
    if (obj.t != ZY_OBJ) {
        fputs("运行时错误：属性赋值目标必须是实例\n", stderr);
        exit(1);
    }
    o = obj.as.obj;
    slot = zy_obj_find(o, name);
    if (slot) { *slot = val; return; }
    {
        ZyField *f = (ZyField *)zy_alloc(sizeof(ZyField));
        f->name = zy_strdup(name);
        f->val = (ZyVal *)zy_alloc(sizeof(ZyVal));
        *f->val = val;
        f->next = o->fields;
        o->fields = f;
        o->count++;
    }
}

static ZyVal zy_obj_get(ZyVal obj, const char *name) {
    ZyVal *slot;
    if (obj.t != ZY_OBJ) { fputs("运行时错误：该值不是实例\n", stderr); exit(1); }
    slot = zy_obj_find(obj.as.obj, name);
    if (slot) return *slot;
    {
        char msg[256];
        snprintf(msg, sizeof(msg), "运行时错误：实例没有字段「%s」\n", name);
        fputs(msg, stderr);
        exit(1);
    }
    return zy_null();
}

/* 方法调用：按类链查方法；找不到就明确报错（不静默返回空）。 */
static ZyVal zy_obj_call(ZyVal obj, const char *name, int argc, ZyVal *argv) {
    ZyMethodFn fn;
    if (obj.t != ZY_OBJ) {
        char msg[256];
        snprintf(msg, sizeof(msg), "运行时错误：不能对非实例调用方法「%s」\n", name);
        fputs(msg, stderr);
        exit(1);
    }
    fn = zy_class_find(obj.as.obj->cls, name);
    if (!fn) {
        char msg[256];
        snprintf(msg, sizeof(msg), "运行时错误：实例没有方法「%s」\n", name);
        fputs(msg, stderr);
        exit(1);
    }
    return fn(obj, argv, argc);
}

/* 构造：新建实例 → 调用 初始化（若存在） */
static ZyVal zy_obj_construct(int cls, int argc, ZyVal *argv) {
    ZyVal obj = zy_obj_new(cls);
    ZyMethodFn ctor = zy_class_find(cls, "初始化");
    if (ctor) ctor(obj, argv, argc);
    else if (argc > 0) {
        fputs("运行时错误：类没有 初始化 构造器，却传入了参数\n", stderr);
        exit(1);
    }
    return obj;
}

/* 抛出错误(类型, 消息)：构造错误对象并抛出，供 捕获 子句读取 类型/消息。 */
static void zy_throw_error(int argc, ZyVal *argv) {
    ZyVal e = zy_obj_new(-1);
    zy_obj_set(e, "类型", argc > 0 ? argv[0] : zy_str("用户错误"));
    zy_obj_set(e, "消息", argc > 1 ? argv[1] : zy_str(""));
    zy_throw(e);
}

/* ---------- JSON 序列化（转JSON） ---------- */

/* 向缓冲追加 JSON 字符串片段 */
static void zy_json_buf_append(ZyBuf *b, const char *s) {
    size_t n = strlen(s);
    if (b->len + n + 1 > b->cap) {
        size_t cap = b->cap ? b->cap * 2 : 64;
        while (cap < b->len + n + 1) cap *= 2;
        b->buf = (char *)zy_realloc(b->buf, cap);
        b->cap = cap;
    }
    memcpy(b->buf + b->len, s, n);
    b->len += n;
    b->buf[b->len] = '\0';
}

/* 向缓冲追加指定长度的字节（不依赖空字符结尾） */
static void zy_json_buf_append_len(ZyBuf *b, const char *s, size_t n) {
    if (b->len + n + 1 > b->cap) {
        size_t cap = b->cap ? b->cap * 2 : 64;
        while (cap < b->len + n + 1) cap *= 2;
        b->buf = (char *)zy_realloc(b->buf, cap);
        b->cap = cap;
    }
    memcpy(b->buf + b->len, s, n);
    b->len += n;
    b->buf[b->len] = '\0';
}

/* 转义并写入字符串字面量（含双引号） */
static void zy_json_str(ZyBuf *b, const char *s) {
    zy_json_buf_append(b, "\"");
    for (const char *p = s; *p; p++) {
        unsigned char c = (unsigned char)*p;
        if (c == '"') zy_json_buf_append(b, "\\\"");
        else if (c == '\\') zy_json_buf_append(b, "\\\\");
        else if (c == '\n') zy_json_buf_append(b, "\\n");
        else if (c == '\r') zy_json_buf_append(b, "\\r");
        else if (c == '\t') zy_json_buf_append(b, "\\t");
        else if (c < 0x20) {
            char esc[8];
            int n = snprintf(esc, sizeof(esc), "\\u%04x", c);
            zy_json_buf_append_len(b, esc, (size_t)n);
        }
        else zy_json_buf_append_len(b, (const char *)&c, 1);
    }
    zy_json_buf_append(b, "\"");
}

/* 递归序列化任意值 */
static void zy_json_val(ZyBuf *b, ZyVal v) {
    switch (v.t) {
        case ZY_NULL: zy_json_buf_append(b, "null"); break;
        case ZY_BOOL: zy_json_buf_append(b, v.as.b ? "true" : "false"); break;
        case ZY_NUM: {
            /* 整数用 %lld，小数用 %g */
            double d = v.as.n;
            long long 整 = (long long)d;
            if (d == (double)整) {
                char buf[32]; snprintf(buf, sizeof(buf), "%lld", 整);
                zy_json_buf_append(b, buf);
            } else {
                char buf[32]; snprintf(buf, sizeof(buf), "%.17g", d);
                zy_json_buf_append(b, buf);
            }
            break;
        }
        case ZY_STR: zy_json_str(b, v.as.s); break;
        case ZY_LIST: {
            ZyList *l = v.as.list;
            zy_json_buf_append(b, "[");
            for (int i = 0; i < l->count; i++) {
                if (i > 0) zy_json_buf_append(b, ",");
                zy_json_val(b, l->items[i]);
            }
            zy_json_buf_append(b, "]");
            break;
        }
        case ZY_DICT: {
            ZyDict *d = v.as.dict;
            zy_json_buf_append(b, "{");
            for (int i = 0; i < d->count; i++) {
                if (i > 0) zy_json_buf_append(b, ",");
                zy_json_str(b, d->order[i]->key);
                zy_json_buf_append(b, ":");
                zy_json_val(b, *d->order[i]->val);
            }
            zy_json_buf_append(b, "}");
            break;
        }
        case ZY_OBJ: {
            ZyObj *o = v.as.obj;
            zy_json_buf_append(b, "{");
            /* 实例字段链表是前插（末尾在头部），倒序遍历恢复插入顺序。 */
            ZyField *f = o->fields;
            int count = 0;
            while (f) { count++; f = f->next; }
            ZyField *p2 = o->fields;
            /* 先收集到数组再倒序输出 */
            ZyField **arr = (ZyField **)zy_alloc(sizeof(ZyField *) * (size_t)(count > 0 ? count : 1));
            int idx = 0;
            f = o->fields;
            while (f) { arr[idx++] = f; f = f->next; }
            for (int i = count - 1; i >= 0; i--) {
                if (i < count - 1) zy_json_buf_append(b, ",");
                zy_json_str(b, arr[i]->name);
                zy_json_buf_append(b, ":");
                zy_json_val(b, *arr[i]->val);
            }
            free(arr);
            zy_json_buf_append(b, "}");
            break;
        }
        default: zy_json_buf_append(b, "null"); break;
    }
}

/* 转JSON：返回 ZyVal（字符串） */
static ZyVal zy_json(int argc, ZyVal *argv) {
    if (argc < 1) return zy_str("null");
    ZyBuf b = { 0 };
    zy_json_val(&b, argv[0]);
    ZyVal v = zy_str_own(b.buf);
    return v;
}

/* 实例 → JSON（字段按插入顺序）——保留声明，内部调用通用序列化 */
static void zy_obj_to_json(ZyBuf *b, ZyVal v) { zy_json_val(b, v); }

/* ---------- 入口辅助 ---------- */

#include "zy_sys.h"

static void zy_init(void) {
    SetConsoleOutputCP(65001);
    /* 文本模式下 stdout 会把 \n 转成 \r\n，与解释器输出不一致；设为二进制 */
    _setmode(_fileno(stdout), _O_BINARY);
}

#endif /* ZY_RT_H */
