# <img src="docs/logo.svg" width="40" alt=""> Rex Changes

[English](README.md)

[![CI](https://github.com/Lostsory/rex-changes/actions/workflows/ci.yml/badge.svg)](https://github.com/Lostsory/rex-changes/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Lostsory/rex-changes)](https://github.com/Lostsory/rex-changes/releases/latest)
[![MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

在终端里审查编程助手刚改过的代码。打开 [Rex](https://www.superlogical.com/rex) 的 **Git Changes**，选中文件即可查看当前内容、局部 Diff 或完整 Diff。多个任务同时进行时，可以直接切换 Git 工作树，原来的终端继续运行。

![在 Rex 命令面板搜索 Git Changes，按回车打开右侧窗格并切换工作树，原终端仍停留在原来的分支。](docs/screenshots/rex.gif)

25 秒 Rex 实录 · [Rex 官方文档](https://www.superlogical.com/rex/docs) · [查看面板操作](#操作) · [体验示例项目](#免配置体验)

## 功能特性

Rex Changes 基于 [OpenTUI](https://github.com/anomalyco/opentui) 和 React 开发，可以在 Rex 分屏或普通终端中运行。

- **浏览文件**　切换目录树和平铺列表，按需展开 Git 忽略的目录，或只看变更文件。
- **查看差异**　在局部 Diff、完整 Diff 和文件原文之间切换，自由调整差异片段的上下文行数。
- **多标签预览**　查看带语法高亮的代码、渲染后的 Markdown 和图片。每个标签单独记住阅读位置。
- **右键菜单**　右键点击标签可批量关闭预览。右键点击标签、文件或目录可复制路径，在 macOS 上还可直接在 Finder 中定位。
- **搜索预览**　在 Rex 中按 `⌘F` 搜索当前预览的全部内容，按 Enter 跳到下一处匹配。
- **复制代码或位置**　选中文字后按 `c` 复制代码。在 Rex 中按 `⌥⌘C` 复制路径和行号，例如 `src/settings/notifications.ts:24-26`。
- **切换 Git 工作树**　在面板里查看其他任务的改动，原终端仍停留在当前目录。
- **调整布局**　上下分屏和左右分屏都能拖动分隔条，面板会分别记住两种布局的比例。
- **[自定义主题](#自定义主题)**　按需调整文件状态、文件夹、Diff 和语法高亮的配色。
- **只读审查**　面板不会暂存文件、创建提交或检出分支。

## 安装到 Rex

在已安装 Git 的本机 Rex 终端中运行，**无需预装 Bun**。执行前可先查看 [v0.1.6 安装脚本](https://github.com/Lostsory/rex-changes/blob/v0.1.6/install.sh)。

```bash
curl -fsSL https://raw.githubusercontent.com/Lostsory/rex-changes/v0.1.6/install.sh | bash
```

脚本从 v0.1.6 标签下载对应源码，依次检查 PATH、Bun 安装目录和插件自带的运行时。已有 1.3.14 或更高的稳定版就直接复用。找不到兼容版本时，会下载官方 [Bun 1.5.0](https://github.com/oven-sh/bun/releases/tag/bun-v1.5.0)，按脚本内固定的 SHA-256 校验值核对下载包，然后安装到 `rex-changes/app/bin/bun`。不会替换全局 Bun、修改 PATH 或写入 Shell 配置。

自动安装运行时支持 macOS 和 Linux 的 ARM64、x86-64 设备，需要 curl、unzip 和 sha256sum 或 shasum。其他平台请自行提供兼容的 Bun。

<details>
<summary>从源码目录安装</summary>

以下开发命令需要自行安装 Bun 1.3.14 或更新版本。

```sh
git clone https://github.com/Lostsory/rex-changes.git
cd rex-changes
bun scripts/cli.ts install
```

</details>

聚焦 Git 工作树中的 Rex 终端，按 **⌘⇧P** 打开命令面板，输入 **Git Changes**，按 **Enter** 打开右侧窗格。如果已绑定快捷键，也可以直接按 **⌥⌘G**。命令行入口是 `rex do git_changes`。工具根据前台进程的工作目录定位工作树，在右侧打开占宽 38% 的窗格。同一标签页、同一工作树内再次触发会聚焦已有面板。

- 安装器将运行文件复制到 `~/.local/share/rex-changes/app`，安装锁定版本的依赖，并在 `rex config check` 返回的配置文件中写入带标记的配置段。修改已有文件前会先备份，校验或加载失败会回滚。
- 只想使用命令面板，可在 `install` 后加 `--no-shortcut`。若 `rex keymap` 显示快捷键已有其他用途，安装器会保留原绑定。曾经手动安装的用户，请先移除旧的 `require("rex_changes")` 和 `git_changes` 绑定，并执行 `rex config check && rex config reload`。
- Rex 加载配置时会执行安装目录里的 Lua，请只使用可信源码。安装器不会覆盖软链接形式的配置文件或未经它管理的安装目录。

### 兼容性和诊断

已在 macOS ARM64 上用 Rex CLI 1.0.1 验证配置加载。CI 覆盖 macOS 和 Ubuntu，未安装 Rex 时跳过真实 CLI 校验。图片和焦点事件依赖终端支持。安装后在 Rex 中运行以下命令检查版本、主题、动作和快捷键。诊断不会打印项目路径或配置内容。

```sh
bash "${XDG_DATA_HOME:-$HOME/.local/share}/rex-changes/app/install.sh" doctor
```

### 更新和卸载

从[目标版本](https://github.com/Lostsory/rex-changes/releases)复制安装命令，把末尾的 `| bash` 换成 `| bash -s -- update` 即可更新，重新打开窗格后生效。安装时不需要快捷键可换成 `| bash -s -- --no-shortcut`。离线卸载可直接运行本机的安装管理脚本。

```sh
bash "${XDG_DATA_HOME:-$HOME/.local/share}/rex-changes/app/install.sh" uninstall
```

如果从源码安装，可以在源码目录运行以下命令更新。

```sh
git pull --ff-only
bun scripts/cli.ts update
```

卸载时运行以下命令。

```sh
bun scripts/cli.ts uninstall
```

卸载会移除安装目录、插件专用的 Bun 和受管理的配置段，保留配置备份、主题、阅读偏好和源码目录。如果 `XDG_DATA_HOME` 为绝对路径，安装器会使用该目录。更新和卸载时请沿用安装时的数据目录与 Rex 配置路径。

### 免配置体验

安装 Bun 后，在源码目录中运行以下命令。

```sh
bun install --frozen-lockfile
./changes --demo
```

演示会在临时目录里创建带有两个工作树的独立仓库。在 `README.md` 的 Preview 模式点击 **Open sound palette** 可打开图片标签，点击 **Review the rules** 可查看长 Diff。在实际仓库的任意子目录运行源码目录下的 `changes` 脚本即可预览当前项目。Rex 内默认在右侧分屏，其他终端直接运行。通过 `--block BLOCK_ID` 可指定 Rex 窗格。

### 切换 Git 工作树

在文件列表左上角点击当前工作树的目录名 `▾`，或按 `t` 打开 Worktrees。每次展开都会重新读取当前仓库的工作树，列出分支和目录路径，勾号标记当前工作树。游离 HEAD 显示短提交号。点击目标行，或用上下键、滚轮选择并按 Enter 确认。按 Esc 或点击外部取消。

切换后从目标工作树根目录浏览，保留 All files / Changed 筛选、树形或列表视图和分屏比例，关闭上一工作树的预览标签。只有面板进程的工作目录会变，原终端和编辑器不受影响。切换不会检出分支、改写文件或暂存修改。目标不可用时保留当前视图。

## 项目结构与 Rex Block 迁移

根目录的 `changes` 负责命令行参数和 Rex 分屏，`changes.lua` 是可选的 Rex 动作模块，`panel.mjs` 将参数交给终端宿主。

| 目录 | 职责 |
| --- | --- |
| [src/core](src/core/) | 文件状态、变更统计、目录树和 Diff 解析。只依赖标准 JavaScript |
| [src/git](src/git/) | 定位本地工作树、读取 Git 数据、在后台检查变更 |
| [src/hosts](src/hosts/) | 连接数据源和界面，管理终端渲染器的启动与关闭 |
| [src/tui](src/tui/) | OpenTUI + React 面板、输入交互、菜单、文件行与图标 |
| [src/theme](src/theme/) | 默认主题、个人配置加载和校验 |
| [scripts](scripts/) 与 [tests](tests/) | 演示仓库脚本和自动化测试 |

目前使用 Rex 的 `com.superlogical.terminal.shell` 分屏。面板通过项目内部的 [ReviewSource](src/core/review.ts) 读取快照和预览，可选的 `subscribe` 负责注册刷新通知并返回清理函数。面板关闭时调用宿主传入的 `onClose`。

将来接入原生 Block 时，在 `src/hosts/` 增加对应入口，按实际 API 处理工作目录、刷新和销毁。若宿主支持调用本地 Git，可复用 [openRepository](src/git/repository.ts)。若渲染方式不同，可直接使用 `src/core/` 提供的树节点和预览行重建界面。当前没有注册原生 Block。

## 自定义主题

在安装目录 `${XDG_DATA_HOME:-$HOME/.local/share}/rex-changes/app` 或已安装依赖的源码目录运行 `./changes --init-theme`，首次运行会把[内置主题](src/theme/theme.default.json)复制到 `~/.config/rex-changes/theme.json`。如果设置了绝对路径 `XDG_CONFIG_HOME`，则使用 `$XDG_CONFIG_HOME/rex-changes/theme.json`。命令会打印实际路径，重复运行会保留已有文件。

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
| `files` | 文件名状态颜色、忽略文件的颜色 `ignored`、选中未修改文件时的颜色和删除线开关 |
| `folders` | 目录名、忽略目录的颜色 `ignored`、字重、图标轮廓、展开填色和变更圆点 |
| `ui` | 面板、标题栏、文字、选中背景、悬停背景和操作提示 |
| `popup` | 筛选菜单和快捷键浮层 |
| `find` | 当前匹配的底色 `current`、文字颜色 `currentText` 和其他匹配的底色 `other` |
| `find` | `current` 和 `currentText` 控制当前匹配的背景和文字颜色，`other` 控制其他匹配的背景色 |
| `syntax` | `enabled` 控制语法高亮。可分别调整 `keyword`、`type`、`function`、`string`、`literal`、`comment`、`property` 和 `operator` 的颜色 |
| `diff` | 增删统计、行背景、行号区域、行内差异高亮、滚动条轨道和滑块 |
| `fallbackIcons` | Nerd Font 文件图标的颜色。Zed Seti 的 SVG 保留原配色 |

保存后运行 `./changes --check-theme` 检查配置，重新打开面板生效。`r` 会刷新文件并重绘图标，不会重新加载主题。格式错误的字段会回退到默认值，JSON 无法解析时整份配置回退。要恢复全部默认设置，将个人配置内容改为 `{}` 即可。主题只从个人配置目录读取，不读取被审查仓库中的同名文件。

## 操作

![在 Rex Changes 中切换文件与 Diff 视图，拖动分隔条调整上下和左右布局，从 Markdown 打开图片，切换 Git 工作树并重开面板恢复布局。](docs/screenshots/review.gif)

27 秒独立面板演示，录制于 [Ghostty](https://ghostty.org/)（[GitHub](https://github.com/ghostty-org/ghostty)） · 切换布局、拖动分隔条，从 Markdown 链接打开图片。

顶部显示 Git 工作树根目录名。目录树第一行固定显示项目根目录，可以点击、按 Enter 或空格折叠和展开。从子目录启动时，All files 会定位到当前目录，保留路径中的各级目录，即使当前目录为空也能看到它。文件和变更统计仍覆盖整个工作树。平铺列表只显示文件。演示项目名为 `notifications`，打开 `src/settings/notifications.ts` 可以体验长 Diff。

点击文件会在预览区右侧追加标签。再次点击同一文件会回到原标签，同名文件会带上目录名。滚轮只滚动指针所在区域，浏览文件树时保留当前预览。方向键选中的文件共用一个临时预览位置。每个标签在当前会话中单独保留阅读位置、预览模式和上下文行数。

打开文件后，点击预览标签栏右侧、放大按钮左边的分屏图标，可在上下布局和左右布局之间切换。拖动横线调整高度，拖动竖线调整宽度。松开鼠标时保存比例。两种布局分别记忆，重新打开面板后沿用上次的布局和比例。窗格不足 57 列时，面板临时使用上下布局并隐藏切换按钮，拉宽后恢复。

标签放不下时，将指针停在标签栏上，用触控板左右滑动或上下滚动鼠标滚轮，横向浏览标签。滚动标签栏会保留当前文件和正文位置。点击标签或两侧箭头可切换文件。

在 Mac 上，如果横滑时 Rex 侧边栏跟着开合，按住 `⌥ Option` 再横滑，也可以直接在标签栏上上下滚动。想把普通横滑留给内容，可在 Rex 的 [Settings → Interface → Window](https://www.superlogical.com/rex/docs/reference/mac-settings) 中将侧边栏手势改为 Option-swipe。此设置会影响整个 Rex 客户端。

分屏和放大预览都可以点击模式名称或按数字键切换。切换时尽量保持当前工作区行的位置。变更文件首次使用默认选中 Diff，之后新标签沿用最近一次手动选择的模式。未修改的普通文件只显示 File。

按 `⌘F` 在预览区右上角打开搜索框。搜索范围是当前标签的预览内容，包括屏幕外的行。搜索按字面匹配，忽略大小写。先拖选单行文字再打开查找，会自动填入选区。Diff 只搜索当前差异片段。要包含未改动的行，切换到 Full Diff。只查修改后的内容，切换到 File。

![在 Diff 中查找并查看当前匹配和总数](docs/screenshots/find.png)

搜索框打开时，在预览正文重新选中单行文字，按 `⌘F` 或 `Ctrl+F` 即可换成新词搜索。没有新选区时，快捷键会选中原搜索词，保留当前匹配位置。按 `c` 或 `Ctrl+C` 可复制正文选区，不改变搜索词。

安装时启用快捷键后，Changes 窗格会响应 `⌘F`，其他窗格沿用 Rex 的查找功能。已有自定义绑定时优先使用原绑定。在独立终端或未安装快捷键时，可用 `Ctrl+F` 或 `/`。

File、Diff 和 Full Diff 默认根据文件名自动高亮。内置的 [PrismJS](https://github.com/PrismJS/prism) 在本机运行，无需另装插件。[支持的语言](src/tui/syntax.ts)包括 JavaScript、TypeScript、JSX、TSX、Swift、Kotlin、C/C++、Python、Rust、Go、Shell 和 JSON 等。Markdown 的 Preview 也会高亮标注了语言的代码块，例如 `ts`、`swift` 和 `python`。

![Rex 文件预览中的 TypeScript 语法高亮](docs/screenshots/syntax.png)

每个 Diff 片段独立解析，保留增删行底色和行内差异标记。无法识别语言时保留原文。预览超过 12,000 行、待解析文本超过 262,144 个 UTF-16 代码单元、解析超过 1.5 秒或着色片段超过 60,000 个时，面板会跳过高亮。可在[个人主题](#自定义主题)中设置 `"syntax": { "enabled": false }` 关闭高亮。

Markdown 文件（`.md`、`.markdown`）多一个 Preview 标签，窄窗格下简写为 MD。未修改的文档默认显示排版，按 `1` 可看源码。修改过的文档首次沿用普通文件的模式。Markdown 单独记录模式，切换时不影响其他文件。已删除的文件保留原有的差异查看方式。

模式保存在 `~/.local/state/rex-changes/` 下的 `preview-mode` 和 `markdown-preview`。若 `XDG_STATE_HOME` 是绝对路径，则使用 `$XDG_STATE_HOME/rex-changes/`。同一目录下的 `preview-layout`、`preview-rows`、`preview-columns` 分别记录布局、上下比例和左右比例。偏好设置由所有项目共用，不保存仓库路径或文件内容。

| 按键 | 模式 | 预览内容 |
| --- | --- | --- |
| `1` | File | 工作区当前文件，包含暂存之后的编辑，隐藏所有增删标记。已删除文件显示删除提示 |
| `2` | Diff（默认） | 只看改动块，上下各保留 3 行。点击行数两侧的减号和加号，或按 `[` 和 `]` 在 0 到 99 行之间调整。相邻上下文重叠时合并显示 |
| `3` | Full Diff | 显示完整代码，在原位置标出新增行和删除行，同时保留未修改部分 |
| `4` | Preview | 按 Markdown 排版阅读当前文档，支持标题、强调、列表、引用、代码块和表格。长行自动换行，过宽的表格按字段分行。 |
| `4` | Image | 图片默认按比例适应预览区域。按 Enter 放大或返回分屏，模式栏显示原始尺寸、格式和大小。 |

支持 PNG、JPEG、WebP、GIF、AVIF、TIFF 和 SVG。动图和多页图片只显示第一帧或第一页。单张图片上限为 16 MiB 和 4000 万像素。SVG 可以按 `1` 查看源码。图片有变更时可按 `2` 查看 Git 差异信息，已删除的图片预览 HEAD 中的版本。图片模式独立于文本预览偏好。

在 Preview 中点击带下划线的链接，可以用新标签打开仓库内的文件。已打开的文件会复用原标签。`#标题` 定位到对应章节，`#L20` 定位到源码第 20 行。目录链接优先打开目录下的 README，找不到时在目录树中展开。通过 Changed 访问未修改的文件时，筛选会自动切换到 All files。

本地链接仅查找当前仓库文件列表中的路径。点击图片链接或 `[Image · 说明]` 可在独立标签中预览仓库内的图片。预览文档时不会自动下载外部图片。点击 HTTP 或 HTTPS 链接时交给默认浏览器打开。

预览内容超过可见高度时，右侧显示滚动条。滚动鼠标、拖动滑块或点击轨道都可以移动到其他位置。模式栏右侧空间足够时显示当前范围和总行数，按当前标签排版后的行数计算。点双向箭头放大或返回分屏时会尽量保留阅读位置。

目录名统一加粗。无变更的目录显示为浅灰色，有变更的目录显示为浅蓝色，图标右下角带蓝点。任意层级子目录中的新增、修改、删除和重命名都会标记上级目录。折叠后标记仍然可见，跨目录移动时会标记仍在树中的新旧目录。演示中的 `locales` 没有变更，可以和 `src` 对比。

目录树和列表优先使用本机 Zed 的 Seti Icon Theme。面板读取 `~/Library/Application Support/Zed/extensions/installed/seti-icons` 下的文件名映射和 SVG，通过 sharp 在内存中转换并缓存。文件夹使用单独绘制的灰色线框图标。缺少主题或终端不支持 Kitty 图形协议时，文件图标回退到 Nerd Font 字形。

演示仓库的 `src/components` 同时展示五种文件状态。绿色的 `Avatar.tsx` 是新增文件，橙黄色的 `Badge.tsx` 有修改，浅灰色的 `Icon.tsx` 未修改，选中时会提亮。红色带删除线的 `LegacyAlert.tsx` 已删除，淡紫色的 `Tag.tsx ← Label.tsx` 表示文件由 `Label.tsx` 重命名为 `Tag.tsx`。

默认的 **All files** 目录树包含已跟踪、新增和已删除的文件。只有一个子目录且没有直接文件时，连续的普通目录会合并显示。未修改的跟踪文件预览暂存区版本，符号链接只显示目标路径。演示仓库默认选中 theme.ts。

Git 忽略的文件和目录用淡色显示。展开忽略目录时只加载下一层，文件计数和平铺列表只包含已加载的文件。忽略文件直接从磁盘预览，不进入 **Changed** 列表，也不计入增删行数。分享屏幕前请留意 `.env` 等本地配置中的敏感信息。

文件数量超过一屏时，初次打开只展开项目根目录和通往启动目录或指定文件的路径。点击目录后焦点留在该目录，再次展开时保留子目录的开合状态。窗格至少需要 28 列、7 行，低于 16 行时会直接展开预览。窗格高度达到 40 行时，文件列表每项占两行。展开和收起目录时，行距和预览区分界线保持不变。

文件行右侧显示增删行数，整行都可以点击。已有提交的仓库按当前工作区相对 HEAD 的净变化显示一份 Diff。已暂存和未暂存的修改会合并展示，彼此抵消时提示没有净变化。未跟踪的文件按新增文件预览。

| 操作 | 效果 |
| --- | --- |
| 点击左上角工作树名或按 t | 查看和[切换 Git 工作树](#切换-git-工作树) |
| 点击 View Diff 右侧的图标或按 v | 在目录树和列表之间切换，保留筛选、选中的文件和差异预览 |
| 点击目录行，或选中目录后按 Enter 或空格 | 折叠或展开目录，不改变暂存区 |
| 点击文件行、View File 或 View Diff | 打开文件。点击 Hide File、Hide Diff 或最右侧的 × 收起预览，保留已打开的标签 |
| `⌘F`、`Ctrl+F` 或 `/` | 在当前预览中查找。按 Enter 或 ↓ 跳到下一处，Shift+Enter 或 ↑ 跳到上一处，Esc 关闭搜索 |
| 在预览正文拖选，按 `c` 或 `Ctrl+C` | 复制可见文字，保留行间空行和缩进，跳过行号和 Diff 标记。松开鼠标不会复制。按 Esc 取消选区。无选区时 Ctrl+C 退出面板 |
| 在 Rex 预览正文拖选，按 `⌥⌘C` | 复制相对仓库根目录的路径和行号，多行如 `src/settings/notifications.ts:24-26`，单行如 `src/settings/notifications.ts:24`。Diff 优先使用修改后的行号，仅选中删除行时使用旧行号。没有选区时保留剪贴板内容 |
| 点击标签或按 `{`、`}` | 切换文件，文件树跟随定位 |
| 点击文件名旁的 × 或按 `w` | 关闭单个标签。关闭最后一个可见标签会收起预览 |
| 右键点击预览标签 | 关闭当前、其他、左侧、右侧或所有标签。Close Clean 只关闭未修改的已跟踪文件，Close All 也会关闭被筛选隐藏的标签 |
| 右键点击标签、文件或目录 | 复制绝对路径、相对当前工作树根目录的路径，或在 macOS 的 Finder 中定位 |
| `m` | 打开当前预览标签的菜单。收起预览后打开文件树选中项的菜单。用 ↑ ↓ 选择，Enter 确认，Esc 取消 |
| 点击预览标题栏右侧的双向箭头或按 Enter | 放大查看当前文件或差异 |
| 选中文件后按空格 | 打开或收起预览 |
| 按 f 或 Tab | 在 All files 和 Changed 之间切换，当前文件仍可见时保留预览 |
| 点击左上角筛选按钮 | 在 All files、Changed 中选择，也可以按上下键选择、Enter 确认、Esc 或点击外部关闭 |
| 点击顶部 Changes 或按 Esc | 退出放大视图，预览中按 Esc 回到纯列表 |
| 上下键、滚轮 | 上下键选择目录或文件，放大预览后滚动正文。滚轮只滚动所在区域，面板收到失焦通知后暂停响应滚轮 |
| PgUp 和 PgDn | 长预览按页滚动，没有长预览时按页浏览文件列表 |
| 点击或拖动右侧滚动条 | 独立滚动文件列表或预览正文。滚动文件列表时保持当前预览。 |
| 拖动底部滚动条、触控板横滑、Shift + 滚轮或左右键 | 在 File、Diff 和 Full Diff 中横向查看长行。行号和增删标记保持固定，正文放得下时自动隐藏横向滚动条。 |
| ?、r 或 q | 查看快捷键、刷新文件并重绘图标或关闭面板 |

聚焦时每两秒在后台检查一次，内容未变时跳过重绘。收到终端失焦事件后暂停，重新聚焦时立即检查。Files 显示全部文件数，Changes 显示变更文件总数。顶部显示相对 HEAD 的净增删行数，另计未跟踪文本文件。出现 ≈ 时部分文件无法统计。冲突和子模块请在外部处理。局部 Diff 每段最多显示 5000 行。文本模式每行最多 4096 个字符。File 和未跟踪文件的预览上限为 2 MiB，单次 Git 输出上限为 32 MiB。

## 验证

```sh
bun run check
bun test
bun pm pack --dry-run
bash -n install.sh
sh -n changes
sh -n scripts/demo.sh
```

测试运行在临时仓库中，验证审查前后的 Git 索引和工作区内容保持不变，覆盖特殊文件名、二进制文件、混合改动、重命名、删除和工作树隔离。界面测试使用 OpenTUI 测试渲染器验证鼠标、键盘、筛选、窗口缩放和行内高亮。

使用 [MIT 许可证](LICENSE)。

[更新记录](CHANGELOG.md) · [贡献指南](CONTRIBUTING.md) · [安全报告](SECURITY.md)
