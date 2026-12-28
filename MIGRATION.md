# 从 LoreLens 7.x 升级到 8.0

## 保留原有数据

1. 在旧地址打开“设置 → 导出”，妥善保存备份。切换端口、域名、协议或浏览器会改变可访问的本地存储。
2. 使用独立目录安装新版依赖。保留旧版本、旧配置与备份，便于回退。请勿覆盖已有的 `.env.local`。
3. 同一来源下继续使用 `lorelens_settings_v2` 和 `lorelens_records_v2`。旧版 `context_lens_history` 数据仍有迁移逻辑。新地址可从“设置 → 导入”合并记录。相同 ID 按 `updatedAt` 选择较新的版本。导入记录不会替换当前设备的全部设置。
4. 解读沿用 `schemaVersion: 2`。旧结果缺少 `clues`、`certainty` 和 `caveat` 时按原有文字展示。旧的待处理照片缺少 `mode` 时默认日常解读，不会自动上传。旧偏好中关闭了朗读的用户可在设置重新开启。

## 服务端

- 依照 [配置示例](./.env.example) 新增 `OPENAI_API_KEY`。旧的图像、文字、备用模型和语音路由变量均已停用。无需复制旧模型密钥。
- 原有 MiMo 密钥只用于语音。Render 测试站已开启 `MIMO_TTS_ENABLED`，本机按需开启。部署前应检查[当前价格](https://mimo.mi.com/platform/docs/zh-CN/price)。没有云端配置时可用设备音色。Azure 仅在配置适用的 F0 资源后开启。
- 核对 `OPENAI_MONTHLY_BUDGET_USD` 和 `OPENAI_RESET_DAY_UTC`。账本仅适合单服务进程，需保留 `OPENAI_USAGE_DIR` 数据。详见 [README](./README.md)。
- 重新执行 `npm ci`、`npm run typecheck`、`npm test`、`npm run build`、`npm start`。生产启动文件已从 `dist/server.cjs` 改为 `dist-server/server.cjs`。仅公开静态目录 `dist`，服务器保留另一个目录。
- `GET /api/health` 只报告是否已配置，包含 `vision`、`text`、`tts`、`mimo` 和 `azure`。使用非私人示例验证实际模型权限和音色。旧客户端需刷新到新 PWA 后再使用新版回顾。

## API 差异

- `POST /api/ai/decipher` 可指定 `mode` 为 `standard` 或 `deep`。客户端不能指定上游模型或地址。结果中的线索中心以所分析图片左上角为原点，横纵坐标均为百分比。
- `POST /api/ai/recap` 接受 1 到 100 条带标题的文本摘要。返回标题、日记、标签和一个问题。界面改为显示实际回顾条数，兼容旧的可选分数和心情字段。
- `POST /api/tts/speech` 接受 `language`、`text` 和可选的 `voice`，仅支持已启用的预设音色。设备语音在浏览器端调用。

## 回退

如需回退，切换到保留的旧目录和旧环境配置，使用对应版本的构建命令重建，刷新旧站点并核对记录。保留原始 JSON 备份，避免旧版本写回数据时丢失新字段。
