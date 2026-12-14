/* 演示文档内容。数字口径：Q4 营收 3,579 万元，同比 +7.9%，按区域拆分见各表格。 */

import type { DocBlock, DocContent } from "./types";

/* ---------------------------------------------------------------- */
/* Q4 经营分析报告：v1 与 v2 共用的行、块与文案，v2 由 v1 派生。 */
/* ---------------------------------------------------------------- */

const Q4_KV: DocBlock = {
  type: "kv",
  items: [
    { label: "报告期间", value: "2026-10-01 至 2026-12-31" },
    { label: "编制", value: "陈航" },
    { label: "日期", value: "2026-12-09" },
  ],
};

const Q4_ROWS_TOP3: (string | number)[][] = [
  ["华东", "1,284", "+12.4%"],
  ["华南", "962", "+8.1%"],
  ["华北", "731", "−2.3%"],
];

const Q4_ROWS_ALL: (string | number)[][] = [
  ["华东", "1,284", "+12.4%"],
  ["华南", "962", "+8.1%"],
  ["华北", "731", "−2.3%"],
  ["西南", "388", "+5.6%"],
  ["东北", "214", "−0.8%"],
];

const q4Table = (unit: string, rows: (string | number)[][]): DocBlock => ({
  type: "table",
  head: ["区域", `营收（${unit}）`, "同比"],
  rows,
  align: ["left", "right", "right"],
});

const Q4_ADVICE: DocBlock = {
  type: "list",
  ordered: true,
  items: [
    "华北区指定专人跟进流失客户，1 月底前止跌。",
    "把华东区续约流程整理成模板，向各区推广。",
    "启动年度续费提醒，覆盖 1 月到期的 38 家客户。",
  ],
};

const Q4_V1: DocContent = {
  kind: "doc",
  pages: [
    [
      { type: "h1", text: "Q4 经营分析报告" },
      Q4_KV,
      { type: "h2", text: "一、整体表现" },
      {
        type: "p",
        text: "第四季度营收 3,579 万元，同比增长 7.9%，连续三个季度正增长。华东仍是基本盘，华北与东北同比回落，是本季度的主要拖累。",
      },
      q4Table("万元", Q4_ROWS_TOP3),
      { type: "p", text: "剔除区域结构影响后，经营节奏平稳，回款与续约均达成季度目标。" },
    ],
    [
      { type: "h2", text: "二、区域表现" },
      { type: "h3", text: "华东区" },
      { type: "p", text: "同比增长 12.4%，大客户续约集中在 11 月完成，新增 21 家付费团队。" },
      { type: "h3", text: "华南区" },
      { type: "p", text: "同比增长 8.1%，制造业客户扩容明显，环比连续三个月为正。" },
      { type: "h3", text: "华北区" },
      { type: "p", text: "同比下滑 2.3%，两家渠道客户削减年度预算，新客补充不足。" },
      {
        type: "list",
        items: ["西南区基数小但增速稳定，可适度加大投入。", "东北区连续两季度持平，维持现有配置即可。"],
      },
    ],
    [
      { type: "h2", text: "三、问题与风险" },
      { type: "p", text: "整体向好，但有三点风险要在下季度优先处理。" },
      /* 单位笔误（元 → 应为万元），v2 修正 */
      q4Table("元", Q4_ROWS_ALL),
      { type: "h2", text: "四、下季度建议" },
      Q4_ADVICE,
    ],
  ],
};

const regionPageV1 = Q4_V1.pages[1];

const Q4_V2: DocContent = {
  kind: "doc",
  pages: [
    Q4_V1.pages[0],
    [
      ...regionPageV1.slice(0, 7),
      { type: "h3", text: "华南区说明" },
      { type: "p", text: "上季度口径调整后，部分样板订单计入华南，本节为调整后口径。" },
      { type: "image", contentId: "img:revenue-bar", caption: "图 1：Q4 各区域营收（万元），华东贡献过半" },
    ],
    [
      { type: "h2", text: "三、下季度建议" },
      Q4_ADVICE,
      { type: "p", text: "以上动作将在 1 月第一周拆解到各区域负责人。" },
    ],
    [
      { type: "h2", text: "四、问题与风险" },
      q4Table("万元", Q4_ROWS_ALL),
      {
        type: "callout",
        tone: "warning",
        title: "重点关注",
        text: "华北、东北已连续两个季度同比下滑，若 1 月仍无起色，将启动区域资源重新评估。",
      },
    ],
  ],
};

