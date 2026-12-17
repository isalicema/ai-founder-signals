# Changelog

## Unreleased

### 新增

- 新增 `Latent Space`、`Sequoia Capital` 两个 YouTube 主频道，以及 `The Pragmatic Engineer`、`No Priors`、`Lightspeed Venture Partners`（仅 `The Investment Memo`）、`The MAD Podcast` 四个官方播放列表；六者均保留 `purity=0.5` 的逐条准入。
- Feed 卡片新增只读“已有档案”角标：提示同人物或具体产品已有的归档笔记，并可通过现有 vault 配置跳转 Obsidian；同信源、时间相近的长短内容会显示保守的“全集已收藏”提示，不改变评分、排序或操作状态。
- 将原 `Y Combinator` 信源正名为 `YC Root Access`，并新增独立的 Y Combinator 官方 YouTube 主频道；两者继续按 `purity=0.5` 逐条准入。
- YouTube 官方 Feed 请求失败、超时或无效时，使用 `yt-dlp` 在原频道或播放列表范围内读取最近 30 条公开元数据；备用路径不下载音视频，也不生成日期。
- 将原 `a16z` 信源正名为 `a16z Deep Dives`，并新增独立的 `a16z Podcast` 官方 YouTube 主频道；主频道混合长访、圆桌和短切片，继续保留 L2 逐条判断。
- 新增 `David Senra` 官方完整访谈 YouTube 播放列表信源；不订阅混有切片的频道全量 Feed，并保留 L2 身份判定。
- 新增 `20VC` 官方 `Full Episodes` YouTube 播放列表信源；避开频道全量 Feed 中的 Shorts 与切片，并保留 L2 身份判定。
- 新增 `Sources with Alex Heath` 官方 Podcast RSS；沿用通用播客适配器并保持 L2 身份判断，首次运行不回灌旧节目。

### 调整

- L2 准入将开源 AI 项目的创建者、维护者和有持续核心责任证据的核心贡献者纳入目标人物；普通使用、宣传赞助、零星修改、一般贡献者署名及二手解读仍不通过，历史 `is_founder_interview` 字段保持兼容。

### 修复

- Worker 启动时会先探测数据库，并对每日发现入队中的已知暂时性连接错误最多尝试 3 次（5 秒 / 15 秒退避）；每次使用新连接，永久或未知错误立即失败，错误日志只保留白名单分类码与重试元数据。
- 只有在发现完成且所有新任务成功入队后才推进信源检查时间；发现或入队失败会保留旧水位供下一轮重试。
- 修复公开工具在项目目录包含空格时无法加载 `.env.local` 的问题；现在会先将 file URL 解码为本地路径。
- 修复“喜欢 / 不喜欢”只在当前页面生效的问题：现在会从反馈事件中恢复每条信号最后一次明确偏好，刷新后仍保持选中状态。

## 1.2.1 - 2026-09-10

### 调整

- Signal Stream 收录所有达到基础质量线的未读内容，并在同一分档内按质量分从高到低排列。
- 高亮信号改为固定 `tier_score >= 0.65` 的稀缺质量标记，不再自动补足每日前三条。
- “👍 喜欢 / 👎 不喜欢”只记录明确个人偏好，不改变算法高亮、质量分、已读状态或页面位置。
- 低分内容可恢复为普通信号并记录为 `restored`；恢复后是否高亮仍由固定质量线决定。

### 升级说明

- 数据库模式需应用 `supabase/migrations/20260909170649_add_dislike_feedback_signal.sql`，以允许 `like`、`dislike` 和 `restored` 反馈值。

## 1.2.0 - 2026-09-09

这是 AI Founder Signals 的首个正式 GitHub Release；此前的公开迭代没有单独打 tag。

### 新增

- 深看历史面板：集中查看所有标记过深看的信号，不受未读收件箱清空影响。
- 历史搜索与状态筛选：区分有笔记、待处理及已处理但尚未关联的记录。
- 可选 Obsidian 跳转：通过 vault 名称和笔记相对路径打开本地分析笔记。
- 复古与极光两套历史面板界面，以及对应的公开演示截图。

### 调整

- 缩小极光皮肤中历史入口的辅助文字，保持概览数字的视觉主次。
- 修复加载状态标题在视口中的布局边界。
- 公开示例和文档改用中性 vault、笔记路径与工作流称呼。

### 升级说明

- 依次执行 `supabase/migrations/20260909090000_add_obsidian_path.sql`。
- 如需本地 Obsidian 跳转，在 `.env.local` 设置 `AFS_OBSIDIAN_VAULT_NAME`。
- 不配置 Obsidian 时，深看历史和归档状态仍可正常使用。
