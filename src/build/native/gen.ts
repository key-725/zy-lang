/**
 * 中语 → C 代码生成器（原生编译后端）。
 *
 * 把 AST 翻译成 C 源码，配合 zy_rt.h 运行时，用 MSVC 编译成原生 exe。
 * 产物特点：体积约 100 KB、零依赖、启动快（无解释器）。
 */

import type { 程序, 语句, 表达式, 参数定义 } from '../../ast/ast.ts';
import { KEYWORDS } from '../../langdef/tokens.ts';

export interface 生成选项 {
  /** 程序名（用于日志） */
  名称?: string;
}

/** C 标识符转义：中语标识符直接可用（UTF-8），但需避开 C 关键字 */
const C关键字 = new Set([
  'auto','break','case','char','const','continue','default','do','double','else','enum',
  'extern','float','for','goto','if','inline','int','long','register','restrict','return',
  'short','signed','sizeof','static','struct','switch','typedef','union','unsigned','void',
  'volatile','while','bool','true','false','NULL',
]);

let 临时计数 = 0;
/** 循环上下文栈：记录当前循环的 continue 目标标签（无标签则用 continue）。 */
let 循环栈: (string | null)[] = [];
let 函数表: Map<string, 参数定义[]> = new Map();
/** 类名 → 类编号（原生后端为每个类分配唯一整数编号） */
let 类编号: Map<string, number> = new Map();
let 需要代码: string[] = [];

/** 生成唯一临时变量名 */
function 新临时(前缀 = "t"): string {
  return "zy_" + 前缀 + "_" + (临时计数++);
}

/** 中语标识符 → C 标识符 */
function C名(名字: string): string {
  if (C关键字.has(名字)) return "zy_" + 名字 + "_";
  return 名字;
}

/** C 字符串字面量转义 */
function C串(s: string): string {
  const 部件: string[] = [];
  for (const ch of s) {
    const 码 = ch.codePointAt(0)!;
    if (ch === "\\") 部件.push("\\\\");
    else if (ch === '"') 部件.push('\\"');
    else if (ch === "\n") 部件.push("\\n");
    else if (ch === "\r") 部件.push("\\r");
    else if (ch === "\t") 部件.push("\\t");
    else if (码 < 0x20) 部件.push("\\x" + 码.toString(16).padStart(2, "0"));
    else 部件.push(ch);
  }
  return '"' + 部件.join("") + '"';
}

