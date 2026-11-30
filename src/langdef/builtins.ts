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

/** 内建函数名集合（解析/checker 用） */
export const BUILTIN_NAMES = new Set(BUILTINS.map((b) => b.name));
