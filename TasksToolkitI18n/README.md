> v0.11.1-1：基于 allisless0 的 Tasks Toolkit 插件（中文名「任务工具包」）的多语言（中/英）重构版，UI 文案跟随 Stash 界面语言；已同步上游 0.11.1（Autopilot 会整理：打标签、补空字段、生成预览与封面、清理生成文件，配合 Archive Toolkit 时归档 Ready 场景且永不覆盖你写的内容；例程可复制；被 Stash 重启打断的例程在 6 小时内恢复时接着跑剩余步骤，否则页面提供「运行剩余步骤」；整目录移入时整目录扫描；共享 Suite Data 客户端更新）。

# TasksToolkitI18n

把 Stash 自己的任务（扫描、生成、识别、自动打标签、备份）和各工具包的只读扫描集中到一处（Tasks Toolkit 的汉化版，中文名「任务工具包」）。汉化版只改界面文案，功能与数据行为沿用上游。

## 依赖

- Stash 0.27 或更新版本
- Stash 服务端需要 Python 3（官方 Docker 镜像自带），用于在 Stash 内运行的例程、针对新增内容的 Auto tag 以及工具包扫描；调度器需要 Linux 上的 Stash（如 Docker），页面本身不依赖它
- 可选：Suite Data（推荐，例程、历史、运行器与限制会存入它的数据区，多标签页/多设备共享）；各工具包（Performers / Scenes / Studios / Tags / Galleries / Movies / Markers / Archive Toolkit）按各自的版本决定哪些扫描可用
- Stash 界面语言为中文时显示中文，否则英文（i18n 桥接失败降级英文）

## 安装

复制 `TasksToolkitI18n` 文件夹到 Stash 插件目录，重启 Stash。顶栏右侧「统计」旁出现「任务」按钮，打开 `/taskstoolkit` 即为插件页面（总览 / 例程 / 运行中 / 设置四个标签页，设置在最后，齿轮图标，按键 4）。

## 两种自己运行的方式

- **例程**：严格按你设定的步骤、在你设定的时间运行，永远优先。
- **Autopilot**：填补例程之间的空闲时间，自行判断该做什么维护。

总览会把两者并列显示：下一个例程，以及 Autopilot 正在做什么。在有任何东西自己运行之前，顶部会出现一段简短的 **Get set up** 清单，说明下一步做什么（先开 Stash 的调度器，再开 Autopilot 或某个例程）。标签页旁的 **Settings** 集中放守卫（同一时间只跑一个重任务、有场景播放时暂停、Stash 队列里最多排几项、重活只在夜间）、Autopilot 的夜间开关和 Stash 的调度器。

## Autopilot

开关在总览上，也在顶栏「任务」按钮旁（手机端底栏也有）。**打开**：Stash 会自行逐项做完维护，一次一项，各自到点执行，并等待 Stash 队列空出、等正在到点的例程先跑：

| 任务 | 频率 |
|---|---|
| 扫描新文件 | 每 6 小时 |
| 封面与 phash（含标记预览）、Auto tag | 每天，以及每次扫描之后 |
| 识别（安全版，只填空字段） | 每天 |
| 各工具包只读的扫描（不含 Scenes Toolkit 的扫描）、Scenes Toolkit 的「查找已更新的场景」 | 每周 |
| Archive Toolkit 的扫描 | 每天 |
| Archive Toolkit：归档 Ready 场景（干净的那些，允许复制到另一个挂载点；需 Archive Toolkit 0.2.3 与 Suite Data） | 每天，以及每次归档扫描之后 |
| Suite Data 备份 | 每天 |
| Stash 数据库备份 | 每周 |
| 预览与雪碧图（含标记预览） | 每天 |
| 清理生成的文件、优化数据库 | 每月 |

失败的任务会在 **6 小时**后重试。在 Autopilot 的列表（总览上的 **What it does**）里取消勾选某一项，即可把它排除在外。

例程到点时，如果 Autopilot 正在做某项任务，该项会让路：正在跑的扫描、生成、Identify、Auto tag 或工具包的只读扫描会**停下，并在例程结束后接着跑**；写入类任务（备份、归档）先做完。

Autopilot 会新增和整理：打标签、补空字段、生成预览与封面、清理生成的文件，配合 Archive Toolkit 时还会**把 Ready 场景的文件移入媒体库**（在 Archive Toolkit 的历史里可撤销）。它永远不会覆盖你写好的内容；不想跑哪项，就在 **它会做什么** 列表里取消勾选。Scenes Toolkit 的扫描可能会保存（它页面上开着 **Save by itself** 时），所以 Autopilot 会跳过这一项；想按定时运行，就把它放进例程。

