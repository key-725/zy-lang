/**
 * 内建函数单一数据源：说明、参数表、返回类型。
 * 编辑器补全/悬停文档、解释器注册均从此生成。
 */

export interface BuiltinParam {
  name: string;
  optional?: boolean;
  variadic?: boolean;
}

export interface BuiltinInfo {
  name: string;
  params: BuiltinParam[];
  ret: string;
  doc: string;
}

export const BUILTINS: BuiltinInfo[] = [
  { name: '打印', params: [{ name: '内容', variadic: true }], ret: '空', doc: '输出参数（多参数用空格分隔）到标准输出。' },
  { name: '输入', params: [{ name: '提示', optional: true }], ret: '文本', doc: '读取一行输入，返回文本；可先输出提示。' },
  { name: '长度', params: [{ name: '对象' }], ret: '整数', doc: '文本/列表/字典的元素个数。' },
  { name: '范围', params: [{ name: '起点', optional: true }, { name: '终点' }, { name: '步长', optional: true }], ret: '列表', doc: '生成从起点到终点（开区间）的整数序列，可选步长。' },
  { name: '数字', params: [{ name: '值' }], ret: '数值', doc: '把文本或数值转为数值（整数/小数），失败抛数值错误。' },
  { name: '文本', params: [{ name: '值' }], ret: '文本', doc: '把任意值转为文本。' },
  { name: '类型', params: [{ name: '值' }], ret: '文本', doc: '返回值的类型名（整数/小数/文本/布尔/空/列表/字典/函数/对象/异常）。' },
  { name: '最大值', params: [{ name: '参数', variadic: true }], ret: '数值', doc: '返回参数中的最大值。' },
  { name: '最小值', params: [{ name: '参数', variadic: true }], ret: '数值', doc: '返回参数中的最小值。' },
  { name: '绝对值', params: [{ name: '数值' }], ret: '数值', doc: '返回数值的绝对值。' },
  { name: '读取文本', params: [{ name: '路径' }], ret: '文本', doc: '读取文件全部内容（UTF-8），失败抛输入输出错误。' },
  { name: '写入文本', params: [{ name: '路径' }, { name: '内容' }], ret: '空', doc: '覆写文件（UTF-8），失败抛输入输出错误。' },

  /* ================= 0.2 新增：文本处理 ================= */
  { name: '分割', params: [{ name: '文本' }, { name: '分隔符' }], ret: '列表', doc: '按分隔符切分文本，返回列表。分隔符为空串时按字符拆分。' },
  { name: '连接', params: [{ name: '列表' }, { name: '分隔符', optional: true }], ret: '文本', doc: '把列表元素用分隔符连成文本，默认空串。' },
  { name: '替换', params: [{ name: '文本' }, { name: '旧' }, { name: '新' }], ret: '文本', doc: '把文本中所有「旧」替换为「新」。' },
  { name: '包含', params: [{ name: '文本' }, { name: '子串' }], ret: '布尔', doc: '文本是否包含子串。' },
  { name: '开头是', params: [{ name: '文本' }, { name: '前缀' }], ret: '布尔', doc: '文本是否以前缀开头。' },
  { name: '结尾是', params: [{ name: '文本' }, { name: '后缀' }], ret: '布尔', doc: '文本是否以后缀结尾。' },
  { name: '转大写', params: [{ name: '文本' }], ret: '文本', doc: '英文字母转大写。' },
  { name: '转小写', params: [{ name: '文本' }], ret: '文本', doc: '英文字母转小写。' },
  { name: '去空白', params: [{ name: '文本' }], ret: '文本', doc: '去掉首尾空白字符。' },
  { name: '子文本', params: [{ name: '文本' }, { name: '起点' }, { name: '终点', optional: true }], ret: '文本', doc: '截取子串（左闭右开），省略终点则到末尾。' },
  { name: '查找', params: [{ name: '文本' }, { name: '子串' }, { name: '起点', optional: true }], ret: '整数', doc: '返回子串首次出现的位置，找不到返回 -1。' },
  { name: '重复文本', params: [{ name: '文本' }, { name: '次数' }], ret: '文本', doc: '把文本重复指定次数。' },
  { name: '填充', params: [{ name: '文本' }, { name: '长度' }, { name: '填充符', optional: true }], ret: '文本', doc: '在左侧填充到指定长度，默认空格。' },
  { name: '字符', params: [{ name: '码点' }], ret: '文本', doc: '把 Unicode 码点转为字符。' },
  { name: '码点', params: [{ name: '字符' }], ret: '整数', doc: '返回字符的 Unicode 码点。' },

  /* ================= 0.2 新增：列表处理 ================= */
  { name: '追加', params: [{ name: '列表' }, { name: '值', variadic: true }], ret: '列表', doc: '向列表末尾追加元素（原地修改并返回该列表）。' },
  { name: '插入', params: [{ name: '列表' }, { name: '位置' }, { name: '值' }], ret: '列表', doc: '在指定位置插入元素（原地修改并返回该列表）。' },
  { name: '移除', params: [{ name: '列表' }, { name: '位置' }], ret: '任意', doc: '移除指定位置的元素并返回它。' },
  { name: '排序', params: [{ name: '列表' }, { name: '降序', optional: true }], ret: '列表', doc: '原地排序（数字或文本），传「真」为降序。' },
  { name: '反转', params: [{ name: '列表' }], ret: '列表', doc: '原地反转列表。' },
  { name: '切片', params: [{ name: '列表' }, { name: '起点', optional: true }, { name: '终点', optional: true }], ret: '列表', doc: '截取子列表（左闭右开），返回新列表。' },
  { name: '索引', params: [{ name: '列表' }, { name: '值' }], ret: '整数', doc: '返回值首次出现的位置，找不到返回 -1。' },
  { name: '含有', params: [{ name: '列表' }, { name: '值' }], ret: '布尔', doc: '列表是否含有该值（深度相等）。' },

  /* ================= 0.2 新增：字典处理 ================= */
  { name: '键', params: [{ name: '字典' }], ret: '列表', doc: '返回字典的全部键（插入顺序）。' },
  { name: '值', params: [{ name: '字典' }], ret: '列表', doc: '返回字典的全部值（插入顺序）。' },
  { name: '有键', params: [{ name: '字典' }, { name: '键' }], ret: '布尔', doc: '字典是否含有该键。' },
  { name: '删除键', params: [{ name: '字典' }, { name: '键' }], ret: '布尔', doc: '删除键，返回是否删除了。' },

  /* ================= 0.2 新增：数学 ================= */
  { name: '平方根', params: [{ name: '数值' }], ret: '数值', doc: '平方根。负数抛数值错误。' },
  { name: '次方', params: [{ name: '底' }, { name: '指数' }], ret: '数值', doc: '底数的指数次幂。' },
  { name: '取整', params: [{ name: '数值' }], ret: '整数', doc: '四舍五入取整。' },
  { name: '向下取整', params: [{ name: '数值' }], ret: '整数', doc: '向下取整（地板）。' },
  { name: '向上取整', params: [{ name: '数值' }], ret: '整数', doc: '向上取整（天花板）。' },
  { name: '随机数', params: [], ret: '小数', doc: '返回 [0, 1) 的随机小数。' },
  { name: '随机整数', params: [{ name: '起' }, { name: '止' }], ret: '整数', doc: '返回 [起, 止] 的随机整数（含两端）。' },
  { name: '圆周率', params: [], ret: '小数', doc: '返回圆周率 π。' },
  { name: '对数', params: [{ name: '数值' }, { name: '底', optional: true }], ret: '数值', doc: '自然对数（可指定底）。' },

  /* ================= 0.2 新增：其他 ================= */
  { name: '断言', params: [{ name: '条件' }, { name: '消息', optional: true }], ret: '空', doc: '条件为假时抛出异常。' },
  { name: '克隆', params: [{ name: '值' }], ret: '任意', doc: '深拷贝列表/字典，其他类型原样返回。' },
  { name: '取模', params: [{ name: '数值' }, { name: '模' }], ret: '整数', doc: '取模（结果符号跟随模，总为非负）。' },
];

