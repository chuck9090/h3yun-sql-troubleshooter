// 将氚云数据日志接口（主表与子表）返回格式化为 Markdown，便于人和 AI 阅读。
// 注意：本文件只负责格式化，不包含任何客户真实数据。

const OPERATION_TYPE_LABELS = {
  "normal:insert": "新增",
  "normal:update": "编辑",
  "rollup:update": "汇总计算更新",
  "other:update": "其他更新",
  "automation:update": "自动化更新",
  "automation:insert": "自动化新增",
};
const CHILD_DATA_TYPE = 41;
const ASC_SORT_DIRECTION = 0;
const DESC_SORT_DIRECTION = 1;
const BIZLOG_RETENTION_DAYS = 180;

export function formatOperationType(operationType) {
  const key = String(operationType || "");
  return OPERATION_TYPE_LABELS[key] || key;
}

export function escapeMarkdownTableCell(value) {
  return String(value ?? "")
    .replace(/\|/g, "\\|")
    .replace(/\r?\n/g, "<br>");
}

export function formatLogValue(value, conversionFailed) {
  let text;
  if (value === null || value === undefined) {
    text = "（空）";
  } else if (value === "") {
    text = "（空字符串）";
  } else {
    text = String(value);
  }

  if (conversionFailed) {
    text = `${text}（转换失败）`;
  }

  return escapeMarkdownTableCell(text);
}

export function formatBizlogMarkdown({ schemaCode, bizObjectId, query, returnData, childLogs, now }) {
  const items = Array.isArray(returnData?.items) ? returnData.items : [];
  const lines = [];
  const currentTime = now instanceof Date ? now : new Date();
  const earliestTime = new Date(
    currentTime.getTime() - BIZLOG_RETENTION_DAYS * 24 * 60 * 60 * 1000
  );

  lines.push("# 氚云数据日志");
  lines.push("");
  lines.push(`- 表单编码：\`${schemaCode}\``);
  lines.push(`- 数据 ObjectId：\`${bizObjectId}\``);
  const sortDirection = Number(query.sortDirection);
  const sortNote =
    sortDirection === DESC_SORT_DIRECTION
      ? "（按日志时间降序，最新在前）"
      : sortDirection === ASC_SORT_DIRECTION
        ? "（按日志时间正序，最早在前）"
        : "";
  lines.push(
    `- 查询范围：offset=${query.offset}${formatPageLabel(query.offset, query.limit)}，limit=${query.limit}，sortDirection=${query.sortDirection}${sortNote}`
  );
  lines.push(
    `- 数据日志范围：仅保留最近 ${BIZLOG_RETENTION_DAYS} 天（${formatDate(earliestTime)} 至 ${formatDate(currentTime)}），更早的日志接口无法返回；暂不记录「关联多选」控件`
  );
  lines.push(`- 本次返回日志条数：${items.length}`);
  lines.push("");

  if (items.length === 0) {
    const emptyHint =
      sortDirection === ASC_SORT_DIRECTION
        ? `若 offset 大于 0，可能该位置之后已没有日志，无需继续翻页。数据日志仅支持最近 ${BIZLOG_RETENTION_DAYS} 天。`
        : `若 offset 大于 0，可能没有更早的日志，或已超出 ${BIZLOG_RETENTION_DAYS} 天可查询范围，无需继续翻页。`;
    lines.push(`未查询到数据日志。请确认表单编码和 ObjectId 是否正确；${emptyHint}`);
  } else {
    items.forEach((item, index) => {
      const childSections = Array.isArray(childLogs?.[index]) ? childLogs[index] : [];
      lines.push(...formatLogItem(item, index, childSections));
      lines.push("");
    });
  }

  if (items.length > 0 && items.length >= query.limit) {
    const nextOffset = (Number(query.offset) || 0) + items.length;
    const nextOffsetText = `${nextOffset}${formatPageLabel(nextOffset, query.limit)}`;

    if (sortDirection === ASC_SORT_DIRECTION) {
      lines.push(
        `> 本次返回 ${items.length} 条日志，已达到 limit=${query.limit}，可能还有更晚的日志。如需继续往后查，请保持 schemaCode、bizObjectId、sortDirection=0 不变，将 offset 设为 ${nextOffsetText}、limit 设为 ${query.limit}，再次调用 query_bizlog。若下一页返回为空或条数不足 ${query.limit}，说明没有更多日志，无需继续翻页。`
      );
    } else if (sortDirection === DESC_SORT_DIRECTION) {
      lines.push(
        `> 本次返回 ${items.length} 条日志，已达到 limit=${query.limit}，可能还有更早的日志。如需继续往前查，请保持 schemaCode、bizObjectId、sortDirection=1 不变，将 offset 设为 ${nextOffsetText}、limit 设为 ${query.limit}，再次调用 query_bizlog。若下一页返回为空或条数不足 ${query.limit}，说明已到可查询范围边界（仅支持最近 ${BIZLOG_RETENTION_DAYS} 天），无需继续翻页。`
      );
    } else {
      lines.push(
        `> 本次返回 ${items.length} 条日志，已达到 limit=${query.limit}，可能还有更多日志。如需继续查询，请保持 schemaCode、bizObjectId、sortDirection 不变，将 offset 设为 ${nextOffsetText}、limit 设为 ${query.limit}，再次调用 query_bizlog。若下一页返回为空，说明没有更多日志。`
      );
    }
  }

  return `${lines.join("\n").replace(/\n+$/, "")}\n`;
}

