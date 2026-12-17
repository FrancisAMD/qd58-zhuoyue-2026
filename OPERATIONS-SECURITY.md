# 管理员、安全与数据运维方案

## 管理员角色

| 角色 | 能力 |
| --- | --- |
| owner | 全部后台权限：统计、报名名单、CSV/Excel 导出、用户删除、操作审计、赞助名单、高校目录导入/审核、群聊二维码、管理员账号管理 |
| admin | 统计概览、海外高校审核、地区群聊二维码管理 |
| viewer | 已废弃；历史只读账号不能登录，不能再创建，需由所有者在后台删除 |

管理员使用独立的 `__Host-qd58_admin` Secure / HttpOnly / SameSite=Strict Cookie，与同学 Session 分离。普通管理员不能读取或修改报名名单、导出用户资料、查看操作审计、管理赞助名单或管理管理员账号；Worker API 服务端也会拒绝这些请求。

所有者可启用、停用和删除普通管理员或历史只读账号，但不能删除或停用最后一个有效所有者，也不能删除当前登录的所有者账号。删除管理员会级联撤销该账号的 Session。管理员名单与导出不包含手机号和个人备注；手机号仍只按同校目录中的授权规则展示。

## 首位 owner 账号引导

1. 先在 Cloudflare D1 测试库应用所有迁移，以 `wrangler d1 migrations list qd58-zhuoyue-db --remote` 的远程状态为准（当前仓库包含 0001–0020），尤其是 0009_account_deletion_atomicity.sql、0011_password_session_version.sql 与 0020_account_archive_and_purge.sql。
2. 在本地 PowerShell 临时输入密码并生成 SQL（密码不会写入脚本或仓库）：

    $secure = Read-Host "输入至少14位管理员密码" -AsSecureString
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try {
      $env:ADMIN_BOOTSTRAP_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
      node scripts/create-admin.mjs rootops owner > admin-bootstrap.sql
    } finally {
      [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
      Remove-Item Env:ADMIN_BOOTSTRAP_PASSWORD -ErrorAction SilentlyContinue
    }

3. 检查生成的 SQL 只包含一条 INSERT INTO admin_users，再通过 Wrangler 应用到目标 D1：

    npx wrangler d1 execute qd58-zhuoyue-db --remote --config backend/wrangler.toml --file admin-bootstrap.sql
    Remove-Item admin-bootstrap.sql

脚本只生成 PBKDF2-SHA256(100000) 密码摘要，不连接数据库，也不会创建远程账号。请在独立终端操作；不要把密码、SQL 摘要或管理员凭据提交到 GitHub。admin-bootstrap.sql 已加入 .gitignore。

### 管理员登录故障快速检查

首位管理员不会由迁移自动创建：迁移 0001 只创建空的 `admin_users` 表；`scripts/create-admin.mjs` 只在本地生成一条含 PBKDF2-SHA256 摘要的 INSERT SQL，不会连接或写入 Cloudflare D1。因此，若当前数据库没有 `active=1` 的管理员记录，登录必定返回通用 `invalid_credentials`。

先只读检查远程目标库（不会修改数据）：

```powershell
npx wrangler d1 execute qd58-zhuoyue-db --remote --config backend/wrangler.toml --command "SELECT username, role, active, last_login_at FROM admin_users ORDER BY created_at;"
```

若没有记录，按上面的“首位 owner 账号引导”生成 SQL，并在核对目标数据库与 SQL 后由有权限的运维人员执行。若记录存在，确认用户名、`active=1`、角色为 `owner`（首位账号），并确认输入的是该记录创建时设置的密码；系统不提供默认管理员口令，也不会在登录失败时自动重置密码。

管理员登录还依赖 Worker Secret `RATE_LIMIT_HMAC_SECRET`。该值缺失或短于 32 字符时，登录会在读取账号/验证密码之前 fail-closed，返回 HTTP 503 `rate_limit_secret_not_configured`，并不会建立 Session。只查看 Secret 名称，不查看或复制其值：

```powershell
npx wrangler secret list --config backend/wrangler.toml
```

如列表中没有 `RATE_LIMIT_HMAC_SECRET`，先在本机生成随机值，再通过 Wrangler 的交互提示设置；不要将值发到聊天或写入仓库：

```powershell
$rateLimitSecret = node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
$rateLimitSecret | npx wrangler secret put RATE_LIMIT_HMAC_SECRET --config backend/wrangler.toml
Remove-Variable rateLimitSecret
```

后台页面现在会分别提示无效凭据、限流密钥缺失、`APP_ORIGIN` 不匹配和 Worker 内部错误。若登录 POST 返回 200、但随后 `GET /api/admin/me` 返回 401，应在浏览器开发者工具的 Network 面板检查登录响应是否有 `Set-Cookie`、后续请求是否携带 `__Host-qd58_admin`；不要复制或分享 Cookie 值。前端来源必须精确为 `https://58er.eon21.space`，Worker 的 `APP_ORIGIN` 也必须精确匹配。

以上只用于故障定位；执行远程查询、Secret 配置或 D1 写入前，必须确认当前 Wrangler 登录身份、目标账户、目标数据库及生产变更授权。不要在诊断时清空或重建 `admin_users`。

## 用户删除与匿名化

用户自助删除与管理员删除共用 Worker 的 `archiveAndPurgeAccount` 服务。两种入口只在身份认证与授权上不同：用户自助删除要求当前 Session、当前密码、绑定手机号 PNVS 短信验证码和输入 `DELETE`；管理员删除要求独立管理员 Session 及 `people:delete` 权限。两者都执行相同的归档、台账与 D1 物理清理事务。

删除顺序：

1. 检查账户仍存在、是否仍是有其他有效队员的队长，以及待处理团队关系。
2. 将用户资料、团队组长关系、组长转让快照、群聊确认和相关审计记录打包；密码哈希、Session、短信挑战和认证版本不进入归档。
3. 先向私有 `DELETE_LEDGER` 写入不可变删除意图，再用 `BACKUP_MASTER_KEY_V1` 派生独立 HKDF 子密钥，以 AES-256-GCM 加密归档，写入 `D1_BACKUPS` Bucket 的 `account-archives/v1/<event-id>.json.enc`。
4. 只有台账与加密归档写入成功后，才执行一个 D1 batch：清理团队领导引用、转让行、Session、OTP、手机号限流键、群聊确认和相关审计行；插入事务级 `account_deletion_guard`，物理删除 `users` 行，移除 guard，并写入仅指向归档 ID 的删除审计事件。
5. D1 batch 任何一步失败都会整体回滚。已写入的加密归档和删除意图保留，重试会复用相同 ID 的既有对象，不重复生成多份档案。

活动 D1 不保留匿名 tombstone，旧用户 ID、手机号和关联业务行会从当前库移除；手机号唯一约束因此释放，同一手机号完成短信验证后可以重新注册，注册流程生成全新的随机用户 ID。旧 ID 只存在于加密归档和不含手机号 / 姓名的独立删除意图台账中。

归档使用备份 R2 Bucket，不新增第三个 Bucket。归档对象按 `ACCOUNT_ARCHIVE_RETENTION_DAYS` 清理，默认 30 天（可设 7–365 天）；该技术保留期不是组织方正式的个人信息保留政策。归档主密钥复用 Worker 的 `BACKUP_MASTER_KEY_V1`，因此不能丢失或随意轮换；更换主密钥前必须设计并验证历史归档密钥版本迁移方案。

生产恢复仍受删除隐私阻断：旧 D1 快照可能包含删除前的用户资料。虽然 `DELETE_LEDGER` 保存独立删除意图，生产恢复后自动重放 / 对账程序尚未实现，因此在完成删除台账重放与恢复演练之前，不得把旧快照直接恢复到生产。

### 账号删除排障

删除失败时先看 Worker 返回的错误码（前端已按这些码给出中文提示），再看 `/api/health` 的 `readiness`。`build` 字段（当前 `university-change-requires-reset-20261217`）用于确认线上跑的是哪次构建。

| 错误码 | HTTP | 判定依据 | 处理 |
| --- | --- | --- | --- |
| `deletion_ledger_binding_missing` | 503 | `env.DELETE_LEDGER` 未绑定 | 检查 wrangler.toml 的 `DELETE_LEDGER` 绑定并重新部署 |
| `deletion_ledger_unavailable` / `deletion_ledger_corrupt` | 503 / 500 | R2 读写失败或台账对象校验失败 | 查 R2 桶状态与对象；台账对象是 create-once，损坏需人工核对 |
| `account_archive_key_invalid` | 503 | `BACKUP_MASTER_KEY_V1` 不是 64 位十六进制或不可解码为 32 字节的 Base64 | 修正 Worker Secret，必须与 GitHub Actions 备份密钥完全一致 |
| `account_archive_schema_unavailable` | 503 | D1 报 `no such table: account_deletion_guard` 或触发器 `account_deletion_archive_context_required` | 生产 D1 未应用 migration 0020，先 `d1 migrations apply` 再部署 Worker |
| `account_archive_storage_unavailable` | 503 | `D1_BACKUPS` 绑定或 R2 写入失败 | 检查备份桶绑定与权限 |
| `account_archive_too_large` | 413 | 审计记录超过 5000 行或归档超过 4 MiB | 需组织者人工处理 |
| `account_delete_conflict` / `account_archive_conflict` | 409 | D1 事务冲突，或归档后资料又发生变化 | 重试；反复冲突需人工比对归档 |
| `leader_transfer_required` | 409 | 仍是有多名有效队员的队长 | 先完成队长转让 |
| `account_delete_failed` | 500 | 未归类错误（例如 SQL 列名与 schema 不一致） | 查 Worker 日志 `Account deletion failed` 的 stage 与 message |

`account_deletion_guard` 只在同一个 D1 batch 内存在；migration 0020 的触发器 `users_delete_requires_archive_context` 保证没有 guard 就不能删除 `users` 行，`account_deletion_guard_requires_user_purged` 保证用户还在时不能移除 guard。因此任何"删除成功但没归档"或"归档成功但用户还在"的路径都被数据库层挡住。

## GitHub Actions 加密 D1 备份与恢复操作

### 自动备份架构

- GitHub Actions Workflow：`.github/workflows/d1-backup.yml`，每天 18:05 UTC（日本时间次日 03:05）计划执行；使用标准 `ubuntu-latest` Runner，不消耗 Cloudflare Worker CPU。
- Runner 调用 Cloudflare D1 Export API，持续轮询至导出完成，在临时目录将 SQL 按 8 MiB 分块使用 AES-256-GCM 加密，再通过 R2 S3-compatible API 上传到私有 Bucket `qd58-d1-backups`。
- 上传后 Runner 从 R2 回读密文、解密并验证每个分块的认证标签与 SHA-256；只有验证通过才写入 `completed` 签名清单。
- Worker 的 `D1_BACKUPS` binding 仅负责 owner-only 后台列举、下载、验证任务分发和删除；Worker 不执行 D1 导出、加密或上传。
- D1 原生导出期间数据库可能暂时无法处理查询。GitHub schedule 可能延迟，不能保证精确 03:05 开始；查看 Actions 运行历史，失败后可以手动重试。

### GitHub Repository Secrets

在 GitHub 仓库 `Settings → Secrets and variables → Actions` 中创建：

| Secret | 内容 |
|---|---|
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare Account ID |
| `CLOUDFLARE_API_TOKEN` | 仅具备目标 D1 Edit 权限的 Token |
| `BACKUP_MASTER_KEY_V1` | 与 Worker Secret 完全相同的 32-byte 随机主密钥 |
| `R2_ACCESS_KEY_ID` | 仅应用于备份 Bucket 的 R2 Access Key ID |
| `R2_SECRET_ACCESS_KEY` | 对应 R2 Secret Access Key |

R2 API Token 必须限定为 Bucket `qd58-d1-backups` 的 Object Read & Write。D1 Export API Token 与 R2 S3 凭据是两套独立凭据。不要使用 Cloudflare Global API Key。

主密钥仅在本机生成并离线保管：

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

将同一值设置为 GitHub Repository Secret 与 Worker Secret `BACKUP_MASTER_KEY_V1`。丢失密钥会使对应版本备份无法解密；轮换时保留旧版本密钥，直到相关备份全部过期。

### Worker 后台手动触发（可选）

要让后台“立即备份”和“验证完整性”按钮分发 GitHub Actions，需要创建 Fine-grained personal access token：

- Repository access 只选择 `FrancisAMD/qd58-zhuoyue-2026`。
- Repository permissions 只授予 `Actions: Read and write`。
- 作为 Worker Secret 设置，不要写进 GitHub 仓库文件：

```powershell
npx wrangler secret put GITHUB_BACKUP_DISPATCH_TOKEN --config backend/wrangler.toml
```

该 Secret 是可选的，不在 `secrets.required` 中。未设置时，每日 schedule 不受影响；owner 可直接进入 GitHub Actions 页面手动运行 `d1-encrypted-backup` Workflow。

之前 Cloudflare Workflow 方案中的 Worker Secrets `CLOUDFLARE_ACCOUNT_ID`、`CLOUDFLARE_API_TOKEN` 现在不再需要。当前 Worker 只需要 `BACKUP_MASTER_KEY_V1` 进行清单校验。

### 后台操作与保留

- 后台“数据库备份管理”仅 owner 可访问。可查看备份状态、大小、验证结果；支持立即备份、验证、下载密文/清单和删除。
- 手动触发与验证由 Worker 调 GitHub workflow_dispatch API；该动作需要可选的 `GITHUB_BACKUP_DISPATCH_TOKEN`。所有手动触发、验证和删除均写入管理员审计。
- Actions 默认保留 30 天；新备份通过 R2 回读验证后才清理过期对象；保留至少一份最新成功备份。
- 下载文件只有 `.qd58enc` 密文和 JSON 清单。不会向浏览器返回明文 SQL 或主密钥。

### 本地解密与恢复演练

从后台分别下载密文和签名清单，放在仓库外的受限临时目录：

```powershell
New-Item -ItemType Directory -Force .private-backups
$env:BACKUP_MASTER_KEY_V1 = Read-Host "输入离线保管的 BACKUP_MASTER_KEY_V1"
node scripts/decrypt-d1-backup.mjs --manifest .private-backups/backup.manifest.json --input .private-backups/backup.qd58enc --output .private-backups/restore.sql
Remove-Item Env:BACKUP_MASTER_KEY_V1
python scripts/verify-d1-export.py .private-backups/restore.sql --expected-migration 0020_account_archive_and_purge.sql
```

之后只导入专用测试 D1（绝不能指向生产库），检查 `PRAGMA integrity_check`、外键、迁移版本和关键表数量，再用合成账号测试登录、同校目录和后台权限。演练后销毁测试库与明文 SQL。

### 生产恢复安全阻断项

**当前后台不提供生产数据库一键恢复。**

账号删除可能发生在备份时间点之后；恢复较早的快照会重新带回删除前的手机号、姓名和个人资料。`DELETE_LEDGER` Bucket（`qd58-account-deletion-ledger`）**已经绑定**，删除意图会先以 create-once 对象落盘；但恢复后的删除意图自动重放与对账仍未实现，该阻断项解决并演练之前，不得将较早快照恢复到生产。


## 当前边界

本里程碑只提交代码、迁移和文档；没有执行远程 D1 迁移、生成 owner 账号、导出真实数据或部署 Worker/Pages。

## 短期认证数据保留与限流密钥（2026-11-15）

- 新增 Worker Secret：RATE_LIMIT_HMAC_SECRET，至少 32 字符，建议使用 32 个随机字节生成的 64 位十六进制字符串。设置命令：npx wrangler secret put RATE_LIMIT_HMAC_SECRET --config backend/wrangler.toml。不要提交到 GitHub、聊天或前端变量。
- 可在本机生成随机值：node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"，再将输出粘贴到 Wrangler 的 Secret 输入提示中。所有环境应分别设置；密钥须妥善备份，随意轮换会使现有限流桶失效。
- SMS、普通账号登录和管理员登录的限流键现为带作用域前缀的 HMAC-SHA256 摘要，D1 不再保存原始手机号、IP 地址或管理员用户名。若缺少密钥，涉及限流的短信/登录接口 fail-closed 并返回 503。
- Cron 每 15 分钟执行一次分批清理：已消费或过期满 24 小时的验证码挑战、已过期用户/管理员 Session、旧版原始标识限流桶（窗口起点满 24 小时）及 HMAC 限流桶（窗口起点满 48 小时）。每张表每轮最多清理 500 条，积压会在后续轮次继续清理。
- 审计日志不自动清理；在组织方确定活动数据和审计保留期限之前，不擅自删除审计历史。
- 新增索引迁移：backend/migrations/0010_security_data_retention_indexes.sql。本次仅提交代码和迁移，未执行远程 D1 迁移或 Worker 部署。


## 密码版本迁移（0011）

应用 0011_password_session_version.sql 后，既有用户和 Session 均从版本 1 开始，不会因迁移本身被强制退出。之后每次密码修改/重置会递增 users.auth_version；Session 只有在版本相同的情况下有效。密码修改保留当前设备并撤销其他设备；密码重置撤销全部设备。远程执行前必须先用 Wrangler 检查迁移历史，禁止跳过或重复执行。


## PNVS 短信发送可靠性（2026-11-17）

验证码由阿里云 PNVS 服务端生成和核验。Worker 使用 `TemplateParam={"code":"##code##","min":"5"}`、6 位数字、300 秒有效期、60 秒间隔、覆盖旧验证码，并显式关闭验证码回传。应用数据库只保存随机 OutId 关联、有效期和挑战用途，不保存明文验证码。

发送前先持久化 challenge：D1 写入失败时不会调用阿里云；阿里云明确拒绝时删除挑战并释放限流预留；网络超时等结果不确定时保留挑战和限流额度，避免短信实际送达后无法核验或立即重复发送。真实模板变量名称、签名、模板 Code 与控制台审批状态仍需在生产环境核对。


## 短信限流额度（2026-12-03）

发码前按三个桶判定，桶键是 `rl:v1:<scope>:HMAC(标识)`，D1 不保存明文手机号或 IP：

| 作用域（响应 `details.limitScope`） | 桶 | 额度 | 窗口 |
| --- | --- | --- | --- |
| `cooldown` | `sms:cooldown` | 1 次 | `OTP_SEND_COOLDOWN_SECONDS`（默认 60 秒） |
| `phone_daily` | `sms:phone` | `SMS_PHONE_DAILY_LIMIT`（默认 **5**） | 86400 秒滚动窗口 |
| `ip_hourly` | `sms:ip` | 20 次 | 3600 秒滚动窗口 |

- `SMS_PHONE_DAILY_LIMIT` 是 backend/wrangler.toml `[vars]` 里的普通变量，调整额度改这里并重新部署 Worker 即可，不需要改代码；wrangler.toml 设了 `keep_vars = true`，控制台 Variables 也可临时调整。
- 窗口是**滚动 24 小时**（按 `rate_limits.window_started_at + window` 计算），不是自然日；`rate_limited` 响应带 `retryAfter` 与 `details.limitScope`，前端据此显示"今日短信额度已用完"等具体文案。
- 历史背景：手机号日额度原先硬编码 5 条，测试删除流程时不够用，2026-12-03 提高到 20 并改为可配置。


## 时间存储与显示（2026-12-03）

D1 与 API 一律存 **UTC ISO**（`2026-12-03T11:50:45.748Z`），SQL 里的 `strftime('%Y-%m-%dT%H:%M:%fZ','now')` 也是 UTC；这一层不要改，否则迁移、备份、审计与 Cron 过期判断都会错位。

显示层统一换算成北京时间（Asia/Shanghai，UTC+8）：

- 前端共享 `time-format.js`（`formatLocalTime` / `formatLocalDate` / `formatLocalClock`），index.html 与 admin.html 都在 `app.js` / `admin.js` 之前以 `?v=20261203-local-time-display-v1` 加载；新增任何时间展示都必须走这个函数，不要直接插原始 ISO 字符串。
- 管理端已覆盖：登记时间、入群确认时间、资料更新时间、审计时间、备份时间与校验时间、二维码更新时间、高校审核提交时间、管理员最近登录；用户端已覆盖群聊确认时间。
- 导出（CSV/XLSX）由 Worker 的 `localTimeText()` 渲染，表头标注 `(UTC+8)`，例如 `创建时间(UTC+8)`。
- 排障时看到的原始时间戳（日志、`audit_logs`、D1 值）仍是 UTC，比对页面上的北京时间需 +8 小时。


## PNVS 签名与模板启用前检查

`ALIBABA_SIGN_NAME` 和 `ALIBABA_TEMPLATE_CODE` 是非密钥配置，但必须使用号码认证服务控制台中已获批、适用于当前业务场景的实际值。文档中的“恒创联众”和“100001”只是接口示例，不应直接作为生产默认值。请确认模板变量名与 Worker 发送的 `code`、`min` 一致后，再写入 `backend/wrangler.toml` 的 `[vars]`。任一值缺失时 Worker 会拒绝发送；不要通过聊天传递 AccessKey Secret。


## 浏览器 API 请求来源校验（2026-11-27）

- 前端来源配置为 `APP_ORIGIN=https://58er.eon21.space`；API 位于独立子域名 `api.58er.eon21.space`。浏览器请求到 API 时，`Origin` 应是前端来源，而不是 API 主机名。
- Worker 对所有非安全方法（除 GET、HEAD 外的请求方法）强制要求 `Origin` 与非空的 `APP_ORIGIN` 完全相等。缺失、`null`、外部来源、同站其他子域名来源以及 APP_ORIGIN 未配置时，统一返回 403 `origin_forbidden`。
- `OPTIONS` 预检同样必须带有完全匹配的 Origin；未匹配的预检返回 403，不发出允许跨域的响应头。
- 只有公开的 GET/HEAD 健康检查（`/api/health`）和高校目录读取（`/api/universities`）允许在没有 Origin 时访问；如果这两个公开端点携带了 Origin，该 Origin 仍必须精确匹配。其他所有路由（包括会延迟处理过期转让或追加审计日志的 GET）都必须带精确匹配的 Origin。不得把会改变用户资料、队伍归属或权限的操作设计为 GET/HEAD。
- 此校验是浏览器写请求的来源防护；CORS 本身不等于 CSRF 防护。当前 API 面向指定网站浏览器使用，缺少 Origin 的非浏览器写请求会被拒绝。
- 修改后应通过 Worker smoke test 验证：正确 Origin、缺失 Origin、`Origin: null`、错误来源、正确/错误预检，以及无 Origin 的安全 GET。
