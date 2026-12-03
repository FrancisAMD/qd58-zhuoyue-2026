# Worker API 与 D1 后端

本目录包含 Cloudflare Workers API、D1 migrations 和隔离测试。Worker 配置为 wrangler.toml，生产入口为 src/worker-entry.js。

## 请求入口与模块

~~~text
Cloudflare Worker
└── src/worker-entry.js
    └── src/account-deletion-preflight.js
        └── src/worker.js
            ├── 认证、Session、短信验证码与限流
            ├── 个人资料、高校归属、队伍与组长转让
            ├── 同校目录与联系方式授权
            ├── 管理员认证、RBAC、审计与名单导出
            ├── 高校目录检索、分阶段导入与审核
            ├── 地区群聊二维码与确认状态
            ├── 赞助名单
            └── 备份管理路由
~~~

| 文件 | 职责 |
| --- | --- |
| src/worker-entry.js | Worker 部署入口 |
| src/account-deletion-preflight.js | 账号删除前置资格检查与请求包装 |
| src/worker.js | API 路由、认证、业务逻辑和定时维护任务 |
| src/university-catalog-import.js | 高校目录导入暂存、校验与提交 |
| src/account-deletion-ledger.js | 独立 R2 删除意图台账，防止旧备份复活已删除账号 |
| src/account-archive.js | 使用 HKDF 派生子密钥与 AES-256-GCM 加密个人资料及关联记录，存入备份 R2 |
| src/account-deletion-service.js | 用户自助与管理员共用的加密归档、D1 物理删除和审计事务 |
| src/d1-backup-crypto.js | 备份清单签名、密钥派生与校验 |
| src/d1-backup-export.js | D1 备份导出辅助逻辑 |
| src/xlsx.js | Worker 兼容的 XLSX 生成 |
| migrations/ | 版本化 D1 schema 迁移 |
| tests/ | 使用 mock D1 / 合成数据的隔离测试 |

## 管理员权限模型

| 角色 | 能力范围 |
| --- | --- |
| owner | 完整后台权限，包括用户资料、名单导出、删除、审计、赞助名单、目录导入与管理员账号管理 |
| admin | 统计概览、高校审核和地区群聊二维码管理 |
| viewer | 历史角色，已废弃；不能登录或新建 |

管理员使用与学生 Session 分离的 __Host-qd58_admin Cookie。权限必须由 Worker API 服务端校验；隐藏按钮或前端路由本身不是权限边界。

## D1 migrations

迁移文件按编号顺序保存于 migrations/。修改 schema 时：

1. 新增下一个编号的 migration；不要改写已在环境中应用的历史迁移。
2. 同步更新对应的 schema smoke test。
3. 在本地运行迁移测试与 Worker 测试。
4. 部署前对目标环境执行 wrangler d1 migrations list，核对远程状态。
5. 有待执行迁移时，先应用迁移，再部署依赖新结构的 Worker。

在仓库根目录运行：

~~~powershell
npx wrangler d1 migrations list qd58-zhuoyue-db --remote --config backend/wrangler.toml
npx wrangler d1 migrations apply qd58-zhuoyue-db --remote --config backend/wrangler.toml
~~~

不要直接对生产库重复执行迁移 SQL，也不要将真实 D1 导出或恢复文件提交到 Git。

## 本地检查

在仓库根目录运行：

~~~powershell
npm ci
npm run check:worker
npm run test:worker
npm run test:catalog
python backend/tests/schema-smoke.py
npm run test:backup
python backend/tests/xlsx-export-smoke.py
~~~

test:worker、test:catalog 和相关 smoke tests 主要使用 mock API、合成数据或隔离数据库。通过这些测试不代表生产 D1、Turnstile、阿里云 PNVS、R2 或实际恢复流程已经完成联调。

## 部署

~~~powershell
npx wrangler deploy --config backend/wrangler.toml
~~~

部署前确认 Wrangler 登录账户、目标 Worker、D1 绑定、R2 绑定、Worker Variables 和 Secrets。健康检查：

~~~powershell
Invoke-RestMethod https://api.58er.eon21.space/api/health
~~~

Secrets 名称、管理员首位 owner 初始化、账号删除与匿名化、数据保留、备份和恢复安全阻断项集中记录在仓库根目录 [OPERATIONS-SECURITY.md](../OPERATIONS-SECURITY.md)。不要在本文件复制密钥值或真实个人数据。

## D1 备份与恢复

- GitHub Actions Workflow：.github/workflows/d1-backup.yml。
- 计划任务：每天 18:05 UTC（日本时间次日 03:05）。
- 加密与恢复操作：[docs/d1-backup-restore.md](../docs/d1-backup-restore.md)。
- 加密账号归档位于同一备份 Bucket 的 `account-archives/v1/` 前缀，默认保留 30 天；可通过 `ACCOUNT_ARCHIVE_RETENTION_DAYS` 设置 7–365 天。
- 技术保留期不等同于正式个人信息保留政策。
- 生产恢复存在删除隐私阻断项：删除台账已绑定，但恢复后删除意图自动重放 / 对账和生产恢复演练尚未完成，不得将旧快照恢复到生产。

---

更多项目结构、前端、数据文件和检查入口见仓库根目录 [README.md](../README.md)。
