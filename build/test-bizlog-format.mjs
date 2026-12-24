#!/usr/bin/env node
// 数据日志 Markdown 格式化单元测试。全部使用脱敏的占位数据，不含任何客户真实数据。
// 用法：node build/test-bizlog-format.mjs

import assert from "node:assert/strict";
import {
  formatBizlogMarkdown,
  formatLogValue,
  escapeMarkdownTableCell,
} from "../src/bizlog-format.js";

const mockReturnData = {
  total: 0,
  items: [
    {
      objectId: "log-0001",
      logTime: "2026-01-02 10:00:00",
      operationType: "normal:update",
      description: null,
      detail: [
        {
          valueConversionFailed: false,
          oldValueConversionFailed: false,
          dataField: "ModifiedTime",
          displayName: "修改时间",
          dataType: 5,
          value: "2026-01-02 10:00:00",
          controlType: 0,
          oldValue: "2026-01-02 09:00:00",
        },
        {
          valueConversionFailed: false,
          oldValueConversionFailed: false,
          dataField: "F0000001",
          displayName: "测试金额",
          dataType: 7,
          value: "100.5",
          controlType: 0,
          oldValue: "0",
        },
        {
          valueConversionFailed: false,
          oldValueConversionFailed: false,
          dataField: "D000001Test",
          displayName: "关联测试数据",
          dataType: 41,
          value: "",
          controlType: 0,
          oldValue: "",
        },
      ],
      userId: "user-0001",
      actionId: "action-0001",
      entryId: "entry-0001",
      userName: "张三",
      avatar: "https://example.invalid/avatar.png",
      hasConversionError: false,
    },
    {
      objectId: "log-0002",
      logTime: "2026-01-01 09:00:00",
      operationType: "normal:insert",
      description: "由测试流程创建",
      detail: null,
      userId: "user-0002",
      actionId: "action-0002",
      entryId: "entry-0002",
      userName: "李四",
      avatar: "",
      hasConversionError: false,
    },
  ],
};

const md = formatBizlogMarkdown({
  schemaCode: "D000001Example",
  bizObjectId: "OBJECT_ID_PLACEHOLDER",
  query: { offset: 0, limit: 20, sortDirection: 1, ignoreNumericalPrecision: true },
  returnData: mockReturnData,
  now: new Date(2026, 11, 24, 12, 0, 0),
});

