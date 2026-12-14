/* 演示数据的骨架：成员、项目、工件、版本、评论、分享。
   文件正文不在这里，在 contents/ 里按 contentId 引用。 */

import type { ApiKeyScope, PublishSource, Role } from "@/lib/types";

export const SEED_VERSION = 2;

export interface SeedUser {
  id: string;
  name: string;
  handle: string;
  role: Role;
  /** 几天前加入 */
  joinedDaysAgo: number;
  /** 几小时前最后一次登录；省略表示加入后没登录过 */
  lastSeenHoursAgo?: number;
  disabled?: boolean;
}

export const SEED_USERS: SeedUser[] = [
  { id: "u-chen", name: "陈航", handle: "chenhang", role: "admin", joinedDaysAgo: 214, lastSeenHoursAgo: 0.3 },
  { id: "u-lin", name: "林晓", handle: "linxiao", role: "member", joinedDaysAgo: 208, lastSeenHoursAgo: 1.5 },
  { id: "u-zhou", name: "周雨桐", handle: "zhouyutong", role: "member", joinedDaysAgo: 191, lastSeenHoursAgo: 4 },
  { id: "u-gao", name: "高远", handle: "gaoyuan", role: "member", joinedDaysAgo: 150, lastSeenHoursAgo: 9 },
  { id: "u-wu", name: "吴倩", handle: "wuqian", role: "member", joinedDaysAgo: 160, lastSeenHoursAgo: 744, disabled: true },
];

export interface SeedApiKey {
  id: string;
  name: string;
  by: string;
  scopes: ApiKeyScope[];
  /** 几小时前创建 */
  hoursAgo: number;
  /** 从创建起算的有效期（小时），省略表示长期有效 */
  expiresInHours?: number;
  /** 几小时前最后一次使用；省略表示没用过 */
  lastUsedHoursAgo?: number;
  /** 几小时前吊销 */
  revokedHoursAgo?: number;
}

export const SEED_API_KEYS: SeedApiKey[] = [
  { id: "k-weekly", name: "周报机器人", by: "u-chen", scopes: ["publish", "read"], hoursAgo: 1870, expiresInHours: 8760, lastUsedHoursAgo: 2 },
  { id: "k-pipeline", name: "数据流水线", by: "u-lin", scopes: ["publish", "read", "comment"], hoursAgo: 1240, lastUsedHoursAgo: 5 },
  { id: "k-deploy", name: "部署机器人", by: "u-gao", scopes: ["publish", "read"], hoursAgo: 74, expiresInHours: 2160 },
  { id: "k-notebook", name: "分析笔记本", by: "u-gao", scopes: ["read"], hoursAgo: 2160, expiresInHours: 1440, lastUsedHoursAgo: 800 },
  { id: "k-script", name: "临时导出脚本", by: "u-zhou", scopes: ["publish"], hoursAgo: 430, revokedHoursAgo: 60, lastUsedHoursAgo: 75 },
];

/** 登录后看到的演示账号 */
export const DEMO_USER_ID = "u-chen";

export const SEED_PROJECTS: { id: string; name: string }[] = [
  { id: "p-q4", name: "q4-report" },
  { id: "p-weekly", name: "weekly-report" },
  { id: "p-pipeline", name: "data-pipeline" },
  { id: "p-web", name: "website-redesign" },
  { id: "p-research", name: "customer-research" },
  { id: "p-eval", name: "ml-eval" },
];

export interface SeedFile {
  path: string;
  /** 没有可预览内容时省略 */
  contentId?: string;
  /** 字节数；文本类文件省略时按内容长度计算 */
  size?: number;
}

export interface SeedVersion {
  /** 几小时前发布 */
  hoursAgo: number;
  by: string;
  source: PublishSource;
  message: string;
  /** 默认打开的文件，省略时取第一个 */
  main?: string;
  files: SeedFile[];
}

export interface SeedComment {
  /** 针对第几个版本 */
  on: number;
  hoursAgo: number;
  by: string;
  body: string;
  /** 由 agent 通过 MCP 写入 */
  agent?: boolean;
}

export interface SeedShare {
  hoursAgo: number;
  by: string;
  /** 从创建起算的有效期（小时），null 或省略表示永久 */
  expiresInHours?: number | null;
  passphrase?: string | null;
  /** 几小时前撤回 */
  revokedHoursAgo?: number;
  visits?: number;
  lastVisitHoursAgo?: number;
  /** 拿到链接的人能不能下载，默认可以 */
  allowDownload?: boolean;
}

