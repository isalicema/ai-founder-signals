import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLlmJudge } from '../src/llm/judge.js';
import { __setProvider, type LlmProvider } from '../src/llm/provider.js';
import { summarizeItem } from '../src/llm/summarize.js';
import { admit } from '../src/pipeline/admission/index.js';

function providerReturning(isAccepted: boolean): LlmProvider {
  return {
    name: 'test',
    modelFor: () => 'test-model',
    completeJson: vi.fn(async () => ({
      data: {
        is_founder_interview: isAccepted,
        confidence: 0.9,
        reject_reason: isAccepted ? '' : 'insufficient_core_role_evidence',
      },
      inputTokens: 10,
      outputTokens: 5,
      model: 'test-model',
    })),
  };
}

afterEach(() => __setProvider(null));

describe('open-source AI core contributor admission', () => {
  it('uses the core-role contract in the runtime and documented prompts', async () => {
    const provider = providerReturning(true);
    __setProvider(provider);
    await createLlmJudge()({ title: 'Maintainer interview', snippet: 'Architecture review.' });

    const runtime = vi.mocked(provider.completeJson).mock.calls[0]?.[0].system ?? '';
    const documented = readFileSync(new URL('../prompts/admission-l2.md', import.meta.url), 'utf8');
    for (const phrase of [
      '科技创业公司的创始人',
      '开源 AI 项目',
      '维护者（maintainer）',
      '核心贡献者（core contributor）',
      '核心模块开发',
      '架构设计',
      '合并审核',
      '开发者体验',
      '不按人名、项目或频道硬编码放行',
      '普通用户',
      '宣传推广者',
      '赞助方',
      '零星小修改',
      '一般贡献者署名',
      '二手解读',
    ]) {
      expect(runtime).toContain(phrase);
      expect(documented).toContain(phrase);
    }
  });

  it('keeps the legacy result field and the title plus first-500-character boundary', async () => {
    const provider = providerReturning(true);
    __setProvider(provider);
    const outsideBoundary = 'outside-boundary-marker';
    const result = await admit({
      title: 'An open-source AI maintainer explains runtime architecture',
      snippet: `${'x'.repeat(460)}持续负责核心模块开发和合并审核${'y'.repeat(60)}${outsideBoundary}`,
      mediaType: 'podcast',
      contentChars: null,
      source: { purity: 0.5, name: 'Synthetic source' },
    }, createLlmJudge());

    expect(result).toMatchObject({ accepted: true, llmUsed: true, shouldFetchBody: true });
    const request = vi.mocked(provider.completeJson).mock.calls[0]?.[0];
    expect(request?.user).toContain('持续负责核心模块开发');
    expect(request?.user).not.toContain(outsideBoundary);
    expect(request?.system).toContain('is_founder_interview 是历史字段名');
  });

  it('does not relabel an admitted open-source contributor as a founder in summaries', async () => {
    const provider: LlmProvider = {
      name: 'test',
      modelFor: () => 'test-model',
      completeJson: vi.fn(async () => ({
        data: {
          summary: '主要表达者介绍了推理运行时的架构取舍、合并审核流程和发布节奏，并说明维护者如何在兼容性与性能之间做判断；这些做法来自项目实践，但仍需结合不同社区规模验证。',
          tags: ['开源', '基础模型', '组织与人才'],
          persons: ['Lin Park'],
          companies: ['Example Foundation'],
        },
        inputTokens: 10,
        outputTokens: 5,
        model: 'test-model',
      })),
    };
    __setProvider(provider);

    await summarizeItem({
      title: 'Maintaining an open-source inference runtime',
      sourceName: 'Synthetic source',
      body: 'Synthetic maintainer transcript.',
    });

    const runtime = vi.mocked(provider.completeJson).mock.calls[0]?.[0].system ?? '';
    const documented = readFileSync(new URL('../prompts/summarize.md', import.meta.url), 'utf8');
    for (const phrase of [
      '开源 AI 核心贡献者',
      '主要表达者给出的',
      '主要表达者姓名',
      '文中明确出现的公司名或开源项目所属组织',
      '不推断不存在的归属',
    ]) {
      expect(runtime).toContain(phrase);
      expect(documented).toContain(phrase);
    }
    expect(runtime).not.toContain('为这场 AI 创始人访谈');
  });

  it.each([
    ['普通用户', 'I use this open-source model in demos.'],
    ['宣传推广者', 'I promote the project in the community.'],
    ['赞助方', 'Our company sponsors the project.'],
    ['零星修改', 'I fixed one typo and a small example.'],
    ['一般贡献者署名', 'My name appears in the contributor list.'],
    ['二手解读', 'Ten takeaways from another person’s maintainer interview.'],
  ])('keeps %s evidence eligible for rejection without fetching the body', async (_label, snippet) => {
    const provider = providerReturning(false);
    __setProvider(provider);
    const result = await admit({
      title: 'Open-source AI project discussion',
      snippet,
      mediaType: 'podcast',
      contentChars: null,
      source: { purity: 0.5, name: 'Synthetic source' },
    }, createLlmJudge());

    expect(result).toMatchObject({ accepted: false, llmUsed: true, shouldFetchBody: false });
    expect(result.rejectReason).toBe('insufficient_core_role_evidence');
  });
});