**关闭**：Stash 交还给你。正在运行的任务会停下，Stash 队列里的扫描、生成、Identify、Auto tag 和工具包扫描会被清空；任何会写入你数据的任务（工具包保存、归档、撤销、优化、备份）会留到做完，Autopilot 自己的归档会在当前场景结束后停下。例程的任务永远不会被打断，你的例程仍按各自的时间运行。Stash 无法暂停任务，所以被停下的那项会在你重新打开时**先跑并跳过已完成的部分**。

关闭后它会一直保持关闭，直到你再次打开。若希望它自己恢复，可在设置里勾选 **「如果我关掉它，01:00 会自动重新打开」**（默认关闭）：它会在你关闭至少一小时后的第一个 01:00 自动打开。这需要 Stash 的调度器（见下），也就是 Linux 上的 Stash（如 Docker）。这个开关对所有设备是同一个。

0.9.0 之前，打开 Autopilot 会关掉你的定时例程。若仍有那时被关掉的例程，例程页会提供 **Turn them back on**。

## 起始例程

新安装会带三个例程，全部**关闭**：Overnight（每天 02:00：新文件、封面与 phash、Auto tag、预览、备份）、Weekly catalogue check（周日 03:00：Identify、工具包扫描、数据库备份）、Monthly tidy-up（每月第一个周日 05:00：清理生成的文件、优化、数据库备份）。可打开、编辑或删除。例程与 Autopilot 配合工作：例程按自己的时间，Autopilot 填补其间的空闲。

## 总览

媒体库需要什么，来自快速计数（不做任何逐项查询）。计数先显示；其余（识别设置、各工具包上次扫描、上次备份、自动打标签的计划）随后各自到货再填充，各工具包的结果只在总览可见时请求（保留 10 分钟）。

顶部一行说明现在在跑什么（含进度），或有多少件事可以立即做，并配一个 **Run them** 按钮。

- **To do now**（安全：只新增或只读取）：每项一行，带勾选、耗时与 Run；箭头展开它的说明。**Scan library for new files** 恒在列表中，显示上次扫描时间并自带 Run（上次扫描超过 6 小时才默认勾选，于是 Run them 会先跑它；更近则只列出、不勾选，你可以自己勾）。它**只扫自上次此类扫描以来有变化的文件夹**（第一次会完整遍历整个媒体库一次；没有变化就不扫描）；其详情里的 **Whole library** 回到 Stash 的完整遍历，仍然只处理新增和有改动的文件；为缺少封面/phash 的场景补齐、为能按指纹匹配到 stash-box 的场景做 Identify、在有新场景后自动打标签（只扫上次 Auto tag 之后新增内容所在的文件夹，且只用这些路径里找到的演员、工作室与标签名；第一次取最近 7 天；体量大时分批依次运行；没找到名字就不运行）、过期的工具包扫描，以及 Scenes Toolkit 0.14.0 起的 **Scenes Toolkit: find updated scenes**（向你的 stash-box 询问已关联场景的记录有何变化，并在它的 Update 标签页列出差异；只读取，应用仍在那边）、Suite Data 备份和数据库备份。每项都有勾选与 Run。
  **Run them** 按此顺序入队：扫描、生成、识别、自动打标签、工具包扫描、备份。
- **Best left for tonight**（折叠）：预览与雪碧图、优化数据库，以及任何会超过一小时的安全步骤。可加入今晚或某个例程。
- **Needs you**（折叠）：会写入、合并或删除的东西（工具包上次扫描找到、等待保存的结果；你自己那套会覆盖字段的识别设置）。它们链接到各自的页面供你核对；Tasks 从不运行它们。Scenes Toolkit 0.11.0 起，**Add missing performers to linked scenes** 也在这里：它打开 Scenes Toolkit 的 Fill 标签页，规划只读、保存才写入。

### 安全识别

只用带 phash 且尚未关联 stash-box 的场景，按指纹一对一匹配，只填空字段，只添加你已有的演员、工作室与标签；不覆盖、不创建、不动封面与「已整理」。使用自己设置的识别仍由你在 Stash 里启动。

## 例程

步骤来自安全目录，可按定时（每天、选定的星期几、每周、每月第一个指定星期几）或手动运行；可仅在 Stash 空闲时运行；有场景播放时暂停；某步失败时停止或继续。**Recommended for your library** 会设置 Nightly、Weekly、Monthly 和 After adding files。

除 Stash 自己的任务和工具包扫描外，例程还能运行：

