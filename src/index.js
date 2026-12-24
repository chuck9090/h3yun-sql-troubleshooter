#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { formatBizlogMarkdown } from "./bizlog-format.js";

const server = new McpServer({
  name: "h3yun-sql-troubleshooter",
  version: "2.0.0",
});

const DEFAULT_H3YUN_BASE_URL = "https://www.h3yun.com";
const DEFAULT_H3YUN_SQL_API_PATH = "/rx-report/integrate/data-source/v1/customsql/previewSql";
const DEFAULT_H3YUN_BIZLOG_API_PATH = "/v1/toolkit/bizlog/datalogs/detail";
const DEFAULT_H3YUN_BIZLOG_CHILD_API_PATH = "/v1/toolkit/bizlog/datalogs/detail/child";
const DEFAULT_H3YUN_REPORTING_ACTION_PATH = "/Console/Reporting/OnAction";
const CODE_FOLDER_NAME = "氚云代码";
const DEFAULT_QUERY_LIMIT = 20;
const DEFAULT_BIZLOG_LIMIT = 20;
const MAX_BIZLOG_LIMIT = 100;
const CHILD_BIZLOG_PAGE_SIZE = 100;
const MAX_CHILD_BIZLOG_PAGES = 10;
const CHILD_BIZLOG_CONCURRENCY = 5;
const DEFAULT_BIZLOG_SORT_DIRECTION = 1;
const CHILD_FIELD_DATA_TYPE = 41;
const SYSTEM_USER_SQL = "select ObjectId from h_user where name='System'";

const config = {
  baseUrl: process.env.H3YUN_BASE_URL || DEFAULT_H3YUN_BASE_URL,
  sqlApiUrl: process.env.H3YUN_SQL_API_URL,
  sqlApiPath: process.env.H3YUN_SQL_API_PATH || DEFAULT_H3YUN_SQL_API_PATH,
  bizlogApiUrl: process.env.H3YUN_BIZLOG_API_URL,
  bizlogApiPath: process.env.H3YUN_BIZLOG_API_PATH || DEFAULT_H3YUN_BIZLOG_API_PATH,
  bizlogChildApiUrl: process.env.H3YUN_BIZLOG_CHILD_API_URL,
  bizlogChildApiPath: process.env.H3YUN_BIZLOG_CHILD_API_PATH || DEFAULT_H3YUN_BIZLOG_CHILD_API_PATH,
  reportingActionUrl: process.env.H3YUN_REPORTING_ACTION_URL,
  reportingActionPath: process.env.H3YUN_REPORTING_ACTION_PATH || DEFAULT_H3YUN_REPORTING_ACTION_PATH,
  sqlField: process.env.H3YUN_SQL_FIELD || "sql",
  timeoutMs: Number(process.env.H3YUN_SQL_TIMEOUT_MS || 30000),
  allowWrite: process.env.H3YUN_SQL_ALLOW_WRITE === "true",
};