const 系统内建: BuiltinInfo[] = [
  { name: '环境变量', params: [{ name: '名称' }], ret: '文本', doc: '读取环境变量；不存在返回空。' },
  { name: '设置环境变量', params: [{ name: '名称' }, { name: '值' }], ret: '布尔', doc: '设置进程环境变量。' },
  { name: '删除环境变量', params: [{ name: '名称' }], ret: '布尔', doc: '删除进程环境变量。' },
  { name: '当前目录', params: [], ret: '文本', doc: '返回当前工作目录。' },
  { name: '设置当前目录', params: [{ name: '路径' }], ret: '布尔', doc: '切换当前工作目录。' },
  { name: '文件存在', params: [{ name: '路径' }], ret: '布尔', doc: '判断路径是否为已存在的文件。' },
  { name: '目录存在', params: [{ name: '路径' }], ret: '布尔', doc: '判断路径是否为已存在的目录。' },
  { name: '文件大小', params: [{ name: '路径' }], ret: '整数', doc: '返回文件字节数；失败返回 -1。' },
  { name: '创建目录', params: [{ name: '路径' }], ret: '布尔', doc: '递归创建目录。' },
  { name: '删除文件', params: [{ name: '路径' }], ret: '布尔', doc: '删除文件。' },
  { name: '删除目录', params: [{ name: '路径' }], ret: '布尔', doc: '删除空目录。' },
  { name: '复制文件', params: [{ name: '源' }, { name: '目标' }, { name: '覆盖', optional: true }], ret: '布尔', doc: '复制文件，可选覆盖目标。' },
  { name: '移动文件', params: [{ name: '源' }, { name: '目标' }, { name: '覆盖', optional: true }], ret: '布尔', doc: '移动文件，可选覆盖目标。' },
  { name: '目录列表', params: [{ name: '路径' }], ret: '列表', doc: '返回目录项字典列表（名称/路径/是否目录/大小/修改时间）。' },
  { name: '绝对路径', params: [{ name: '路径' }], ret: '文本', doc: '转为绝对路径。' },
  { name: '路径连接', params: [{ name: '片段', variadic: true }], ret: '文本', doc: '连接多个路径片段。' },
  { name: '临时目录', params: [], ret: '文本', doc: '返回系统临时目录。' },
  { name: '当前进程号', params: [], ret: '整数', doc: '返回当前进程 ID。' },
  { name: '可执行文件路径', params: [], ret: '文本', doc: '返回当前可执行文件路径。' },
  { name: '命令行参数', params: [], ret: '列表', doc: '返回命令行参数列表。' },
  { name: '启动进程', params: [{ name: '程序' }, { name: '参数', optional: true }, { name: '工作目录', optional: true }], ret: '整数', doc: '异步启动进程，返回进程号；失败 -1。' },
  { name: '运行进程', params: [{ name: '程序' }, { name: '参数', optional: true }, { name: '工作目录', optional: true }, { name: '等待毫秒', optional: true }], ret: '字典', doc: '运行进程并返回进程号/退出码/是否超时。' },
  { name: '结束进程', params: [{ name: '进程号' }, { name: '退出码', optional: true }], ret: '布尔', doc: '强制结束进程。' },
  { name: '进程存在', params: [{ name: '进程号' }], ret: '布尔', doc: '判断进程是否存在。' },
  { name: '睡眠', params: [{ name: '毫秒' }], ret: '空', doc: '暂停当前线程指定毫秒。' },
  { name: '电脑名', params: [], ret: '文本', doc: '返回计算机名。' },
  { name: '用户名', params: [], ret: '文本', doc: '返回当前用户名。' },
  { name: '系统目录', params: [], ret: '文本', doc: '返回 Windows 系统目录。' },
  { name: 'Windows目录', params: [], ret: '文本', doc: '返回 Windows 安装目录。' },
  { name: '系统信息', params: [], ret: '字典', doc: '返回系统版本、构建号、处理器数、架构、电脑名与用户名。' },
  { name: '内存信息', params: [], ret: '字典', doc: '返回物理/虚拟内存总量与可用量（字节）。' },
  { name: '磁盘空间', params: [{ name: '路径' }], ret: '字典', doc: '返回指定磁盘的总字节、可用字节与剩余字节。' },
  { name: '系统时间', params: [], ret: '字典', doc: '返回本地时间（年/月/日/时/分/秒/毫秒/星期）。' },
  { name: '注册表读取', params: [{ name: '根键' }, { name: '路径' }, { name: '值名' }], ret: '任意', doc: '读取 Windows 注册表值。' },
  { name: '注册表写入', params: [{ name: '根键' }, { name: '路径' }, { name: '值名' }, { name: '值' }], ret: '布尔', doc: '写入文本或整数注册表值。' },
  { name: '注册表删除值', params: [{ name: '根键' }, { name: '路径' }, { name: '值名' }], ret: '布尔', doc: '删除注册表值。' },
  { name: '注册表删除键', params: [{ name: '根键' }, { name: '路径' }], ret: '布尔', doc: '删除注册表键。' },
  { name: '注册表键列表', params: [{ name: '根键' }, { name: '路径' }], ret: '列表', doc: '列出注册表子键。' },
  { name: '注册表值列表', params: [{ name: '根键' }, { name: '路径' }], ret: '字典', doc: '列出注册表值。' },
  { name: '系统错误码', params: [], ret: '整数', doc: '返回最近一次系统错误码。' },
  { name: '系统错误信息', params: [{ name: '错误码', optional: true }], ret: '文本', doc: '返回错误码对应的系统说明。' },
];

