# 贡献指南

感谢关注「卓越·2026」返校宣讲平台。提交代码或文档前，请先阅读 [README](README.md)、[文档索引](docs/README.md) 和相关模块说明。

## 开始之前

1. 基于最新的 main 创建独立分支。
2. 在仓库根目录执行 npm ci。
3. 只在本地或隔离环境中使用合成账号、合成手机号和合成个人资料。
4. 不要为了测试而连接生产 D1、发送真实短信、修改线上 Secrets 或触发真实备份 / 恢复。

## 修改规范

- **前端：** 保持浅色 / 深色主题、响应式布局、键盘可访问性和 prefers-reduced-motion 支持。
- **认证与隐私：** 权限、手机号授权和隐私规则必须由 Worker 服务端执行，不能只靠前端隐藏按钮。
- **D1：** schema 变更使用新的编号 migration；不要重写已应用的历史 migration。同步更新 schema 与 smoke tests。
- **高校数据：** 区分 data/profile-sources/、data/university-catalog.* 和 data/university-logo-wall.json 三类数据。修改前先阅读各自 README。
- **静态资源：** 保留字体来源 / 许可证说明；更换校徽或图片时同步更新展示清单和对应检查。
- **文档：** 修改部署步骤、Secrets 名称、权限或数据保留规则时，同步更新对应运维手册。
- **Worker 变量：** 新增或调整普通变量时，同步修改 backend/wrangler.toml 的 [vars] 与 README 的「Worker 普通 Variables」表；额度类改动（如 SMS_PHONE_DAILY_LIMIT）优先做成变量而不是硬编码。
- **构建标记：** 每次改动 Worker 代码都要更新 /api/health 的 `build` 值，并同步 backend/tests/worker-smoke.mjs 中的断言；部署后用 https://api.58er.eon21.space/api/health 复核该值。
- **换行：** 所有文本文件保持 LF（.gitattributes 已强制 eol=lf），不要提交 CRLF。Windows 本机若检出为 CRLF，按 README「环境要求」调整该仓库的 core.autocrlf / core.eol，否则部分按行比对的检查会假失败。
- **依赖：** 尽量避免无必要的运行时依赖；如需新增依赖，说明用途和对 Worker 兼容性的影响。
- **UI 尺寸刻度：** 全站统一为——面板 12px 圆角 / 24px padding，面板内的卡片 10px，控件（按钮、输入框、select、file）9px 圆角；后台操作按钮 44px、分页与侧栏按钮 40px、输入控件 44px；面板内相邻块之间固定 14px。新增组件请套用这套刻度，不要新造圆角或内边距档位；改动后用浏览器实测量一遍（computed style），并在 `backend/tests/admin-console-smoke.mjs` 或 `scripts/check-profile-ui.mjs` 里补一条断言钉住，防止后续 style.css 编辑把刻度改回去。

## 提交前检查

按改动范围至少运行相关检查；涉及共享前端或 Worker 时，建议运行完整 CI 命令：

~~~powershell
npm ci
npx wrangler deploy --dry-run --config backend/wrangler.toml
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

如果只修改文档，请至少检查链接路径、命令、文件名和配置名与仓库当前状态一致。

## Pull Request

请在 PR 中说明：

- 修改目的和影响范围；
- 是否涉及 D1 migration、Worker Secrets、Pages / Worker 部署或生产数据；
- 执行过的测试及其结果；
- 有 UI 改动时提供桌面端 / 移动端截图；
- 未完成的验证、已知限制和回滚方式。

不要在公开 Issue / PR 中粘贴真实手机号、姓名、学校名单、验证码、Cookie、D1 导出、管理员 SQL 或任何密钥。安全问题请遵循 [SECURITY.md](SECURITY.md) 私下报告。

## 生产变更限制

普通贡献和 CI 不应自动访问生产用户数据。任何远程 D1 migration、数据导入、用户删除、Secrets 轮换、备份恢复和 Worker 发布，都必须由获得授权的维护者在确认账户、环境和备份状态后单独执行。
