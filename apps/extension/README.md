# apps/extension

实现职责与命令见仓库根 README 和 docs/engineering.md。源码在 src，lib 为构建产物。

## token 影响

核心、CLI与桥接不调用模型。扩展只在字幕翻译、用户划词与主动开启网页双语对照时向已配置服务发送所需正文；相同段落带页面缓存，字幕任务使用 SQLite 或本地库缓存。未配置 AI Key 时网页双语与划词默认走免费谷歌翻译接口，不消耗模型额度。YouTube 注册通过公开 oEmbed 获取标题（5 秒超时、会话缓存最多 100 条），不带密钥。

## 已知限制

桌面端本机 SQLite 为单用户资料库；Android 端（如 Vivaldi 开发者模式）无 Native Host，自动降级为浏览器本地独立存储，可通过资料库导出 JSON 备份。
