import { z } from 'zod';
import type { AdmissionCheck, LlmJudge } from '../pipeline/admission/index.js';
import { completeJsonValidated, type UsageLedger } from './provider.js';

const AdmissionSchema = z.object({
  is_founder_interview: z.boolean(),
  confidence: z.number().min(0).max(1),
  reject_reason: z.string().optional().default(''),
});

/**
 * 与 prompts/admission-l2.md 保持一致。改这里必须同步改那份文件。
 *
 * ⚠️ DeepSeek 的 JSON 模式要求 prompt 里出现 "json" 字样并给出格式示例，
 *    否则可能返回非 JSON 或空内容（官方文档明确提示）。
 */
const SYSTEM = `你在判断一条内容是否为「科技创业者或开源 AI 核心贡献者的一手实质分享」，并以 json 格式输出结果。

判定标准（四条必须同时成立）：
1. 主要表达者的身份满足下面任意一类：
   - 科技创业公司的创始人、联合创始人，或在创始阶段有决定性作用的人；
     ⚠️ 不要裁定这家公司「算不算 AI 公司」。信源本身已经做过领域过滤，
     当下的开发者工具、基础设施、SaaS 公司也属于目标范围。
   - 开源 AI 项目的创建者、维护者（maintainer）或核心贡献者（core contributor）。
     必须有明确的项目角色，或有证据表明本人持续负责核心模块开发、架构设计、合并审核等关键工作。
     即使本职是开发者体验或社区工作，也要按实际贡献判断。
     普通用户、宣传推广者、赞助方、只做零星小修改的人，或仅有一般贡献者署名的人，都不因此入选。
   不按人名、项目或频道硬编码放行。
2. 内容形式是对谈/访谈/自述，符合上述身份的人本人有较大篇幅的第一人称表达；
3. 包含产品、技术、商业、组织、行业或个人经历方面的实质信息；
4. 是一手内容，不是对别处访谈的二手转述、编译或解读。

明确排除：融资新闻、产品发布通稿、财报、榜单、盘点、招聘；分析师/记者的行业评论；
对访谈的二手解读（如「XX 访谈的十个要点」）；目标人物只是被引用一两句的报道；
仅使用、宣传或赞助某个开源项目，以及没有核心责任证据的一般贡献。

两条重要倾向：
- 不认识这个人、没听过这家公司或项目，都不是拒绝的理由。只判断「是否符合上述身份 +
  是否为本人一手实质分享」，不判断这个人有没有名气。
- 不确定时倾向通过。漏掉一场真访谈的代价，远大于混进一条无关内容的代价。

只输出 json，不要任何其它文字。格式示例：
{"is_founder_interview": true, "confidence": 0.82, "reject_reason": ""}

is_founder_interview 是历史字段名；true 表示符合上述任一目标身份及内容条件，不要求兼具创始人身份。
reject_reason 仅在 false 时填一句话说明，true 时填空字符串。`;

export function createLlmJudge(ledger?: UsageLedger): LlmJudge {
  return async ({ title, snippet }): Promise<AdmissionCheck> => {
    const user = `标题：${title}\n摘要/正文前 500 字：${snippet}`;

    const parsed = await completeJsonValidated(
      { task: 'admission', system: SYSTEM, user, maxTokens: 256 },
      (data) => {
        const r = AdmissionSchema.safeParse(data);
        return r.success ? r.data : null;
      },
      { ledger },
    );

    // 校验/重试都失败时保守放行——召回优先于精确（架构文档 §0.4）
    if (!parsed) return { is_founder_interview: true, confidence: 0.5 };

    return {
      is_founder_interview: parsed.is_founder_interview,
      confidence: parsed.confidence,
      ...(parsed.is_founder_interview
        ? {}
        : { reject_reason: parsed.reject_reason || 'llm_rejected' }),
    };
  };
}