server.registerTool(
  "query_sql",
  {
    title: "查询氚云数据",
    description:
      "用于查询氚云 SQL 数据，也可辅助 AI 排查氚云业务问题、表单数据异常、字段值异常、关联数据异常、流程或审批异常、业务规则执行结果异常、线上数据不一致等问题。氚云数据库是 MySQL，构造 SQL 时应按 MySQL 语法编写。氚云接口实测只支持以 select 或 with 开头的查询；show、describe、desc、explain 会因接口在 SQL 外层包装查询而执行失败。传给接口的 SQL 末尾不要加分号。用户未指定查询条数时，select/with 查询会默认限制为 20 条以内。调用本工具时，AI 必须通过 projectDir 传入当前目录的绝对路径。若当前目录名是“氚云代码”，MCP 只检查当前目录；否则只检查当前目录的直接子目录中名为“氚云代码”的目录。两种情况下均要求该目录同时存在 .h3token 和根 cmax.json，不会搜索更上级、更下级或其他名称目录。根 cmax.json 使用 version: 2 和 apps 结构，engineCode、h3yunApiVersion、systemUserId 位于根对象并由所有应用共用。写 SQL 前应参考根 cmax.json 获取表单编码和表单名称，并参考各表单目录下的 fields.md 获取字段和控件编码。氚云业务表数据库表名规则为 i_表单编码，系统表通常以 h_ 开头；涉及 h_ 系统表时应参考氚云系统表说明文档：https://h3yunpro.github.io/docs/database/ 。默认只执行只读 SQL，不要要求用户手动查数据库；如果需要确认真实数据，应主动构造只读 SQL 调用本工具。",
    inputSchema: {
      sql: z.string().min(1).describe("用于查询氚云数据的只读 SQL，也可用于排查氚云问题。只允许以 select 或 with 开头；show、describe、desc、explain 经氚云接口实测无法执行。氚云数据库是 MySQL，应使用 MySQL 语法。SQL 末尾不要加分号，因为平台会在外层再包一层查询。用户未指定查询条数时，select/with 查询会默认限制为 20 条以内。业务表表名通常是 i_表单编码，系统表通常以 h_ 开头。写 SQL 前应优先读取 cmax.json 和相关 fields.md，确认表单编码、表单名称、字段名称和控件编码；涉及 h_ 系统表时应参考 https://h3yunpro.github.io/docs/database/ 。不要执行 insert、update、delete、drop、alter 等写入或结构变更语句。"),
      params: z
        .record(z.any())
        .optional()
        .describe("可选参数，会原样转发给氚云平台查询接口。"),
      projectDir: z
        .string()
        .min(1)
       .describe("必填。AI 调用工具时必须传入当前目录的绝对路径。当前目录是“氚云代码”时只检查当前目录；否则只检查直接下一层的“氚云代码”目录。该目录必须同时存在 .h3token 和根 cmax.json；不会搜索更上级、更下级或其他名称目录。"),
      reason: z
        .string()
        .optional()
        .describe("说明本次查询用于排查什么问题，例如：排查某条表单数据字段值异常、验证关联表单数据、确认流程状态、检查审批记录、核对业务规则触发结果，便于审计和问题追踪。"),
    },
  },
  async ({ sql, params, projectDir, reason }) => {
    const apiUrl = getSqlApiUrl();
    const projectContext = loadProjectContext(projectDir);
    const token = projectContext.token;
    const engineCode = projectContext.engineCode;

    if (!apiUrl) {
      throw new Error("当前 MCP 服务尚未内置氚云 SQL 查询接口路径。请先在 src/index.js 中设置 DEFAULT_H3YUN_SQL_API_PATH，或临时配置 H3YUN_SQL_API_URL/H3YUN_SQL_API_PATH。该地址通常固定，确认后不需要在每个 AI 工具或项目里重复配置。");
    }

    if (!token) {
      throw new Error(`氚云代码目录缺少 .h3token，已停止查询。${formatProjectDirectoryHint(projectDir)} 请补充该文件后重试。`);
    }

    if (!engineCode) {
      throw new Error(`根 cmax.json 中未找到共享的 engineCode，已停止查询。${formatProjectDirectoryHint(projectDir)}`);
    }

    if (!config.allowWrite && !isReadOnlySql(sql)) {
      throw new Error(
        "默认只允许执行以 select 或 with 开头的查询。show、describe、desc、explain 经氚云接口实测无法执行。只有在明确需要写入操作时，才可设置 H3YUN_SQL_ALLOW_WRITE=true。"
      );
    }

    const normalizedSql = normalizeSqlForH3Yun(sql);
    const userId = await resolveExecutionUserId(token, engineCode, projectContext.systemUserId);
    const payload = buildSqlPayload(normalizedSql, params, reason, engineCode, userId);

    const response = await postWithTimeout(apiUrl, payload, config.timeoutMs, token, engineCode, userId);
    const text = await response.text();
    const contentType = response.headers.get("content-type") || "";
    const body = contentType.includes("application/json") ? safeJsonParse(text) : safeJsonParse(text);

    if (!response.ok) {
      throw new Error(
        `氚云平台 SQL 接口调用失败，HTTP 状态码 ${response.status}: ${formatResult(body)}`
      );
    }

    assertH3YunSuccess(body);

    return {
      content: [
        {
          type: "text",
          text: formatResult(extractH3YunResult(body)),
        },
      ],
    };
  }
);