/** 生成 C 表达式（返回 C 代码字符串，值类型为 ZyVal） */
function 生成表达式(e: 表达式): string {
  switch (e.kind) {
    case "整数": return "zy_num(" + e.value + ".0)";
    case "小数": return "zy_num(" + e.value + ")";
    case "文本": return "zy_str(" + C串(e.value) + ")";
    case "真": return "zy_bool(1)";
    case "假": return "zy_bool(0)";
    case "空": return "zy_null()";
    case "标识符": return C名(e.name);
    case "自我": return "zy_self";

    case "插值": {
      const 部件: string[] = [];
      for (const p of e.parts) {
        if (typeof p === "string") 部件.push("zy_str(" + C串(p) + ")");
        else 部件.push(生成表达式(p));
      }
      if (部件.length === 0) return "zy_str(\"\")";
      let 累 = 部件[0];
      for (let i = 1; i < 部件.length; i++) 累 = "zy_add(" + 累 + ", " + 部件[i] + ")";
      return 累;
    }

    case "列表": {
      if (e.elements.length === 0) return "zy_list_val(zy_list_new())";
      const 项 = e.elements.map(生成表达式).join(", ");
      return "zy_list_of(" + e.elements.length + ", (ZyVal[]){" + 项 + "})";
    }

    case "字典": {
      if (e.entries.length === 0) return "zy_dict_val(zy_dict_new())";
      const 对: string[] = [];
      for (const kv of e.entries) {
        对.push(生成表达式(kv.key));
        对.push(生成表达式(kv.value));
      }
      return "zy_dict_of_pairs(" + e.entries.length + ", (ZyVal[]){" + 对.join(", ") + "})";
    }

    case "一元":
      if (e.op === "取负") return "zy_neg(" + 生成表达式(e.operand) + ")";
      return "zy_not(" + 生成表达式(e.operand) + ")";

    case "二元": {
      const 左 = 生成表达式(e.left);
      const 右 = 生成表达式(e.right);
      switch (e.op) {
        case "加": return "zy_add(" + 左 + ", " + 右 + ")";
        case "减": return "zy_sub(" + 左 + ", " + 右 + ")";
        case "乘": return "zy_mul(" + 左 + ", " + 右 + ")";
        case "除": return "zy_div(" + 左 + ", " + 右 + ")";
        case "取余": return "zy_mod(" + 左 + ", " + 右 + ")";
        case "等于": return "zy_bool(zy_eq(" + 左 + ", " + 右 + "))";
        case "不等于": return "zy_bool(!zy_eq(" + 左 + ", " + 右 + "))";
        case "小于": return "zy_bool(zy_cmp(" + 左 + ", " + 右 + ", \"lt\") < 0)";
        case "大于": return "zy_bool(zy_cmp(" + 左 + ", " + 右 + ", \"gt\") > 0)";
        case "小于等于": return "zy_bool(zy_cmp(" + 左 + ", " + 右 + ", \"le\") <= 0)";
        case "大于等于": return "zy_bool(zy_cmp(" + 左 + ", " + 右 + ", \"ge\") >= 0)";
        case "且": return "zy_bool(zy_truthy(" + 左 + ") && zy_truthy(" + 右 + "))";
        case "或": return "zy_bool(zy_truthy(" + 左 + ") || zy_truthy(" + 右 + "))";
        case "属于": return "zy_bool(zy_in(" + 左 + ", " + 右 + "))";
      }
      return "zy_null()";
    }

    case "三元": return "(zy_truthy(" + 生成表达式(e.cond) + ") ? " + 生成表达式(e.then) + " : " + 生成表达式(e.else) + ")";

    case "索引":
      return "zy_index(" + 生成表达式(e.obj) + ", " + 生成表达式(e.index) + ", " + e.line + ")";

    case "属性":
      /* 实例字段读取；方法调用在 生成调用 里走 zy_obj_call。 */
      return "zy_obj_get(" + 生成表达式(e.obj) + ", " + C串(e.name) + ")";

    case "调用":
      return 生成调用(e);
  }
  return "zy_null()";
}