/* ---------------------------------------------------------------- */
/* 官网首页改版方案：PDF 风格，v2 由 v1 派生。 */
/* ---------------------------------------------------------------- */

const proposalQuote: DocBlock = {
  type: "quote",
  text: "客户打开官网的前十秒，想知道的是这工具能不能省掉自己搭预览库的时间。",
  cite: "华东区客户访谈 · 客户 A",
};

const PROPOSAL_V1: DocContent = {
  kind: "doc",
  pages: [
    [
      { type: "h1", text: "官网首页改版方案" },
      {
        type: "kv",
        items: [
          { label: "编制", value: "林晓" },
          { label: "评审", value: "陈航" },
          { label: "日期", value: "2026-12-06" },
        ],
      },
      { type: "h2", text: "一、背景与目标" },
      {
        type: "p",
        text: "现官网首屏信息密度低，agent 用户找不到“存工件”的入口，销售反馈首次访客的留存明显偏低。",
      },
      {
        type: "list",
        items: [
          "让首屏在 5 秒内讲清“一条命令存成工件”。",
          "把文档、表格、图表三类预览能力放到第一屏。",
          "移动端首屏加载时间降到 2 秒以内。",
        ],
      },
      proposalQuote,
    ],
    [
      { type: "h2", text: "二、方案对比" },
      { type: "p", text: "两个方向的差异在首屏结构：放产品说明，还是直接放可交互的工件预览。" },
      {
        type: "table",
        head: ["对比项", "方向 A：说明优先", "方向 B：预览优先"],
        rows: [
          ["首屏结构", "文案 + 三张能力截图", "真实工件预览 + 终端动画"],
          ["开发量", "约 8 人日，纯静态", "约 15 人日，含示例数据"],
          ["上线风险", "低，内容可控", "中，预览组件需降级方案"],
        ],
        align: ["left", "left", "left"],
      },
      { type: "p", text: "两个方向不互斥：先上 A 的骨架，B 的预览模块在第二期叠加。" },
    ],
    [
      { type: "h2", text: "三、推荐方案" },
      { type: "p", text: "推荐方向 B：首屏压缩成一句话加一个真实预览。" },
      { type: "image", contentId: "img:hero-mock-v1", caption: "图 1：首屏视觉稿（第一版，浅色底）" },
      { type: "p", text: "视觉稿按 1440 宽出图，移动端布局在排期第二周补齐。" },
    ],
    [
      { type: "h2", text: "四、排期" },
      {
        type: "table",
        head: ["阶段", "时间", "产出", "负责人"],
        rows: [
          ["视觉定稿", "12-09 至 12-12", "首屏视觉稿 v2", "林晓"],
          ["首屏开发", "12-15 至 12-24", "响应式首屏上线", "高远"],
          ["预览模块", "12-28 至 01-09", "真实工件预览组件", "周雨桐"],
          ["验收与复盘", "01-12 至 01-16", "数据对比报告", "陈航"],
        ],
        align: ["left", "left", "left", "left"],
      },
      { type: "p", text: "排期已避开 1 月的客户成功集中期，预览模块如延期不影响首屏上线。" },
    ],
    [
      { type: "h2", text: "五、风险" },
      { type: "p", text: "以下风险按影响排序，前两项需要在 12-16 前给出结论。" },
      {
        type: "list",
        ordered: true,
        items: [
          "预览组件在低端机型上的性能未验证，需提前做降级方案。",
          "示例工件使用内部演示数据，上线前需二次脱敏检查。",
          "春节前招聘窗口紧张，前端人手不到位则预览模块顺延。",
          "改版后转化口径变化，需与市场同步新的统计方式。",
        ],
      },
    ],
    [
      { type: "h2", text: "六、视觉规范" },
      {
        type: "kv",
        items: [
          { label: "主色", value: "青色 #22d3ee" },
          { label: "底色", value: "暖纸色 #f7f3ea" },
          { label: "正文", value: "墨色 #14120f" },
          { label: "字重", value: "标题 600，正文 400" },
          { label: "圆角", value: "卡片 12px，按钮 999px" },
        ],
      },
      { type: "p", text: "以上规范先用于首屏，组件库其余页面在预览模块上线后统一切换。" },
    ],
  ],
};

