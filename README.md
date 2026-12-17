# 青岛五十八中「卓越·2026」返校宣讲平台

[![Backend checks](https://github.com/FrancisAMD/qd58-zhuoyue-2026/actions/workflows/backend-checks.yml/badge.svg?branch=main)](https://github.com/FrancisAMD/qd58-zhuoyue-2026/actions/workflows/backend-checks.yml)

面向青岛五十八中校友的返校宣讲登记与高校组队平台，提供手机号账号、个人资料登记、同校成员目录、队伍组长转让、地区群聊二维码和独立管理员后台。

| 入口 | 地址 |
| --- | --- |
| 学生端 | <https://58er.eon21.space> |
| 隐私说明 | <https://58er.eon21.space/privacy.html> |
| 管理后台 | <https://58er.eon21.space/admin.html> |
| API 健康检查 | <https://api.58er.eon21.space/api/health> |

> 仓库代码、GitHub Actions 检查结果与 Cloudflare 生产环境是不同层面的状态。Pages / Worker 是否已发布、D1 迁移是否已应用、Secrets 和 R2 绑定是否正确，必须分别在对应控制台核验。

## 功能概览

- **账号与认证：** 手机号作为账号标识，使用密码登录；注册、找回密码等流程通过 Turnstile 与阿里云 PNVS 短信验证码完成。
- **三步资料流程：** 选择高校、完善个人资料、查看同校同学。
- **高校与团队：** 按高校归组，不按校区拆队；支持成员查看、组长转让与转让历史。
- **同校目录：** 联系方式按隐私授权规则展示。
- **地区群聊：** 按高校所在地展示群聊二维码，并记录成员主动确认状态。
- **独立管理后台：** 统计、分级权限、高校审核、名单与导出、审计、二维码、备份管理等由 Worker 在服务端校验权限。

## 技术架构

~~~mermaid
flowchart TD
    Browser["浏览器 / 静态前端"] --> Pages["Cloudflare Pages"]
    Browser -->|HTTPS API| Worker["Cloudflare Worker"]
    Pages --> Assets["HTML / CSS / JS / JSON / AVIF / WOFF2"]
    Worker --> D1[("Cloudflare D1")]
    Worker --> R2[("Cloudflare R2")]
    Worker --> SMS["Turnstile + 阿里云 PNVS"]
    Actions["GitHub Actions"] -->|D1 Export API| D1
    Actions -->|加密备份| BackupR2[("R2 私有备份 Bucket")]
~~~

| 部件 | 当前实现 |
| --- | --- |
| 前端 | 原生 HTML、CSS、JavaScript；部署到 Cloudflare Pages |
| API | Cloudflare Workers；入口 backend/src/worker-entry.js，主逻辑 backend/src/worker.js |
| 数据库 | Cloudflare D1；迁移文件位于 backend/migrations/ |
| 对象存储 | Cloudflare R2；用于地区群聊二维码和加密备份 |
| 验证码 | Cloudflare Turnstile、阿里云号码认证服务 PNVS |
| CI | GitHub Actions；执行 Wrangler dry-run、静态检查、隔离测试与备份测试 |

## 仓库导航

| 路径 | 内容 |
| --- | --- |
| index.html、app.js | 学生端页面与交互 |
| style.css、typography.css、form-controls.css、button-system.css、ui-sections.css | 全站视觉、字体、表单和按钮样式 |
| theme.js、card-motion.js、button-feedback.js | 主题、卡片动效和按钮反馈 |
| university-logo-wall.js、university-logo-wall.css | 首页 / 第一步的校徽长廊与预加载 |
| admin.html、admin.js | 独立管理员后台 |
| privacy.html | 面向用户的隐私说明 |
| backend/src/ | Worker 入口、认证/API、备份加密、高校目录导入、XLSX、账号删除归档与物理清理服务 |
| backend/migrations/ | 按编号递增的 D1 迁移；当前仓库包含 0001–0020 |
| backend/tests/ | Worker、权限、认证、隐私、目录、备份等隔离测试 |
| data/profile-sources/ | 登记页面使用的高校、专业门类和招生类型 JSON |
| data/university-catalog.* | 高校主数据契约、Schema、模板与导入快照 |
| data/university-logo-wall.json | 校徽墙的精选展示清单；不是高校主目录 |
| assets/校徽/ | 精选校徽 AVIF 文件及原始素材清单 |
| assets/fonts/ | 本地 WOFF2 字体及许可证、来源说明 |
| scripts/ | 数据校验、目录导入、管理员引导、备份和前端检查脚本 |
| docs/ | 按主题整理的开发与运维手册 |
| OPERATIONS-SECURITY.md | 管理员初始化、安全配置和生产运维 |
| PROJECT-STATUS.md | 历史开发记录，不作为当前生产状态依据 |

### 两份高校数据不要混用

- data/profile-sources/ 是登记表当前使用的选项数据。
- data/university-catalog.* 是规范化高校主数据契约及导入工具的数据格式。
- data/university-logo-wall.json 只控制校徽长廊显示哪些图片，不是高校选择器的完整学校目录。

更多数据规则见 [data/README.md](data/README.md) 和 [data/profile-sources/README.md](data/profile-sources/README.md)。

## 本地开发与检查

### 环境要求

- Node.js 22（与 GitHub Actions 的 Node 版本一致）
- npm
- Python 3
- 文本文件统一 LF 换行：.gitattributes 已对 *.js / *.md / *.sql / *.py 等强制 `eol=lf`。Windows 上若 `core.autocrlf=true` 会把工作区检出成 CRLF，导致按 `\n` 比对的检查（如 scripts/check-profile-ui.mjs、backend/tests/schema-smoke.py）出现**假失败**；建议对该仓库设置 `git config --local core.autocrlf false` 与 `git config --local core.eol lf`。

安装依赖：

~~~powershell
npm ci
~~~

常用检查：

~~~powershell
npm run check:worker
npm run test:worker
npm run test:catalog
npm run test:delete-error
npm run validate:universities -- data/university-catalog.template.json
npm run plan:universities -- --catalog data/university-catalog.template.json --existing data/university-catalog-existing.snapshot.template.json
python scripts/check-frontend-html.py
python backend/tests/schema-smoke.py
npm run test:backup
python backend/tests/xlsx-export-smoke.py
~~~

GitHub Actions 的完整检查清单见 [backend-checks.yml](.github/workflows/backend-checks.yml)。测试主要使用合成数据、mock API 或临时数据库；**测试通过不代表已经向生产 D1 写入、发送真实短信、上传真实 R2 备份或完成生产恢复演练。**

## Cloudflare 部署

### 前端 Pages

当前 Pages Git 集成使用 main 分支和仓库根目录作为静态站点目录。提交到 main 后，Pages 按控制台中的 Git 集成设置发布；本项目不需要单独的前端打包命令。

### 后端 Worker

Worker 配置位于 backend/wrangler.toml。确认 Wrangler 登录身份、Cloudflare 账户和目标环境后，在仓库根目录运行：

~~~powershell
npx wrangler deploy --config backend/wrangler.toml
~~~

部署后检查：

~~~powershell
Invoke-RestMethod https://api.58er.eon21.space/api/health
~~~

返回的 `build` 字段是**构建标记**，用来确认线上跑的是哪一次代码（当前 `university-change-requires-reset-20261217`）。每次改动 Worker 都要同步三处：`backend/src/worker.js` 里 `/api/health` 的 `build` 值、`backend/tests/worker-smoke.mjs` 对该值的断言、以及本次 commit；部署后再用健康检查复核该值，否则无法区分"已部署"与"仍是旧版本"。

### D1 迁移

只有在代码新增了尚未应用的 migration 时，才需要执行迁移。先检查远程状态，再应用待执行迁移；不要手动重复执行迁移 SQL：

~~~powershell
npx wrangler d1 migrations list qd58-zhuoyue-db --remote --config backend/wrangler.toml
npx wrangler d1 migrations apply qd58-zhuoyue-db --remote --config backend/wrangler.toml
~~~

**上线顺序：** 涉及新数据库结构时，先核对并应用 D1 migrations，再部署依赖新结构的 Worker。只改静态页面时，按 Pages 当前 Git 集成发布即可。

## 配置与 Secrets

配置文件：backend/wrangler.toml。普通变量放在 [vars]；敏感值只能通过 Wrangler Worker Secrets 或 GitHub Actions Secrets 设置。

### Worker 普通 Variables

| 名称 | 当前值 | 用途 |
| --- | --- | --- |
| APP_ORIGIN | https://58er.eon21.space | 请求 Origin 白名单与 Cookie 域 |
| SESSION_TTL_SECONDS | 604800 | 用户 Session 有效期 |
| OTP_TTL_SECONDS | 300 | 验证码有效期 |
| OTP_MAX_ATTEMPTS | 5 | 单个验证码最多尝试次数 |
| OTP_SEND_COOLDOWN_SECONDS | 60 | 同一手机号发送间隔 |
| SMS_PHONE_DAILY_LIMIT | 5 | 同一手机号滚动 24 小时内的短信条数上限 |
| TRANSFER_TTL_SECONDS | 604800 | 队长转让待响应有效期 |
| ALIBABA_SIGN_NAME / ALIBABA_TEMPLATE_CODE | 恒创联众 / 100001 | 阿里云 PNVS 模板（非密钥） |

`SMS_PHONE_DAILY_LIMIT` 等额度调整属于配置改动：改 backend/wrangler.toml 的 [vars] 后重新部署 Worker 即可（wrangler.toml 设了 `keep_vars = true`）。完整清单以 backend/wrangler.toml 为准，详见 [OPERATIONS-SECURITY.md](OPERATIONS-SECURITY.md) 的「短信限流额度」。

### Worker 必需 Secrets

| 名称 | 用途 |
| --- | --- |
| RATE_LIMIT_HMAC_SECRET | 登录 / 验证码限流标识的 HMAC 密钥 |
| TURNSTILE_SECRET_KEY | Turnstile 服务端校验 |
| ALIBABA_ACCESS_KEY_ID | 阿里云 PNVS 凭据 |
| ALIBABA_ACCESS_KEY_SECRET | 阿里云 PNVS 凭据 |
| BACKUP_MASTER_KEY_V1 | D1 加密备份主密钥 |

可选 Worker Secret：GITHUB_BACKUP_DISPATCH_TOKEN，用于从管理员后台分发 GitHub Actions 备份任务。它不是每日自动备份的必要条件。

### GitHub Actions Repository Secrets

加密备份 Workflow 使用：

- CLOUDFLARE_ACCOUNT_ID
- CLOUDFLARE_API_TOKEN
- BACKUP_MASTER_KEY_V1（必须与 Worker Secret 对应）
- R2_ACCESS_KEY_ID
- R2_SECRET_ACCESS_KEY

不要把密钥、验证码、Cookie、D1 导出、管理员引导 SQL 或真实用户资料写入仓库、Issue、PR 或日志。普通变量的具体名称和保留策略以 backend/wrangler.toml、Workflow 与 [OPERATIONS-SECURITY.md](OPERATIONS-SECURITY.md) 为准。

## 备份与数据恢复

- 每日 D1 加密备份由 [d1-backup.yml](.github/workflows/d1-backup.yml) 触发，计划时间为 18:05 UTC（日本时间次日 03:05）。
- 备份写入私有 R2 Bucket，上传后会回读并验证密文与签名清单。
- D1 备份与加密账号归档默认保留 30 天；账号归档单独使用 `ACCOUNT_ARCHIVE_RETENTION_DAYS`（7–365 天）。这不等同于已获组织方批准的个人信息保留政策。
- **生产恢复仍有删除隐私阻断项：** 用户 / 管理员删除现会将资料加密归档到 `account-archives/v1/` 并物理删除活动 D1 用户行；但旧 D1 快照可能重新带回删除前的数据。删除台账自动重放 / 对账与生产恢复演练尚未完成前，不得把较早备份直接恢复到生产。

完整流程见 [docs/d1-backup-restore.md](docs/d1-backup-restore.md)。

## 安全、隐私与授权

本仓库是公开仓库，但生产用户资料不应进入 Git。测试和示例必须使用合成数据。管理员权限、用户删除匿名化、Secrets 和生产运维边界见 [OPERATIONS-SECURITY.md](OPERATIONS-SECURITY.md)。

目前仓库**没有 LICENSE 文件**，因此不应将其理解为已授予通用开源再利用许可。字体有各自的 SIL Open Font License，见 [assets/fonts/FONT-SOURCES.md](assets/fonts/FONT-SOURCES.md) 与字体目录中的许可证文件；其他代码、图像和校徽资源的权利状态应分别确认。

## 文档入口

- [文档索引](docs/README.md)
- [后端架构与权限](backend/README.md)
- [管理员、安全与数据运维](OPERATIONS-SECURITY.md)
- [D1 加密备份、校验与恢复](docs/d1-backup-restore.md)
- [高校目录数据契约](data/README.md)
- [登记页 JSON 数据源](data/profile-sources/README.md)
- [高校目录 Owner CLI](data/UNIVERSITY-CATALOG-CLI.md)
- [字体来源与许可证](assets/fonts/FONT-SOURCES.md)
- [贡献指南](CONTRIBUTING.md)
- [安全问题报告](SECURITY.md)

---

青岛五十八中「卓越·2026」返校宣讲项目。