export interface SeedArtifact {
  id: string;
  title: string;
  description: string;
  tags?: string[];
  project?: string;
  by: string;
  versions: SeedVersion[];
  comments?: SeedComment[];
  shares?: SeedShare[];
}

const f = (path: string, contentId?: string, size?: number): SeedFile => ({ path, contentId, size });

const q4V1: SeedFile[] = [
  f("report.docx", "doc:q4-report-v1", 182_400),
  f("data/region.csv", "csv:region-sales-v1"),
  f("summary.md", "md:q4-summary-v1"),
];

const q4V2: SeedFile[] = [
  f("report.docx", "doc:q4-report-v2", 186_900),
  f("data/region.csv", "csv:region-sales-v1"),
  f("summary.md", "md:q4-summary-v2"),
  f("charts/revenue.png", "img:revenue-bar", 86_200),
];

const openapiV3 = f("openapi.json", "json:ingest-openapi-v3");
const deployV3 = f("DEPLOY.md", "md:deploy-guide-v3");

export const SEED_ARTIFACTS: SeedArtifact[] = [
  {
    id: "k3f9x2",
    title: "Q4 经营分析报告",
    description: "2026 年第四季度经营情况分析：营收、区域表现、问题与下季度建议。",
    tags: ["财务", "季度", "经营"],
    project: "p-q4",
    by: "u-chen",
    versions: [
      { hoursAgo: 49, by: "u-chen", source: "cli", message: "首次发布", files: q4V1 },
      {
        hoursAgo: 5,
        by: "u-chen",
        source: "cli",
        message: "修正单位：表格金额统一为万元，补充华南区说明，新增营收图",
        files: q4V2,
      },
    ],
    comments: [
      {
        on: 1,
        hoursAgo: 6.5,
        by: "u-lin",
        body: "第 3 页表格的单位不对，应该是万元。另外结尾的风险提示建议单独放一页，方便直接截给老板看。",
      },
      { on: 2, hoursAgo: 4.8, by: "u-chen", body: "单位已经统一成万元，风险提示挪到了第 4 页。" },
    ],
    shares: [{ hoursAgo: 4.6, by: "u-chen", expiresInHours: 168, passphrase: "4821", visits: 12, lastVisitHoursAgo: 0.7 }],
  },
  {
    id: "m2x7qd",
    title: "11 月销售明细",
    description: "11 月各区域、各品类的销售数据，含退款口径说明。",
    tags: ["销售", "数据集"],
    project: "p-q4",
    by: "u-lin",
    versions: [
      {
        hoursAgo: 74,
        by: "u-lin",
        source: "mcp",
        message: "从 ERP 导出 11 月全量订单，按区域和品类汇总",
        files: [f("sales-2026-11.xlsx", "sheet:sales-nov", 248_600)],
      },
    ],
  },
  {
    id: "p8t4wl",
    title: "区域营收数据集",
    description: "按区域拆分的季度营收与同比，供报告和图表复用。",
    tags: ["数据集", "营收"],
    project: "p-q4",
    by: "u-zhou",
    versions: [
      { hoursAgo: 216, by: "u-zhou", source: "cli", message: "初版", files: [f("region-revenue.csv", "csv:region-sales-v1")] },
      {
        hoursAgo: 142,
        by: "u-zhou",
        source: "cli",
        message: "补齐东北和西南两个区域",
        files: [f("region-revenue.csv", "csv:region-sales-v2")],
      },
    ],
  },
  {
    id: "b6n1ks",
    title: "周报生成脚本说明",
    description: "export_weekly.py 的用法：参数、输入文件格式和常见问题。",
    tags: ["文档", "脚本"],
    project: "p-weekly",
    by: "u-gao",
    versions: [
      { hoursAgo: 504, by: "u-gao", source: "web", message: "首次发布", files: [f("README.md", "md:weekly-readme-v1")] },
      { hoursAgo: 336, by: "u-gao", source: "web", message: "补充定时任务示例", files: [f("README.md", "md:weekly-readme-v2")] },
      {
        hoursAgo: 22,
        by: "u-gao",
        source: "web",
        message: "补充 Windows 下的编码说明，修正参数表里的一处笔误",
        files: [f("README.md", "md:weekly-readme-v3")],
      },
    ],
  },
  {
    id: "r3v8cy",
    title: "周报页面原型",
    description: "可交互的周报页面原型，单个 HTML 文件，双击即可打开。",
    tags: ["原型", "前端"],
    project: "p-weekly",
    by: "u-lin",
    versions: [
      {
        hoursAgo: 192,
        by: "u-lin",
        source: "web",
        message: "首屏与目录结构",
        files: [f("index.html", "html:weekly-prototype-v1")],
      },
      {
        hoursAgo: 47,
        by: "u-lin",
        source: "web",
        message: "补上趋势图和移动端适配",
        files: [f("index.html", "html:weekly-prototype-v2")],
      },
    ],
  },
  {
    id: "c9dk2m",
    title: "export_weekly.py",
    description: "把销售明细汇总成周报数据的脚本，直接读取导出的 xlsx。",
    tags: ["脚本"],
    project: "p-weekly",
    by: "u-gao",
    versions: [
      {
        hoursAgo: 432,
        by: "u-gao",
        source: "cli",
        message: "首次发布",
        files: [f("export_weekly.py", "code:export-weekly-v1")],
      },
      {
        hoursAgo: 71,
        by: "u-gao",
        source: "cli",
        message: "改用标准库 csv，去掉 pandas 依赖",
        files: [f("export_weekly.py", "code:export-weekly-v2")],
      },
    ],
  },
  {
    id: "w5hq7a",
    title: "用户行为事件字典",
    description: "埋点事件的名称、触发时机和属性定义，报表和数据校验都以它为准。",
    tags: ["数据", "埋点"],
    project: "p-pipeline",
    by: "u-chen",
    versions: [
      {
        hoursAgo: 744,
        by: "u-chen",
        source: "mcp",
        message: "整理现有 12 个事件",
        files: [f("events.csv", "csv:event-dict-v1")],
      },
      {
        hoursAgo: 480,
        by: "u-chen",
        source: "cli",
        message: "事件名统一为 snake_case，废弃 3 个旧事件",
        files: [f("events.csv", "csv:event-dict-v2")],
      },
      {
        hoursAgo: 96,
        by: "u-chen",
        source: "cli",
        message: "新增搜索相关事件",
        files: [f("events.csv", "csv:event-dict-v3")],
      },
    ],
  },
  {
    id: "j2f6xn",
    title: "事件采集服务接口契约",
    description: "采集服务的 OpenAPI 3.1 定义，客户端和服务端共同遵守。",
    tags: ["接口", "契约"],
    project: "p-pipeline",
    by: "u-chen",
    versions: [
      {
        hoursAgo: 624,
        by: "u-chen",
        source: "cli",
        message: "首次发布",
        files: [f("openapi.json", "json:ingest-openapi-v1")],
      },
      {
        hoursAgo: 528,
        by: "u-chen",
        source: "cli",
        message: "新增批量上报接口",
        files: [f("openapi.json", "json:ingest-openapi-v2")],
      },
      {
        hoursAgo: 384,
        by: "u-chen",
        source: "mcp",
        message: "错误码改为字符串枚举",
        files: [openapiV3],
      },
      {
        hoursAgo: 216,
        by: "u-chen",
        source: "cli",
        message: "调整限流响应的返回结构",
        files: [f("openapi.json", "json:ingest-openapi-v3")],
      },
      {
        hoursAgo: 7,
        by: "u-chen",
        source: "cli",
        message: "page_view 补充 page_title 字段",
        files: [f("openapi.json", "json:ingest-openapi-v5")],
      },
    ],
    comments: [
      {
        on: 4,
        hoursAgo: 48,
        by: "u-zhou",
        body: "v4 里 page_view 的 properties 缺少 page_title 字段，报表要用。",
      },
      {
        on: 5,
        hoursAgo: 6.8,
        by: "u-chen",
        agent: true,
        body: "已根据评论补充 page_title 字段，并顺手加上了 referer_url。v5 已发布。",
      },
    ],
  },
  {
    id: "t7b3ze",
    title: "数据管道架构图",
    description: "从埋点采集到报表的整条链路，标注了各环节用的组件。",
    tags: ["架构", "图"],
    project: "p-pipeline",
    by: "u-zhou",
    versions: [
      {
        hoursAgo: 288,
        by: "u-zhou",
        source: "web",
        message: "首次发布",
        files: [f("architecture.svg", "img:pipe-architecture", 24_600)],
      },
    ],
  },
  {
    id: "y4s8kg",
    title: "官网首页改版方案",
    description: "首页改版的目标、方案对比、排期和风险。",
    tags: ["设计", "方案"],
    project: "p-web",
    by: "u-lin",
    versions: [
      {
        hoursAgo: 264,
        by: "u-lin",
        source: "web",
        message: "初稿，含两个方向的对比",
        files: [f("proposal.pdf", "doc:redesign-proposal-v1", 1_480_000)],
      },
      {
        hoursAgo: 120,
        by: "u-lin",
        source: "web",
        message: "定稿：主色改回铜琥珀，首屏文案压到两行",
        files: [f("proposal.pdf", "doc:redesign-proposal-v2", 1_512_000)],
      },
    ],
    comments: [
      {
        on: 1,
        hoursAgo: 216,
        by: "u-chen",
        body: "整体方向可以。第 6 页的主色用了青色，和品牌的铜琥珀不一致，改一下。",
      },
      { on: 2, hoursAgo: 119, by: "u-lin", body: "第 6 页已经改回铜琥珀，首屏文案也压到了两行。" },
    ],
    shares: [
      { hoursAgo: 96, by: "u-lin", visits: 31, lastVisitHoursAgo: 5, allowDownload: false },
      { hoursAgo: 216, by: "u-lin", passphrase: "2046", revokedHoursAgo: 120, visits: 4 },
    ],
  },
  {
    id: "h6d1pa",
    title: "首页 Hero 视觉稿",
    description: "首页主视觉的几轮迭代，最后一版为定稿。",
    tags: ["视觉", "首页"],
    project: "p-web",
    by: "u-lin",
    versions: [
      {
        hoursAgo: 168,
        by: "u-lin",
        source: "web",
        message: "第一版，浅色底",
        files: [f("hero-v1.png", "img:hero-mock-v1", 412_800)],
      },
      {
        hoursAgo: 144,
        by: "u-lin",
        source: "web",
        message: "换成墨石底",
        files: [f("hero-v2.png", "img:hero-mock-v2", 418_300)],
      },
      {
        hoursAgo: 72,
        by: "u-lin",
        source: "web",
        message: "调整标题层级",
        files: [f("hero-v3.png", "img:hero-mock-v2", 417_100)],
      },
      {
        hoursAgo: 26,
        by: "u-lin",
        source: "web",
        message: "定稿：替换成品主视觉",
        files: [f("hero-final.png", "img:hero-mock-v4", 409_600)],
      },
    ],
  },
  {
    id: "e1g5rv",
    title: "官网组件清单",
    description: "首页用到的组件、状态和待办，按区块整理。",
    tags: ["前端"],
    project: "p-web",
    by: "u-gao",
    versions: [
      {
        hoursAgo: 142,
        by: "u-gao",
        source: "web",
        message: "首次发布",
        files: [f("components.md", "md:component-checklist")],
      },
    ],
  },
  {
    id: "n8k2us",
    title: "华东区客户访谈纪要",
    description: "两场客户访谈的要点、原话摘录和待确认事项。",
    tags: ["调研", "访谈"],
    project: "p-research",
    by: "u-zhou",
    versions: [
      {
        hoursAgo: 120,
        by: "u-zhou",
        source: "cli",
        message: "第一场访谈",
        files: [f("notes.docx", "doc:interview-notes-v1", 96_300)],
      },
      {
        hoursAgo: 94,
        by: "u-zhou",
        source: "cli",
        message: "补充第二场访谈的结论",
        files: [f("notes.docx", "doc:interview-notes-v2", 101_800)],
      },
    ],
    shares: [{ hoursAgo: 118, by: "u-zhou", expiresInHours: 24, visits: 9, lastVisitHoursAgo: 70 }],
  },
  {
    id: "q5zc7j",
    title: "访谈录音转写稿",
    description: "第一场访谈的语音转写原文，未做删改，配合纪要阅读。",
    tags: ["访谈"],
    project: "p-research",
    by: "u-zhou",
    versions: [
      {
        hoursAgo: 121,
        by: "u-zhou",
        source: "cli",
        message: "首次发布",
        files: [f("transcript.txt", "text:transcript")],
      },
    ],
  },
  {
    id: "s3k6gp",
    title: "竞品调研：工件管理工具",
    description: "对比了四款同类工具的定位、预览能力和协作方式。",
    tags: ["调研"],
    project: "p-research",
    by: "u-lin",
    versions: [
      {
        hoursAgo: 360,
        by: "u-lin",
        source: "web",
        message: "首次发布",
        files: [f("research.pdf", "doc:competitor-research", 964_000)],
      },
    ],
  },
  {
    id: "z8m4tc",
    title: "用户反馈周汇总",
    description: "本周工单和群聊里的反馈，按主题归类。",
    tags: ["反馈"],
    project: "p-research",
    by: "u-zhou",
    versions: [
      {
        hoursAgo: 20,
        by: "u-zhou",
        source: "mcp",
        message: "本周共 23 条反馈",
        files: [f("feedback.csv", "csv:feedback-week")],
      },
    ],
  },
  {
    id: "a9v3mn",
    title: "模型评测结果汇总",
    description: "三个候选模型在内部评测集上的表现。",
    tags: ["评测"],
    project: "p-eval",
    by: "u-chen",
    versions: [
      {
        hoursAgo: 52,
        by: "u-chen",
        source: "mcp",
        message: "首轮评测",
        files: [f("eval-summary.xlsx", "sheet:model-eval", 88_200)],
      },
    ],
  },
  {
    id: "d4x8rb",
    title: "评测集说明",
    description: "评测集的构成、打分规则和复现步骤。",
    tags: ["评测", "文档"],
    project: "p-eval",
    by: "u-gao",
    versions: [
      {
        hoursAgo: 100,
        by: "u-gao",
        source: "web",
        message: "首次发布",
        files: [f("README.md", "md:eval-readme-v1")],
      },
      {
        hoursAgo: 25,
        by: "u-gao",
        source: "web",
        message: "补充复现步骤",
        files: [f("README.md", "md:eval-readme-v2")],
      },
    ],
  },
  {
    id: "f7w2ye",
    title: "董事会汇报材料",
    description: "年度经营汇报的演示文稿。",
    tags: ["汇报"],
    by: "u-chen",
    versions: [
      {
        hoursAgo: 76,
        by: "u-chen",
        source: "web",
        message: "初稿",
        files: [f("board-deck.pptx", undefined, 6_240_000)],
      },
      {
        hoursAgo: 30,
        by: "u-chen",
        source: "web",
        message: "更新 Q4 数字",
        files: [f("board-deck.pptx", undefined, 6_310_000)],
      },
    ],
    shares: [{ hoursAgo: 29, by: "u-chen", expiresInHours: 72, visits: 3, lastVisitHoursAgo: 14 }],
  },
  {
    id: "u1j9ht",
    title: "内网部署手册",
    description: "在不能联网的内网里部署 Artkeep 的步骤和排错方法。",
    tags: ["部署", "运维"],
    by: "u-gao",
    versions: [
      {
        hoursAgo: 672,
        by: "u-gao",
        source: "web",
        message: "首次发布",
        files: [f("DEPLOY.md", "md:deploy-guide-v1")],
      },
      {
        hoursAgo: 576,
        by: "u-gao",
        source: "web",
        message: "补充反向代理配置",
        files: [f("DEPLOY.md", "md:deploy-guide-v2")],
      },
      { hoursAgo: 456, by: "u-gao", source: "web", message: "修正数据卷路径", files: [deployV3] },
      {
        hoursAgo: 312,
        by: "u-gao",
        source: "web",
        message: "升级步骤改为分节说明",
        files: [f("DEPLOY.md", "md:deploy-guide-v3")],
      },
      {
        hoursAgo: 144,
        by: "u-gao",
        source: "web",
        message: "补充离线导入镜像的说明",
        files: [f("DEPLOY.md", "md:deploy-guide-v3")],
      },
      {
        hoursAgo: 9,
        by: "u-gao",
        source: "web",
        message: "新增常见问题文档，手册里修正两处端口",
        files: [f("DEPLOY.md", "md:deploy-guide-v4"), f("troubleshooting.md", "md:troubleshooting")],
      },
    ],
    shares: [{ hoursAgo: 300, by: "u-gao", expiresInHours: 720, visits: 47, lastVisitHoursAgo: 2 }],
  },
];
