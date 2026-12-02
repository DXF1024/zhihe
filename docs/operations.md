# Running and building Zhihe / 运行与构建

## Local instance / 本地实例

`python start.py` serves the application on loopback. Choose a private administrator password on first launch. For unattended initialization set `ADMIN_PASSWORD` in the process environment; `ADMIN_USERNAME` defaults to `admin`. Subsequent starts use the existing account database. The default community URL is `http://127.0.0.1:3200/`, the console is `/admin` and the permission-aware reader is `/kb/`.

首次启动会导入示例人物。用自己的 Markdown 时，可在 `server/.env` 中指定 `VAULT_PATH` 的绝对路径，并执行 `python server/sync_members.py` 同步成员档案。示例目录 `examples/vault/` 只放可公开的虚构素材。

## Self-hosting / 自托管

Run `python server/run.py` under a service manager for a long-running instance. Put HTTPS in front of the loopback service, set `COOKIE_SECURE=1`, configure `ADMIN_PASSWORD` before the first boot and review the operator and policy text in `server/legal_docs/`. Route the entire site, including `/kb/`, through the application so document requests receive the same authorization checks. Store credentials in the service environment or a local `server/.env`.

保留工作库 `vault/`、SQLite 数据库 `server/data/app.db` 和实例配置的私有备份；使用 SQLite 备份 API 或停服复制一致快照。用户材料、数据库、环境配置和生成的站点均由 Git 忽略。部署示例库以外的资料时，请按成员和用途配置查看、AI 及导出权限。

## Builds / 构建

The local reader ships with browser assets. For the full publishing/rebuild toolchain, install Node.js 22+ and npm 10.9.2+ and run the following from the repository root:

```sh
npm ci
npm ci --prefix quartz
npm run build:web
python _tools/build.py
```

The Python build reads the configured vault, stages content and rebuilds `public/`. The build uses the current Python environment and the local Quartz dependencies. The application serves protected pages from the vault through FastAPI. Keep `public/` private when using this project with member-only material.

## Data and configuration / 数据与配置

| Path | Purpose |
| --- | --- |
| `examples/vault/` | Fictional, version-controlled source material |
| `vault/` | An instance’s notes, documents and original sources |
| `server/data/` | SQLite application state |
| `data/life-book/` | Separately licensed reading corpus |
| `server/.env` | Private instance settings |
| `web/src/`, `quartz/` | Community UI source and integrated knowledge-base tooling |

The interface currently uses Chinese. Both project introductions describe the same release.