const withKvValue = (page: DocBlock[], label: string, value: string): DocBlock[] =>
  page.map((b) =>
    b.type === "kv"
      ? { ...b, items: b.items.map((it) => (it.label === label ? { ...it, value } : it)) }
      : b,
  );

const PROPOSAL_V2: DocContent = {
  kind: "doc",
  pages: [
    withKvValue(PROPOSAL_V1.pages[0], "日期", "2026-12-09"),
    PROPOSAL_V1.pages[1],
    [
      ...PROPOSAL_V1.pages[2].map((b) =>
        b.type === "image"
          ? { ...b, contentId: "img:hero-mock-v2", caption: "图 1：首屏视觉稿（第二版，墨石深色底）" }
          : b,
      ),
      { type: "p", text: "首屏主文案压缩到两行以内，副标题只保留一句，给按钮和预览留出呼吸空间。" },
    ],
    PROPOSAL_V1.pages[3],
    PROPOSAL_V1.pages[4],
    withKvValue(PROPOSAL_V1.pages[5], "主色", "铜琥珀 #e0a14e"),
  ],
};

/* ---------------------------------------------------------------- */
/* 华东区客户访谈纪要：v2 在 v1 之后追加第二场。 */
/* ---------------------------------------------------------------- */

const INTERVIEW_V1: DocContent = {
  kind: "doc",
  pages: [
    [
      { type: "h1", text: "华东区客户访谈纪要 · 第一场" },
      {
        type: "kv",
        items: [
          { label: "日期", value: "2026-12-06" },
          { label: "形式", value: "视频会议，各 40 分钟" },
          { label: "访谈对象", value: "客户 A（智能制造）、客户 B（连锁零售）" },
          { label: "记录", value: "周雨桐" },
        ],
      },
      { type: "h2", text: "背景" },
      {
        type: "p",
        text: "两位客户均在 Q4 续约，客户 A 首次接入命令行发布流程。本次目标：弄清他们如何管理 agent 产出，以及对预览和分享的真实预期。",
      },
      { type: "h2", text: "关键发现" },
      {
        type: "list",
        items: [
          "两家都用共享目录或群文件传 agent 产物，版本一多就找不到最新版。",
          "客户 A 最看重命令行直传，希望发布后自动生成可转发链接。",
          "客户 B 关心权限：给外包看的链接必须能设有效期。",
          "两人都提到，表格类产物经常要导出截图才能讨论。",
        ],
      },
    ],
    [
      { type: "h2", text: "原话摘录" },
      {
        type: "quote",
        text: "我们现在的办法是把导出文件扔到群里，谁最新谁说了算，经常发错版本。",
        cite: "客户 A · 智能制造",
      },
      {
        type: "quote",
        text: "给外面的链接我一定要能设过期，上周还有一份表在合作方群里传。",
        cite: "客户 B · 连锁零售",
      },
      { type: "h2", text: "待确认事项" },
      {
        type: "list",
        ordered: true,
        items: ["确认分享链接是否需要支持水印。", "确认表格预览是否需要冻结首行。", "向客户 A 收集命令行发布的使用频率数据。"],
      },
    ],
  ],
};

