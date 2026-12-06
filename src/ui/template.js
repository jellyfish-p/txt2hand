import { DEFAULT_OPTIONS } from "../handwriting.js";
import { BUNDLED_FONTS } from "../fonts.js";
import { STROKE_DEFAULTS } from "../pen-stroke.js";
import { icon } from "./icons.js";
import { SIGNATURE_INKS } from "./state.js";

export function renderAppShell() {
  return `
  <header class="app-header">
    <div class="header-left">
      <a class="brand" href="./" aria-label="纸间首页">
        <span class="brand-icon">${icon("pen")}</span>
        <span class="brand-text">
          <span class="brand-name">纸间</span>
          <span class="brand-en">txt2hand</span>
        </span>
      </a>
      <span class="header-divider" aria-hidden="true"></span>
      <div class="header-caption">让文字，留一点手写的温度。</div>
    </div>
    <div class="header-actions">
      <button type="button" class="button prompt-trigger-btn" id="open-prompt-modal" title="AI 调用指引：本地 JS、computer use 和 Playwright">${icon("sparkles")}<span>AI<span class="prompt-trigger-long"> 调用指引</span></span></button>
      <div class="pane-toggles" role="group" aria-label="工作区面板显示">
        <button type="button" class="icon-button active" id="toggle-source" aria-label="展开或收起原文面板" aria-pressed="true" title="切换原文编辑区">${icon("panelLeft")}</button>
        <button type="button" class="icon-button active" id="toggle-settings" aria-label="展开或收起设置面板" aria-pressed="true" title="切换书写设置区">${icon("panelRight")}</button>
      </div>
      <span class="local-label">本机离线生成</span>
      <div class="export-split" id="export-split">
        <button type="button" class="button primary export-main" id="export-pdf" title="导出多页 A4 PDF (Ctrl+E)">${icon("download")}导出 PDF</button>
        <button type="button" class="button primary export-toggle" id="export-menu-toggle" aria-label="选择导出格式" aria-haspopup="menu" aria-expanded="false" aria-controls="export-menu" title="选择导出格式（PDF / PNG / ZIP）">${icon("chevronDown")}</button>
        <div class="export-menu" id="export-menu" role="menu" hidden>
          <div class="export-menu-group" role="none">
            <button type="button" class="export-menu-item" role="menuitem" id="export-menu-pdf">
              <span class="export-menu-icon">${icon("note")}</span>
              <span class="export-menu-body">
                <span class="export-menu-title">导出 PDF 文档</span>
                <span class="export-menu-desc">全部页面合并为标准 A4 PDF</span>
              </span>
              <kbd class="export-menu-kbd">Ctrl+E</kbd>
            </button>
            <button type="button" class="export-menu-item" role="menuitem" id="export-png">
              <span class="export-menu-icon">${icon("archive")}</span>
              <span class="export-menu-body">
                <span class="export-menu-title" id="export-png-label">导出 PNG 图片</span>
                <span class="export-menu-desc" id="export-png-desc">单页保存 PNG，多页自动打包 ZIP</span>
              </span>
            </button>
            <button type="button" class="export-menu-item" role="menuitem" id="export-current-png" hidden>
              <span class="export-menu-icon">${icon("image")}</span>
              <span class="export-menu-body">
                <span class="export-menu-title">仅导出当前页 PNG</span>
                <span class="export-menu-desc" id="export-current-desc">单独保存当前预览页为图片</span>
              </span>
            </button>
          </div>
          <div class="export-menu-divider" role="separator"></div>
          <div class="export-menu-group" role="none">
            <button type="button" class="export-menu-item" role="menuitem" id="export-copy-page">
              <span class="export-menu-icon">${icon("copy")}</span>
              <span class="export-menu-body">
                <span class="export-menu-title">复制当前页到剪贴板</span>
                <span class="export-menu-desc">直接粘贴到微信、QQ 或文档</span>
              </span>
            </button>
          </div>
          <div class="export-menu-footer">
            <span>清晰度：<strong id="export-quality-badge">打印 · 2382 × 3369 px</strong></span>
          </div>
        </div>
      </div>
    </div>
  </header>

  <main class="workspace" id="workspace">
    <section class="source-panel" aria-labelledby="source-title">
      <div class="panel-heading">
        <div class="panel-heading-title">
          <h1 id="source-title">原文</h1>
          <span class="format-badge">Markdown</span>
        </div>
        <div class="source-quick-links">
          <button type="button" class="text-button" id="load-sample">示例</button>
          <button type="button" class="text-button" id="clear-source">清空</button>
        </div>
      </div>
      <div class="source-actions">
        <button type="button" class="button subtle" id="import-md">${icon("import")}导入文件</button>
        <button type="button" class="text-button math-example" id="load-math-sample">试试公式示例</button>
      </div>
      <div class="editor-toolbar" id="editor-toolbar" role="toolbar" aria-label="Markdown 快捷插入">
        <button type="button" class="toolbar-btn" data-md-action="heading" title="插入二级标题">${icon("heading")}</button>
        <button type="button" class="toolbar-btn" data-md-action="bold" title="加粗 (Ctrl+B)">${icon("bold")}</button>
        <button type="button" class="toolbar-btn" data-md-action="list" title="插入无序列表">${icon("list")}</button>
        <button type="button" class="toolbar-btn" data-md-action="checklist" title="插入待办清单">${icon("checklist")}</button>
        <button type="button" class="toolbar-btn" data-md-action="quote" title="插入引用">${icon("quote")}</button>
        <span class="toolbar-sep" aria-hidden="true"></span>
        <button type="button" class="toolbar-btn" data-md-action="inlineMath" title="插入行内公式 (Ctrl+M)">$x$</button>
        <button type="button" class="toolbar-btn" data-md-action="blockMath" title="插入独立公式块">$$</button>
        <span class="toolbar-sep" aria-hidden="true"></span>
        <button type="button" class="toolbar-btn" data-md-action="table" title="插入表格">${icon("table")}</button>
        <button type="button" class="toolbar-btn" data-md-action="divider" title="插入分割线">${icon("divider")}</button>
      </div>
      <div class="editor-drop-wrap" id="editor-drop-wrap">
        <label for="markdown" class="sr-only">Markdown 原文</label>
        <textarea id="markdown" spellcheck="false" placeholder="# 写下你的标题&#10;&#10;粘贴 Markdown，或拖入 .md / .txt 文件。"></textarea>
        <div class="drop-overlay" id="drop-overlay" hidden>
          ${icon("upload")}
          <div>松开即可导入文稿</div>
          <span>支持 .md / .markdown / .txt（20,000 字符以内）</span>
        </div>
      </div>
      <div class="source-footer">
        <span class="source-metrics"><span id="char-count">0 字符</span></span>
        <span id="save-state">草稿仅保存在本机</span>
      </div>
      <div class="source-note">
        <div class="source-note-text">公式：$…$ 行内，$$…$$ 独立成行；图片以文字说明呈现。支持拖入文件导入。</div>
      </div>
      <input type="file" id="markdown-file" accept=".md,.markdown,.txt,text/markdown,text/plain" hidden />
      <div class="split-handle split-handle-left" id="split-left" title="拖拽调整编辑区宽度（双击还原）" aria-hidden="true"></div>
    </section>

    <section class="preview-panel" aria-label="手写预览">
      <div class="preview-toolbar">
        <div class="preview-title">
          <span>手写预览</span>
          <span class="paper-size">A4 · 210 × 297 mm</span>
        </div>
        <div class="preview-toolbar-actions">
          <button type="button" class="button copy-page-btn" id="copy-page" title="复制当前页 PNG 到剪贴板">${icon("copy")}<span>复制本页</span></button>
          <button type="button" class="button rewrite" id="rewrite" title="换一组新的笔迹种子重写">${icon("refresh")}重写一次</button>
        </div>
      </div>

      <div class="preview-scroll" id="preview-scroll">
        <div class="paper-mount" id="paper-mount" aria-label="手写页面"></div>
        <div class="page-strip" id="page-strip" aria-label="快速跳页" hidden></div>
        <div class="empty-state" id="empty-state" hidden>
          <div class="empty-state-card">
            ${icon("note")}
            <h2>从一句话开始</h2>
            <p>在左侧写下文字或拖入文稿，手写页面就会铺展在这张书桌上。</p>
            <button type="button" class="button primary" id="empty-sample">试试示例文稿</button>
          </div>
        </div>
        <div class="loading-message" id="loading-message">正在准备手写字体…</div>
      </div>

      <div class="preview-footer">
        <div class="pagination">
          <button type="button" class="icon-button" id="prev-page" aria-label="上一页" title="上一页 (Alt+←)">${icon("left")}</button>
          <span id="page-indicator">第 1 / 1 页</span>
          <button type="button" class="icon-button" id="next-page" aria-label="下一页" title="下一页 (Alt+→)">${icon("right")}</button>
        </div>
        <span class="preview-status" id="preview-status" role="status" data-status="working">准备中</span>
        <div class="zoom-controls">
          <button type="button" class="icon-button" id="zoom-out" aria-label="缩小预览" title="缩小">−</button>
          <button type="button" class="zoom-reset" id="zoom-reset" title="点击重置为 100%"><output id="zoom-value">100%</output></button>
          <button type="button" class="icon-button" id="zoom-in" aria-label="放大预览" title="放大">＋</button>
        </div>
      </div>
      <p class="warning-message" id="warnings" role="status" hidden></p>
    </section>

    <aside class="settings-panel" aria-labelledby="settings-title">
      <div class="split-handle split-handle-right" id="split-right" title="拖拽调整设置区宽度（双击还原）" aria-hidden="true"></div>
      <div class="panel-heading">
        <h2 id="settings-title">书写设置</h2>
        <button type="button" class="text-button" id="reset-settings">重置</button>
      </div>

      <div class="settings-scroll">
        <fieldset class="settings-section">
          <legend>纸张与墨色</legend>
          <div class="paper-options" id="paper-options">
            <button data-paper="ruled" type="button" class="paper-option active" aria-pressed="true"><span class="paper-swatch ruled"></span>横线纸</button>
            <button data-paper="grid" type="button" class="paper-option" aria-pressed="false"><span class="paper-swatch grid"></span>方格纸</button>
            <button data-paper="blank" type="button" class="paper-option" aria-pressed="false"><span class="paper-swatch blank"></span>空白纸</button>
          </div>
          <div class="ink-row">
            <span>墨水颜色</span>
            <div class="ink-options" id="ink-options">
              ${SIGNATURE_INKS.map(
                (ink, idx) =>
                  `<button type="button" style="--ink:${ink.color}" data-ink="${ink.color}" class="ink-swatch${idx === 0 ? " active" : ""}" aria-label="${ink.label}" title="${ink.label}" aria-pressed="${idx === 0}">${icon("check")}</button>`,
              ).join("")}
              <label class="ink-custom-wrap" id="custom-ink-wrap" title="自定义墨水颜色">
                <span class="ink-custom-dot" aria-hidden="true"></span>
                <input type="color" id="custom-ink" value="#29456b" aria-label="自定义墨水颜色" />
              </label>
            </div>
          </div>
        </fieldset>

        <fieldset class="settings-section">
          <legend>笔迹风格</legend>
          <div class="segmented" id="presets">
            <button data-preset="neat" type="button">工整</button>
            <button data-preset="natural" type="button" class="active">自然</button>
            <button data-preset="casual" type="button">随手</button>
          </div>
          <p class="field-hint" id="preset-hint">轻微的起伏与笔触变化，让每一个字各有不同。</p>

          <label class="field-label" for="font-family">手写字体</label>
          <select id="font-family" aria-describedby="font-description">
            ${BUNDLED_FONTS.map(
              (font) => `<option value="${font.family}">${font.label}</option>`,
            ).join("")}
          </select>
          <div class="font-specimen" id="font-specimen" aria-hidden="true">纸间留笔，慢写日常 0123</div>
          <p class="field-hint font-description" id="font-description" role="status"></p>
          <button type="button" class="font-upload text-button" id="import-font">${icon("import")}使用自己的字体 (.ttf / .otf / .woff2)</button>
          <input type="file" id="font-file" accept=".ttf,.otf,.woff,.woff2" hidden />

          <label class="range-label" for="variation"><span>自然扰动</span><output id="variation-value">55%</output></label>
          <input id="variation" type="range" min="0" max="100" step="1" value="55" />
          <div class="range-caption"><span>整齐</span><span>松弛</span></div>
          <p class="field-hint compact">同时变化字距、基线、倾角、大小、墨色和线条弯曲。</p>

          <label class="range-label" for="baseline-wave"><span>文字上下起伏</span><output id="baseline-wave-value">65%</output></label>
          <input id="baseline-wave" type="range" min="0" max="100" step="1" value="65" />
          <div class="range-caption"><span>平直基线</span><span>明显起伏</span></div>
          <p class="field-hint compact">整行缓慢起伏，邻字连贯波动；自然扰动为 0% 时关闭。</p>
          <div class="section-action-row">
            <button type="button" class="text-button" id="open-text-wave">${icon("wave")}看看文字起伏</button>
          </div>
        </fieldset>

        <fieldset class="settings-section stroke-settings">
          <legend>线条起伏</legend>
          <label class="range-label" for="stroke-amplitude"><span>曲线幅度</span><output id="stroke-amplitude-value">${STROKE_DEFAULTS.strokeAmplitude.toFixed(1)}×</output></label>
          <input id="stroke-amplitude" type="range" min="0" max="8" step="0.1" value="${STROKE_DEFAULTS.strokeAmplitude}" />
          <div class="range-caption"><span>不弯曲</span><span>更有手感 · 8×</span></div>

          <div class="stroke-angle-heading">
            <span>随机倾角范围</span>
            <output id="stroke-range-value">−2° ～ +2°</output>
          </div>
          <div class="angle-bound-controls">
            <label for="stroke-angle-min">下界
              <div class="angle-input">
                <input id="stroke-angle-min" type="number" min="-15" max="15" step="0.1" value="${STROKE_DEFAULTS.strokeAngleMin}" aria-describedby="stroke-angle-help" />
                <span>°</span>
              </div>
            </label>
            <span class="angle-separator">至</span>
            <label for="stroke-angle-max">上界
              <div class="angle-input">
                <input id="stroke-angle-max" type="number" min="-15" max="15" step="0.1" value="${STROKE_DEFAULTS.strokeAngleMax}" aria-describedby="stroke-angle-help" />
                <span>°</span>
              </div>
            </label>
          </div>
          <p class="field-hint compact" id="stroke-angle-help">正角右端上扬，负角右端下倾；上下界相同即固定倾角。</p>
          <p class="stroke-setting-state" id="stroke-setting-state" role="status"></p>
          <button class="button stroke-demo-launch" id="open-stroke-demo" type="button">${icon("pen")}打开线条演示</button>
        </fieldset>

        <fieldset class="settings-section layout-settings">
          <legend>页面排版</legend>
          <label class="range-label" for="font-size"><span>字号</span><output id="font-size-value">${DEFAULT_OPTIONS.fontSize} px</output></label>
          <input type="range" id="font-size" min="16" max="32" step="1" value="${DEFAULT_OPTIONS.fontSize}" />
          <label class="range-label" for="line-height"><span>行距</span><output id="line-height-value">1.8 倍</output></label>
          <input type="range" id="line-height" min="1.4" max="2.6" step="0.1" value="1.8" />
          <label class="range-label" for="margin"><span>页边距</span><output id="margin-value">64 px</output></label>
          <input type="range" id="margin" min="40" max="96" step="2" value="64" />
        </fieldset>

        <details class="advanced">
          <summary>复现与导出</summary>
          <label class="field-label" for="seed">笔迹种子</label>
          <div class="seed-row">
            <input type="number" id="seed" min="0" max="4294967295" step="1" value="42" />
            <button type="button" class="icon-button" id="new-seed" aria-label="更换笔迹种子" title="随机新种子">${icon("refresh")}</button>
          </div>
          <p class="field-hint">相同原文、设置与种子，可得到完全一致的手写页面。</p>
          <label class="field-label" for="quality">导出清晰度</label>
          <select id="quality">
            <option value="2">高清 · 1588 × 2246 px</option>
            <option value="3" selected>打印 · 2382 × 3369 px</option>
          </select>
          <p class="field-hint">自定义字体刷新后需要重新导入。</p>
        </details>
      </div>
    </aside>
  </main>

  <div class="toast" id="toast" role="alert" hidden></div>
`;
}