- **Archive ready scenes**（Archive Toolkit 0.2.3 起），标记为 **Moves files**：上次归档扫描中干净且标记为 Ready 的场景，每次运行最多一批，每次移动都能在 Archive Toolkit 的历史里撤销，与 Autopilot 的做法相同。请放在 Archive Toolkit 的扫描之后。
- Scenes Toolkit 的只读计划：**plan missing performers**（0.11.0）、**find disagreements**（0.23.0）和 **plan links from another stash-box**（0.26.0；用它 Links 标签页上最后选择的 stash-box，否则用 FansDB）。它们读取每个已关联场景的 stash-box 记录并只列出；你在各自的标签页里核对并保存。仅限例程：Autopilot 与总览会跳过它们。
- 其他插件提供的任务，例如 Downloads Toolkit 的 **Check downloads** 与 **Find releases**。

**What Scan looks at**（含 Scan new files 的例程里）：整个媒体库，或只扫你列出的文件夹（比如一个 Downloads 文件夹；每个都必须在 Stash 的某个媒体库文件夹内）。**Only what is new since the last scan**：每次扫描前，Tasks 找出自上次以来有变化的文件夹，只把那些交给 Stash，在大媒体库上快得多。第一次会完整扫描一遍；整个移入的文件夹会整个扫描。若文件在原处被替换而所在文件夹没变，就会被漏掉，所以留一个偶尔扫整个媒体库的例程。

例程可以这样运行：

- **在 Stash 里（自行运行）**：Tasks 的调度器，是它的 Python 部分在 Stash 容器内启动的小后台进程，到点执行，无需打开浏览器。无需设置：打开任意 Stash 页面都会启动调度器（已在运行时立即应答），Stash 的「设置 → 任务」里的 **Start scheduler** 任务也会。每步之前等待 Stash 队列为空，然后跟踪到任务结束；Stash 不回应时会停止该次运行，并留下页面可显示的记录（「Last run in Stash ...」），步骤也会进历史。例程与总览会显示「Scheduler running since ... · next: Nightly tonight 02:00」，或显示「未运行」并带启动按钮。若例程的时间在调度器未运行时过去（比如 Stash 夜里重启），调度器重新启动后、迟到 6 小时以内仍会补跑；更晚则记为错过，等下一个时间。被别的例程一直挡着的例程无论多晚仍会运行。被 Stash 重启打断的例程，若 6 小时内 Stash 恢复，会接着剩下的步骤继续；否则任务页会说明，并提供 **运行剩余步骤**。开着「重活只在夜间运行」时，夜间例程若只能等到白天轮到，它的重步骤会等到下一个夜晚。时间用浏览器的时区，在页面打开时交给调度器。
- **本浏览器**：需要开着 Stash 标签页。到点时没有标签页打开，Tasks 会在你下次打开 Stash 时询问是否运行。若你的 Stash 有登录，长期没人操作的标签页会停止读取 Stash（见下），所以在你离开期间到点的例程会等待并在你回来时询问；想让它夜里照常跑，就改到「在 Stash 里」运行。

唯一的限制：Stash 没有插件启动钩子，所以 Stash 或其容器重启后，调度器要等第一个打开的 Stash 页面。若 Stash 可能在没人打开页面时重启，例程页的 **Keep it running after restarts (optional)** 会给出用于 Unraid User Scripts 或 cron 的小脚本，每小时请求一次调度器。Stash 看不到「有场景播放」，所以该守卫只适用于浏览器例程；其他守卫对两者都生效。

调度器在有 API key 时用 Stash 自己配置里的 key 登录（设置 → 安全），否则用启动它的页面会话，而 Stash 默认一小时后结束该会话：若你的 Stash 有登录，请建一个 API key，好让夜间运行能登录。

工具包的扫描也在那里运行：每个工具包在服务端按自己页面上最后保留的选项规划扫描（Performers Toolkit 0.18.0、Scenes Toolkit 0.10.0、Galleries Toolkit 0.6.0、Studios Toolkit 0.4.0、Tags Toolkit 1.7.0、Movies Toolkit 1.6.0 或更新；旧版本会跳过并说明要更新）。每个在 Stash 的「设置 → 任务」里也有自己的任务（如「Scan performers」）。Scenes Toolkit 的 **find updated scenes** 也以同样方式在那里运行（它的任务是「Find updated scenes」，需 Scenes Toolkit 0.14.0；旧版本会跳过并说明）。

其他插件可以把自己的一个任务交给这里：它会和工具包扫描并列出现在总览、例程编辑器和推荐的每周例程里，并按那个插件的 Stash 任务执行（本浏览器、Stash 调度器、服务器脚本三种通道都行；对方插件没装时跳过并说明原因）。给插件作者：把 `{ id, name, icon, task, minVersion }` push 进 `window.TasksToolkitKits`（数组，Tasks Toolkit 加载前后都可以）；`id` 是插件 ID、`task` 是它 manifest 里的任务名，各 1–40 位字母数字与中间空格；`minVersion`（可选）是第一个带该任务的版本。