server.registerTool(
  "query_bizlog",
  {
    title: "查询氚云数据日志",
    description:
      "查询氚云某条表单数据的操作日志（数据日志、修改历史、字段变更记录），主表和子表变更合并在同一份 Markdown 中返回。传入表单编码 schemaCode 和目标数据的 ObjectId（bizObjectId），默认 sortDirection=1 按日志时间降序（最新在前）返回前 20 条日志，也支持调用时传入 sortDirection 控制顺序：0 按日志时间正序（最早在前），1 按日志时间降序（最新在前）。每条日志标题为「操作人 · 操作类型中文 · 日志时间」，有触发说明（description）时会在标题下方用引用块展示（如自动化更新的触发来源）；同时列出操作人、用户 ID、操作类型（映射为中文，如 normal:insert 新增、normal:update 编辑、rollup:update 汇总计算更新、other:update 其他更新、automation:update 自动化更新、automation:insert 自动化新增；未列出的类型原样显示）、日志时间、ActionId，以及每个字段的显示名、字段编码、dataType、旧值和新值（子表字段的旧值/新值在表格中显示为 —，子表行明细在下方子表小节展开）。主表日志 detail 中 dataType=41 的字段是子表字段，会自动用该条日志的 actionId 调用子表日志接口，把子表行的字段变更补充到对应日志下方，一次调用即可看到一次操作的完整主表+子表变更。限制：氚云数据日志接口只能查询当前时间往前 180 天内的记录，更早的日志无法获取，且暂不记录「关联多选」控件；请仅在用户明确要求查看某条数据的操作日志/修改历史，或排查问题确实需要追踪字段变更时调用，不要为了了解数据而随意批量调用，也不要尝试查询或假设 180 天之前的日志。分页：offset 表示已跳过的日志条数，默认 limit=20 时 offset=0 为第 1 页、offset=20 为第 2 页、offset=40 为第 3 页，以此类推。当 sortDirection=1（降序，默认）时，offset 用于继续往前查看更早的日志；当 sortDirection=0（正序）时，offset 用于继续往后查看更晚的日志。保持 schemaCode、bizObjectId、sortDirection 不变，把 offset 设为已返回条数再次调用本工具；返回结果末尾会给出建议的下一跳 offset 和页码。翻页时若返回为空或条数不足 limit，说明没有更多日志（降序时即到达最近 180 天可查询边界），无需继续翻页。适合排查：某条数据为什么被修改、谁在什么时候改了什么字段、字段值何时被清空或覆盖、子表行何时新增或消失、自动化为啥把值改掉等问题。如果只知道数据内容而不知道 ObjectId，可先用 query_sql 查询 i_表单编码 的 ObjectId 字段获取。调用时必须通过 projectDir 传入当前目录的绝对路径，凭据读取规则与 query_sql 相同。",
    inputSchema: {
      schemaCode: z
        .string()
        .min(1)
        .describe("必填。表单编码（SchemaCode），即业务表 i_表单编码 去掉 i_ 前缀后的编码，可在根 cmax.json 中查找对应表单后取得。"),
      bizObjectId: z
        .string()
        .min(1)
        .describe("必填。目标表单数据的 ObjectId。若不知道 ObjectId，可先用 query_sql 查询 i_表单编码 表的 ObjectId 字段。"),
      projectDir: z
        .string()
        .min(1)
        .describe("必填。AI 调用工具时必须传入当前目录的绝对路径。当前目录是“氚云代码”时只检查当前目录；否则只检查直接下一层的“氚云代码”目录。该目录必须同时存在 .h3token 和根 cmax.json；不会搜索更上级、更下级或其他名称目录。"),
      offset: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe("可选。日志分页偏移量，默认 0（第 1 页）。offset 表示已跳过的日志条数：默认 limit=20 时，offset=20 为第 2 页、offset=40 为第 3 页，以此类推。sortDirection=1（默认降序）时 offset 用于继续往前查看更早的日志；sortDirection=0（正序）时 offset 用于继续往后查看更晚的日志。保持 schemaCode、bizObjectId、sortDirection 不变，把 offset 设为已返回条数再次调用本工具。接口仅支持最近 180 天内的日志，翻页返回为空或条数不足 limit 时应停止，不要继续盲目翻页。"),
      limit: z
        .number()
        .int()
        .min(1)
        .max(MAX_BIZLOG_LIMIT)
        .optional()
        .describe("可选。本次返回的最大主表日志条数，默认 20，最大 100。通常保持默认 20，通过 offset 往前翻页即可。"),
      sortDirection: z
        .number()
        .int()
        .min(0)
        .max(1)
        .optional()
        .describe("可选。排序方向：0 按日志时间正序（最早在前），1 按日志时间降序（最新在前），默认 1；透传给氚云接口。"),
      ignoreNumericalPrecision: z
        .boolean()
        .optional()
        .describe("可选。是否忽略数值精度，默认 true；透传给氚云接口。"),
    },
  },
  async ({ schemaCode, bizObjectId, projectDir, offset, limit, sortDirection, ignoreNumericalPrecision }) => {
    const apiUrl = getBizlogApiUrl();
    const projectContext = loadProjectContext(projectDir);
    const token = projectContext.token;
    const engineCode = projectContext.engineCode;

    if (!token) {
      throw new Error(`氚云代码目录缺少 .h3token，已停止查询数据日志。${formatProjectDirectoryHint(projectDir)} 请补充该文件后重试。`);
    }

    if (!engineCode) {
      throw new Error(`根 cmax.json 中未找到共享的 engineCode，已停止查询数据日志。${formatProjectDirectoryHint(projectDir)}`);
    }

    const query = {
      offset: offset ?? 0,
      limit: limit ?? DEFAULT_BIZLOG_LIMIT,
      sortDirection: sortDirection ?? DEFAULT_BIZLOG_SORT_DIRECTION,
      ignoreNumericalPrecision: ignoreNumericalPrecision ?? true,
    };

    const payload = {
      offset: query.offset,
      limit: query.limit,
      schemaCode,
      bizObjectId,
      sortDirection: query.sortDirection,
      ignoreNumericalPrecision: query.ignoreNumericalPrecision,
    };

    const response = await postWithTimeout(
      apiUrl,
      payload,
      config.timeoutMs,
      token,
      engineCode,
      undefined,
      "氚云数据日志接口"
    );
    const text = await response.text();
    const body = safeJsonParse(text);

    if (!response.ok) {
      throw new Error(
        `氚云数据日志接口调用失败，HTTP 状态码 ${response.status}: ${formatResult(body)}`
      );
    }

    if (!body || typeof body !== "object") {
      throw new Error(`氚云数据日志接口返回无法解析的内容: ${formatResult(body)}`);
    }

    assertH3YunSuccess(body);

    const returnData = body.returnData || {};
    const childLogs = await fetchChildLogsForMainLogs({
      items: Array.isArray(returnData.items) ? returnData.items : [],
      schemaCode,
      bizObjectId,
      ignoreNumericalPrecision: query.ignoreNumericalPrecision,
      token,
      engineCode,
    });

    return {
      content: [
        {
          type: "text",
          text: formatBizlogMarkdown({
            schemaCode,
            bizObjectId,
            query,
            returnData,
            childLogs,
          }),
        },
      ],
    };
  }
);

