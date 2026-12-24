# h3yun-sql-troubleshooter

一个给 AI 使用的氚云查询 MCP 工具。AI 可以调用 `query_sql` 把只读 SQL 发送到氚云平台接口执行并拿到真实数据结果，也可以调用 `query_bizlog` 查询某条表单数据的数据日志和字段修改历史；辅助排查氚云业务问题是它的典型使用场景之一。

## 下载编译版（推荐，无需安装 Node）

推送 tag 后，GitHub Actions 会自动编译并附加到 [Releases](https://github.com/chuck9090/h3yun-sql-troubleshooter/releases/latest) 页面。依赖已全部打包进单个文件，用户不需要安装 Node，也不需要执行 `npm install`。

可下载的产物：

| 文件 | 适用平台 | 是否需要 Node |
| --- | --- | --- |
| `h3yun-sql-troubleshooter-win32-x64.exe` | Windows x64 | 不需要 |
| `h3yun-sql-troubleshooter-linux-x64` | Linux x64 | 不需要 |
| `h3yun-sql-troubleshooter-darwin-x64` | macOS Intel | 不需要 |
| `h3yun-sql-troubleshooter-darwin-arm64` | macOS Apple 芯片 | 不需要 |
| `index.cjs` | 任意平台 | 需要 Node >= 18，但无需安装依赖 |

下载后把可执行文件放到固定目录（路径不要带空格），MCP 配置改为直接指向它：

```json
{
  "mcpServers": {
    "h3yun-sql-troubleshooter": {
      "command": "D:/tools/h3yun-sql-troubleshooter-win32-x64.exe"
    }
  }
}
```

macOS / Linux 需要先赋予执行权限：

```bash
chmod +x ./h3yun-sql-troubleshooter-linux-x64
```

macOS 可能还需要解除隔离：`xattr -d com.apple.quarantine ./h3yun-sql-troubleshooter-darwin-arm64`。

## MCP 配置

已发布到 npm 时，推荐这样配置：

```json
{
  "mcpServers": {
    "h3yun-sql-troubleshooter": {
      "command": "npx",
      "args": ["h3yun-sql-troubleshooter"]
    }
  }
}
```

如果使用本机开发目录，可以直接指向入口文件：

```json
{
  "mcpServers": {
    "h3yun-sql-troubleshooter": {
      "command": "node",
      "args": ["D:/ai/mcps/h3yun-sql-troubleshooter/src/index.js"]
    }
  }
}
```

## 凭据准备

工具需要两个氚云参数：

- `.h3token`：保存从浏览器 Cookie 中取得的 `h3_token` 值。
- `cmax.json`：位于“氚云代码”目录根部，使用 `version: 2` 和 `apps` 结构；根对象记录所有应用共用的 `engineCode`、`h3yunApiVersion` 和 `systemUserId`，`apps` 记录各应用信息。

新版 `h3yun-cmax` 将 `.h3token` 和 `cmax.json` 统一保存到“氚云代码”目录；应用目录下不再保存 `cmax.json`。AI 调用 `query_sql` 时必须通过 `projectDir` 传入当前 Agent 所在工作区目录或“氚云代码”目录的绝对路径。

如果 `projectDir` 本身就是“氚云代码”目录,MCP 只检查当前目录；否则只检查 `projectDir` 的直接子目录中是否有“氚云代码”目录。找到后必须同时存在 `.h3token` 和根 `cmax.json`,否则立即停止查询。MCP 不会搜索更上级、更下级或其他名称目录,也不会使用当前进程目录或环境变量中的项目路径、token、engineCode。根配置包含多个应用时,应确保传入的当前目录能够唯一确定目标应用。

如果没有找到“氚云代码”目录或凭据文件,错误信息会显示已检查的 `projectDir` 和当前 MCP 执行目录。当前 MCP 执行目录仅用于帮助用户判断目录是否传错,不会被用于搜索。AI 应让用户提供工作区目录或“氚云代码”目录,并将该目录作为新的 `projectDir` 重新调用。

示例目录：

```text
C:\workspace\h3yun-projects
└── 氚云代码
    ├── .h3token
    ├── cmax.json
    └── 示例应用(a1a2b3c)
```

如果当前氚云代码目录下有多个应用,执行 SQL 时可直接将 `projectDir` 设为“氚云代码”目录,因为认证参数统一读取根 `cmax.json`。如果需要根据应用配置定位具体表单或字段,再将 `projectDir` 设为目标应用目录。

## 工具

### query_sql

执行氚云只读 SQL 查询。

入参示例：

```json
{
  "sql": "select ObjectId, Name from h_user limit 5",
  "projectDir": "D:/workspace/h3yun-app",
  "reason": "查询用户基础信息"
}
```

行为规则：

- `projectDir` 必填,值为当前工作区目录或“氚云代码”目录的绝对路径。
- 如果 `projectDir` 是“氚云代码”目录,只检查当前目录；否则只检查直接下一层的“氚云代码”目录。该目录必须同时存在根 `cmax.json` 和 `.h3token`。
- 只允许以 `select` 或 `with` 开头的查询。实测 `show`、`describe`、`desc`、`explain` 会因氚云接口在 SQL 外层包装查询而执行失败。
- SQL 末尾的分号会自动移除。
- 用户未指定查询条数时，`select`/`with` 查询会默认追加 `LIMIT 20`。
- 氚云业务表通常是 `i_表单编码`，系统表通常以 `h_` 开头。

### get_h3yun_sql_troubleshooting_guide

返回给 AI 使用的氚云 SQL 查询指南，说明如何根据 `cmax.json`、`fields.md`、业务表和系统表规则定位表单、字段和数据库表名。

### query_bizlog

查询某条表单数据的数据日志（操作日志、字段修改历史），返回便于人和 AI 阅读的 Markdown。主表与子表日志通过两个平台接口获取，但对 AI 只暴露这一个工具，结果会合并到同一份 Markdown 中。

入参示例：

```json
{
  "schemaCode": "D000001Example",
  "bizObjectId": "OBJECT_ID_PLACEHOLDER",
  "projectDir": "D:/workspace/h3yun-app"
}
```

行为说明：

- 接口只能查询当前时间往前 180 天内的记录，更早的日志无法获取，且暂不记录「关联多选」控件；请仅在用户明确要求查看修改历史或排查变更原因时调用，不要随意批量查询。
- 默认 `sortDirection=1` 按日志时间降序（最新在前）返回前 20 条主表日志；传 `sortDirection=0` 则按日志时间正序（最早在前）返回；结果顶部会标明排序方向和数据日志范围（最近 180 天）。
- 每条日志标题按「操作人 · 操作类型中文 · 日志时间」展示；有 `description` 时在标题下方用引用块展示（如自动化更新的触发来源）；同时列出操作人、用户 ID、操作类型（中文映射，未列出的类型原样显示）、日志时间、ActionId。
- 操作类型中文映射：`normal:insert` 新增、`normal:update` 编辑、`rollup:update` 汇总计算更新、`other:update` 其他更新、`automation:update` 自动化更新、`automation:insert` 自动化新增；未列出的类型原样显示。
- 字段明细表格展示字段名称、字段编码、`dataType`、旧值、新值，并标注空值、空字符串和值转换失败；`dataType=41` 的字段会标注为子表，旧值/新值列显示为 `—`，对应子表行变更在下方子表小节展开。
- 主表日志中 `dataType=41` 的子表字段会自动使用该条日志的 `actionId` 调用子表日志接口，把子表行变更按子表分组合并到对应日志下方。每个子表按每页 100 行自动拉全（最多 10 页），每行展示 `parentIndex`、子表行 ObjectId、`actionType` 和字段旧值/新值。
- 返回条数达到 `limit` 时，结果末尾会给出建议的下一跳 `offset` 和页码（如 `offset=20（第 2 页）`）：降序时继续往前查更早的日志，正序时继续往后查更晚的日志；并提示下一页为空或条数不足时可停止翻页。

参数：

- `schemaCode` 必填，表单编码（业务表 `i_表单编码` 去掉 `i_` 前缀）。
- `bizObjectId` 必填，目标数据的 ObjectId；不知道时可先用 `query_sql` 查询 `i_表单编码` 获得。
- `projectDir` 必填，规则与 `query_sql` 相同。
- `offset` 默认 0（第 1 页），表示已跳过的日志条数：默认 `limit=20` 时，`offset=20` 为第 2 页、`offset=40` 为第 3 页，以此类推。降序（`sortDirection=1`）时用于继续往前查看更早的日志，正序（`sortDirection=0`）时用于继续往后查看更晚的日志；保持 `schemaCode`、`bizObjectId`、`sortDirection` 不变，把 `offset` 设为已返回条数再次调用。
- `limit` 默认 20、最大 100；`sortDirection` 默认 1（按日志时间降序，最新在前），传 0 则按日志时间正序（最早在前）；`ignoreNumericalPrecision` 默认 true。以上参数均透传给氚云接口。

## 实现约定

工具默认调用氚云平台内置接口：

- SQL 预览接口：`/rx-report/integrate/data-source/v1/customsql/previewSql`
- 数据日志接口：`/v1/toolkit/bizlog/datalogs/detail`
- 子表数据日志接口：`/v1/toolkit/bizlog/datalogs/detail/child`

正式执行用户 SQL 前，工具优先读取根 `cmax.json` 中共享的 `systemUserId`；如果缺少该字段，会先通过报表接口查询 `System` 用户的 `ObjectId`，再用该用户上下文调用 SQL 预览接口。

请求头使用：

- `Authorization: Bearer <h3_token>`
- `EngineCode: <engineCode>`
- `Origin: https://www.h3yun.com`

## AI 使用建议

AI 在查询前应优先读取项目中的：

- `cmax.json`：确认表单名称和表单编码，并读取根级共享的 `engineCode`、`systemUserId`。
- `fields.md`：确认字段名称和控件编码。

涉及系统表时，应参考氚云系统表说明文档：

https://h3yunpro.github.io/docs/database/

## 开发者：本地编译与发布

```bash
npm ci
npm run build        # 生成 dist/h3yun-sql-troubleshooter-<平台>-<架构>[.exe]
npm run test:format  # 运行数据日志 Markdown 格式化单元测试
npm run test:smoke   # 启动可执行程序做一次 MCP 握手，确认可用
```

编译使用 Node 官方的 SEA（Single Executable Application）方案：先用 esbuild 把 `src/index.js` 与全部依赖打包成单个 `dist/index.cjs`，再把它注入当前平台的 Node 运行时，产出免安装的可执行文件。构建脚本见 `build/build-sea.mjs`。

发布流程见 `.github/workflows/release.yml`：推送 `v*` 或数字开头的 tag（如 `v1.3.0`、`1.3.0`）会触发 Windows / Linux / macOS（x64 与 arm64）四个平台的编译，冒烟测试通过后自动创建 GitHub Release 并附加编译产物。GitHub 自动生成的源码压缩包仍会保留，但用户只需下载编译版即可使用。

## 许可证

本项目采用 [GNU General Public License v3.0](LICENSE)（仅限第 3 版）许可。
