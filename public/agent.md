# txt2hand 在线调用

工作台：https://jellyfish-p.github.io/txt2hand/

执行优先级：**本地 JS 计算 → computer use → Playwright**。成品保存到调用方本地，均无需 clone 或启动项目服务器。

## 1. 本地 JS 计算（首选）

需要 Node.js 22.12+。在任意工作目录运行：

```sh
npm exec --yes --prefer-online --package=https://jellyfish-p.github.io/txt2hand/downloads/txt2hand-node.tgz -- txt2hand --input answers.md --output ./handwritten
```

核心 JS、字体和原生 Canvas 依赖安装到 npm 缓存，不创建当前目录的 package.json 或 node_modules。首次需要下载，后续复用缓存。AI 可先读取 [发行版信息](https://jellyfish-p.github.io/txt2hand/downloads/node-release.json)，把 `packageUrl` 作为 `--package` 固定版本；使用版本化地址时无需 `--prefer-online`，已有缓存可加 npm 的 `--offline` 离线执行。

详细分页使用 `--request job.json`，生成 PDF 加 `--format pdf`，文件名用 `--name`，标准输入用 `--input -`。请求格式与下面的浏览器入口相同。成功时输出包含本地绝对路径 `path` 的 JSON；失败返回非零退出码。渲染过程不启动浏览器、不连接在线渲染服务，字体与公式引擎随包提供。

长期集成或离线分发也可下载 [完整 ZIP](https://jellyfish-p.github.io/txt2hand/downloads/txt2hand-node.zip)，解压后 `npm install --omit=dev`，然后 `node cli.mjs --input answers.md --output ./out`。应用程序可直接导入核心：

```js
import { render } from './core.mjs';
import { writeFile } from 'node:fs/promises';
const { bytes, filename, ...metadata } = await render({ markdown: '中文手写文稿', format: 'png' });
await writeFile(filename, bytes);
```

`render(request, {fontsDirectory})` 可显式指定字体目录，默认读取核心旁的 `fonts/`；同一进程可多次调用并复用引擎，调用自动串行。原生 Canvas 与浏览器 Canvas 的字体测量和栅格化可能有细微差异。Node 包包含字体许可证和所打包依赖的许可证。

## 2. computer use

本地 JS 不可用时，用现有 computer use 工具打开工作台，输入或导入 Markdown，选择字体、纸张和导出格式，将文件下载到本地。无需通过终端安装浏览器自动化库。仅通过界面操作时，以现有控件支持的设置为准；严格无页码、按段分页等选项由核心 JS 或下面的页面脚本入口提供。

## 3. Playwright / 无头服务器回退

GitHub Pages 托管静态文件，这里不是 HTTP POST 服务。Node 核心直接本地计算；Playwright 回退路径使用调用方的无头浏览器，服务器无需可见桌面。

前两种方式无法使用时，准备 Node.js 22.12+，下载单个回退脚本，通过 npm 提供 Playwright 运行依赖：

```sh
curl -fL https://jellyfish-p.github.io/txt2hand/txt2hand.mjs -o txt2hand.mjs
npx --yes playwright install chromium
npm exec --yes --package=playwright -- node txt2hand.mjs --input answers.md --output ./handwritten
```

Windows PowerShell 可用 `Invoke-WebRequest https://jellyfish-p.github.io/txt2hand/txt2hand.mjs -OutFile txt2hand.mjs` 下载脚本。已安装 Microsoft Edge 时，命令末尾加 `--browser msedge` 可复用它。Linux 服务器缺少浏览器系统库时，由服务器管理员运行 `npx --yes playwright install --with-deps chromium` 准备依赖。

需要分页或详细设置时，保存 JSON 请求文件：

```json
{
  "sections": ["13．解：……", "16．（1）解：……"],
  "filename": "手写解答",
  "format": "png",
  "options": {"fontFamily": "Zhi Mang Xing", "seed": 42}
}
```

```sh
npm exec --yes --package=playwright -- node txt2hand.mjs --request job.json --output ./handwritten
```

`--input -` 从标准输入读取 Markdown；`--format pdf` 选择 PDF；`--name` 设置文件名；`--browser chromium|msedge|chrome` 选择浏览器。`--url` 可指向另一份兼容部署，默认使用上述在线工作台。`--timeout` 为毫秒，默认 120000。`--help` 显示参数。成功时标准输出为 JSON，包含实际文件绝对路径 `path`、页数与文件名；失败时标准错误输出原因并返回非零退出码。CLI 始终关闭自己创建的浏览器。

## 浏览器工具

等待 `window.txt2hand?.version === 1`。下面的 `page` 是助手已有的 Playwright 页面；不需要导入项目源码，也不依赖构建文件名或 UI 选择器。

```js
await page.goto('https://jellyfish-p.github.io/txt2hand/');
await page.waitForFunction(() => window.txt2hand?.version === 1);
const [download, result] = await Promise.all([
  page.waitForEvent('download'),
  page.evaluate(request => window.txt2hand.export(request), {
    markdown: '解：$c=\\sqrt{a^2+b^2}$。',
    filename: '手写解答', format: 'png'
  })
]);
await download.saveAs(outputDirectory + '/' + result.filename);
```

其他浏览器工具使用等价的页面脚本与下载能力即可。参数以 JSON 对象传入，保留数学表达式中的反斜杠。

## 请求（CLI JSON 与浏览器共用）

| 字段 | 说明 |
| --- | --- |
| `markdown` | 非空 Markdown 文稿，与 `sections` 二选一。 |
| `sections` | 非空字符串数组，每段从新页开始；段内自动分页。`---` 是纸上的分隔线，不是强制分页指令。 |
| `format` | `"png"`（默认）或 `"pdf"`。多页 PNG 返回一次 ZIP 下载。 |
| `filename` | 可选文件名，无需扩展名；清除不适用的文件名字符。 |
| `pageNumbers` | 是否保留各段页码，默认 `false`。 |
| `options` | 可选设置，见下表；未知设置报错。 |

| 设置 | 默认值与范围 |
| --- | --- |
| `fontFamily` | `"Zhi Mang Xing"`；另有 `"Xiaolai"`、`"Yozai"`、`"Long Cang"`、`"Liu Jian Mao Cao"`，也可读取 `window.txt2hand.fonts`。缺字回退小赖。 |
| `fontSize` / `lineHeight` | `22` / `1.45`，范围 10–48 页面像素 / 1.25–3 倍。 |
| `margin` / `paper` | `58` / `"blank"`；页边距范围 28–160，纸张另有 `"ruled"`、`"grid"`。 |
| `inkColor` | `"#29456b"`，十六进制颜色。 |
| `variation` / `baselineWave` | `0.7` / `0.8`，范围 0–1。 |
| `seed` | `42`，数字或字符串；相同环境下可复现。 |
| `scale` | `3`，范围 1–3，只改变分辨率，页面固定为 A4 竖版。 |
| `strokeAmplitude` | `3`，范围 0–8。 |
| `strokeAngleMin` / `strokeAngleMax` | `-2.5` / `2.5`，各为 −15° 到 15°。 |

## 返回与完成条件

页面接口在生成文件并触发下载后返回：

```json
{"version":1,"filename":"手写解答.png","format":"png","pageCount":1,"width":2382,"height":3369,"pageNumbers":false,"warnings":[]}
```

多页 PNG 的 `format` 为 `"zip"`，内含依序编号的 PNG。PDF 的 `pageCount` 为实际页数，`width`、`height` 表示每页渲染分辨率。CLI 在上述结果上增加 `path`。导出不会覆盖工作台文稿或草稿。

保存后检查实际图片的公式、题号和内容完整性再交付。每次所有段落合计最多 20,000 字符、100 页；同一页面同时只能导出一份文稿。非法请求、字体加载失败、公式或排版警告使 Promise 拒绝，且不下载；按报错修正输入后再执行。

仅有点击/输入能力时，可用编辑器 `#markdown`、字体选择 `#font-family`，等待 `#preview-status` 显示“预览已更新”，再用顶部菜单导出。无页码、按段分页等设置通过页面接口或 CLI JSON 请求控制。

可复用技能：[txt2hand-online / SKILL.md](https://jellyfish-p.github.io/txt2hand/skills/txt2hand-online/SKILL.md)。