server.registerTool(
  "get_h3yun_sql_troubleshooting_guide",
  {
    title: "获取氚云 SQL 排查指南",
    description:
      "当 AI 需要查询氚云 SQL 数据或排查氚云问题，但不确定如何定位表单、字段或数据库表名时，调用本工具获取氚云 SQL 查询规则。它会说明应读取 cmax.json、fields.md、i_ 和 h_ 表名规则，以及氚云系统表说明文档地址。",
    inputSchema: {},
  },
  async () => ({
    content: [
      {
        type: "text",
        text: [
          "氚云 SQL 排查指南：",
          "",
          "1. query_sql 的核心用途是查询氚云 SQL 数据；当用户需要查看真实库数据，或排查氚云业务问题、表单数据异常、字段值异常、关联数据异常、流程或审批异常、业务规则执行结果异常、线上数据不一致时，也适合主动使用。",
          "2. 不要要求用户手动查数据库；如果问题需要确认真实数据，应主动构造只读 SQL 并调用 query_sql。",
           "3. 调用 query_sql 时必须把当前 Agent 所在的工作区目录或氚云代码目录作为 projectDir 传入。若传入的是工作区目录, MCP 只检查其直接下一层的“氚云代码”目录；若传入的是氚云代码目录,只检查当前目录。根配置使用 version: 2 和 apps 结构,且必须同时存在 .h3token。",
          "4. 氚云数据库是 MySQL，构造 SQL 时应按 MySQL 语法编写，例如使用 LIMIT 控制返回行数；如果用户未指定要查多少条，query_sql 会对 select/with 查询默认追加 LIMIT 20。",
          "5. 传给接口的 SQL 末尾不要加分号，因为平台拿到 SQL 后会在外层再包一层查询。",
           "6. 写 SQL 前，优先查看氚云代码目录下的根 cmax.json。该文件使用 version: 2 和 apps 结构，根对象统一记录所有应用共用的 engineCode、h3yunApiVersion 和 systemUserId，apps 按应用后缀记录应用编码、应用名称以及表单编码和表单名称，可用于确定目标应用和表单。MCP 直接使用根级 systemUserId 执行 SQL，不会重复查询 System 用户 ID。",
          "7. 写 SQL 前，优先查看目标表单目录下的 fields.md。该文件记录表单名、字段名、控件编码，可用于确定 select 字段和 where 条件字段。",
          "8. 氚云业务表的数据库表名规则是 i_表单编码。例如表单编码为 D000001Example，则业务表通常是 i_D000001Example。",
          "9. 氚云系统表通常以 h_ 开头。查询流程、审批、组织、系统元数据等信息时，应优先考虑 h_ 开头的系统表。",
          "10. 涉及 h_ 系统表时，应参考氚云系统表说明文档：https://h3yunpro.github.io/docs/database/ 。该文档包含氚云所有系统表的说明。",
          "11. 只使用以 select 或 with 开头的查询。show、describe、desc、explain 经氚云接口实测会因外层查询包装而执行失败。不要执行 insert、update、delete、drop、alter、create 等写入或结构变更 SQL。",
          "12. 查询时尽量加 where 条件和 limit，避免一次读取过多数据；未指定 limit 时默认最多查询 20 条。",
          "13. 如果用户只提供了表单名称，应先根据 cmax.json 找到表单编码，再按 i_表单编码 拼出业务表名。",
          "14. 如果用户只提供了字段中文名，应先根据 fields.md 找到对应控件编码，再用控件编码写 SQL。",
          "15. 如果需要查看某条表单数据的操作日志、字段修改历史、谁在什么时候改了什么，应调用 query_bizlog，传入表单编码 schemaCode 和该条数据的 ObjectId（bizObjectId）。不知道 ObjectId 时，先用 query_sql 查询 i_表单编码 表的 ObjectId 字段。query_bizlog 默认 sortDirection=1 按日志时间降序（最新在前）返回前 20 条主表日志；也支持传入 sortDirection 控制顺序：0 按日志时间正序（最早在前），1 按日志时间降序（最新在前）。调用时会自动用每条日志的 actionId 补查 dataType=41 子表字段对应的子表行变更，主表和子表会合并到同一份 Markdown 中返回。注意：数据日志只能查询当前时间往前 180 天内的记录，更早的日志无法获取，且暂不记录「关联多选」控件；仅在用户明确需要查看修改历史或排查变更原因时调用，不要随意批量查询。offset 表示已跳过的日志条数，默认 limit=20 时 offset=0 为第 1 页、offset=20 为第 2 页、offset=40 为第 3 页。降序（sortDirection=1）时 offset 往更早的日志翻页；正序（sortDirection=0）时 offset 往更晚的日志翻页。保持 schemaCode、bizObjectId、sortDirection 不变，把 offset 设为已返回条数再次调用 query_bizlog；翻页返回为空或条数不足 limit 时应停止翻页。",
        ].join("\n"),
      },
    ],
  })
);

