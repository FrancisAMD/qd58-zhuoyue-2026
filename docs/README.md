# 文档索引

本页用于区分项目概览、开发说明、数据契约与生产运维手册。**不要把历史开发记录当成当前生产配置的唯一依据。**

## 从哪里开始

| 读者 / 任务 | 推荐入口 | 用途 |
| --- | --- | --- |
| 第一次了解项目 | [根 README](../README.md) | 项目功能、架构、目录和部署入口 |
| 修改前端或 Worker | [贡献指南](../CONTRIBUTING.md)、[后端 README](../backend/README.md) | 本地检查、代码结构、迁移规范 |
| 管理生产账号与权限 | [安全运维手册](../OPERATIONS-SECURITY.md) | 首位 owner、角色权限、用户删除、Secrets |
| 执行 D1 备份 / 恢复演练 | [D1 备份与恢复手册](d1-backup-restore.md) | 自动备份、密钥、校验、独立测试库恢复 |
| 修复或部署账号删除 | [删除台账 R2 配置手册](account-deletion-ledger-setup.md) | 私有 R2 bucket、绑定、guard 触发器、删除错误码排障 |
| 查阅登记页历史上线过程 | [profile-registration-rollout.md](profile-registration-rollout.md) | 分阶段上线记录；其中的构建标记、迁移清单和数据规模属于当时时点，不可照抄 |
| 修改高校主目录格式 | [高校目录数据契约](../data/README.md) | JSON Schema、来源证据、导入约束 |
| 修改登记页选项 | [登记页数据源](../data/profile-sources/README.md) | 高校、专业门类、招生类型 JSON |
| 由 Owner 导入高校目录 | [高校目录 Owner CLI](../data/UNIVERSITY-CATALOG-CLI.md) | dry-run、暂存、二次确认与导入 |
| 检查字体来源 | [字体来源与许可证](../assets/fonts/FONT-SOURCES.md) | 上游版本、文件格式和字体许可证 |
| 报告安全问题 | [Security Policy](../SECURITY.md) | 私下报告漏洞与敏感信息处理 |

## 文档职责

- README.md：当前项目入口、架构概览、本地检查与部署入口。
- backend/README.md：Worker 模块、权限模型、D1 migration 和后端测试。
- OPERATIONS-SECURITY.md：高风险生产运维操作；执行前必须核对 Cloudflare / GitHub 当前状态。
- docs/d1-backup-restore.md：备份和恢复的专门手册。
- data/README.md：规范化高校主数据的 JSON 契约，不等同于前端登记页选项数据。
- data/profile-sources/README.md：登记页面实际加载的 JSON 数据源。
- PROJECT-STATUS.md：按时间保留的历史开发记录。
- profile-registration-rollout.md：分阶段登记页上线的历史操作记录。文件中的构建标记、迁移范围和预期数据规模属于对应记录时间点，执行前必须重新核对。

## 当前状态的核验顺序

涉及生产环境时，按以下顺序交叉核验，不要仅依赖 Markdown：

1. backend/wrangler.toml 与 Workflow 文件中的配置名称和绑定。
2. Cloudflare Dashboard 中实际 Worker Variables / Secrets、D1 migration 状态、R2 Bucket 绑定和 Pages Git 设置。
3. GitHub Actions 最近一次成功或失败运行。
4. 本仓库相应运维手册与历史记录。

仓库中不应出现真实用户资料、管理员密码、Session Cookie、验证码、Secrets 或明文 D1 导出。