## 运行中

正在运行的任务含进度、剩余时间与停止（空闲时说明下一项是什么）；Stash 队列（只能停止，Stash 无法重排）和 Tasks 内等待的项（上移、下移、暂停、移出、全部暂停），各自在有内容时才显示；最近 200 个任务的历史（不论谁启动），可按来源与结果筛选（先显示 10 条，可再显示更多）；最近 30 天各插件耗时，折叠显示。

## 保持 Stash 响应

Tasks 自己持有步骤，一次只向 Stash 发送一项（可在 Settings 里改）：Stash 队列最多同时 3 项、同一时刻只跑一个重任务、本浏览器有场景播放时暂停例程、可选只在 01:00–08:00 跑重任务（调度器也遵守这一条）。每个浏览器只有一个标签页负责发送；队列与历史在安装 Suite Data 时由它保存，其他标签页与设备看到的是同一份。

隐藏的标签页不再向 Stash 队列发问，只有正在发送任务的那个例外（每 30 秒）。页面打开时，有任务在运行或等待则每 10 秒读一次数据，否则 30 秒；页面隐藏时每 5 分钟。后台保存失败（历史、例程计时器、Autopilot 的保持、起始例程、自动打标签或扫描新文件进行到哪）会弹出提示。

Autopilot 的开关随调度器的应答从服务端读取：任意 Stash 页面加载时与打开任务页时各读一次，之后在任务页打开、开关为开或有任务在跑时每 30 秒读一次，其余情况每 5 分钟一次（隐藏的标签页从不读）。自己拨动开关时立即生效。

**你的登录仍会到期。** Stash 每次请求都会续期登录，一个一直读取的页面会把你一直留在登录状态、超过「设置 → 安全 → 最大会话时长」。所以有登录的 Stash 上，本浏览器任一 Stash 标签页在这段时长的一半内没有鼠标、键盘、滚动或聚焦（最多 10 分钟，至少 1 分钟），Tasks 就停止读取（不读队列、不读数据、不启动例程、不发下一步）。正在跑的那一步仍会盯到结束，下一步等你回来；动一下鼠标或按任意键立刻恢复。没有登录的 Stash 不会停。Stash 里的调度器与服务器脚本不受影响：它们用 API key，不用浏览器登录。

## 键盘

`1` `2` `3` 切换标签页，标签页会写进地址（`?tab=routines`、`?tab=viewer`），链接或刷新都落到同一页。例程编辑器里 `Enter` 保存、`Esc` 关闭、`Alt+Up` / `Alt+Down` 移动步骤；`Tab` 只在打开的编辑器或脚本窗口内循环，关闭后回到打开它的那个按钮。

## 文件说明

| 文件 | 说明 |
|---|---|
| TasksToolkitI18n.js | UI 主逻辑与运行时注入的样式（含中英文案，插件 ID 为 `TasksToolkitI18n`） |
| TasksToolkitI18n.py | Python 后端（notes 上报、Auto tag 分批、调度器守护进程、Autopilot、扫描范围记录） |
| TasksToolkitI18n.yml | 插件定义（`Start scheduler` / `Stop scheduler` 两个任务） |
| LICENSE | 上游 MIT 许可证（本目录为上游派生） |

运行时生成的调度器状态、日志与扫描范围记录位于 `plugin-data/TasksToolkitI18n/_server/`（`scheduler.pid`、`scheduler.log`、`scan.json` 等）。

## 上游同步

- 本目录是 [allisless0/stash-plugins](https://gitlab.com/allisless0/stash-plugins) 的 `plugins/TasksToolkit`（MIT）在**文案层**的本地化派生，功能逻辑沿用上游实现，版权归上游作者
- 上游发布新版后的同步流程与基线记账见仓库根 [UPSTREAM.md](../UPSTREAM.md) 与 `scripts/upstream-diff.ps1`
- 上游插件讨论帖：<https://discourse.stashapp.cc/t/tasks-toolkit/19700>

## 注意事项

- 与上游原版 Tasks Toolkit **不要同时启用**：两者注册同一个页面路由 `/taskstoolkit`，并在顶栏同一位置放按钮；并存会出现重复按钮与路由冲突。若要切换，先停用其中一个再启用另一个
- 插件 ID、Python 文件名、`plugin-data/<ID>/_server/` 下的调度器状态、日志与 `scan.json`、localStorage 键（`TasksToolkitI18nLock` / `…Playing` / `…View` / `…Prefs` / `…Ap` / `…Active`）均以 `TasksToolkitI18n` 命名，与上游原版各自独立，不会互相杀进程或抢状态文件
- 版本号采用「上游版本-汉化修订号」：上游 0.9.3 → 本仓库 0.9.3-1