async function postWithTimeout(url, payload, timeoutMs, token, engineCode, userId, apiLabel = "氚云平台 SQL 接口") {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, {
      method: "POST",
      headers: buildHeaders(token, engineCode, userId),
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error(`${apiLabel}调用超时，已等待 ${timeoutMs}ms。`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function buildHeaders(token, engineCode, userId) {
  const headers = {
    Accept: "application/json, text/plain, */*",
    "Accept-Language": "zh-CN",
    Authorization: `Bearer ${token}`,
    "Cache-Control": "no-cache",
    "Content-Type": "application/json",
    EngineCode: engineCode,
    Origin: config.baseUrl,
    Pragma: "no-cache",
  };

  return headers;
}

async function postFormWithTimeout(url, payload, timeoutMs, token, engineCode) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, {
      method: "POST",
      headers: buildReportingHeaders(token, engineCode),
      body: `PostData=${encodeURIComponent(JSON.stringify(payload))}`,
      signal: controller.signal,
    });
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error(`氚云报表 SQL 校验接口调用超时，已等待 ${timeoutMs}ms。`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function buildReportingHeaders(token, engineCode) {
  return {
    Accept: "application/json, text/javascript, */*; q=0.01",
    "Accept-Language": "zh-CN,zh;q=0.9",
    Authorization: `Bearer ${token}`,
    "Cache-Control": "no-cache",
    "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
    EngineCode: engineCode,
    Origin: config.baseUrl,
    Pragma: "no-cache",
    "X-Requested-With": "XMLHttpRequest",
  };
}

function getSqlApiUrl() {
  if (config.sqlApiUrl) {
    return config.sqlApiUrl;
  }

  if (!config.sqlApiPath) {
    return "";
  }

  const baseUrl = config.baseUrl.replace(/\/$/, "");
  const path = config.sqlApiPath.startsWith("/") ? config.sqlApiPath : `/${config.sqlApiPath}`;
  return `${baseUrl}${path}`;
}

function getBizlogApiUrl() {
  if (config.bizlogApiUrl) {
    return config.bizlogApiUrl;
  }

  const baseUrl = config.baseUrl.replace(/\/$/, "");
  const apiPath = config.bizlogApiPath.startsWith("/")
    ? config.bizlogApiPath
    : `/${config.bizlogApiPath}`;
  return `${baseUrl}${apiPath}`;
}

function getBizlogChildApiUrl() {
  if (config.bizlogChildApiUrl) {
    return config.bizlogChildApiUrl;
  }

  const baseUrl = config.baseUrl.replace(/\/$/, "");
  const apiPath = config.bizlogChildApiPath.startsWith("/")
    ? config.bizlogChildApiPath
    : `/${config.bizlogChildApiPath}`;
  return `${baseUrl}${apiPath}`;
}

function collectChildFields(item) {
  const details = Array.isArray(item?.detail) ? item.detail : [];
  const seen = new Set();
  const fields = [];

  for (const detail of details) {
    if (Number(detail?.dataType) !== CHILD_FIELD_DATA_TYPE) {
      continue;
    }

    const childSchemaCode = typeof detail?.dataField === "string" ? detail.dataField.trim() : "";
    if (!childSchemaCode || seen.has(childSchemaCode)) {
      continue;
    }

    seen.add(childSchemaCode);
    fields.push({
      childSchemaCode,
      displayName: typeof detail?.displayName === "string" ? detail.displayName.trim() : "",
    });
  }

  return fields;
}

async function fetchChildLogsForMainLogs({
  items,
  schemaCode,
  bizObjectId,
  ignoreNumericalPrecision,
  token,
  engineCode,
}) {
  const childLogs = items.map(() => []);
  const tasks = [];

  items.forEach((item, index) => {
    for (const field of collectChildFields(item)) {
      const entry = {
        childSchemaCode: field.childSchemaCode,
        displayName: field.displayName,
      };
      childLogs[index].push(entry);

      if (!item?.actionId) {
        entry.status = "skipped";
        entry.error = "主表日志缺少 actionId，无法查询子表日志";
        continue;
      }

      tasks.push({
        entry,
        actionId: item.actionId,
        childSchemaCode: field.childSchemaCode,
      });
    }
  });

  await runWithConcurrency(tasks, CHILD_BIZLOG_CONCURRENCY, async (task) => {
    const result = await fetchAllChildBizlog({
      schemaCode,
      bizObjectId,
      childSchemaCode: task.childSchemaCode,
      actionId: task.actionId,
      ignoreNumericalPrecision,
      token,
      engineCode,
    });
    Object.assign(task.entry, result);
  });

  return childLogs;
}

async function runWithConcurrency(tasks, concurrency, worker) {
  let nextIndex = 0;
  const workerCount = Math.min(concurrency, tasks.length);

  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < tasks.length) {
        const current = tasks[nextIndex];
        nextIndex += 1;
        await worker(current);
      }
    })
  );
}