function formatLogItem(item, index, childSections) {
  const lines = [];
  const logTime = item?.logTime || "时间未知";
  const userName = formatInlineText(item?.userName, "（未知操作人）");
  const operationType = item?.operationType || "";
  const operationLabel = formatOperationType(operationType);
  const operationSuffix = operationLabel;
  const titleParts = [userName, operationSuffix, logTime].filter(Boolean);

  lines.push(`## 日志 ${index + 1}：${titleParts.join(" · ")}`);
  lines.push("");

  const description = formatInlineText(item?.description, "");
  if (description) {
    lines.push(`> ${description}`);
    lines.push("");
  }

  lines.push(`- 操作人：${userName}`);
  lines.push(`- 用户 ID：${codeOrEmpty(item?.userId)}`);
  lines.push(`- 操作类型：${formatPlainValue(operationLabel)}`);
  lines.push(`- 日志时间：${logTime}`);
  lines.push(`- ActionId：${codeOrEmpty(item?.actionId)}`);

  if (item?.hasConversionError) {
    lines.push("- 转换异常：是（接口标记该条日志存在值转换失败）");
  }

  lines.push("");

  const details = Array.isArray(item?.detail) ? item.detail : [];
  if (details.length === 0) {
    lines.push(
      "字段明细：接口未返回字段级变更明细（新增记录或该接口不记录字段明细时会出现此情况）。"
    );
  } else {
    lines.push("字段明细：");
    lines.push("");
    lines.push(...formatDetailTable(details));
  }

  for (const section of childSections) {
    lines.push("");
    lines.push(...formatChildLogSection(section));
  }

  return lines;
}

function formatDetailTable(details) {
  const lines = [];
  lines.push("| 字段名称 | 字段编码 | dataType | 旧值 | 新值 |");
  lines.push("| --- | --- | --- | --- | --- |");

  for (const detail of details) {
    const displayName = escapeMarkdownTableCell(detail?.displayName || "（无显示名）");
    const dataField = escapeMarkdownTableCell(detail?.dataField || "");
    const dataType =
      detail?.dataType === undefined || detail?.dataType === null ? "" : String(detail.dataType);
    const isChildField = Number(detail?.dataType) === CHILD_DATA_TYPE;
    const dataTypeText = isChildField ? `${dataType}（子表）` : dataType;
    const oldValue = isChildField
      ? "—"
      : formatLogValue(detail?.oldValue, detail?.oldValueConversionFailed);
    const newValue = isChildField
      ? "—"
      : formatLogValue(detail?.value, detail?.valueConversionFailed);
    const fieldCode = dataField ? `\`${dataField}\`` : "";
    lines.push(`| ${displayName} | ${fieldCode} | ${dataTypeText} | ${oldValue} | ${newValue} |`);
  }

  return lines;
}

function formatChildLogSection(section) {
  const childSchemaCode = section?.childSchemaCode || "";
  const displayName = section?.displayName || "";
  const label = displayName
    ? `${displayName}（\`${childSchemaCode}\`）`
    : `\`${childSchemaCode}\``;
  const lines = [];

  lines.push(`### 子表变更：${label}`);
  lines.push("");

  if (section?.status === "skipped") {
    lines.push(`> 未自动查询该子表：${formatInlineText(section?.error, "未知原因")}`);
    return lines;
  }

  if (section?.status === "error") {
    lines.push(`> 子表日志查询失败：${formatInlineText(section?.error, "未知错误")}`);
    return lines;
  }

  const rows = Array.isArray(section?.items) ? section.items : [];
  lines.push(`- 本次返回子表行变更数：${rows.length}`);
  lines.push("");

  if (rows.length === 0) {
    lines.push("未查询到该子表在该次操作中的行变更记录。");
    return lines;
  }

  lines.push(...formatChildRows(rows));

  if (section?.truncated) {
    lines.push("");
    lines.push(
      section?.error
        ? `> 子表日志未能全部拉取：${formatInlineText(section.error, "未知错误")}，以上仅展示已拉取的 ${rows.length} 行。`
        : `> 子表行变更较多，已达到自动拉取上限，以上仅展示已拉取的 ${rows.length} 行。`
    );
  }

  return lines;
}

function formatChildRows(rows) {
  const lines = [];

  rows.forEach((row, index) => {
    const parentIndexText =
      row?.parentIndex === undefined || row?.parentIndex === null
        ? ""
        : `（parentIndex=${row.parentIndex}）`;
    lines.push(`#### 子表行 ${index + 1}${parentIndexText}`);
    lines.push("");
    lines.push(`- 子表行 ObjectId：${codeOrEmpty(row?.bizObjectId)}`);
    lines.push(`- actionType：${formatPlainValue(row?.actionType)}`);

    if (row?.hasConversionError) {
      lines.push("- 转换异常：是（接口标记该子表行存在值转换失败）");
    }

    lines.push("");

    const details = Array.isArray(row?.detail) ? row.detail : [];
    if (details.length === 0) {
      lines.push("字段明细：接口未返回字段级变更明细。");
    } else {
      lines.push(...formatDetailTable(details));
    }

    lines.push("");
  });

  while (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }

  return lines;
}

function formatPageLabel(offset, limit) {
  const offsetNumber = Number(offset);
  const limitNumber = Number(limit);
  if (!Number.isInteger(offsetNumber) || !Number.isInteger(limitNumber)) {
    return "";
  }
  if (offsetNumber < 0 || limitNumber <= 0 || offsetNumber % limitNumber !== 0) {
    return "";
  }
  return `（第 ${offsetNumber / limitNumber + 1} 页）`;
}

function formatDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatInlineText(value, emptyText) {
  if (value === null || value === undefined || value === "") {
    return emptyText;
  }
  return String(value).replace(/\r?\n/g, " ");
}

function formatPlainValue(value) {
  if (value === null || value === undefined || value === "") {
    return "（无）";
  }
  return String(value);
}

function codeOrEmpty(value) {
  if (value === null || value === undefined || value === "") {
    return "（无）";
  }
  return `\`${String(value)}\``;
}
