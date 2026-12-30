# Agent Note: 网页整页双语对照与移动端独立存储模式

Status: implemented

## 为什么

移动端浏览器（如 Android 版 Vivaldi）不支持 `chrome.runtime.connectNative` 与桌面 `sidePanel`，此前 Marginway 只能在桌面 Chrome 配合本机 SQLite 桥接运行，且普通英文网页仅支持划词语境卡，缺少整页双语对照阅读能力。为了在折叠屏/手机端与桌面端零会员、无广告阅读 `hft.md` 等技术课程，同时继续沉淀词汇与笔记，需要为扩展补齐双端能力。

## 决策

- **整页双语对照（`apps/extension/src/bilingual.ts`）**：通过正文块提取与 `[[MWn]]` 占位符机制保护 KaTeX/MathJax 公式与行内代码，使用 `IntersectionObserver` 按视口懒加载批量翻译，提供 Marginway 森绿引用线、模糊学习模式（点击显示）与柔和弱化三种样式，并在非 YouTube 页面挂载 Shadow DOM 悬浮胶囊。
- **多翻译引擎与免费兜底（`settings.ts` / `providers.ts`）**：保持默认端点白名单安全约束（不接受任意 URL；SideOrb 地址仅允许 `127.0.0.1` / `localhost` 或 `https://`）；支持 `translationProvider`（`auto | sideorb | google | deepseek | gemini`），可一键配对本机 SideOrb 大脑（`POST /v1/auth/pair` + `POST /v1/translate` 大块批量精翻与服务端缓存），未配对且未填 AI Key 时自动回退免费 Google Translate 接口。
- **语境卡直连「问 SideOrb」（`common.ts` / `worker.ts`）**：配对 SideOrb 后，划词语境卡显示「问 SideOrb」按钮，直接携带选词与上下文调用本机 SideOrb `/v1/inputs`（`incognito: true`），回答原位展示并支持一键存入 Marginway 学习笔记。
- **离线阅读包与拾页导出（`bilingual.ts` / `worker.ts` / `page.ts`）**：扩展侧增加有界持久化译文缓存（`marginway_page_cache`，最多 600 段）；悬浮菜单新增「离线保存（保留 3D）」「存双语版到拾页 (.md)」「打开离线书架」，通过 KaTeX `<annotation encoding="application/x-tex">` 还原 `$...$` / `$$...$$` 公式，并通过 `<meta name="marginway-canonical">` 在本地 `/offline/*` 镜像上自动归一原站 URL，避免笔记分裂。
- **移动端独立存储降级（`local-store.ts` / `worker.ts`）**：无 `connectNative`、Android `auto` 模式或手动选择 `local` 时自动路由至 `chrome.storage.local` 独立库，实现完整 Marginway RPC 协议与 JSON 导出；桌面默认仍走本机 SQLite 桥接，保持既有桌面契约不变。

## 放弃了什么

- **放弃依赖 Tampermonkey 单独维护脚本**：虽可在 Edge 正式版免侧载运行，但会割裂 Marginway 扩展代码与资料库闭环。
- **放弃在桌面端 Native Host 异常时静默降级**：桌面端保留显式断连报错，避免掩盖本机桥接故障。

## 怎么验证

- 自动化门禁：运行 `pnpm run ci`，覆盖 100% 源码与扩展运行时覆盖率（`local-store.spec.ts`、`bilingual.spec.ts`、`worker-mobile.spec.ts` 及全部既有测试）、类型检查、清单与密钥扫描、文档预算校验与发布包冒烟测试。
- 实机验证：在 Pixel 10 Pro Fold 的 Vivaldi（Android 8.3+）通过 `vivaldi://extensions` 开发者模式「加载已解压的扩展程序」安装 `apps/extension/lib`，在 `https://hft.md/learn/bayes/` 验证整页双语对照、KaTeX 公式保留、模糊学习模式、划词语境卡与本地资料库。
