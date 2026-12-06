import { icon } from "./icons.js";
import {
  LOCAL_START_COMMANDS,
  GUIDE_URL,
  NODE_PACKAGE_URL,
  NODE_ARCHIVE_URL,
  OPENAI_YAML_CONTENT,
  QUICK_START_PROMPT,
  SKILL_CONTENT,
  SKILL_PATH,
  SKILL_URL,
  SKILL_TRIGGER_PROMPT,
} from "./prompts-data.js";

function escapeHtml(text) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.append(area);
  area.select();
  const ok = document.execCommand("copy");
  area.remove();
  if (!ok) throw new Error("浏览器未允许写入剪贴板，请手动选中复制。");
}

function downloadTextFile(content, filename) {
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}

export function createPromptModal({ notify }) {
  const dialog = document.createElement("dialog");
  dialog.id = "prompt-modal";
  dialog.className = "prompt-modal";
  dialog.setAttribute("aria-labelledby", "prompt-modal-title");
  dialog.setAttribute("aria-describedby", "prompt-modal-description");
  dialog.innerHTML = `
    <div class="prompt-modal-shell">
      <header class="prompt-modal-header">
        <div>
          <p class="prompt-modal-eyebrow">纸间 · AI 助手配套</p>
          <h2 id="prompt-modal-title">让 AI 直接生成手写成品</h2>
          <p id="prompt-modal-description">优先本地 JS 计算，其次 computer use，最后 Playwright。核心与依赖交给 npm 缓存，工作目录只留输入和输出。</p>
        </div>
        <button type="button" class="icon-button stroke-demo-close" id="close-prompt-modal" aria-label="关闭提示词窗口" autofocus>×</button>
      </header>

      <div class="prompt-modal-tabs" role="tablist" aria-label="提示词分类">
        <button type="button" class="prompt-tab active" role="tab" id="tab-quickstart" aria-selected="true" aria-controls="panel-quickstart" data-prompt-tab="quickstart">
          ${icon("terminal")}
          <span>调用提示词</span>
        </button>
        <button type="button" class="prompt-tab" role="tab" id="tab-skill" aria-selected="false" aria-controls="panel-skill" data-prompt-tab="skill">
          ${icon("sparkles")}
          <span>Skill 技能 (SKILL.md)</span>
        </button>
      </div>

      <div class="prompt-modal-scroll">
        <section class="prompt-panel" id="panel-quickstart" role="tabpanel" aria-labelledby="tab-quickstart">
          <article class="prompt-card">
            <div class="prompt-card-head">
              <div>
                <h3>把文稿或题图交给 AI，成品保存到本地</h3>
                <p>支持终端、服务器和浏览器环境。AI 按可用能力选择路径，复用同一套排版引擎。</p>
              </div>
              <button type="button" class="button primary prompt-copy-btn" data-copy-key="quickstart">
                ${icon("copy")}<span>复制提示词</span>
              </button>
            </div>
            <pre class="prompt-code" id="prompt-quickstart-code"><code>${escapeHtml(QUICK_START_PROMPT)}</code></pre>
          </article>

          <div class="prompt-card-grid">
            <article class="prompt-card compact">
              <div class="prompt-card-head">
                <div>
                  <h3>已安装 Skill 时的快捷触发词</h3>
                  <p>安装在线技能后，附上这句话即可触发 <code>txt2hand-online</code>。</p>
                </div>
                <button type="button" class="button subtle prompt-copy-btn" data-copy-key="trigger">
                  ${icon("copy")}<span>复制</span>
                </button>
              </div>
              <pre class="prompt-code single-line"><code>${escapeHtml(SKILL_TRIGGER_PROMPT)}</code></pre>
            </article>

            <article class="prompt-card compact">
              <div class="prompt-card-head">
                <div>
                  <h3>本地 JS 运行命令</h3>
                  <p>需要 Node.js 22.12+。首次下载后复用缓存；也可<a href="${NODE_ARCHIVE_URL}">下载离线分发包</a>。</p>
                </div>
                <button type="button" class="button subtle prompt-copy-btn" data-copy-key="commands">
                  ${icon("copy")}<span>复制</span>
                </button>
              </div>
              <pre class="prompt-code"><code>${escapeHtml(LOCAL_START_COMMANDS)}</code></pre>
            </article>
          </div>
        </section>

        <section class="prompt-panel" id="panel-skill" role="tabpanel" aria-labelledby="tab-skill" hidden>
          <div class="skill-meta-bar">
            <div class="skill-chips" aria-label="内置偏好摘要">
              <span class="skill-chip">志莽行书 Zhi Mang Xing</span>
              <span class="skill-chip">行内公式左对齐</span>
              <span class="skill-chip">仅保留题号与步骤</span>
              <span class="skill-chip">A4 · 2382 × 3369 px</span>
            </div>
            <div class="skill-actions">
              <button type="button" class="button subtle prompt-copy-btn" data-copy-key="yaml" title="复制 agents/openai.yaml 配置">
                ${icon("copy")}<span>复制 openai.yaml</span>
              </button>
              <button type="button" class="button subtle" id="download-skill-md">
                ${icon("download")}<span>下载 SKILL.md</span>
              </button>
              <button type="button" class="button primary prompt-copy-btn" data-copy-key="skill">
                ${icon("copy")}<span>复制完整 SKILL.md</span>
              </button>
            </div>
          </div>

          <article class="prompt-card">
            <div class="prompt-card-head">
              <div>
                <h3>txt2hand-online / SKILL.md</h3>
                <p>让 AI 直接读取<a href="${SKILL_URL}" target="_blank" rel="noopener">在线技能</a>，或保存到 <code>${escapeHtml(SKILL_PATH)}</code>。</p>
              </div>
            </div>
            <pre class="prompt-code skill-code" id="prompt-skill-code"><code>${escapeHtml(SKILL_CONTENT)}</code></pre>
          </article>
        </section>
      </div>

      <footer class="prompt-modal-footer">
        <span><a href="${GUIDE_URL}" target="_blank" rel="noopener">完整调用说明</a> · <a href="${SKILL_URL}" target="_blank" rel="noopener">独立 Skill 文件</a></span>
        <span>JS → computer use → Playwright · 按 Esc 关闭</span>
      </footer>
    </div>
  `;
  document.body.append(dialog);

  const find = (selector) => dialog.querySelector(selector);
  const copyMap = {
    quickstart: { text: QUICK_START_PROMPT, label: "AI 调用提示词" },
    trigger: { text: SKILL_TRIGGER_PROMPT, label: "Skill 快捷触发词" },
    commands: { text: LOCAL_START_COMMANDS, label: "本地 JS 命令" },
    skill: { text: SKILL_CONTENT, label: "完整 SKILL.md" },
    yaml: { text: OPENAI_YAML_CONTENT, label: "openai.yaml 配置" },
  };
  // A versioned package URL lets npm reuse the exact release without stale aliases.
  if (import.meta.env.PROD) {
    fetch(new URL("downloads/node-release.json", document.baseURI)).then(response => {
      if (!response.ok) throw new Error("Release metadata unavailable");
      return response.json();
    }).then(release => {
      const url = new URL(release.packageUrl);
      if (url.origin !== new URL(NODE_PACKAGE_URL).origin || !url.pathname.startsWith("/txt2hand/downloads/")) return;
      for (const key of ["quickstart", "commands"]) copyMap[key].text = copyMap[key].text.replaceAll(NODE_PACKAGE_URL, url.href);
      find("#prompt-quickstart-code code").textContent = copyMap.quickstart.text;
      dialog.querySelector('[data-copy-key="commands"]').closest("article").querySelector("pre code").textContent = copyMap.commands.text;
    }).catch(() => {});
  }

  function selectTab(tabName) {
    const isSkill = tabName === "skill";
    find("#tab-quickstart").classList.toggle("active", !isSkill);
    find("#tab-quickstart").setAttribute("aria-selected", String(!isSkill));
    find("#panel-quickstart").hidden = isSkill;

    find("#tab-skill").classList.toggle("active", isSkill);
    find("#tab-skill").setAttribute("aria-selected", String(isSkill));
    find("#panel-skill").hidden = !isSkill;
  }

  function open(tabName = "quickstart") {
    selectTab(tabName);
    if (!dialog.open) dialog.showModal();
    document.body.classList.add("prompt-modal-open");
  }

  function close() {
    if (dialog.open) dialog.close();
  }

  dialog.addEventListener("close", () => {
    document.body.classList.remove("prompt-modal-open");
    if (["#prompts", "#skill"].includes(location.hash)) {
      const target = new URL(location.href);
      target.hash = "";
      history.replaceState(history.state, "", target);
    }
  });

  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (
      event.clientX < bounds.left ||
      event.clientX > bounds.right ||
      event.clientY < bounds.top ||
      event.clientY > bounds.bottom
    ) {
      close();
    }
  });

  find("#close-prompt-modal").addEventListener("click", close);

  for (const tab of dialog.querySelectorAll("[data-prompt-tab]")) {
    tab.addEventListener("click", () => selectTab(tab.dataset.promptTab));
  }

  for (const button of dialog.querySelectorAll("[data-copy-key]")) {
    button.addEventListener("click", async () => {
      const entry = copyMap[button.dataset.copyKey];
      if (!entry) return;
      const labelSpan = button.querySelector("span");
      const originalText = labelSpan.textContent;
      try {
        await copyText(entry.text);
        labelSpan.textContent = "已复制";
        button.classList.add("is-copied");
        notify?.(`已复制${entry.label}。`);
        setTimeout(() => {
          labelSpan.textContent = originalText;
          button.classList.remove("is-copied");
        }, 1800);
      } catch (error) {
        notify?.(error.message, true);
      }
    });
  }

  find("#download-skill-md").addEventListener("click", () => {
    downloadTextFile(`${SKILL_CONTENT}\n`, "SKILL.md");
    notify?.("已下载 SKILL.md。");
  });

  const syncFromHash = () => {
    if (location.hash === "#prompts") open("quickstart");
    else if (location.hash === "#skill") open("skill");
  };
  window.addEventListener("hashchange", syncFromHash);
  syncFromHash();

  return { open, close };
}