/* 0.3 系统 API 与核心内建共用同一元数据源 */
BUILTINS.push(...系统内建);

/* ================= 0.5 标准库：JSON / 格式化 / 正则 / 时间 / 集合 / 字符串 ================= */
const 标准库内建: BuiltinInfo[] = [
  /* ---------- JSON ---------- */
  { name: '转JSON', params: [{ name: '值' }, { name: '紧凑', optional: true }], ret: '文本', doc: '把值序列化为 JSON 文本（空→null、真/假→true/false、列表→数组、字典→对象）。第二个参数传「假」输出两空格缩进的美化格式。' },
  { name: '解析JSON', params: [{ name: '文本' }], ret: '任意', doc: '把 JSON 文本解析为语言值：对象→字典、数组→列表、数字/文本/布尔/空 原样还原。非法 JSON 抛类型错误。' },

  /* ---------- 格式化 ---------- */
  { name: '格式化', params: [{ name: '模板' }, { name: '参数', variadic: true }], ret: '文本', doc: '按模板格式化文本。{} 按顺序取参数，{0}/{1} 按编号取参数，{名} 从第一个字典参数的该键取值，{{ }} 输出字面量大括号。' },
  { name: '补零', params: [{ name: '数值' }, { name: '宽度', optional: true }], ret: '文本', doc: '把整数左侧用 0 补齐到指定宽度（默认 2），常用于日期与序号，例：补零(7, 3) → "007"。' },
  { name: '千分位', params: [{ name: '数值' }, { name: '分组位数', optional: true }], ret: '文本', doc: '给整数加千分位分隔符，第二个参数为每组位数（默认 3），例：千分位(1234567) → "1,234,567"。' },

  /* ---------- 正则 ---------- */
  { name: '正则匹配', params: [{ name: '文本' }, { name: '模式' }], ret: '布尔', doc: '判断文本是否匹配正则表达式（部分匹配即真）。模式用字符串书写，例："[0-9]+"。' },
  { name: '正则查找', params: [{ name: '文本' }, { name: '模式' }], ret: '列表', doc: '返回正则表达式在文本中全部匹配到的子串列表；无匹配返回空列表。' },
  { name: '正则替换', params: [{ name: '文本' }, { name: '模式' }, { name: '替换为' }], ret: '文本', doc: '把文本中所有匹配正则表达式的部分替换为指定文本，替换文本中可用 $1/$2 引用分组。' },
  { name: '正则分组', params: [{ name: '文本' }, { name: '模式' }], ret: '列表', doc: '用正则表达式匹配一次，返回捕获列表（第 0 项为整体匹配，其后依次为各分组）；不匹配返回空。' },

  /* ---------- 时间 ---------- */
  { name: '当前时间戳', params: [], ret: '整数', doc: '返回当前 Unix 时间戳（毫秒，自 1970-01-01 起的毫秒数）。' },
  { name: '格式化时间', params: [{ name: '时间戳' }, { name: '格式', optional: true }], ret: '文本', doc: '把毫秒时间戳按格式转成文本，默认 "YYYY-MM-DD HH:mm:ss"；支持 YYYY/MM/DD/HH/mm/ss/SSS 占位符（本地时区）。' },
  { name: '时间差', params: [{ name: '起点时间戳' }, { name: '终点时间戳' }], ret: '整数', doc: '返回两个毫秒时间戳之差的绝对值（毫秒）。' },

  /* ---------- 集合 ---------- */
  { name: '去重', params: [{ name: '列表' }], ret: '列表', doc: '去掉列表中的重复元素（深度相等比较），保留首次出现顺序。' },
  { name: '交集', params: [{ name: '列表A' }, { name: '列表B' }], ret: '列表', doc: '返回同时出现在两个列表中的元素（保持 A 的顺序，结果不重复）。' },
  { name: '差集', params: [{ name: '列表A' }, { name: '列表B' }], ret: '列表', doc: '返回在 A 中但不在 B 中的元素（保持 A 的顺序，结果不重复）。' },
  { name: '并集', params: [{ name: '列表A' }, { name: '列表B' }], ret: '列表', doc: '返回两个列表的全部元素并去重（先 A 后 B，保留首次出现顺序）。' },
  { name: '映射', params: [{ name: '列表' }, { name: '函数' }], ret: '列表', doc: '对列表每个元素调用函数，返回由返回值组成的新列表。函数作为参数传入（函数 名(项)：… 结束）。' },
  { name: '筛选', params: [{ name: '列表' }, { name: '函数' }], ret: '列表', doc: '保留使函数返回真值的元素，返回新列表。' },
  { name: '归约', params: [{ name: '列表' }, { name: '函数' }, { name: '初值', optional: true }], ret: '任意', doc: '用函数(累计, 当前) 从左到右折叠列表为单个值；省略初值时以首元素为初值，空列表无初值报参数错误。' },
  { name: '分组', params: [{ name: '列表' }, { name: '函数' }], ret: '字典', doc: '按函数返回值分组，返回「组键 → 该组成员列表」的字典，组键由返回值转文本得到。' },

  /* ---------- 字符串补充 ---------- */
  { name: '分割限次', params: [{ name: '文本' }, { name: '分隔符' }, { name: '次数', optional: true }], ret: '列表', doc: '按分隔符切分文本，最多切出指定段数（默认 1，即不切分），最后一段保留剩余全部内容，例：分割限次("a,b,c", ",", 2) → ["a", "b,c"]。' },
  { name: '修剪', params: [{ name: '文本' }], ret: '文本', doc: '去掉文本首尾的空白字符（空格、制表符、换行），等价于 去空白。' },
  { name: '重复拼接', params: [{ name: '文本' }, { name: '次数' }], ret: '文本', doc: '把文本重复指定次数后拼接，等价于 重复文本。' },

  /* ---------- 0.5 错误类型体系（与 errors.ts 配套） ---------- */
  { name: '抛出错误', params: [{ name: '类型' }, { name: '消息' }], ret: '空', doc: '按指定错误类型创建错误对象并立刻抛出，例：抛出错误("用户错误", "参数不合法")。类型取值见 错误类型表()。' },
  { name: '新建错误', params: [{ name: '类型' }, { name: '消息' }], ret: '异常', doc: '只创建错误对象而不抛出，便于返回、传递或延迟抛出；可用 抛出 语句抛出它。' },
  { name: '错误类型表', params: [], ret: '列表', doc: '返回全部可用的错误类型名列表（如 类型错误/数值错误/索引错误/输入输出错误/参数错误/模块错误/用户错误）。' },
  { name: '是错误', params: [{ name: '值' }], ret: '布尔', doc: '判断值是否为错误对象（供 捕获 后分支处理）。' },

  /* ---------- 0.5 标准库补充：集合/字典/数值/文本实用项 ---------- */
  { name: '排序按', params: [{ name: '列表' }, { name: '函数' }, { name: '降序', optional: true }], ret: '列表', doc: '按函数返回的键排序，返回新列表（不改动原列表）；第三个参数传「真」为降序。例：排序按(人员, 取年龄)。' },
  { name: '字典合并', params: [{ name: '字典A' }, { name: '字典B' }], ret: '字典', doc: '合并两个字典为新的字典，同名键以 B 覆盖 A，入参字典不被修改。' },
  { name: '展开', params: [{ name: '列表' }], ret: '列表', doc: '把列表里嵌套的列表展开一层，非列表元素原样保留。例：展开([[1,2],[3],4]) → [1, 2, 3, 4]。' },
  { name: '进制转换', params: [{ name: '整数' }, { name: '进制', optional: true }], ret: '文本', doc: '把整数转为指定进制（2–36，默认 10）的文本，负数保留负号。例：进制转换(255, 16) → "ff"。' },
  { name: '随机打乱', params: [{ name: '列表' }], ret: '列表', doc: '把列表元素随机重新排列（原地修改并返回该列表）。' },
  { name: '查找全部', params: [{ name: '文本' }, { name: '子串' }], ret: '列表', doc: '返回子串在文本中所有出现位置的列表（从左到右，允许连续重叠匹配时为不重叠位置）；子串为空返回空列表。' },
];

BUILTINS.push(...标准库内建);

/** 内建函数名集合（解析/checker 用） */
export const BUILTIN_NAMES = new Set(BUILTINS.map((b) => b.name));