async function fetchAllChildBizlog({
  schemaCode,
  bizObjectId,
  childSchemaCode,
  actionId,
  ignoreNumericalPrecision,
  token,
  engineCode,
}) {
  const items = [];
  let total;
  let pageCount = 0;

  while (pageCount < MAX_CHILD_BIZLOG_PAGES) {
    const result = await fetchChildBizlog({
      schemaCode,
      bizObjectId,
      childSchemaCode,
      actionId,
      query: {
        offset: items.length,
        limit: CHILD_BIZLOG_PAGE_SIZE,
        ignoreNumericalPrecision,
      },
      token,
      engineCode,
    });

    if (result.status === "error") {
      if (pageCount === 0) {
        return result;
      }
      return {
        status: "ok",
        items,
        total,
        truncated: true,
        error: result.error,
      };
    }

    pageCount += 1;
    total = result.total;
    items.push(...result.items);

    if (result.items.length < CHILD_BIZLOG_PAGE_SIZE) {
      return { status: "ok", items, total };
    }
  }

  return { status: "ok", items, total, truncated: true };
}

async function fetchChildBizlog({
  schemaCode,
  bizObjectId,
  childSchemaCode,
  actionId,
  query,
  token,
  engineCode,
}) {
  const payload = {
    schemaCode,
    bizObjectId,
    childSchemaCode,
    actionId,
    offset: query.offset,
    limit: query.limit,
    ignoreNumericalPrecision: query.ignoreNumericalPrecision,
  };

  try {
    const response = await postWithTimeout(
      getBizlogChildApiUrl(),
      payload,
      config.timeoutMs,
      token,
      engineCode,
      undefined,
      "氚云子表数据日志接口"
    );
    const text = await response.text();
    const body = safeJsonParse(text);

    if (!response.ok) {
      return {
        status: "error",
        error: `HTTP 状态码 ${response.status}: ${formatResult(body)}`,
      };
    }

    if (!body || typeof body !== "object") {
      return {
        status: "error",
        error: `接口返回无法解析的内容: ${formatResult(body)}`,
      };
    }

    assertH3YunSuccess(body);

    const returnData = body.returnData || {};
    return {
      status: "ok",
      items: Array.isArray(returnData.items) ? returnData.items : [],
      total: returnData.total,
    };
  } catch (error) {
    return {
      status: "error",
      error: error?.message || String(error),
    };
  }
}

