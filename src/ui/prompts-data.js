import skillMarkdown from "../../public/skills/txt2hand-online/SKILL.md?raw";
import openaiYaml from "../../public/skills/txt2hand-online/agents/openai.yaml?raw";

export const SITE_URL = "https://jellyfish-p.github.io/txt2hand/";
export const GUIDE_URL = `${SITE_URL}agent.md`;
export const SKILL_URL = `${SITE_URL}skills/txt2hand-online/SKILL.md`;
export const NODE_PACKAGE_URL = `${SITE_URL}downloads/txt2hand-node.tgz`;
export const NODE_ARCHIVE_URL = `${SITE_URL}downloads/txt2hand-node.zip`;
export const SKILL_PATH = "~/.codex/skills/txt2hand-online/SKILL.md";
export const SKILL_CONTENT = skillMarkdown.trim();
export const OPENAI_YAML_CONTENT = openaiYaml.trim();

export const QUICK_START_PROMPT = `请用 txt2hand 处理我提供的文稿或题图，生成手写成品并保存到本地。

先读取技能：${SKILL_URL}
调用说明：${GUIDE_URL}

按以下顺序选择执行方式：
1. 优先本地 JS：执行 npm exec --yes --package=${NODE_PACKAGE_URL} -- txt2hand --input 答案.md --output 输出目录。核心、字体和运行依赖使用 npm 缓存，当前目录仅保留输入与输出，无需浏览器或 clone 项目。详细分页和设置可用 --request 传 JSON。当前发行版信息位于 ${SITE_URL}downloads/node-release.json，可用其中的版本化 packageUrl 固定执行版本。需要离线分发时下载 ${NODE_ARCHIVE_URL}。
2. 本地 JS 无法运行时，使用 computer use 操作 ${SITE_URL}，输入文稿、调整设置并下载。
3. 前两种方式不可用时，使用说明中的 Playwright 无头 CLI，自动访问在线引擎并下载文件。

题图先核验题意与解答。作业仅保留原题号和必要步骤，使用短行内公式自然左对齐。默认志莽行书、白纸、蓝黑墨水、A4 高清图片，无页码。需要按题目分页时使用 sections 数组。

保存实际输出文件，打开图片核对公式和内容完整性后交付。`;

export const SKILL_TRIGGER_PROMPT =
  "用 $txt2hand-online 处理这份题图或文稿，优先本地 JS 生成，再按 computer use、Playwright 顺序回退。";

export const LOCAL_START_COMMANDS = `# 当前目录不安装项目依赖，使用 npm 缓存
npm exec --yes --package=${NODE_PACKAGE_URL} -- txt2hand --input answers.md --output ./handwritten

# 按题目分页或调整字体，传 JSON 请求文件
npm exec --yes --package=${NODE_PACKAGE_URL} -- txt2hand --request job.json --output ./handwritten`;