/** 生成函数调用 */
function 生成调用(e: { callee: 表达式; args: 表达式[] }): string {
  /* 实例方法调用：实例.方法(...) → zy_obj_call */
  if (e.callee.kind === "属性") {
    const 实参 = e.args.map(生成表达式);
    const n = 实参.length;
    const 实参串 = n > 0 ? "(ZyVal[]){" + 实参.join(", ") + "}" : "NULL";
    return "zy_obj_call(" + 生成表达式(e.callee.obj) + ", " + C串(e.callee.name) + ", " + n + ", " + 实参串 + ")";
  }
  /* 类构造：类名(...) → zy_obj_construct */
  if (e.callee.kind === "标识符" && 类编号.has(e.callee.name)) {
    const 实参 = e.args.map(生成表达式);
    const n = 实参.length;
    const 实参串 = n > 0 ? "(ZyVal[]){" + 实参.join(", ") + "}" : "NULL";
    return "zy_obj_construct(" + (类编号.get(e.callee.name) ?? 0) + ", " + n + ", " + 实参串 + ")";
  }
  /* 直接调用内建函数 */
  if (e.callee.kind === "标识符") {
    const 名 = e.callee.name;
    const 实参 = e.args.map(生成表达式);
    const n = 实参.length;
    const 实参串 = n > 0 ? "(ZyVal[]){" + 实参.join(", ") + "}" : "NULL";
    switch (名) {
      case "打印": return "zy_print(" + n + ", " + 实参串 + ")";
      case "长度": return "zy_len(" + n + ", " + 实参串 + ")";
      case "范围": return "zy_range(" + n + ", " + 实参串 + ")";
      case "文本": return "zy_text(" + n + ", " + 实参串 + ")";
      case "类型": return "zy_typeof(" + n + ", " + 实参串 + ")";
      case "最大值": return "zy_max(" + n + ", " + 实参串 + ")";
      case "最小值": return "zy_min(" + n + ", " + 实参串 + ")";
      case "绝对值": return "zy_abs(" + n + ", " + 实参串 + ")";
      case "数字": return "zy_numof(" + n + ", " + 实参串 + ")";
      case "读取文本": return "zy_read_text(" + n + ", " + 实参串 + ")";
      case "写入文本": return "zy_write_text(" + n + ", " + 实参串 + ")";
      /* ---- 0.2 新增 ---- */
      case "分割": return "zy_split(" + n + ", " + 实参串 + ")";
      case "连接": return "zy_join(" + n + ", " + 实参串 + ")";
      case "替换": return "zy_replace(" + n + ", " + 实参串 + ")";
      case "包含": return "zy_str_contains(" + n + ", " + 实参串 + ")";
      case "开头是": return "zy_starts_with(" + n + ", " + 实参串 + ")";
      case "结尾是": return "zy_ends_with(" + n + ", " + 实参串 + ")";
      case "转大写": return "zy_upper(" + n + ", " + 实参串 + ")";
      case "转小写": return "zy_lower(" + n + ", " + 实参串 + ")";
      case "去空白": return "zy_trim(" + n + ", " + 实参串 + ")";
      case "子文本": return "zy_substr(" + n + ", " + 实参串 + ")";
      case "查找": return "zy_find(" + n + ", " + 实参串 + ")";
      case "重复文本": return "zy_repeat(" + n + ", " + 实参串 + ")";
      case "填充": return "zy_pad(" + n + ", " + 实参串 + ")";
      case "字符": return "zy_chr(" + n + ", " + 实参串 + ")";
      case "码点": return "zy_ord(" + n + ", " + 实参串 + ")";
      case "追加": return "zy_list_append_multi(" + n + ", " + 实参串 + ")";
      case "插入": return "zy_list_insert(" + n + ", " + 实参串 + ")";
      case "移除": return "zy_list_remove(" + n + ", " + 实参串 + ")";
      case "排序": return "zy_list_sort(" + n + ", " + 实参串 + ")";
      case "转JSON": return "zy_json(" + n + ", " + 实参串 + ")";
      case "抛出错误": return "(void)zy_throw_error(" + n + ", " + 实参串 + ")";
      case "反转": return "zy_list_reverse(" + n + ", " + 实参串 + ")";
      case "切片": return "zy_list_slice(" + n + ", " + 实参串 + ")";
      case "索引": return "zy_list_index(" + n + ", " + 实参串 + ")";
      case "含有": return "zy_list_contains(" + n + ", " + 实参串 + ")";
      case "键": return "zy_dict_keys(" + n + ", " + 实参串 + ")";
      case "值": return "zy_dict_values(" + n + ", " + 实参串 + ")";
      case "有键": return "zy_dict_has(" + n + ", " + 实参串 + ")";
      case "删除键": return "zy_dict_del(" + n + ", " + 实参串 + ")";
      case "平方根": return "zy_sqrt(" + n + ", " + 实参串 + ")";
      case "次方": return "zy_pow(" + n + ", " + 实参串 + ")";
      case "取整": return "zy_round(" + n + ", " + 实参串 + ")";
      case "向下取整": return "zy_floor(" + n + ", " + 实参串 + ")";
      case "向上取整": return "zy_ceil(" + n + ", " + 实参串 + ")";
      case "随机数": return "zy_random(" + n + ", " + 实参串 + ")";
      case "随机整数": return "zy_randint(" + n + ", " + 实参串 + ")";
      case "圆周率": return "zy_pi(" + n + ", " + 实参串 + ")";
      case "对数": return "zy_log(" + n + ", " + 实参串 + ")";
      case "断言": return "zy_assert(" + n + ", " + 实参串 + ")";
      case "克隆": return "zy_clone(" + n + ", " + 实参串 + ")";
      case "取模": return "zy_modpos(" + n + ", " + 实参串 + ")";
      /* ---- 0.3 原生系统 API ---- */
      case "环境变量": return "zy_sys_env_get(" + n + ", " + 实参串 + ")";
      case "设置环境变量": return "zy_sys_env_set(" + n + ", " + 实参串 + ")";
      case "删除环境变量": return "zy_sys_env_del(" + n + ", " + 实参串 + ")";
      case "当前目录": return "zy_sys_cwd(" + n + ", " + 实参串 + ")";
      case "设置当前目录": return "zy_sys_set_cwd(" + n + ", " + 实参串 + ")";
      case "文件存在": return "zy_sys_file_exists(" + n + ", " + 实参串 + ")";
      case "目录存在": return "zy_sys_dir_exists(" + n + ", " + 实参串 + ")";
      case "文件大小": return "zy_sys_file_size(" + n + ", " + 实参串 + ")";
      case "创建目录": return "zy_sys_mkdir(" + n + ", " + 实参串 + ")";
      case "删除文件": return "zy_sys_delete_file(" + n + ", " + 实参串 + ")";
      case "删除目录": return "zy_sys_delete_dir(" + n + ", " + 实参串 + ")";
      case "复制文件": return "zy_sys_copy_file(" + n + ", " + 实参串 + ")";
      case "移动文件": return "zy_sys_move_file(" + n + ", " + 实参串 + ")";
      case "目录列表": return "zy_sys_dir_list(" + n + ", " + 实参串 + ")";
      case "绝对路径": return "zy_sys_abs_path(" + n + ", " + 实参串 + ")";
      case "路径连接": return "zy_sys_path_join(" + n + ", " + 实参串 + ")";
      case "临时目录": return "zy_sys_temp_dir(" + n + ", " + 实参串 + ")";
      case "当前进程号": return "zy_sys_pid(" + n + ", " + 实参串 + ")";
      case "可执行文件路径": return "zy_sys_exec_path(" + n + ", " + 实参串 + ")";
      case "命令行参数": return "zy_sys_args(" + n + ", " + 实参串 + ")";
      case "启动进程": return "zy_sys_start_process(" + n + ", " + 实参串 + ")";
      case "运行进程": return "zy_sys_run_process(" + n + ", " + 实参串 + ")";
      case "结束进程": return "zy_sys_end_process(" + n + ", " + 实参串 + ")";
      case "进程存在": return "zy_sys_process_exists(" + n + ", " + 实参串 + ")";
      case "睡眠": return "zy_sys_sleep(" + n + ", " + 实参串 + ")";
      case "电脑名": return "zy_sys_computer_name(" + n + ", " + 实参串 + ")";
      case "用户名": return "zy_sys_user_name(" + n + ", " + 实参串 + ")";
      case "系统目录": return "zy_sys_system_dir(" + n + ", " + 实参串 + ")";
      case "Windows目录": return "zy_sys_windows_dir(" + n + ", " + 实参串 + ")";
      case "系统信息": return "zy_sys_system_info(" + n + ", " + 实参串 + ")";
      case "内存信息": return "zy_sys_memory_info(" + n + ", " + 实参串 + ")";
      case "磁盘空间": return "zy_sys_disk_space(" + n + ", " + 实参串 + ")";
      case "系统时间": return "zy_sys_time(" + n + ", " + 实参串 + ")";
      case "注册表读取": return "zy_sys_reg_read(" + n + ", " + 实参串 + ")";
      case "注册表写入": return "zy_sys_reg_write(" + n + ", " + 实参串 + ")";
      case "注册表删除值": return "zy_sys_reg_delete_value(" + n + ", " + 实参串 + ")";
      case "注册表删除键": return "zy_sys_reg_delete_key(" + n + ", " + 实参串 + ")";
      case "注册表键列表": return "zy_sys_reg_keys(" + n + ", " + 实参串 + ")";
      case "注册表值列表": return "zy_sys_reg_values(" + n + ", " + 实参串 + ")";
      case "系统错误码": return "zy_sys_error_code(" + n + ", " + 实参串 + ")";
      case "系统错误信息": return "zy_sys_error_message(" + n + ", " + 实参串 + ")";
    }
    /* 用户函数 */
    if (函数表.has(名)) {
      return C名(名) + "(" + (n > 0 ? 实参串 : "NULL") + ", " + n + ")";
    }
  }
  /* 表达式调用（不支持） */
  return "zy_null()";
}

