# 发布流程

[English](./release-process.md) | 简体中文

1. 改 [package.json](../package.json) 的 `version`（两端与安装包版本在构建期取用这一处）
2. `pnpm changelog` 生成 CHANGELOG
3. `git add package.json CHANGELOG.md` → `git commit -m "chore: release vx.y.z"` → `git push`
4. `git tag vx.y.z` → `git push origin vx.y.z`，触发 [release.yml](../.github/workflows/release.yml)：先校验 tag 与根版本一致，再构建网页版；正式 tag 会部署到 Pages，预发布 tag 跳过部署。desktop 在 Windows / macOS / Linux 三个 runner 上并行打包；`publish` 等这些任务都完成后创建 Release（正文取 CHANGELOG 中 `## vx.y.z` 小节）
5. 打开验证

版本号带连字符后缀的 tag（`v1.2.3-beta.1`、`v1.2.3-rc.1`）会把 Release 发布为 **预发布版（pre-release）**，Pages 站点保持最新的正式版；不带后缀的 `v1.2.3` 发布为正式版并更新 Pages。根 `package.json` 写同一串值，后缀一并带上。

| 用途 | 地址 |
| --- | --- |
| 仓库 | https://github.com/zhang-brook/schema-editor |
| Pages | https://zhang-brook.github.io/schema-editor/ |
| 更新日志 | https://github.com/zhang-brook/schema-editor/blob/main/CHANGELOG.md |
| Release | https://github.com/zhang-brook/schema-editor/releases |

Release 资产：`schema-editor-vx.y.z.zip` / `.tar.gz`（网页版）；桌面端按系统与架构命名：

- `schema-editor-vx.y.z-windows-x64-setup.exe`（安装版）/ `-windows-x64-portable.exe`（免安装版）
- `schema-editor-vx.y.z-macos-universal.dmg`（手动安装）/ `.zip`（应用内更新）
- `schema-editor-vx.y.z-linux-x86_64.AppImage` / `-linux-amd64.deb`
- 各平台更新元数据 `latest.yml`、`latest-mac.yml`、`latest-linux.yml`；Windows 安装包与 macOS zip 另带 `.blockmap` 用于增量下载

文件名里的版本号取自根 `package.json`，与 tag 保持一致。

## 自建更新元数据（COS + CDN）

桌面端默认从 GitHub 读取渠道文件（`latest.yml`、`latest-linux.yml`、`alpha.yml`、`alpha-linux.yml`）。检查前会先用 4 秒超时探测 GitHub，连不上时改从 `https://schema-editor-dl.brookzhang.com/updater/` 读取（配置在 [project.config.json](../project.config.json) 的 `update.metadataBaseUrl`）。

每次发布都会运行 [release.yml](../.github/workflows/release.yml) 中的 `metadata` job（`needs: publish`）：执行 `node scripts/update-metadata.mjs --tag <tag>`，从 GitHub Release 拉取渠道文件、校验版本号并把安装包地址改写成 GitHub 绝对地址，再用固定版本的 coscli 上传到 `schema-editor-1302260381` 桶（地域 `ap-shanghai`）的 `updater/` 前缀。正式 tag 刷新 `latest*.yml` 并把 `alpha*.yml` 指向最新的预发布版本；预发布 tag 只刷新 `alpha*.yml`。job 失败时在 Actions 里单独重跑该 job 即可，不用重新打包。

仓库需要 `TENCENTCLOUD_SECRET_ID`、`TENCENTCLOUD_SECRET_KEY` 两个 secret（`QcloudCOSDataWriteOnly` 预设权限足够，job 里关闭了 coscli 的桶类型探测）。存储桶必须允许匿名读（公有读私有写，或给 CDN 回源授权），否则客户端从 CDN 取渠道文件会得到 403。CDN 保持默认的查询参数参与缓存键（客户端用时间戳参数绕缓存）；如果开启了忽略查询参数，请把 `/updater/*` 的缓存 TTL 设得很短。

客户端请求 `<base>/latest.yml`（Windows）和 `<base>/latest-linux.yml`（Linux AppImage）；勾选检查测试版时改请求 `<base>/alpha.yml` 或 `<base>/alpha-linux.yml`。渠道文件只负责版本号、说明和安装包 sha512；安装包字节先直连 GitHub，失败后按镜像梯队回退。

## CNB 更新镜像（第一梯队）

安装包按固定顺序尝试：先直连 GitHub，再按 [project.config.json](../project.config.json) 中 `update.mirrors` 的梯队探测镜像。第一梯队是公开的 CNB Release 仓库 `abrooka/schema-editor-release` 的固定 tag `update`，之后几梯队是 GitHub 代理。渠道文件仍留在 GitHub 与自建源，sha512 校验不依赖镜像。

发布顺序保证安装包先于元数据：`desktop` 打包完成后 `desktop-mirror-cnb` 上传并匿名复验 Windows 安装版和 Linux AppImage，`publish` 依赖它，`metadata` 最后刷新 COS 渠道文件；镜像失败会阻断发布。

CNB 侧一次性配置：公开仓库 `abrooka/schema-editor-release`（有 `main` 分支）+ 仅限该仓库的访问令牌，权限勾选 **repo-release: 读写** 与 **repo-code: 读写**，存入仓库 secret `CNB_TOKEN`。旧版本需要补录时本地执行：

```bash
export CNB_TOKEN='<token>'
pnpm publish:cnb -- --dir app/desktop/release
```

## 注意

- CHANGELOG 小节标题必须与 tag 一致，否则 Release 正文只有兜底文案
- 同版本号重复执行 `pnpm changelog` 会被守卫拦截（exit 1），需先删掉该小节或还原 CHANGELOG.md
- 只有推送 `v*` tag 才触发工作流，普通提交不会
- 预发布 tag 仍会发布网页 zip/tar.gz 与桌面安装包，但跳过 Pages 部署，Release 正文也不带 Live Preview 链接
- Pages 部署不等桌面打包；Release 要等三个平台的安装包都产出后一起挂载
- 打包固定 `--publish never`：安装包与 `latest*.yml` 由 `publish` job 统一挂载。electron-builder 在 tag 上构建会默认自行上传，CI 没有 `GH_TOKEN` 时整条打包会失败
- 未配置代码签名：Windows 首次安装会出现 SmartScreen 提示；macOS 包会被 Gatekeeper 拦截且暂不展示应用内更新入口，签名与公证完成后再开放
- 已发布的 Release 不要删掉 `latest.yml` / `latest-mac.yml` / `latest-linux.yml` 或改动画廊里的安装包，否则已安装的应用检查不到更新或校验失败
- 应用内更新默认只查 `releases/latest`；在更新弹窗勾选「检查测试版」后会把预发布 Release 一并纳入检查（electron-updater 的预发布通道要求该 Release 带对应平台的更新元数据）
- 更新镜像梯队与自建元数据地址在根目录 `project.config.json` 的 `update` 中配置（自建源 `metadataBaseUrl` 为空时只走 GitHub 与镜像兜底）；开发模式下设置 `SCHEMA_EDITOR_MOCK_UPDATE=available|none|error` 可在本地走完整个更新弹窗流程

