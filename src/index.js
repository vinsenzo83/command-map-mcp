#!/usr/bin/env node
// 🗺️ Command-Map MCP — "AI 업무 필수 명령어 맵"을 MCP로 구현.
//  6개 도메인(개발·마케팅·사업·디자인·데이터·운영) × 121개 업무를, 6-파트 템플릿
//  (역할→목표→맥락→작업→출력→검증)으로 완성된 실전 프롬프트로 꺼내 쓴다.
//  - 각 업무 = 슬래시 프롬프트(예: /mcp__cmdmap__mkt-07). context 비우면 "필요한 질문 먼저" 자동.
//  - 도구 2종: cmdmap_list(맵 조회), cmdmap_build(업무 id→완성 프롬프트) — 프로그래밍/에이전트 호출용.
//  사실 왜곡 금지: 도구·프롬프트는 map.js의 실제 정의만 반환한다.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { DOMAINS, ALL_TASKS, TASK_BY_ID, CORE_PRINCIPLES, scaffold } from './map.js';

const server = new McpServer({ name: 'cmdmap', version: '0.1.0' });

// ── Tool: 명령어 맵 조회(발견용) ─────────────────────────────────
server.registerTool(
  'cmdmap_list',
  {
    title: 'AI 업무 명령어 맵 조회',
    description:
      '6개 도메인(dev·marketing·biz·design·data·ops) 121개 업무의 목록을 반환. domain을 주면 해당 도메인만. 어떤 업무를 시킬 수 있는지 훑어보고 id를 골라 cmdmap_build에 넣는다.',
    inputSchema: {
      domain: z.enum(['dev', 'marketing', 'biz', 'design', 'data', 'ops']).optional()
        .describe('특정 도메인만 조회(생략 시 전체 요약)'),
    },
  },
  async ({ domain }) => {
    let text;
    if (domain) {
      const d = DOMAINS[domain];
      text = `# ${d.emoji} ${d.title} (${d.en}) — ${d.tasks.length}개\n\n` +
        d.tasks.map((t) => `- \`${t.id}\` ${t.title} — ${t.role}`).join('\n');
    } else {
      text = '# 🗺️ AI 업무 명령어 맵 (총 ' + ALL_TASKS.length + '개)\n\n' +
        Object.values(DOMAINS).map((d) =>
          `## ${d.emoji} ${d.title} (${d.en}) · ${d.tasks.length}개\n` +
          d.tasks.map((t) => `- \`${t.id}\` ${t.title}`).join('\n'),
        ).join('\n\n') +
        '\n\n---\n핵심 원칙: ' + CORE_PRINCIPLES.join(' · ') +
        '\n사용: 원하는 업무 id를 골라 cmdmap_build(task="<id>", context="내 상황", goal="원하는 것") 호출.';
    }
    return { content: [{ type: 'text', text }] };
  },
);

// ── Tool: 업무 id → 완성 프롬프트 조립 ───────────────────────────
server.registerTool(
  'cmdmap_build',
  {
    title: '업무 프롬프트 생성',
    description:
      '명령어 맵의 업무 id를 받아, 6-파트 템플릿(역할→목표→맥락→작업→출력→검증)으로 완성된 실전 프롬프트 텍스트를 반환. context를 비우면 "시작 전 필요한 질문 3개 먼저" 지시가 자동 삽입된다.',
    inputSchema: {
      task: z.string().describe('업무 id (예: mkt-07, dev-04, biz-14). cmdmap_list로 확인'),
      context: z.string().optional().describe('내 상황·제품·대상 등 맥락(비우면 AI가 먼저 질문하도록 유도)'),
      goal: z.string().optional().describe('구체적으로 원하는 결과(비우면 업무 기본 목표 사용)'),
    },
  },
  async ({ task, context, goal }) => {
    const t = TASK_BY_ID.get(task);
    if (!t) {
      const guess = ALL_TASKS.filter((x) => x.title.includes(task) || x.id.includes(task)).slice(0, 5);
      return {
        content: [{ type: 'text', text: `알 수 없는 업무 id "${task}".` +
          (guess.length ? ` 혹시: ${guess.map((g) => `${g.id}(${g.title})`).join(', ')}` : ' cmdmap_list로 id를 확인하세요.') }],
        isError: true,
      };
    }
    return { content: [{ type: 'text', text: scaffold(t, { context, goal }) }] };
  },
);

// ── Prompts: 업무별 슬래시 명령 (121개) ──────────────────────────
// 각 업무를 슬래시 프롬프트로 노출 → 클라이언트에서 /mcp__cmdmap__<id> 로 바로 호출.
for (const t of ALL_TASKS) {
  server.registerPrompt(
    t.id,
    {
      title: `${t.domainTitle}·${t.title}`,
      description: `${t.role} — ${t.goal}`,
      argsSchema: {
        context: z.string().optional().describe('내 상황·제품·대상 맥락(비우면 AI가 먼저 질문)'),
        goal: z.string().optional().describe('구체적으로 원하는 결과(선택)'),
      },
    },
    ({ context, goal }) => ({
      messages: [{ role: 'user', content: { type: 'text', text: scaffold(t, { context, goal }) } }],
    }),
  );
}

await server.connect(new StdioServerTransport());
console.error(`cmdmap MCP up — ${ALL_TASKS.length} tasks across ${Object.keys(DOMAINS).length} domains`);
