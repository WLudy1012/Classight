# 自托管与手工升级

Windows x64 使用自包含的 `ClassightDaemon.exe`。Linux x64 需要 ASP.NET Core 11 运行时，将收到的程序命名为 `ClassightDaemon` 后执行以下命令。

```sh
chmod +x ClassightDaemon
./ClassightDaemon
```

首次启动后访问 http://localhost:5080，通过安装向导连接数据库并创建管理员。程序在自身目录下管理 `config/`、`data/` 和 `plugin/`。监听地址可在生成的配置文件中调整，修改后重启生效。

按需将插件交付件放入 `plugin/`。单 DLL 插件可以直接复制，多文件插件应保留目录结构。班级成员资料和登录账号由主程序管理。

## 替换程序

使用 `/opt/classight` 的 systemd 部署可将[服务隔离配置](../deploy/systemd/20-classight-hardening.conf)安装到 `/etc/systemd/system/classight.service.d/`。先确保 `config/`、`data/` 和 `plugin/.cache/` 已存在，再执行 `systemctl daemon-reload` 和 `systemctl restart classight`。服务可以更新配置、用户数据和插件缓存，由部署账号替换主程序及插件 DLL。若启用了前端反向代理，同机 Nginx 的 HTTPS 与访客地址配置见[后端部署说明](../backend/README.md)。

1. 将与目标平台匹配的新程序上传到安装目录旁的临时位置，并核对交付的 SHA-256。
2. 从带自动更新的旧版本升级时，先在旧版配置中将 `Updates.Enabled` 设为 `false`。停止服务，等待旧更新助手退出。
3. 备份旧程序、配置、插件、数据目录和外部数据库。替换可执行文件，Linux 上保留执行权限，服务直接启动新二进制。
4. 从使用 `Member` / `Admin` 的旧版本升级时，首次启动会自动把 `Member` 改名为 `同学`、把 `Admin` 合并进 `老师`，并创建 `班委`；用户、邀请码和自定义角色按 ID 保留，请先备份数据库。
5. 需要升级插件时单独替换相应文件。需要回退数据库结构变更时，同时恢复与旧程序匹配的数据库备份。

本地发行包使用仓库中的 `scripts/Build-Release.ps1 -Version <版本号>` 生成，插件使用 `scripts/Build-Plugins.ps1 -Version <版本号>` 单独构建。版本号使用三段数字。

使用 PowerShell 单独生成插件。以下示例仅构建博客与群聊，省略 `-Plugin` 时构建全部业务插件。

```powershell
./scripts/Build-Plugins.ps1 -Version 2.0.0 -Plugin blog,chat
```

## 已有人员数据

首次升级会按账号 ID 保留已有关联，为缺少档案的有效账号补建私有档案。原名册中的已有记录继续公开；已有关联双方姓名不同的，沿用名册姓名。没有绑定的旧档案保留原 ID，管理员可以在「人员与账号」中核对后认领。

PostgreSQL 禁用自动迁移时，先用项目的 EF 迁移更新数据库。通过安装向导配置的 MySQL 会在升级时维护名册结构；手工部署、禁止程序修改结构的 MySQL，需预先为 Members 增加非空布尔列 Listed（旧记录为 true），清理无效 UserId，并为 Members.UserId 建立指向 Users.Id 的外键，删除策略为 RESTRICT。旧库还需要可空的 Users.LastLoginAt（BIGINT）。首次启动会在事务内回填档案。

## 班会 PPT 转 PDF（LibreOffice）

班会课件上传 `.ppt` / `.pptx` 后，后台 `ConversionWorker` 调用 LibreOffice 无头转换为 PDF；转换成功后课件预览与班会展示直接使用 PDF。未安装 LibreOffice 时 `.pptx` 退回浏览器端渲染、`.ppt` 仅可下载。

Debian 13（trixie）安装命令：

```bash
apt-get update
apt-get install -y --no-install-recommends \
  libreoffice-impress fonts-noto-cjk fonts-noto-color-emoji fonts-liberation
```

安装后在 `config/appsettings.Local.json` 指定转换器命令并重启服务：

```json
{
  "Courseware": { "Converter": { "Command": "/usr/bin/soffice" } }
}
```

验证：`GET /api/v1/setup/status` 的 `converter` 应为 `{"available":true,"command":"/usr/bin/soffice"}`；`soffice --version` 可查看版本。中文使用 Noto Sans/Serif CJK，emoji 使用 Noto Color Emoji，Arial/Times 风格由 Liberation 字体替代。转换需要写入 `data/`（工作目录内的临时 LibreOffice profile）与临时目录，`ProtectSystem=strict`、`ProtectHome=yes`、空 capability 的 systemd 加固配置下可正常工作。升级或重装系统后需重新安装这些包。