/** 生成语句列表 */
function 生成语句列表(语句表, 缩进) {
  const 输出 = [];
  for (const st of 语句表) {
    for (const line of 生成语句(st, 缩进)) 输出.push(line);
  }
  return 输出;
}

/** 生成单条语句 */
function 生成语句(st, 缩进) {
  const pad = '    '.repeat(缩进);
  switch (st.kind) {
    case '表达式语句':
      return [pad + '(void)' + 生成表达式(st.expr) + ';'];

    case '变量定义': {
      const 名 = C名(st.name);
      if (st.init) return [pad + 'ZyVal ' + 名 + ' = ' + 生成表达式(st.init) + ';'];
      return [pad + 'ZyVal ' + 名 + ' = zy_null();'];
    }

    case '赋值':
      return [pad + C名(st.name) + ' = ' + 生成表达式(st.value) + ';'];

    case '赋值目标': {
      const t = st.target;
      if (t.kind === '索引') {
        return [pad + 'zy_index_set(' + 生成表达式(t.obj) + ', ' + 生成表达式(t.index) + ', ' + 生成表达式(st.value) + ');'];
      }
      if (t.kind === '标识符') {
        return [pad + C名(t.name) + ' = ' + 生成表达式(st.value) + ';'];
      }
      if (t.kind === '属性') {
        return [pad + 'zy_obj_set(' + 生成表达式(t.obj) + ', ' + C串(t.name) + ', ' + 生成表达式(st.value) + ');'];
      }
      return [pad + '(void)0;'];
    }

    case '如果': {
      const 行 = [];
      st.branches.forEach((br, i) => {
        const 头 = i === 0 ? 'if (' : '} else if (';
        行.push(pad + 头 + 'zy_truthy(' + 生成表达式(br.cond) + ')) {');
        for (const s of br.body) { for (const l of 生成语句(s, 缩进 + 1)) 行.push(l); }
      });
      if (st.elseBody) {
        行.push(pad + '} else {');
        for (const s of st.elseBody) { for (const l of 生成语句(s, 缩进 + 1)) 行.push(l); }
      }
      行.push(pad + '}');
      return 行;
    }

    case '当': {
      const 行 = [];
      行.push(pad + 'while (zy_truthy(' + 生成表达式(st.cond) + ')) {');
      for (const s of st.body) { for (const l of 生成语句(s, 缩进 + 1)) 行.push(l); }
      行.push(pad + '}');
      return 行;
    }

    case '遍历': {
      const 行 = [];
      const 集合 = 新临时('coll');
      const 下标 = 新临时('i');
      const 项 = C名(st.item);
      行.push(pad + '{');
      行.push(pad + '    ZyVal ' + 集合 + ' = ' + 生成表达式(st.iterable) + ';');
      行.push(pad + '    if (' + 集合 + '.t == ZY_LIST) {');
      行.push(pad + '        int ' + 下标 + ';');
      行.push(pad + '        for (' + 下标 + ' = 0; ' + 下标 + ' < ' + 集合 + '.as.list->count; ' + 下标 + '++) {');
      行.push(pad + '            ZyVal ' + 项 + ' = ' + 集合 + '.as.list->items[' + 下标 + '];');
      for (const s of st.body) { for (const l of 生成语句(s, 缩进 + 3)) 行.push(l); }
      行.push(pad + '        }');
      行.push(pad + '    } else if (' + 集合 + '.t == ZY_STR) {');
      行.push(pad + '        int ' + 下标 + ';');
      行.push(pad + '        for (' + 下标 + ' = 0; ' + 集合 + '.as.s[' + 下标 + ']; ) {');
      行.push(pad + '            size_t ' + 下标 + '_off = (size_t)' + 下标 + ';');
      行.push(pad + '            size_t ' + 下标 + '_nxt = ' + 下标 + '_off + 1;');
      行.push(pad + '            while (' + 集合 + '.as.s[' + 下标 + '_nxt] && (((unsigned char)' + 集合 + '.as.s[' + 下标 + '_nxt]) & 0xC0) == 0x80) ' + 下标 + '_nxt++;');
      行.push(pad + '            char *' + 下标 + '_b = (char *)zy_alloc(' + 下标 + '_nxt - ' + 下标 + '_off + 1);');
      行.push(pad + '            memcpy(' + 下标 + '_b, ' + 集合 + '.as.s + ' + 下标 + '_off, ' + 下标 + '_nxt - ' + 下标 + '_off);');
      行.push(pad + '            ' + 下标 + '_b[' + 下标 + '_nxt - ' + 下标 + '_off] = 0;');
      行.push(pad + '            ZyVal ' + 项 + ' = zy_str_own(' + 下标 + '_b);');
      行.push(pad + '            ' + 下标 + ' = (int)' + 下标 + '_nxt;');
      for (const s of st.body) { for (const l of 生成语句(s, 缩进 + 3)) 行.push(l); }
      行.push(pad + '        }');
      行.push(pad + '    }');
      行.push(pad + '}');
      return 行;
    }

    case '计数循环': {
      const 行 = [];
      const 次数 = 新临时('n');
      行.push(pad + '{');
      行.push(pad + '    double ' + 次数 + ' = zy_need_num(' + 生成表达式(st.times) + ', "循环次数");');
      行.push(pad + '    double ' + 次数 + '_i;');
      行.push(pad + '    for (' + 次数 + '_i = 0; ' + 次数 + '_i < ' + 次数 + '; ' + 次数 + '_i++) {');
      for (const s of st.body) { for (const l of 生成语句(s, 缩进 + 2)) 行.push(l); }
      行.push(pad + '    }');
      行.push(pad + '}');
      return 行;
    }

    /* ---------------- 0.2 新增 ---------------- */
    case '复合赋值': {
      const 名 = C名(st.name);
      const 右 = 生成表达式(st.value);
      const 运算: Record<string, string> = {
        '加': 'zy_add', '减': 'zy_sub', '乘': 'zy_mul', '除': 'zy_div', '取余': 'zy_mod',
      };
      const fn = 运算[st.op] ?? 'zy_add';
      return [pad + 名 + ' = ' + fn + '(' + 名 + ', ' + 右 + ');'];
    }
    case '自增自减': {
      const 名 = C名(st.name);
      return [pad + 名 + ' = zy_add(' + 名 + ', zy_num(' + (st.delta > 0 ? '1.0' : '-1.0') + '));'];
    }
    case '对于': {
      const 行: string[] = [];
      const 续标 = 新临时('cont');
      行.push(pad + '{');
      if (st.init) for (const l of 生成语句(st.init, 缩进 + 1)) 行.push(l);
      行.push(pad + '    for (;;) {');
      if (st.cond) 行.push(pad + '        if (!zy_truthy(' + 生成表达式(st.cond) + ')) break;');
      循环栈.push(续标);
      for (const s of st.body) for (const l of 生成语句(s, 缩进 + 2)) 行.push(l);
      循环栈.pop();
      行.push(pad + '        ' + 续标 + ': ;');
      if (st.update) for (const l of 生成语句(st.update, 缩进 + 2)) 行.push(l);
      行.push(pad + '    }');
      行.push(pad + '}');
      return 行;
    }
    case '重复': {
      const 行: string[] = [];
      const 续标 = 新临时('cont');
      行.push(pad + 'for (;;) {');
      循环栈.push(续标);
      for (const s of st.body) for (const l of 生成语句(s, 缩进 + 1)) 行.push(l);
      循环栈.pop();
      行.push(pad + '    ' + 续标 + ': ;');
      行.push(pad + '    if (zy_truthy(' + 生成表达式(st.until) + ')) break;');
      行.push(pad + '}');
      return 行;
    }
    case '选择': {
      const 行: string[] = [];
      const 值 = 新临时('sel');
      行.push(pad + '{');
      行.push(pad + '    ZyVal ' + 值 + ' = ' + 生成表达式(st.value) + ';');
      st.cases.forEach((cs, i) => {
        行.push(pad + '    ' + (i === 0 ? 'if' : 'else if') + ' (zy_eq(' + 值 + ', ' + 生成表达式(cs.value) + ')) {');
        for (const s of cs.body) for (const l of 生成语句(s, 缩进 + 2)) 行.push(l);
        行.push(pad + '    }');
      });
      if (st.defaultBody) {
        行.push(pad + '    else {');
        for (const s of st.defaultBody) for (const l of 生成语句(s, 缩进 + 2)) 行.push(l);
        行.push(pad + '    }');
      }
      行.push(pad + '}');
      return 行;
    }
    case '断言': {
      const 条件 = 生成表达式(st.cond);
      const 消息 = st.message ? 生成表达式(st.message) : 'zy_str("断言失败")';
      return [pad + 'if (!zy_truthy(' + 条件 + ')) zy_throw(' + 消息 + ');'];
    }
    case '函数定义': return [];

    case '返回': {
      if (st.value) return [pad + 'return ' + 生成表达式(st.value) + ';'];
      return [pad + 'return zy_null();'];
    }

    case '跳出': return [pad + 'break;'];
    case '继续': {
      const 标 = 循环栈.length ? 循环栈[循环栈.length - 1] : null;
      return [pad + (标 ? 'goto ' + 标 + ';' : 'continue;')];
    }
    case '抛出': return [pad + 'zy_throw(' + 生成表达式(st.value) + ');'];
    case '尝试': {
      const 行 = [];
      const 状态 = 新临时('st');
      行.push(pad + '{');
      行.push(pad + '    int ' + 状态 + ';');
      行.push(pad + '    zy_try_active = 1;');
      行.push(pad + '    ' + 状态 + ' = setjmp(zy_try_buf);');
      行.push(pad + '    if (' + 状态 + ' == 0) {');
      for (const s of st.body) { for (const l of 生成语句(s, 缩进 + 2)) 行.push(l); }
      行.push(pad + '        zy_try_active = 0;');
      行.push(pad + '    }');
      for (const h of st.handlers) {
        行.push(pad + '    else {');
        行.push(pad + '        ZyVal ' + C名(h.name) + ' = zy_thrown;');
        for (const s of h.body) { for (const l of 生成语句(s, 缩进 + 2)) 行.push(l); }
        行.push(pad + '    }');
      }
      if (st.finallyBody) {
        for (const s of st.finallyBody) { for (const l of 生成语句(s, 缩进 + 1)) 行.push(l); }
      }
      行.push(pad + '}');
      return 行;
    }
    case '导入语句': return [pad + '/* 导入暂不支持 */'];
    case '类定义': {
      /* 类值 = 类编号（整数）；方法注册在 main 开头完成。 */
      return [pad + 'ZyVal ' + C名(st.name) + ' = zy_num(' + (类编号.get(st.name) ?? 0) + '.0);'];
    }
  }
  return [pad + '/* 未支持语句 */'];
}