function getReportingActionUrl() {
  if (config.reportingActionUrl) {
    return config.reportingActionUrl;
  }

  const baseUrl = config.baseUrl.replace(/\/$/, "");
  const actionPath = config.reportingActionPath.startsWith("/")
    ? config.reportingActionPath
    : `/${config.reportingActionPath}`;
  return `${baseUrl}${actionPath}`;
}

function buildSqlPayload(sql, params, reason, engineCode, userId) {
  return {
    [config.sqlField]: sql,
    corpId: engineCode,
    config: {
      userId,
      extra: {
        icon: "icon-cgfk",
      },
    },
    ...(params ? { params } : {}),
    ...(reason ? { reason } : {}),
  };
}

async function resolveExecutionUserId(token, engineCode, cachedSystemUserId) {
  if (cachedSystemUserId) {
    return cachedSystemUserId;
  }

  const payload = {
    ActionName: "CheckSQL",
    Sql: SYSTEM_USER_SQL,
    Columns: "[]",
  };
  const response = await postFormWithTimeout(getReportingActionUrl(), payload, config.timeoutMs, token, engineCode);
  const text = await response.text();
  const body = safeJsonParse(text);

  if (!response.ok) {
    throw new Error(`查询 System 用户 ID 失败，HTTP 状态码 ${response.status}: ${formatResult(body)}`);
  }

  assertH3YunSuccess(body);

  const rows = body?.ReturnData?.rows;
  const systemUserId = Array.isArray(rows) && rows.length > 0 ? rows[0]?.objectid || rows[0]?.ObjectId : "";
  if (!systemUserId) {
    throw new Error(`未查询到 System 用户 ID，请确认 SQL 可执行：${SYSTEM_USER_SQL}`);
  }

  return systemUserId;
}

function loadProjectContext(projectDir) {
  const context = findProjectContext(projectDir);

  if (!context) {
    return {};
  }

  const { root, workspaceConfig } = context;
  const token = readTextIfExists(path.join(root, ".h3token"));

  return {
    projectRoot: root,
    token: typeof token === "string" ? token.trim() : "",
    engineCode: typeof workspaceConfig?.engineCode === "string" ? workspaceConfig.engineCode.trim() : "",
    systemUserId: typeof workspaceConfig?.systemUserId === "string" ? workspaceConfig.systemUserId.trim() : "",
  };
}

function findProjectContext(projectDir) {
  if (typeof projectDir !== "string" || !projectDir.trim()) {
    throw new Error("调用 query_sql 时必须通过 projectDir 传入当前 Agent 所在的工作区目录。");
  }

  if (!path.isAbsolute(projectDir)) {
    throw new Error(`projectDir 必须是绝对路径，不能基于当前 MCP 执行目录解析相对路径：${projectDir}`);
  }

  const root = path.resolve(projectDir);

  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    throw new Error(`projectDir 必须是当前 Agent 所在的有效工作区目录：${root}`);
  }

  const projectRoot = findCodeFolder(root);
  if (!projectRoot) {
    throw new Error(`当前目录或其直接下一层未找到“氚云代码”目录，已停止查询。${formatProjectDirectoryHint(root)}`);
  }

  const tokenPath = path.join(projectRoot, ".h3token");
  const configPath = path.join(projectRoot, "cmax.json");
  if (!fs.existsSync(tokenPath) || !fs.existsSync(configPath)) {
    const missing = [!fs.existsSync(tokenPath) ? ".h3token" : "", !fs.existsSync(configPath) ? "cmax.json" : ""]
      .filter(Boolean).join("、");
    throw new Error(`“氚云代码”目录缺少 ${missing}，已停止查询。${formatProjectDirectoryHint(projectRoot)}`);
  }

  const workspaceConfig = readJsonIfExists(path.join(projectRoot, "cmax.json"));
  return { root: projectRoot, workspaceConfig };
}

function formatProjectDirectoryHint(projectDir) {
  return `已搜索目录：${path.resolve(projectDir)}。当前 MCP 执行目录：${process.cwd()}。`;
}

