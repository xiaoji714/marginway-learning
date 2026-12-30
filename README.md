# SideOrb 阅读助手

**在原文里读懂，带着原句复习。**

在网页和字幕旁看译文，收藏生词、写下想法。复习时，顺着原句回到文章或视频。

[开始使用](#跟着-agent开始使用) · [使用指南](docs/usage.md) · [安装与升级](docs/installation.md)

## 在 Pixel 上用 Vivaldi 阅读

在已启用扩展的网页上，点「双语」看对照。长按选词，查看释义、收藏或写笔记。到「⋯ → 语境」查看学习记录和待复习的词。配对 SideOrb 大脑后，还可以选文「问 SideOrb」或把网页存到浏览器离线书架。

**浏览器和 SideOrb App 不会自动同步。** 要在 App 接着学，请按用途选择文件。

| 想带到 App 的内容 | 在网页端操作 | 在 SideOrb App 操作 |
| --- | --- | --- |
| 生词、笔记 | 「⋯ → 语境 → 导出备份」保存 JSON | 「大脑 → 浏览器扩展」选择备份 |
| 双语文章 | 配对后点「⋯ → 导出双语文档 (.md)」 | 「书架 → 导入 → 选择文件」打开 Markdown |

[查看导入范围与复习进度说明](docs/usage.md#在-sideorb-app-接着学)

## 看视频，字幕就在视线旁

当前句在视频下方，前后文在侧栏。划词、记笔记，点击时间点回到原处。

<img src="docs/assets/product-youtube.png" width="960" alt="YouTube 视频下方的双语字幕和右侧字幕列表">

<sub>视频来自 Jeremy Howard 的 [A Hackers’ Guide to Language Models](https://www.youtube.com/watch?v=jkrNMKz9pWU)，CC BY。截图含机器翻译，不代表原作者背书。[来源说明](THIRD_PARTY_NOTICES.md)</sub>

## 记住一个词，也记住它的语境

在网页与字幕中选词，查看释义、收藏词汇、留下想法。原句和位置一起保存。

<img src="docs/assets/product-card.png" width="960" alt="语境卡片将释义、原句、收藏和想法放在一起">

## 随时回看，接着理解

在「语境」里按原文查看生词和笔记。带着原句复习，一键回到视频时间点。

<img src="docs/assets/product-library.png" width="960" alt="按原文组织的生词和笔记">

<sub>截图来自早期版本，卡片与学习记录使用合成资料。[截图规范](docs/engineering.md#产品截图)</sub>

## 交给本机 Agent

桌面端沿用 [Marginway Skill](skills/SKILL.md) 和 `learning` CLI。让能操作本机的 Agent 查询资料、整理笔记，或结合原句带你复习。Agent 写入的内容会标明来源。[任务示例与统计口径](docs/usage.md#交给-agent)

## 跟着 Agent，开始使用

### 01 / 安装

把下面的指令交给能操作本机的 Agent，按提示完成桌面 Chrome 安装。

> 请读取 https://github.com/xiaoji714/marginway-learning/blob/main/skills/SKILL.md ，按 Marginway Skill 安装、配置并验证 SideOrb 阅读助手。沿用已有安装，需要我操作时逐步引导。

从 [Releases](https://github.com/xiaoji714/marginway-learning/releases/latest) 下载完整安装 ZIP，按[安装指南](docs/installation.md)核验。旧版「语境 · Marginway」升级时保留原扩展目录和 ID。包名仍为 `marginway-learning`。目前没有商店入口，手机 Chrome 暂不支持。

### 02 / 配置

网页和划词可用 Google 翻译、已配对的 SideOrb 大脑、DeepSeek 或 Gemini。获取 YouTube 原生字幕需要 [Supadata](https://dash.supadata.ai/)。服务额度与费用以各平台为准。只在本机设置中填写密钥，不发进聊天。[服务配置](docs/configuration.md)

## 进一步了解

[使用指南](docs/usage.md) · [安装与排错](docs/installation.md) · [服务配置](docs/configuration.md) · [Marginway Skill](skills/SKILL.md)

[开发与贡献](CONTRIBUTING.md) · [工程架构](docs/engineering.md) · [测试与验收](docs/testing.md) · [版本与发布](docs/releases.md)

[隐私与数据](PRIVACY.md) · [安全说明](SECURITY.md) · [第三方许可](THIRD_PARTY_NOTICES.md) · [MIT 许可证](LICENSE)
