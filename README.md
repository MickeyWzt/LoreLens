# LoreLens 8.0

**Photograph a detail. Read its story. Look again.** LoreLens is a camera-first cultural guide for travelers, available in 11 languages. Try either built-in photo without an API key. Choose a clue to inspect it through a movable lens.

[Public beta](https://lorelens-beta.onrender.com) · [Feedback](https://github.com/MickeyWzt/LoreLens/issues) · [Migration](./MIGRATION.md)

The public beta and [previous demo](docs/assets/lorelens-demo.gif) may show an earlier build. The instructions below describe this source tree.

## 体验

- 在首页点圆点，依次切换祈年殿、琼华岛白塔和“今日一景”。封面选择保存在浏览器中。示例配有预写的讲解，不生成历史记录，也不调用图像分析。远程照片未就绪时，首页始终有一张内置照片。
- 点快门拍照、从相册选择，或将照片拖入首页。先确定选区与解读深度，再点“解读选区”或“解读整图”。可以用方向键移动选框和四角。
- 点解读中的局部缩图，放大镜会移到对应细节。拖动镜片、点照片或按方向键都能移动，按 Enter 回到当前线索，按 Esc 展开解读。标记位置为近似值。
- “镜像洞察”根据所选语言，借一个读者可能熟悉的物件、习俗或日常场景来解释眼前的细节。在“设置 → 语言”里切换语言，可以对照同一块祈年殿匾额的 11 种预写讲解。预览不调用模型，不推断读者的国籍。新照片在解读时一并生成类比，历史记录保留当时的内容。
- “我的发现”支持按标题、地点和线索检索。今日回顾提取本地日期内最近的 100 条完整记录，按时间顺序整理。点时间线可以回到照片。
- 安装完成并缓存后，离线也能看示例、查看记录、选图裁剪。断网时新照片可以保留在本机。联网后需手动重试，离开处理中页面会中止等待。已发出的上游请求仍可能计费。

## 启动

建议 Node.js 22.14+。在项目根目录运行以下 PowerShell 命令。

```powershell
npm ci
if (-not (Test-Path -LiteralPath .env.local)) { Copy-Item -LiteralPath .env.example -Destination .env.local }
npm run dev
```

默认地址为 [http://127.0.0.1:3000](http://127.0.0.1:3000)。本机配置在 `.env.local`，修改后重启进程。已导出的系统环境变量优先于该文件。密钥只供服务端使用，请勿写入前端、`VITE_*` 变量或 Git。

## 分析与费用

把项目密钥填到 `OPENAI_API_KEY` 即可启用解读和今日回顾。无密钥时仍能看示例和本地记录。浏览器只选择模式，服务端向 [OpenAI Responses API](https://developers.openai.com/api/docs/guides/structured-outputs) 发送一条请求，指定 `store: false` 和严格的输出结构。

| 任务 | 默认模型 | 配置 | 推理强度 |
| --- | --- | --- | --- |
| 日常解读 | [GPT-6.1 Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra) | `OPENAI_VISION_MODEL` | low |
| 深度解读，铭文与相似地标辨析 | [GPT-6.2 Sol](https://developers.openai.com/api/docs/models/gpt-6.2-sol) | `OPENAI_DEEP_MODEL` | medium |
| 今日回顾，仅发送精选文字 | [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) | `OPENAI_RECAP_MODEL` | low |

- `OPENAI_MONTHLY_BUDGET_USD` 默认 90 美元，设为 0 可拦截分析。`OPENAI_RESET_DAY_UTC` 默认每月 2 日，支持 1 至 28 日。两项均为本应用配置。实际发放数额、过期日与模型权限以项目账户为准。[订阅抵扣规则](https://help.openai.com/en/articles/20001626-api-credits-benefit-for-eligible-chatgpt-subscriptions)
- `server/ai/budget.ts` 依据[标准短上下文单价](https://developers.openai.com/api/docs/pricing)预留费用，再按响应的 token 使用量结算。超时、断线或缺少用量数据时保留预估值。失败不会自动再发一笔请求。更换模型时先核实价格和能力。
- `OPENAI_USAGE_DIR` 默认 `.usage`，只写入周期累计费用，单位为百万分之一美元。用于单进程、有持久磁盘的服务。缓存写入、区域附加费和估算差异都可能影响账单。其他应用支出、并行实例和临时磁盘重置无法在此合并，仍需核对平台账单。
- `AI_TIMEOUT_MS` 默认为 90000。`API_RATE_LIMIT_PER_MINUTE`、`AI_RATE_LIMIT_PER_DAY`、`TTS_RATE_LIMIT_PER_DAY` 按来源 IP 限制请求，默认分别为 120、30、100。

## 朗读

进入“设置 → 启用朗读”，按语言选择音色并试听，语速范围 0.75 至 1.35 倍。点解读右上角的扬声器播放，再点一次可停止。长讲解按句合成，MiMo 最多同时准备两段，每段单独计入朗读接口的每日请求数。停止时取消预取。最近一次讲解已生成的音频只缓存在内存里，刷新后清空。

自动模式下，如果有对应语言的设备音色，首段等待 8 秒或段间等待 3 秒仍未收到云端音频时，会尝试用设备语音接着读。手动选择的云端音色会等到合成完成或接口超时。缺少对应设备音色时，每篇讲解最多为超时的片段重试一次。

| 选择 | 开启方式 | 适用情况 |
| --- | --- | --- |
| 设备语音 | 无需密钥，选择“设备语音”可跳过应用的云端合成接口 | 优先选系统中的自然音色。实际语言包和离线能力取决于设备 |
| 小米 MiMo | `MIMO_TTS_ENABLED=true` 和 `MIMO_API_KEY` | 中英文各四种音色。`mimo-v2.5-tts` 在[小米价目表](https://mimo.mi.com/platform/docs/zh-CN/price)中标为限时免费，优惠结束前需关闭开关或重新评估费用 |
| Azure Speech | 配置 F0 资源的 `AZURE_SPEECH_KEY`、`AZURE_SPEECH_REGION`，并设置 `AZURE_SPEECH_F0_ENABLED=true` | 11 种语言各两种音色。[F0 神经语音免费额度](https://azure.microsoft.com/en-us/pricing/details/speech/)为每月 50 万字符。应用不能验证密钥所属计费层级 |

本机 `.env.example` 默认关闭云端语音。Render 测试站开启 MiMo，需服务端配置密钥，限免结束前应重新评估。自动选择时优先使用已启用并支持该语言的 MiMo，其次是已启用的 Azure。一次请求失败会尝试设备语音。云端朗读会发送所需文本，部分系统音色也需要联网。合成语音与分析分开计费。

## 每日封面

只需在服务端设置 `UNSPLASH_ACCESS_KEY`。应用不使用 Secret Key。首页可见且选用动态封面时，按设备的本地日期、时段、横竖屏和可选的城市或地区名搜索。拒绝位置权限或没有可靠的地区名时使用通用风景。封面仅供欣赏，照片不代表实地定位，也不发给分析模型。

- 早晨、白天、傍晚、夜间分别从本地 05:00、12:00、17:00、20:00 开始，午夜按新日期轮换。同一时段内，同一标签页复用已选照片的地址及署名。
- 同一服务进程合并相同请求，最多同时搜索 6 次。一次最多取 12 条结果，按图片说明挑选场景。命中缓存保留 24 小时，空结果保留 30 分钟。地区无匹配时复用通用候选。缓存最多 256 组。
- 依照 [Unsplash API 返回的限额](https://unsplash.com/documentation#rate-limiting)，剩余量不高于 5% 时暂停新搜索 10 分钟，给主动保存预留空间。限流后优先遵守 Retry-After。服务中断时只复用同一组最近的照片资料，未命中便使用内置图。
- 按 [Unsplash API 展示规范](https://help.unsplash.com/en/articles/2511245-unsplash-api-guidelines)从官方 CDN 加载，保留 `ixid` 与摄影师、平台署名。普通浏览不计下载，用户点击保存时请求官方返回的 `download_location`。应用不另存图像副本作图床。

## 数据与定位

地名服务不可用时，服务器用 [Natural Earth 1:10m 城市数据](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-populated-places/) 匹配近邻城市。此时显示城市参考和设备坐标，地图上的定位点仍使用实测坐标。附近城市只供界面与封面搜索使用，不作为照片拍摄地点传给模型。没有足够近的城市时，只显示坐标。城市索引可用 `server/location/build-places.py` 重建。

- 记录保存在本站的 IndexedDB 中，`lorelens_records_v2` 兼容旧记录。导出的备份可能含照片、地点和原始讲解，请妥善保管。
- 获得浏览器许可后，首页先显示取整至小数点后三位的坐标，再向 [Nominatim](https://operations.osmfoundation.org/policies/nominatim/) 查询地名。点击左上角位置打开地图，准星重新定位。在本地网络有需要时可单独设置 `NOMINATIM_PROXY`，只影响地名查询。地图使用 [OpenStreetMap](https://operations.osmfoundation.org/policies/tiles/) 在线底图，按浏览器缓存规则加载。
- 拍照时使用设备位置，选图时只参考照片自身的 EXIF。定位超时会再试低精度，最近 30 分钟内的缓存标为上次位置。配置 `IP_LOCATION_URL` 可启用粗略定位。明确拒绝定位时跳过缓存及 IP 查询。关闭定位可清除设备定位缓存，阻止后续识别附带坐标。
- 照片在浏览器重新编码。模型只能返回地点证据是否相符。确认固定地标、位置匹配、有可信 GPS 或 EXIF 坐标时，应用才为新结果拼接地图链接。
- 回顾只发标题、摘要、镜像类比和可信程度。类比与真实观察分开，类比中的地名不作为到访依据。朗读和回顾均不发送历史照片。

## 构建与服务

```powershell
npm run typecheck
npm test
npm audit --omit=dev --audit-level=high
npm run build
npm start
```

前端与 Service Worker 位于 `dist/`，Node 入口位于 `dist-server/server.cjs`。应用同时需要静态资源与 Express API。`HOST`、`PORT` 控制监听。通过反向代理时设置正确的 `TRUST_PROXY_HOPS`，外部访问使用 HTTPS。`render.yaml` 仅提供模板，临时磁盘上的累计用量可能在重启后丢失。

| 请求 | 用途 |
| --- | --- |
| `GET /api/health` | 查看已配置能力，不能验证实际账户权限、余额或可用性 |
| `POST /api/ai/decipher` | 发送图片、语言、模式和可选位置 |
| `POST /api/ai/recap` | 根据观察文字生成回顾 |
| `POST /api/tts/speech` | 合成 WAV，禁止 HTTP 缓存 |
| `GET /api/location/reverse`、`GET /api/location/ip` | 位置辅助 |
| `GET /api/background`、`POST /api/background/download` | 城市背景与下载事件 |

## 示例资料

祈年殿示例参考北京市公园管理中心的[建筑介绍](https://gygl.beijing.gov.cn/mlgy/mlgy_gyjg01/201912/t20191211_1048233.html)与[柱数寓意](https://gygl.beijing.gov.cn/whgy/whgy_wsgc/201912/t20191206_885769.html)。`tiantan.jpg` 来自项目已有照片 `Temple_of_Heaven.jpg`，公开分发前需核实原作者和许可。

白塔示例参考[北京市文物局资料](https://wwj.beijing.gov.cn/bjww/resource/cms/article/bjww_362762/10864876/2020091610092633177.pdf#page=87)。`beihai.jpg` 为项目已有尺寸版本，原图 [Beihai Park 65402](https://commons.wikimedia.org/wiki/File:Beihai_Park_65402.jpg)，摄影 Xiquinho Silva，按 [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) 授权。页面展示时会裁切和放大局部。
