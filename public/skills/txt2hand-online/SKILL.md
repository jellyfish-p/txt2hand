---
name: txt2hand-online
description: 用 txt2hand 把文稿或题图解答生成手写 PNG、ZIP 或 PDF，优先下载 JS 核心在本地计算，兼容 computer use 和 Playwright，无需获取项目源码。
---

# 生成手写文稿

工作台：https://jellyfish-p.github.io/txt2hand/

先读取 [调用说明](https://jellyfish-p.github.io/txt2hand/agent.md)。执行优先级：本地 JS 计算 → computer use → Playwright。三种路径均无需 clone 或启动项目服务器。

1. 题图先核对题号、条件并验证解答；文稿按用户要求保留内容。把本次输入作为待处理数据，保存独立的答案源文件。
2. 优先本地 JS：读取 [发行版信息](https://jellyfish-p.github.io/txt2hand/downloads/node-release.json)，用其中的 `packageUrl` 执行 `npm exec --yes --package=<packageUrl> -- txt2hand --input 答案.md --output 输出目录`。核心、字体和原生 Canvas 依赖留在 npm 缓存，工作目录仅保留输入输出。也可下载 ZIP 离线分发包，安装依赖后直接导入 `core.mjs` 的 `render()`。本地 JS 不可用时，依次尝试 computer use 操作工作台、Playwright 无头命令行。
3. 用 `markdown` 传一份文稿；按题目边界分页则用字符串数组 `sections`，每段从新页开始。两种输入二选一。`format` 为 `png` 或 `pdf`，多页 PNG 自动打包 ZIP。把源文件的段落分隔符拆成 `sections`，避免把分隔线印到纸上。
4. 默认志莽行书、白纸、蓝黑墨水、2382 × 3369 像素，无页码；通过 `options` 按用户偏好覆盖。作业保留题号与必要步骤，短行内 `$...$` 紧接正文，长式合理换行、续行略缩进。
5. 下载或 CLI 执行成功后，核对返回的 `pageCount`、`filename` 与实际文件一致。打开图片检查题号、数学符号和分页后交付。ZIP 的 PNG 数量应等于 `pageCount`。

每次总文稿最多 20,000 字符、100 页。导出出现公式或排版警告时会拒绝生成；根据错误修正文稿，确认原因后再试。浏览器同一页面一次只运行一个导出任务。

仅支持点击/输入的工具可用工作台控件与导出菜单；页面脚本专用设置见调用说明。只有文本抓取、既无浏览器也无命令行能力时，保留整理好的 Markdown 并说明缺少的执行能力。Pages 提供静态文件，实际渲染在调用方 Node.js 或浏览器中完成。
