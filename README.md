# stash-i18n

Stash 第三方插件汉化集（i18n）——只做**界面文案本地化**，不改动插件功能与数据行为。

> 自用汉化集：不发布 Discourse 论坛帖。功能问题、Bug 与维护反馈请直接找各插件上游作者。

## 包含插件

| 插件 | 版本 | 上游插件 | 说明 |
|------|------|---------|------|
| [oStatsI18n](./oStatsI18n/) | 2.5.0-1 | [O Stats](https://discourse.stashapp.cc/t/o-stats/4766/7)（sanjiswe） | 统计页 O 统计与观看时长追踪（含今日与本周、全部时间与纪录分区、O 日历与观看日历热力图、图片 O 时间、表现最佳排名、当日回顾时间线与会话、媒体库增长与页内设置弹窗），UI 文案跟随 Stash 界面语言（中文/英文） |
| [LockdownI18n](./LockdownI18n/) | 2.34.2-1 | [Lockdown](https://gitlab.com/allisless0/stash-plugins)（allisless0） | 把 Stash 锁在演员（或 2 至 4 人组合）/工作室/标签上直到脱身的「锁定游戏」（锁局），标签可挂在场景或演员上，对局中可打牌、含排行榜与身体数据，UI 文案跟随 Stash 界面语言（中文/英文） |
| [InsightsI18n](./InsightsI18n/) | 2.23.0-1 | [Insights](https://gitlab.com/allisless0/stash-plugins)（allisless0） | 统计页数据仪表盘：你/操作/库/文件与画质/元数据健康/收藏（装有 Movies Toolkit 时另有影片），另有图片统计与设置标签页（与 Stash 的「设置 → 插件」同一份配置），UI 文案跟随 Stash 界面语言（中文/英文） |
| [AscensionI18n](./AscensionI18n/) | 1.4.1-4 | [Ascension](https://github.com/Servbot91/Sakotos-Stash-Repo)（Servbot91） | 演员与场景的评级/分档系统（对决）：基于 Elo 引擎实时对战评分并给出 S~F 分档，含对决、排位、冠军、场景四种模式，UI 文案跟随 Stash 界面语言（中文/英文） |
| [XenithI18n](./XenithI18n/) | 3.2.1 | [Xenith](https://github.com/gq1869/stashapp-xenith)（gq1869） | 演员与场景的 Elo 对决评分与排行榜（争锋）：含对决、车轮战、挑战冠军三种模式，UI 文案跟随 Stash 界面语言（中文/英文） |
| [CollapsablePluginSettingsI18n](./CollapsablePluginSettingsI18n/) | 0.12.4-1 | [Collapsable Plugin Settings](https://github.com/Jacksyy420/Stash-Plugins)（Jacksyy420） | 让「设置 → 插件」与「设置 → 任务 → 插件任务」的插件分组可全部折叠 / 全部展开、可设默认状态、可排序，并可用滑块代替启用/禁用按钮；滑块开启时其左侧带删除图标，可卸载通过插件源安装的插件（需 Stash 自身支持分组折叠），UI 文案跟随 Stash 界面语言（中文/英文） |
| [OCheevsI18n](./OCheevsI18n/) | 0.3.0-1 | [O Cheevs](https://discourse.stashapp.cc/t/o-cheevs/19027)（sanjiswe） | 成就系统：按首次启用时的 Stash 总数起算，追踪观看时长 / O 数 / 观看视频数三类成就，分普通至传说五档，达成弹提示，含独立成就页面与顶栏奖杯入口，进度存盘于插件目录，UI 文案跟随 Stash 界面语言（中文/英文） |
| [TasksToolkitI18n](./TasksToolkitI18n/) | 0.11.1-1 | [Tasks Toolkit](https://discourse.stashapp.cc/t/tasks-toolkit/19700)（allisless0） | 把 Stash 自己的任务（扫描、生成、识别、自动打标签、备份）与各工具包的只读扫描集中到一处：例程优先、Autopilot 填补空闲时间、固定顺序的安全队列、设置标签页（守卫 / Autopilot / 调度器）、按天/星期运行、只扫变化的文件夹、调度器守护进程、任务查看与最近 200 条历史，UI 文案跟随 Stash 界面语言（中文/英文） |

## 安装

### 通过插件源安装（推荐）

在 **Stash → 设置 → 插件 → 可用插件 → 添加源** 中添加统一插件源，从列表中选择本仓库插件安装：

```
https://k6cc.github.io/stash-plugins/plugins/main/index.yml
```

### 手动安装

从 [Releases](https://github.com/k6cc/stash-i18n/releases) 下载 `<插件>-vX.Y.Z.zip`，解压到 Stash 插件目录，zip 内文件放入以插件名命名的子目录。

- **Windows**: `%USERPROFILE%\.stash\plugins\`
- **Linux/macOS**: `~/.stash/plugins/`

## 与上游的关系

- 汉化版是上游插件在**文案层**的本地化分支，功能逻辑沿用上游实现；版权归上游作者，各插件目录内附上游 LICENSE
- 上游发布新版本后，本仓库在对应插件目录内按上游变更跟进同步：基线记账见 [UPSTREAM.md](./UPSTREAM.md)，增量查看用 `scripts/upstream-diff.ps1`
- 每周由 `upstream-watch` workflow 自动检测上游新提交并开 issue 提醒同步
- 与上游原版是否可共存，以各插件目录 `README.md` 的说明为准

各插件的详细说明见对应目录下的 `README.md`。

## License

各插件版权归上游作者所有。上游为 AGPL-3.0 等许可证时，许可证全文随对应插件目录一并附上（如 [oStatsI18n/LICENSE](./oStatsI18n/LICENSE)）。
