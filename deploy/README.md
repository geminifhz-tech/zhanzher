# 手机 HTTPS 部署

1. 在开发机安装依赖，运行 `npm run setup:pose` 和 `npm run check`。在仓库根目录执行 `sh deploy/package.sh ../spotkit.tar.gz`。打包清单只包含运行资源。
2. 将压缩包解到服务器 `/opt/spotkit`，在该目录运行 `npm ci --omit=dev`。确保 Node.js 版本满足根目录要求，核对服务文件的 Node.js 路径。
3. 以 `cloud.env.example` 为模板，在服务器的 `/etc/spotkit.env` 中配置根域名、端口和凭据，权限设为 0600。`PUBLIC_ORIGIN` 填 HTTPS 源站地址，不加尾部斜线。为 `PREVIEW_CODE` 生成至少 24 字节的随机值，可单独设置八位 `SPOT_ACCESS_CODE` 作为访客口令。不要复用账户密码。
4. 将 `spotkit.service` 安装为 systemd 服务并启动。用 `Caddyfile` 配置域名和反向代理，设置 `SPOT_DOMAIN`，确保代理保留原站 Host。示例默认回源到 127.0.0.1 的 4176 端口。为高德 JS Key 配置对应网站域名。
5. 从 HTTPS 首页验证访客入口、扫码配对、底图和相机权限。设置额度后再按需开启云端视觉。访客可以使用已配置的服务，请限制用量并定期轮换口令。

## 分时客流

云睿网关需要独立授权。仅在允许的内部场景配置 `YUNRUI_SCOPE=internal`，并填写 `YUNRUI_MCP_URL` 与 `YUNRUI_API_KEY`。默认不跨请求缓存历史结果。未获授权时保留空配置。

若有权使用千舆区域统计，可自行在服务端 `private/studies.json` 保存由 `[区域 ID, 记录]` 组成的数组。记录中的 `name` 需与高德返回的区域匹配，`month` 格式为 YYYYMM，`from` 和 `until` 为有效期起止的毫秒时间戳，`grids` 为汇总网格数，`dayGroups` 为 workHoliday 或 weekdays。`work` 与 `rest` 各有 24 个整数，按小时顺序排列，在同一景区内按共同峰值归一化到 0–100。文件不随源码发布，运行账户须有读取权限，变更后重启服务。查询成功时优先使用直接返回的客流。

服务器配置、证书、用户照片、真实客流导出及访问链接均应留在仓库之外。