/** 生成函数定义（普通函数） */
function 生成函数(fn) {
  const 行 = [];
  const 名 = C名(fn.name);
  const 有可变 = fn.params.some((p) => p.variadic);
  行.push('static ZyVal ' + 名 + '(ZyVal *argv, int argc) {');
  行.push('    (void)argv; (void)argc;');
  for (const l of 生成函数体(fn, '(ZyVal *argv, int argc)', null)) 行.push(l);
  行.push('}');
  return 行;
}

/** 生成方法函数（类成员）：签名多一个 自我 参数，内部用 zy_self 引用。 */
function 生成方法函数(方法名: string, fn, 类名: string) {
  const 行 = [];
  const 名 = C名(方法名);
  const C方法名 = C名(类名 + '_' + 方法名);
  行.push('static ZyVal ' + C方法名 + '(ZyVal zy_self, ZyVal *argv, int argc) {');
  for (const l of 生成函数体(fn, '(ZyVal zy_self, ZyVal *argv, int argc)', C方法名)) 行.push(l);
  行.push('}');
  return 行;
}

/** 生成函数体（参数绑定 + 语句 + 返回），供 生成函数/生成方法函数 共用。 */
function 生成函数体(fn, 签名, 方法名) {
  const 行 = [];
  if (!方法名) 行.push('    (void)argv; (void)argc;');
  let 序号 = 0;
  for (const p of fn.params) {
    const pn = C名(p.name);
    if (p.variadic) {
      行.push('    ZyVal ' + pn + ' = zy_list_val(zy_list_new());');
      行.push('    { int zi; for (zi = ' + 序号 + '; zi < argc; zi++) zy_list_append(' + pn + ', argv[zi]); }');
    } else if (p.hasDefault) {
      行.push('    ZyVal ' + pn + ' = (argc > ' + 序号 + ') ? argv[' + 序号 + '] : ' + 生成表达式(p.default) + ';');
      序号++;
    } else {
      行.push('    ZyVal ' + pn + ' = (argc > ' + 序号 + ') ? argv[' + 序号 + '] : zy_null();');
      序号++;
    }
  }
  for (const s of fn.body) { for (const l of 生成语句(s, 1)) 行.push(l); }
  行.push('    return zy_null();');
  return 行;
}