const INTERVIEW_V2: DocContent = {
  kind: "doc",
  pages: [
    ...INTERVIEW_V1.pages,
    [
      { type: "h2", text: "第二场 · 2026-12-07" },
      {
        type: "p",
        text: "访谈客户 C（物流 SaaS）与客户 D（设计工作室），两人均为 11 月新签，关注点集中在多人协作与外部评审。",
      },
      { type: "h3", text: "关键发现" },
      {
        type: "list",
        items: [
          "客户 C 每周产出十几份报表，希望按项目自动归档。",
          "客户 D 的评审靠截图走群聊，常常对不到具体版本。",
          "两家都愿意用“可预览的分享链接”替换现有网盘方案。",
        ],
      },
      {
        type: "callout",
        tone: "info",
        title: "两场小结",
        text: "四家客户的诉求高度一致：版本要清楚、分享要可控、表格要能直接看。预览与分享的权重高于存储空间。",
      },
    ],
  ],
};

/* ---------------------------------------------------------------- */
/* 竞品调研：工件管理工具。 */
/* ---------------------------------------------------------------- */

const COMPETITOR_RESEARCH: DocContent = {
  kind: "doc",
  pages: [
    [
      { type: "h1", text: "竞品调研：工件管理工具" },
      {
        type: "kv",
        items: [
          { label: "日期", value: "2026-11-26" },
          { label: "编制", value: "林晓" },
          { label: "范围", value: "4 款同类工具，匿名为 A–D" },
        ],
      },
      { type: "h2", text: "一、调研范围与结论" },
      {
        type: "p",
        text: "选取四款常被客户提及的工件管理工具，从部署、预览、版本、分享与 Agent 接入五个维度横向对比。",
      },
      {
        type: "p",
        text: "核心结论：预览能力是最大的差异化空位——四款中只有一款支持表格在线预览，且不支持公式列。",
      },
    ],
    [
      { type: "h2", text: "二、横向对比" },
      { type: "p", text: "部署与预览是选型的第一道门槛，版本与分享决定协作方式。" },
      {
        type: "table",
        head: ["工具", "部署方式", "在线预览", "版本 / 分享 / Agent 接入"],
        rows: [
          ["工具 A", "仅云端 SaaS", "文档与图片", "完整历史；链接分享；无 Agent"],
          ["工具 B", "私有化部署", "仅 pdf 与图片", "版本留 30 天；分享需登录；有 API"],
          ["工具 C", "私有化 + 云端", "文档与表格", "手动快照；可设有效期；Agent 内测"],
          ["工具 D", "私有化部署", "需下载插件", "完整历史；外发需审批；无 Agent"],
        ],
        align: ["left", "left", "left", "left"],
        note: "注：四款均不支持公式列渲染与终端产物直传。",
      },
    ],
    [
      { type: "h2", text: "三、各工具详述" },
      { type: "h3", text: "工具 A" },
      { type: "p", text: "云端为主，上手最快，但数据不出境是主要顾虑，多用于非敏感资料。" },
      { type: "h3", text: "工具 B" },
      { type: "p", text: "私有化能力完整，预览格式少，“存进去还要下载看”是流失主因。" },
      { type: "h3", text: "工具 C" },
      { type: "p", text: "与我们的定位最接近，但版本机制弱，Agent 接入未形成工作流。" },
      { type: "h3", text: "工具 D" },
      { type: "p", text: "面向合规行业，审批流重，个人用户几乎不直接使用，渗透慢。" },
    ],
    [
      { type: "h2", text: "四、对我们的启示" },
      {
        type: "list",
        ordered: true,
        items: [
          "在线预览（含表格与公式）是最值得押注的差异点。",
          "命令行直传四款均未做好，是我们天然的入口。",
          "分享的有效期与访问控制是客户的显性付费点。",
          "版本体验比版本功能更重要，默认展示当前版本即可。",
          "Agent 接入窗口期约剩两个季度，需尽快公开协议。",
        ],
      },
    ],
  ],
};

export const DOCS = {
  "doc:q4-report-v1": Q4_V1,
  "doc:q4-report-v2": Q4_V2,
  "doc:redesign-proposal-v1": PROPOSAL_V1,
  "doc:redesign-proposal-v2": PROPOSAL_V2,
  "doc:interview-notes-v1": INTERVIEW_V1,
  "doc:interview-notes-v2": INTERVIEW_V2,
  "doc:competitor-research": COMPETITOR_RESEARCH,
} satisfies Record<string, DocContent>;