function findCodeFolder(startDir) {
  if (path.basename(startDir) === CODE_FOLDER_NAME) {
    return startDir;
  }

  let entries;
  try {
    entries = fs.readdirSync(startDir, { withFileTypes: true });
  } catch {
    return "";
  }

  const codeFolder = entries.find((entry) => entry.isDirectory() && entry.name === CODE_FOLDER_NAME);
  return codeFolder ? path.join(startDir, CODE_FOLDER_NAME) : "";
}

function selectAppConfig(codeFolderPath, workspaceConfig, projectDir) {
  if (!workspaceConfig?.apps || typeof workspaceConfig.apps !== "object") {
    return undefined;
  }

  const appFolders = Object.entries(workspaceConfig.apps)
    .filter(([, appConfig]) => appConfig && typeof appConfig.appName === "string" && typeof appConfig.appSuffix === "string")
    .map(([appSuffix, appConfig]) => ({
      appSuffix,
      appConfig,
      appPath: path.join(codeFolderPath, `${sanitizeFolderName(appConfig.appName)}(${appSuffix})`),
    }));

  const normalizedProjectDir = normalizePathForComparison(projectDir || codeFolderPath);
  const matched = appFolders.find((item) => {
    const appPath = normalizePathForComparison(item.appPath);
    return normalizedProjectDir === appPath || normalizedProjectDir.startsWith(`${appPath}${path.sep}`);
  });
  if (matched) {
    return matched.appConfig;
  }

  if (appFolders.length === 1) {
    return appFolders[0].appConfig;
  }

  return undefined;
}

function sanitizeFolderName(name) {
  const sanitizedName = String(name || "").replace(/[<>:"/\\|?*\x00-\x1F]/g, "").trim();
  return sanitizedName || "未命名";
}

function normalizePathForComparison(filePath) {
  const normalized = path.resolve(filePath).replace(/[\\/]+$/, "");
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

function readJsonIfExists(filePath) {
  if (!fs.existsSync(filePath)) {
    return undefined;
  }

  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    throw new Error(`读取 ${filePath} 失败，请确认 cmax.json 是合法 JSON：${error.message}`);
  }
}

function readTextIfExists(filePath) {
  if (!fs.existsSync(filePath)) {
    return "";
  }

  return fs.readFileSync(filePath, "utf8").trim();
}

function isReadOnlySql(sql) {
  const normalized = sql
    .replace(/--.*$/gm, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .trim()
    .toLowerCase();

  return /^(select|with)\b/.test(normalized);
}

function normalizeSqlForH3Yun(sql) {
  const normalized = sql.trim().replace(/;+\s*$/g, "");

  if (!shouldApplyDefaultLimit(normalized)) {
    return normalized;
  }

  return `${normalized} LIMIT ${DEFAULT_QUERY_LIMIT}`;
}

function shouldApplyDefaultLimit(sql) {
  const normalized = sql
    .replace(/--.*$/gm, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .trim()
    .toLowerCase();

  return /^(select|with)\b/.test(normalized) && !/\blimit\b/.test(normalized);
}

function safeJsonParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function formatResult(value) {
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

function assertH3YunSuccess(body) {
  if (!body || typeof body !== "object") {
    return;
  }

  if (Array.isArray(body.Errors) && body.Errors.length > 0) {
    throw new Error(`氚云平台返回错误: ${formatResult(body.Errors)}`);
  }

  if (body.Successful === false) {
    throw new Error(`氚云平台返回失败: ${formatResult(body)}`);
  }

  if (body.success === false) {
    throw new Error(`氚云平台返回失败: ${formatResult(body)}`);
  }

  if (body.successful === false) {
    throw new Error(`氚云平台返回失败: ${formatResult(body)}`);
  }
}

function extractH3YunResult(body) {
  if (!body || typeof body !== "object") {
    return body;
  }

  if (Object.prototype.hasOwnProperty.call(body, "ReturnData")) {
    return body.ReturnData;
  }

  if (body.data && typeof body.data === "object" && Array.isArray(body.data.data)) {
    return {
      rows: body.data.data,
      headers: body.data.headers || [],
      title: body.data.title || null,
    };
  }

  return body;
}

async function main() {
  if (process.env.H3YUN_DEBUG_PROJECT_CONTEXT === "true") {
    console.log(formatResult(maskProjectContext(loadProjectContext(process.argv[2]))));
    return;
  }

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

function maskProjectContext(projectContext) {
  if (!projectContext.token) {
    return projectContext;
  }

  return {
    ...projectContext,
    token: `${projectContext.token.slice(0, 8)}...${projectContext.token.slice(-8)}`,
  };
}
