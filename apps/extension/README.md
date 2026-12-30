# SideOrb 阅读助手

浏览器扩展源码在 `src/`，页面与图标在 `public/`，构建产物在 `lib/`。在仓库根目录运行 `pnpm --filter @context/extension build`。桌面桥接、扩展存储键、协议、CLI 和原有的安装目录继续兼容。参见[安装与升级](../../docs/installation.md)和[工程架构](../../docs/engineering.md)。

## token 影响

核心、CLI 与桥接不调用模型。网页双语、划词、字幕翻译、保存网页时的全文翻译和导出前补译会向所选服务发送所需内容。选文「问 SideOrb」会把问题和上下文交给已配对的大脑。相同段落尽量复用缓存。自动模式无密钥且未配对时，网页与划词使用 Google 翻译。YouTube 注册通过公开 oEmbed 获取标题，不带密钥。

## 已知限制

桌面端默认使用本机 SQLite。Pixel 的 Vivaldi 默认在浏览器本地保存「语境」记录，配对后也不会自动同步。卸载前请在「语境 → 导出备份」保存 JSON，可通过 SideOrb App「大脑 → 浏览器扩展」手动导入笔记和生词。

浏览器离线书架与 App 书架分开。保存网页需要大脑服务，部分交互仍需联网。要把双语文章带到 App，请导出 Markdown，再从「书架 → 导入」选择文件。[导入范围与复习进度](../../docs/usage.md#在-sideorb-app-接着学)
