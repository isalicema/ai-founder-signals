# AI Founder Signals
当前公开版本：[v1.2.1](https://github.com/isalicema/ai-founder-signals/releases/tag/v1.2.1)

AI 创始人与开源 AI 核心贡献者的一手内容探测器。每天自动扫 32 个启用信源 →
判定是不是目标人物本人的实质分享 →
生成摘要卡片 → 你三十秒扫完，挑出想深看的。标记过的条目会进入深看历史，
归档后还可以关联到本地笔记。

开源 AI 项目的创建者、维护者和核心贡献者可以作为目标人物；需要有明确项目角色，
或持续负责核心模块、架构、合并审核等实质证据。普通使用、推广赞助、零星修改和一般
贡献者署名不会因此通过准入，且仍须是本人一手、包含实质内容的分享。

**它只负责「发现」**：把值得一看的访谈摆到你面前。深读、提炼、归档是下一步，
交给你自己的 agent 和笔记系统（见下）。

## 两套皮肤

同一份内容，两种读法。右上角一键切换，选择记在浏览器本地。

### 复古 —— 报纸排版

衬线大标题、硬边分隔、油墨橙。信息密度高，像早报头版。

![复古皮肤首页，概览区包含深看历史入口](docs/screenshots/feed-editorial.png)

### 极光 —— 玻璃拟态

无衬线、荧光绿高亮、渐变封面、圆角卡片。松弛一些，适合长时间扫读。

![极光皮肤首页，概览区包含深看历史入口](docs/screenshots/feed-aurora.png)

> 截图用的是仓库自带的演示数据（`AFS_FEED_DATA_MODE` 不设为 `database` 时就是这个），
> 所以你 clone 下来第一眼看到的就是这个样子。

## 深看历史

概览区的「深看历史」会保留所有标记过 `◇ 深看` 的信号，不受未读收件箱清空影响。
面板支持按人物、公司或主题搜索，并区分「有笔记」「待处理」两种状态。

| 复古皮肤 | 极光皮肤 |
|---|---|
| ![复古皮肤的深看历史面板](docs/screenshots/history-editorial.png) | ![极光皮肤的深看历史面板](docs/screenshots/history-aurora.png) |

下游 agent 完成分析后，可以用 vault 相对路径回写关联：

```bash
afs queue done <item-id> "Research Notes/<note>.md"
```

再在 `.env.local` 配置 `AFS_OBSIDIAN_VAULT_NAME`，历史面板就会生成本机
`obsidian://open` 跳转。AFS 只保存笔记的相对路径，不读取或上传笔记正文；
不使用 Obsidian 时，这个字段和配置都可以留空。

Feed 卡片会只读对照已归档且已经关联笔记的历史，在同一人物或具体产品已有积累时显示
“◇ 已有 N 篇”，点击可直接打开对应的 Obsidian 笔记。若同一信源在 21 天内出现明显
更短的相关内容，还会提示“全集已收藏”；这是辅助查重的启发式提示，不代表已经证实为
同一场访谈，也不会改变评分、排序、已读状态或深看操作。

---

## 🤖 如果你是被丢进这个仓库的 AI 助手

按用途读，别通读：

| 任务 | 读这份 |
|---|---|
| **把它跑起来** | **[SETUP.md](SETUP.md)** — 5 步，每步带验证命令。不确定缺什么就跑 `./scripts/afs doctor`，它会逐项告诉你下一步 |
| **处理「深看」队列**（用户说「处理收藏队列」时） | **[docs/ARCHIVE-QUEUE.md](docs/ARCHIVE-QUEUE.md)** — 执行步骤、笔记质量标准，以及一条不能忽略的 provenance 规则 |
| **自定义信源、判定或排序** | **[部署指南：改成你自己的](SETUP.md#改成你自己的)** — 配置入口与需要保留的设计约束 |

⚠️ **`docs/ARCHIVE-QUEUE.md` 是需要主动交给 agent 的那一份。** feed 只把条目放进队列，
消费队列的那一半仓库不提供——归档到哪儿取决于用户用什么记笔记。
那份文档写明了怎么接。

---

## 现状

每天 06:00 自动跑（launchd），`localhost:8166` 随时可看。
32 个启用信源全部可跑，全量测试全绿，成本约 **$1/月**（DeepSeek）+ Supabase 免费档。

YouTube 发现默认读取官方 Atom Feed；当请求失败、超时或返回无效 Feed 时，会在相同
频道或播放列表范围内用 `yt-dlp` 读取最近 30 条公开元数据。备用路径不会下载音视频，
也不会猜测发布日期；发现或任务入队未完整成功时，不推进增量检查时间，下一轮仍会重试。

Worker 启动时会先探测数据库。若探测或每日发现入队遇到已知暂时性连接错误，会使用
新连接按 5 秒、15 秒退避有限重试，最多 3 次；永久或未知错误立即退出。重试只覆盖
幂等的启动 / 入队阶段，不会重跑已经开始的内容处理循环，错误日志也不会输出异常原文、
查询参数或连接信息。

部署与自定义说明见 [SETUP.md](SETUP.md)，公开版本变更见 [GitHub Releases](https://github.com/isalicema/ai-founder-signals/releases)。

```bash
afs doctor   # 检查还缺什么（新环境先跑这个）
afs open     # 打开 feed
afs run      # 立刻抓一次，不等 06:00
afs queue    # 收藏队列 list / done
afs fetch    # 取某条完整正文，给深读用
afs logs     # 跟踪 worker 日志
```

## 一天里发生什么

```
06:00  worker  每个信源只取「上次检查之后」的新内容
         └─ 准入三层漏斗：信源先验 → 标题规则 → LLM 兜底
              ├─ 不通过 → 入库折叠，不抓正文、不花摘要钱
              └─ 通过   → 抓正文 → 摘要 → 分档 → 入库
随时   打开 feed 扫未读，点「◇ 深看」标记想深读的
稍后   afs queue list → 深读归档 → afs queue done <id> "Research Notes/<note>.md"
```

## 代码结构

```
src/pipeline/     准入判定（三层漏斗）、分档打分、人物公司归一化
src/adapters/     RSS / 播客 / YouTube / 配置化 JSON API / 通用 HTML
src/llm/          供应商抽象（DeepSeek 默认）、判定、摘要、引文守卫
src/worker/       SKIP LOCKED 队列、临时区生命周期、抓取与分析编排
src/feed/         视图模型、查询、筛选与交互状态
src/db/           Drizzle 五表 schema
prompts/          L2 判定 + 摘要 prompt
supabase/         可重放 migration（含默认拒绝一切的 RLS）
deploy/           launchd 模板，`afs install` 按实际路径生成
```

## 开发

```bash
npm ci
npm test          # Vitest，当前 196 项
npm run typecheck # tsc --noEmit
npm run lint
npm run build
```

配置见 `.env.example`。数据库迁移以 `supabase/migrations/` 为事实来源，
Drizzle schema 用于应用侧类型与查询。

> 本项目只监听 `127.0.0.1`，没有登录态——**不要暴露到公网**。
> 数据库那层已开 RLS 拒绝一切（PostgREST 读不到），但 Web 服务本身没有认证。

---

## 反馈

- **用不起来 / 报错** → 先跑 `./scripts/afs doctor`，它会逐项告诉你缺什么；
  仍然卡住就开 [Issue](https://github.com/isalicema/ai-founder-signals/issues)，
  **把 doctor 的输出贴上**（它不含任何密钥）
- **想加信源 / 改判定规则** → 直接 fork 改，`src/db/seed/sources.ts` 和
  `prompts/` 就是给你改的
- **其它** → 也开 [Issue](https://github.com/isalicema/ai-founder-signals/issues)

都走 Issue：答案留在公开的地方，下一个遇到同样问题的人能搜到；
邮件是一对一的，答一次只帮到一个人。

---

## License

[MIT](LICENSE)

Made by Machiwhale Studio