assert.match(md, /^# 氚云数据日志/m);
assert.match(md, /表单编码：`D000001Example`/);
assert.match(md, /数据 ObjectId：`OBJECT_ID_PLACEHOLDER`/);
assert.match(md, /本次返回日志条数：2/);
assert.match(md, /查询范围：offset=0（第 1 页），limit=20，sortDirection=1/);
assert.match(md, /按日志时间降序，最新在前/);
assert.match(md, /数据日志范围：仅保留最近 180 天（\d{4}-\d{2}-\d{2} 至 2026-12-24），更早的日志接口无法返回；暂不记录「关联多选」控件/);
assert.doesNotMatch(md, /接口返回 total/);
assert.match(md, /## 日志 1：张三 · 编辑 · 2026-01-02 10:00:00/);
assert.match(md, /\| 测试金额 \| `F0000001` \| 7 \| 0 \| 100\.5 \|/);
assert.match(md, /\| 关联测试数据 \| `D000001Test` \| 41（子表） \| — \| — \|/);
assert.match(md, /操作人：张三/);
assert.match(md, /- 操作类型：编辑/);
assert.match(md, /## 日志 2：李四 · 新增 · 2026-01-01 09:00:00/);
assert.match(md, /> 由测试流程创建/);
assert.doesNotMatch(md, /- 描述：/);
assert.doesNotMatch(md, /日志记录 ID/);
assert.doesNotMatch(md, /EntryId/);
assert.doesNotMatch(md, /normal:update|normal:insert/);
assert.match(md, /字段明细：接口未返回字段级变更明细/);
assert.doesNotMatch(md, /avatar/);
assert.doesNotMatch(md, /可能还有更多日志/);

// 主表日志合并子表变更
const childItems = [
  {
    objectId: "child-log-0001",
    bizObjectId: "child-row-0001",
    parentIndex: 0,
    actionType: 2,
    detail: [
      {
        valueConversionFailed: false,
        oldValueConversionFailed: false,
        dataField: "F0000001",
        displayName: "测试金额",
        dataType: 7,
        value: "0",
        controlType: 0,
        oldValue: "50",
      },
    ],
    hasConversionError: false,
  },
  {
    objectId: "child-log-0002",
    bizObjectId: "child-row-0002",
    parentIndex: 1,
    actionType: 2,
    detail: null,
    hasConversionError: true,
  },
];

const mdWithChild = formatBizlogMarkdown({
  schemaCode: "D000001Example",
  bizObjectId: "OBJECT_ID_PLACEHOLDER",
  query: { offset: 0, limit: 20, sortDirection: 1, ignoreNumericalPrecision: true },
  returnData: mockReturnData,
  childLogs: [
    [
      {
        childSchemaCode: "D000001Test",
        displayName: "关联测试数据",
        status: "ok",
        limit: 100,
        total: 2,
        items: childItems,
      },
      {
        childSchemaCode: "D000002Skip",
        displayName: "测试失败子表",
        status: "error",
        error: "HTTP 状态码 500",
      },
      {
        childSchemaCode: "D000003Truncated",
        displayName: "测试截断子表",
        status: "ok",
        total: 150,
        items: childItems,
        truncated: true,
      },
    ],
    [],
  ],
});
assert.match(mdWithChild, /### 子表变更：关联测试数据（`D000001Test`）/);
assert.match(mdWithChild, /#### 子表行 1（parentIndex=0）/);
assert.match(mdWithChild, /- 子表行 ObjectId：`child-row-0001`/);
assert.match(mdWithChild, /- actionType：2/);
assert.doesNotMatch(mdWithChild, /子表日志 ID/);
assert.doesNotMatch(mdWithChild, /接口返回 total/);
assert.match(mdWithChild, /\| 测试金额 \| `F0000001` \| 7 \| 50 \| 0 \|/);
assert.match(mdWithChild, /#### 子表行 2（parentIndex=1）/);
assert.match(mdWithChild, /转换异常：是（接口标记该子表行存在值转换失败）/);
assert.match(mdWithChild, /### 子表变更：测试失败子表（`D000002Skip`）/);
assert.match(mdWithChild, /> 子表日志查询失败：HTTP 状态码 500/);
assert.match(mdWithChild, /### 子表变更：测试截断子表（`D000003Truncated`）/);
assert.match(mdWithChild, /已达到自动拉取上限，以上仅展示已拉取的 2 行/);
assert.equal((mdWithChild.match(/### 子表变更：/g) || []).length, 3);

// 达到 limit 时给出继续往前查询的建议 offset
const pagedMd = formatBizlogMarkdown({
  schemaCode: "D000001Example",
  bizObjectId: "OBJECT_ID_PLACEHOLDER",
  query: { offset: 0, limit: 2, sortDirection: 1, ignoreNumericalPrecision: true },
  returnData: mockReturnData,
});
assert.match(pagedMd, /已达到 limit=2，可能还有更早的日志/);
assert.match(pagedMd, /将 offset 设为 2（第 2 页）、limit 设为 2/);
assert.match(pagedMd, /若下一页返回为空或条数不足 2，说明已到可查询范围边界（仅支持最近 180 天），无需继续翻页/);

// 正序查询：sortDirection=0，offset 往更晚的日志翻页
const ascPagedMd = formatBizlogMarkdown({
  schemaCode: "D000001Example",
  bizObjectId: "OBJECT_ID_PLACEHOLDER",
  query: { offset: 0, limit: 2, sortDirection: 0, ignoreNumericalPrecision: true },
  returnData: mockReturnData,
});
assert.match(ascPagedMd, /按日志时间正序，最早在前/);
assert.match(ascPagedMd, /可能还有更晚的日志/);
assert.match(ascPagedMd, /如需继续往后查/);
assert.match(ascPagedMd, /sortDirection=0 不变/);
assert.match(ascPagedMd, /将 offset 设为 2（第 2 页）、limit 设为 2/);
assert.match(ascPagedMd, /说明没有更多日志，无需继续翻页/);
assert.doesNotMatch(ascPagedMd, /继续往前查/);

const ascEmptyMd = formatBizlogMarkdown({
  schemaCode: "D000001Example",
  bizObjectId: "OBJECT_ID_PLACEHOLDER",
  query: { offset: 20, limit: 20, sortDirection: 0, ignoreNumericalPrecision: true },
  returnData: {},
});
assert.match(ascEmptyMd, /该位置之后已没有日志，无需继续翻页/);

// 非首页的下一页提示 offset 继续累加
const nextPageMd = formatBizlogMarkdown({
  schemaCode: "D000001Example",
  bizObjectId: "OBJECT_ID_PLACEHOLDER",
  query: { offset: 2, limit: 2, sortDirection: 1, ignoreNumericalPrecision: true },
  returnData: mockReturnData,
});
assert.match(nextPageMd, /将 offset 设为 4（第 3 页）、limit 设为 2/);

// 空结果
const emptyMd = formatBizlogMarkdown({
  schemaCode: "D000001Example",
  bizObjectId: "OBJECT_ID_PLACEHOLDER",
  query: { offset: 0, limit: 20, sortDirection: 1, ignoreNumericalPrecision: true },
  returnData: {},
});
assert.match(emptyMd, /未查询到数据日志/);
assert.match(emptyMd, /已超出 180 天可查询范围，无需继续翻页/);

// 表格转义与转换失败标记
assert.equal(escapeMarkdownTableCell("a|b\nc"), "a\\|b<br>c");
assert.equal(formatLogValue(null, false), "（空）");
assert.equal(formatLogValue("", true), "（空字符串）（转换失败）");

// 未知操作类型原样展示
const unknownOpMd = formatBizlogMarkdown({
  schemaCode: "D000001Example",
  bizObjectId: "OBJECT_ID_PLACEHOLDER",
  query: { offset: 0, limit: 20, sortDirection: 1, ignoreNumericalPrecision: true },
  returnData: {
    total: 1,
    items: [
      {
        objectId: "log-0003",
        logTime: "2026-01-03 08:00:00",
        operationType: "custom:unknown",
        detail: [
          {
            displayName: "字段A",
            dataField: "F0000002",
            dataType: 1,
            value: "x|y",
            oldValue: "old",
            valueConversionFailed: true,
            oldValueConversionFailed: false,
          },
        ],
      },
    ],
  },
});
assert.match(unknownOpMd, /## 日志 1：（未知操作人） · custom:unknown · 2026-01-03 08:00:00/);
assert.match(unknownOpMd, /操作类型：custom:unknown/);
assert.match(unknownOpMd, /\| 字段A \| `F0000002` \| 1 \| old \| x\\\|y（转换失败） \|/);

// 操作类型中文映射
const operationTypeCases = [
  ["normal:insert", "新增"],
  ["normal:update", "编辑"],
  ["rollup:update", "汇总计算更新"],
  ["other:update", "其他更新"],
  ["automation:update", "自动化更新"],
  ["automation:insert", "自动化新增"],
];
for (const [code, label] of operationTypeCases) {
  const opMd = formatBizlogMarkdown({
    schemaCode: "D000001Example",
    bizObjectId: "OBJECT_ID_PLACEHOLDER",
    query: { offset: 0, limit: 20, sortDirection: 1, ignoreNumericalPrecision: true },
    returnData: {
      total: 1,
      items: [
        {
          objectId: "log-op",
          logTime: "2026-01-04 08:00:00",
          operationType: code,
          userName: "测试用户",
          detail: null,
        },
      ],
    },
  });
  assert(
    opMd.includes(`## 日志 1：测试用户 · ${label} · 2026-01-04 08:00:00`),
    `标题应映射操作类型 ${code} -> ${label}`
  );
  assert(opMd.includes(`- 操作类型：${label}`), `操作类型应映射 ${code} -> ${label}`);
  assert(!opMd.includes(code), `操作类型不应显示原始编码 ${code}`);
}

console.log("数据日志格式化测试通过");
