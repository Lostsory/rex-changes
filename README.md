# Rex Changes

用 OpenTUI 0.9.19 和 React 19 实现的 Git 变更面板，运行在 Rex 右侧的终端分屏里，无需改动 Rex 全局配置。已在 macOS 的 Bun 1.3.5、Git 2.54.0、Rex 服务端 1.0.1 上验证。

首次安装或更换电脑后，在工具目录内安装锁定版本的依赖。本机已安装。

```sh
cd /path/to/rex-changes
bun install --frozen-lockfile
```

## 启动

在 Rex 的交互式终端里运行以下命令，使用临时演示仓库。演示会在系统临时目录下初始化独立的 Git 仓库并创建一个本地初始提交，每次启动都生成新样例。

```sh
/path/to/rex-changes/changes --demo
```

在目标 Git 工作树的任意子目录中运行以下命令，打开实际仓库。面板只读，不修改工作区文件或 Git 暂存区。

```sh
/path/to/rex-changes/changes
```

在 Rex 内，默认在当前终端右侧分出 38% 宽度。在其他终端会直接运行。通过后台进程调用时，用 `--block BLOCK_ID` 显式指定分屏位置，仓库由启动命令的工作目录决定。另附 `changes.lua` 作为 Rex 自定义动作示例，使用目标终端的前台进程目录，内含本机绝对路径，未全局加载。

## 项目结构与 Rex Block 迁移

根目录保留三个启动入口。`changes` 负责命令行参数和 Rex 分屏，`changes.lua` 提供可选的 Rex 动作，`panel.mjs` 保留现有启动路径并把参数交给终端宿主。

| 目录 | 职责 |
| --- | --- |
| [src/core](src/core/) | 文件状态、变更统计、目录树和 Diff 解析。只依赖标准 JavaScript |
| [src/git](src/git/) | 定位本地工作树、读取 Git 数据、每两秒通知面板刷新 |
| [src/hosts](src/hosts/) | 连接数据源和界面，管理终端渲染器的启动与关闭 |
| [src/tui](src/tui/) | OpenTUI + React 面板、输入交互、菜单、文件行与图标 |
| [src/theme](src/theme/) | 默认主题、个人配置加载和校验 |
| [scripts](scripts/) 与 [tests](tests/) | 演示仓库脚本和自动化测试 |

目前使用 Rex 的 `com.superlogical.terminal.shell` 分屏。面板通过项目内部的 [ReviewSource](src/core/review.ts) 读取快照和预览，可选的 `subscribe` 负责注册刷新通知并返回清理函数。面板关闭时调用宿主传入的 `onClose`。

将来接入原生 Block 时，在 `src/hosts/` 增加对应入口，按实际 API 处理工作目录、刷新和销毁。若宿主支持调用本地 Git，可复用 [openRepository](src/git/repository.ts)。若渲染方式不同，可直接使用 `src/core/` 提供的树节点和预览行重建界面。当前没有注册原生 Block。

## 自定义主题

在插件目录运行 `./changes --init-theme`，首次运行会把[内置主题](src/theme/theme.default.json)复制到 `~/.config/rex-changes/theme.json`。如果设置了绝对路径 `XDG_CONFIG_HOME`，则使用 `$XDG_CONFIG_HOME/rex-changes/theme.json`。命令会打印实际路径，重复运行会保留已有文件。

直接修改个人配置即可。颜色使用 `#RRGGBB`，开关使用 `true` 或 `false`。可以只保留要修改的字段，其他项自动继承内置主题。下面的例子把有变更的目录和圆点改成暖金色，保留目录加粗，单独调整未修改文件的颜色。

```json
{
  "folders": {
    "changed": "#e5c18b",
    "dot": "#e5c18b",
    "bold": true
  },
  "files": {
    "unchanged": "#999999"
  }
}
```

| 配置组 | 控制范围 |
| --- | --- |
| `files` | 文件名的五种状态颜色、选中未修改文件时的颜色、删除线开关 |
| `folders` | 目录名、字重、图标轮廓、展开填色和变更圆点 |
| `ui` | 面板、标题栏、文字、选中背景、悬停背景和操作提示 |
| `popup` | 筛选菜单和快捷键浮层 |
| `diff` | 增删统计、行背景、行号区域、行内差异高亮、滚动条轨道和滑块 |
| `fallbackIcons` | Nerd Font 文件图标的颜色。Zed Seti 的 SVG 保留原配色 |

保存后运行 `./changes --check-theme` 检查配置，重新打开面板生效。`r` 只刷新文件。格式错误的字段会回退到默认值，JSON 无法解析时整份配置回退。要恢复全部默认设置，将个人配置内容改为 `{}` 即可。主题只从个人配置目录读取，不读取被审查仓库中的同名文件。

## 操作

顶部显示 Git 工作树根目录名。目录树第一行固定显示项目根目录，可以点击、按 Enter 或空格折叠和展开。从子目录启动时，All files 会定位到当前目录，保留路径中的各级目录，即使当前目录为空也能看到它。文件和变更统计仍覆盖整个工作树。平铺列表只显示文件。演示项目名为 `notifications`，打开 `src/settings/notifications.ts` 可以体验长 Diff。

变更文件在分屏和放大预览中都可以点击模式名称或按数字键切换。切换时尽量保持当前工作区行的位置。首次使用默认选中 Diff，之后所有项目共用最近一次手动选择的模式。未修改文件只显示 File，不覆盖已保存的选择。

