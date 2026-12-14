/* 演示内容的文本源：用 Vite 的 ?raw 导入把原始文件内联进来。 */
import type { HtmlContent, TextContent } from "./types";

import q4SummaryV1 from "./raw/md/q4-summary-v1.md?raw";
import q4SummaryV2 from "./raw/md/q4-summary-v2.md?raw";
import weeklyReadmeV1 from "./raw/md/weekly-readme-v1.md?raw";
import weeklyReadmeV2 from "./raw/md/weekly-readme-v2.md?raw";
import weeklyReadmeV3 from "./raw/md/weekly-readme-v3.md?raw";
import componentChecklist from "./raw/md/component-checklist.md?raw";
import evalReadmeV1 from "./raw/md/eval-readme-v1.md?raw";
import evalReadmeV2 from "./raw/md/eval-readme-v2.md?raw";
import deployGuideV1 from "./raw/md/deploy-guide-v1.md?raw";
import deployGuideV2 from "./raw/md/deploy-guide-v2.md?raw";
import deployGuideV3 from "./raw/md/deploy-guide-v3.md?raw";
import deployGuideV4 from "./raw/md/deploy-guide-v4.md?raw";
import troubleshooting from "./raw/md/troubleshooting.md?raw";
import regionSalesV1 from "./raw/csv/region-sales-v1.csv?raw";
import regionSalesV2 from "./raw/csv/region-sales-v2.csv?raw";
import eventDictV1 from "./raw/csv/event-dict-v1.csv?raw";
import eventDictV2 from "./raw/csv/event-dict-v2.csv?raw";
import eventDictV3 from "./raw/csv/event-dict-v3.csv?raw";
import feedbackWeek from "./raw/csv/feedback-week.csv?raw";
import ingestOpenapiV1 from "./raw/json/ingest-openapi-v1.json?raw";
import ingestOpenapiV2 from "./raw/json/ingest-openapi-v2.json?raw";
import ingestOpenapiV3 from "./raw/json/ingest-openapi-v3.json?raw";
import ingestOpenapiV5 from "./raw/json/ingest-openapi-v5.json?raw";
import exportWeeklyV1 from "./raw/py/export-weekly-v1.py?raw";
import exportWeeklyV2 from "./raw/py/export-weekly-v2.py?raw";
import transcript from "./raw/txt/transcript.txt?raw";
import weeklyPrototypeV1 from "./raw/html/weekly-prototype-v1.html?raw";
import weeklyPrototypeV2 from "./raw/html/weekly-prototype-v2.html?raw";

/** 文本类演示内容：markdown / csv / json / 代码 / 纯文本。 */
export const TEXTS = {
  "md:q4-summary-v1": { kind: "text", text: q4SummaryV1 },
  "md:q4-summary-v2": { kind: "text", text: q4SummaryV2 },
  "md:weekly-readme-v1": { kind: "text", text: weeklyReadmeV1 },
  "md:weekly-readme-v2": { kind: "text", text: weeklyReadmeV2 },
  "md:weekly-readme-v3": { kind: "text", text: weeklyReadmeV3 },
  "md:component-checklist": { kind: "text", text: componentChecklist },
  "md:eval-readme-v1": { kind: "text", text: evalReadmeV1 },
  "md:eval-readme-v2": { kind: "text", text: evalReadmeV2 },
  "md:deploy-guide-v1": { kind: "text", text: deployGuideV1 },
  "md:deploy-guide-v2": { kind: "text", text: deployGuideV2 },
  "md:deploy-guide-v3": { kind: "text", text: deployGuideV3 },
  "md:deploy-guide-v4": { kind: "text", text: deployGuideV4 },
  "md:troubleshooting": { kind: "text", text: troubleshooting },
  "csv:region-sales-v1": { kind: "text", text: regionSalesV1 },
  "csv:region-sales-v2": { kind: "text", text: regionSalesV2 },
  "csv:event-dict-v1": { kind: "text", text: eventDictV1 },
  "csv:event-dict-v2": { kind: "text", text: eventDictV2 },
  "csv:event-dict-v3": { kind: "text", text: eventDictV3 },
  "csv:feedback-week": { kind: "text", text: feedbackWeek },
  "json:ingest-openapi-v1": { kind: "text", text: ingestOpenapiV1 },
  "json:ingest-openapi-v2": { kind: "text", text: ingestOpenapiV2 },
  "json:ingest-openapi-v3": { kind: "text", text: ingestOpenapiV3 },
  "json:ingest-openapi-v5": { kind: "text", text: ingestOpenapiV5 },
  "code:export-weekly-v1": { kind: "text", text: exportWeeklyV1 },
  "code:export-weekly-v2": { kind: "text", text: exportWeeklyV2 },
  "text:transcript": { kind: "text", text: transcript },
} satisfies Record<string, TextContent>;

/** HTML 演示内容：自包含的原型页面。 */
export const HTMLS = {
  "html:weekly-prototype-v1": { kind: "html", html: weeklyPrototypeV1 },
  "html:weekly-prototype-v2": { kind: "html", html: weeklyPrototypeV2 },
} satisfies Record<string, HtmlContent>;