/** 生成完整 C 程序 */
export function 生成C程序(程序对象, 选项) {
  临时计数 = 0;
  函数表 = new Map();
  for (const st of 程序对象.statements) {
    if (st.kind === '函数定义') 函数表.set(st.name, st.params);
    if (st.kind === '类定义') 类编号.set(st.name, 类编号.size);
  }
  const 行 = [];
  行.push('/* 由中语编译器生成 —— 请勿手工编辑 */');
  行.push('#include "zy_rt.h"');
  行.push('');
  for (const st of 程序对象.statements) {
    if (st.kind === '函数定义') 行.push('static ZyVal ' + C名(st.name) + '(ZyVal *argv, int argc);');
  }
  for (const st of 程序对象.statements) {
    if (st.kind === '类定义') {
      for (const m of st.body) {
        if (m.kind === '函数定义') {
          行.push('static ZyVal ' + C名(st.name + '_' + m.name) + '(ZyVal zy_self, ZyVal *argv, int argc);');
        }
      }
    }
  }
  行.push('');
  for (const st of 程序对象.statements) {
    if (st.kind === '函数定义') {
      for (const l of 生成函数(st)) 行.push(l);
      行.push('');
    }
  }
  for (const st of 程序对象.statements) {
    if (st.kind === '类定义') {
      for (const m of st.body) {
        if (m.kind === '函数定义') {
          for (const l of 生成方法函数(m.name, m, st.name)) 行.push(l);
          行.push('');
        }
      }
    }
  }
  行.push('int main(void) {');
  行.push('    zy_init();');
  /* 类注册：分配编号 + 登记方法（父类编号用 -1 表示无父类） */
  for (const st of 程序对象.statements) {
    if (st.kind === '类定义') {
      const id = 类编号.get(st.name) ?? 0;
      const 父 = st.parent != null ? (类编号.get(st.parent) ?? -1) : -1;
      行.push('    zy_class_add(' + id + ', ' + 父 + ');');
      for (const m of st.body) {
        if (m.kind === '函数定义') {
          行.push('    zy_class_method(' + id + ', "' + m.name + '", ' + C名(st.name + '_' + m.name) + ');');
        }
      }
    }
  }
  for (const st of 程序对象.statements) {
    if (st.kind !== '函数定义') { for (const l of 生成语句(st, 1)) 行.push(l); }
  }
  行.push('    return 0;');
  行.push('}');
  行.push('');
  return 行.join('\n');
}