模式保存在 `~/.local/state/rex-changes/preview-mode`。若 `XDG_STATE_HOME` 是绝对路径，则保存在 `$XDG_STATE_HOME/rex-changes/preview-mode`。文件只记录 `file`、`diff` 或 `full`，不包含仓库路径或文件内容。

| 按键 | 模式 | 预览内容 |
| --- | --- | --- |
| `1` | File | 工作区当前文件，包含暂存之后的编辑，隐藏所有增删标记。已删除文件显示删除提示 |
| `2` | Diff（默认） | 只看改动块，上下各保留 3 行。点击行数两侧的减号和加号，或按 `[` 和 `]` 在 0 到 99 行之间调整。相邻上下文重叠时合并显示 |
| `3` | Full Diff | 显示完整代码，在原位置标出新增行和删除行，同时保留未修改部分 |

预览内容超过可见高度时，右侧显示滚动条。滚动鼠标、拖动滑块或点击轨道都可以移动到其他位置。标题栏空间足够时会显示当前范围和总行数，按预览排版后的行数计算。点双向箭头放大或返回分屏时会尽量保留阅读位置。

目录名统一加粗。无变更的目录显示为浅灰色，有变更的目录显示为浅蓝色，图标右下角带蓝点。任意层级子目录中的新增、修改、删除和重命名都会标记上级目录。折叠后标记仍然可见，跨目录移动时会标记仍在树中的新旧目录。演示中的 `locales` 没有变更，可以和 `src` 对比。

目录树和列表优先使用本机 Zed 的 Seti Icon Theme。面板读取 `~/Library/Application Support/Zed/extensions/installed/seti-icons` 下的文件名映射和 SVG，通过 sharp 在内存中转换并缓存。文件夹使用单独绘制的灰色线框图标。缺少主题或终端不支持 Kitty 图形协议时，文件图标回退到 Nerd Font 字形。

演示仓库的 `src/components` 同时展示五种文件状态。绿色的 `Avatar.tsx` 是新增文件，橙黄色的 `Badge.tsx` 有修改，浅灰色的 `Icon.tsx` 未修改，选中时会提亮。红色带删除线的 `LegacyAlert.tsx` 已删除，淡紫色的 `Tag.tsx ← Label.tsx` 表示文件由 `Label.tsx` 重命名为 `Tag.tsx`。

每次打开默认选择 All files，按目录树显示 Git 已跟踪的文件和未被忽略的新文件。已删除的变更保留在树中。启动路径以外的空目录不显示，只有一个子目录且没有直接文件的目录会合并显示。选中未修改文件时只读预览暂存区版本，符号链接只显示目标路径。窗格至少需要 28 列、7 行，低于 16 行时会直接展开预览。高窗格能放下全部文件时会增加行距。演示仓库默认选中 theme.ts。

文件行右侧显示增删行数，整行都可以点击。已有提交的仓库按当前工作区相对 HEAD 的净变化显示一份 Diff。已暂存和未暂存的修改会合并展示，彼此抵消时提示没有净变化。未跟踪的文件按新增文件预览。

| 操作 | 效果 |
| --- | --- |
| 点击 View Diff 右侧的图标或按 v | 在目录树和列表之间切换，保留筛选、选中的文件和差异预览 |
| 点击目录行，或选中目录后按 Enter 或空格 | 折叠或展开目录，不改变暂存区 |
| 点击文件行、View File 或 View Diff | 查看选中的文件或差异，点击 Hide File、Hide Diff 或 × 收起预览 |
| 点击预览标题栏右侧的双向箭头或按 Enter | 放大查看当前文件或差异 |
| 选中文件后按空格 | 打开或收起预览 |
| 按 f 或 Tab | 在 All files 和 Changed 之间切换，当前文件仍可见时保留预览 |
| 点击左上角筛选按钮 | 在 All files、Changed 中选择，也可以按上下键选择、Enter 确认、Esc 或点击外部关闭 |
| 点击顶部 Changes 或按 Esc | 退出放大视图，预览中按 Esc 回到纯列表 |
| 上下键、滚轮 | 在文件树中选择目录或文件，在预览区用滚轮滚动，放大后也可用上下键滚动 |
| PgUp 和 PgDn | 长预览按页滚动，没有长预览时按页浏览文件列表 |
| 左右键 | 横向查看长行 |
| ?、r 或 q | 查看快捷键、立即刷新或关闭面板 |

每两秒刷新。Files 显示全部文件数，Changes 显示变更文件总数。顶部显示相对 HEAD 的净增删行数，另计未跟踪文本文件。出现 ≈ 时部分文件无法统计。冲突和子模块请在外部处理。局部 Diff 每段最多显示 5000 行。所有模式每行最多 4096 个字符。File 和未跟踪文件的预览上限为 2 MiB，单次 Git 输出上限为 32 MiB。

## 验证

```sh
cd /path/to/rex-changes
bun run check
bun test
rex config check ./changes.lua
sh -n changes
sh -n scripts/demo.sh
```

测试运行在临时仓库中，验证审查前后的 Git 索引和工作区内容保持不变，覆盖特殊文件名、二进制文件、混合改动、重命名、删除和工作树隔离。界面测试使用 OpenTUI 测试渲染器验证鼠标、键盘、筛选、窗口缩放和行内高亮。
