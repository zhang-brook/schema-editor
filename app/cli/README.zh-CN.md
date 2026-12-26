# schema-editor-cli

[schema-editor](https://github.com/zhang-brook/schema-editor) 项目的命令行工具。

校验与 SQL 生成直接复用编辑器的 `schema-editor-core`，因此生成结果与网页端写入 `output/<dialect>/*.sql` 的内容完全一致。

## 用法

```sh
npx schema-editor-cli validate [目录] [--json] [--strict]
npx schema-editor-cli generate [目录] [--out <目录>]
npx schema-editor-cli schema [名称]
```

`[目录]` 省略时为当前目录。

### `validate`

先按生成的 JSON Schema 校验项目中的每个文档，再执行 JSON Schema 无法表达的语义规则。

```sh
schema-editor validate ./my-project
schema-editor validate ./my-project --json      # 机器可读报告
schema-editor validate ./my-project --strict    # 警告也视为失败（适合 CI 卡口）
```

- 退出码 `0`：没有错误（未加 `--strict` 时允许有警告）。
- 退出码 `1`：存在错误（或 `--strict` 下有警告）、参数未知、项目无法读取。
- 文本输出每行格式为 `文件#/JSON 指针: 级别 [错误码] 说明`。
- `--json` 向 stdout 输出 `{ ok, errors, warnings, issues: [{ severity, code, file, pointer, message }] }`。

### `generate`

先执行校验，存在错误时拒绝生成；通过后按与编辑器相同的口径把 SQL 写入 `output/`（或 `--out` 指定的目录）：每个启用的方言输出 `<方言>/<schema>.sql`、`__all_schemas__.sql`、`__initial_data__.sql`、`__all__.sql`。

```sh
schema-editor generate ./my-project
schema-editor generate ./my-project --out ./dist-sql
```

### `schema`

输出单个磁盘文档的 JSON Schema 契约（`common`、`database`、`schema`、`table`、`initial-data`、`version`、`migration`、`environment`），不带名称时列出全部。

```sh
schema-editor schema table
```

## 在 GitHub Actions 中使用

```yaml
- uses: actions/setup-node@v4
  with:
    node-version: 22
- run: npx --yes schema-editor-cli validate ./path/to/project --strict
- run: npx --yes schema-editor-cli generate ./path/to/project
```

## 给 AI Agent 使用

1. 先运行 `schema-editor schema` 和 `schema-editor schema <名称>`，拿到权威的文档契约后再改 JSON。
2. 修改 JSON 文档。
3. 运行 `schema-editor validate --json`；每条问题都带稳定的 `code`、项目相对路径 `file` 和 RFC 6901 `pointer`，可直接定位到要改的值。

## 稳定的错误码

| 错误码 | 级别 | 含义 |
| --- | --- | --- |
| `invalid-type` | error | 值的 JSON 类型不符 |
| `missing-property` | error | 缺少必填属性 |
| `unknown-property` | error | 出现契约之外的属性 |
| `invalid-enum-value` | error | 取值不在允许列表内 |
| `invalid-const-value` | error | 取值不等于固定常量 |
| `invalid-shape` | error | 取值不匹配任何允许的联合形态 |
| `too-few-items` / `too-many-items` | error | 数组长度越界 |
| `invalid-json` | error | 文件不是合法 JSON |
| `missing-document` | error | 缺少必需的项目文档（如 `common.json`） |
| `empty-name` | error | schema、表、字段或索引列名称为空 |
| `invalid-name` | error | schema / 表名称不能作为目录名使用 |
| `duplicate-name` | error | 名称重复，或两个名称在磁盘上冲突（大小写 / 清洗后的字符） |
| `common-field-missing` | error | 字段引用的公共字段未在 `common_used_fields` 中定义 |
| `field-type-missing` | error | 某个启用的方言把字段解析为空类型 |
| `index-column-missing` | error | 索引列在表中找不到对应字段 |
| `unified-type-unknown` | warning | `unified_type` 未在 `common.json` 中定义，回退到字段类型 |
| `index-type-unknown` | warning | 索引 `type` 不是 `index` / `unique`，按普通索引生成 |
| `active-only-not-unique` | warning | 非唯一索引上的 `active_only` 不生效 |
| `initial-data-field-unknown` | warning | 初始数据列在表中不存在，生成 INSERT 时被忽略 |

## 发版

CLI 有独立的版本线（`app/cli/package.json`），推送 `cli-v*` tag 时由 [publish-cli.yml](../../.github/workflows/publish-cli.yml) 自动发布到 npm：

```sh
# 1. 修改 app/cli/package.json 的 version，提交并 push 到 GitHub
# 2. 打 tag 并推送（触发发布工作流）
git tag cli-v0.2.0
git push github cli-v0.2.0
```

- tag 与 `app/cli/package.json` 版本不一致时工作流直接失败；通过后依次执行 `pnpm type-check`、`pnpm test:unit run`、`pnpm schema:check`、`pnpm cli:build`，再以 `--provenance --access public` 发布。
- 版本号后带连字符的 tag（如 `cli-v0.2.0-beta.1`）发布到 `next` dist-tag，不会覆盖 `latest`。
- 该版本已经发布过时自动跳过，不报错。
- 鉴权：首次发布需要在仓库添加 `NPM_TOKEN` secret；包创建后在 npmjs.com 为该包配置 Trusted Publisher（指向本仓库与工作流文件），随后删除 secret，由 npm 通过 OIDC 完成认证。