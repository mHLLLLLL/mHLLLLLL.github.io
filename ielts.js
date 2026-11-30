"use strict";

function ieltsGroups() {
  return state.catalog.ielts?.groups || [];
}

function getIeltsPageKey(documentId, filter) {
  return `${documentId}:${filter}`;
}

function setIeltsPage(documentId, filter, page) {
  state.ieltsProgress.pages[getIeltsPageKey(documentId, filter)] = page;
  saveIeltsProgress();
}

function ieltsGroupStats(group) {
  const ids = [...new Set(group.occurrenceIds || [])];
  const attempted = ids.filter((id) => state.ieltsProgress.attempts[id]).length;
  return { total: ids.length, attempted, percent: ids.length ? Math.round(attempted / ids.length * 100) : 0 };
}

function renderIeltsPage() {
  setActiveNav("ielts");
  const groups = ieltsGroups();
  const catalog = state.catalog.ielts;
  const attempted = Object.keys(state.ieltsProgress.attempts).length;
  app.innerHTML = `
    <header class="page-heading similar-heading">
      <div><span class="eyebrow">IELTS VOCABULARY · 80 WORDS PER ARTICLE</span><h1>雅思词汇分组记忆</h1><p>按 PDF 顺序每 80 词一组，在混合英文语境中点击虚线单词，选择对应中文词义。与考研词汇完全隔离。</p></div>
      <div class="heading-stat"><strong>${groups.length}</strong><span>组雅思记忆文章</span></div>
    </header>
    <section class="similar-overview" aria-label="雅思模块统计">
      <div class="summary-card"><span>源表词条</span><strong>${formatNumber(catalog.sourceWordCount)}</strong></div>
      <div class="summary-card"><span>PDF 已收录词义</span><strong>${formatNumber(catalog.senseCount)}</strong></div>
      <div class="summary-card"><span>已作答词义</span><strong>${formatNumber(attempted)}</strong></div>
    </section>
    <div class="similar-source-note"><strong>独立词库与独立进度</strong><p>词义来自《雅思8000必备词汇》PDF，不混入考研词库；作答、筛选、分页和错词均单独保存在当前浏览器。${catalog.missingSenseWordCount} 个词在原 PDF 中没有可读释义，仅保留词条，不参与测验；${catalog.truncatedWordCount} 个词的 PDF 释义按原文保留截断状态。</p></div>
    <section class="similar-group-grid" aria-label="全部雅思分组">
      ${groups.map((group) => {
        const stats = ieltsGroupStats(group);
        const missing = group.missingSenseWords.length ? `<p class="similar-missing">无 PDF 释义：${group.missingSenseWords.map((item) => escapeHtml(typeof item === "string" ? item : item.sourceWord || item.word)).join("、")}</p>` : "";
        return `<a class="similar-group-card" href="#/ielts/${group.id}">
          <div class="similar-group-top"><span>SET ${String(group.index + 1).padStart(2, "0")}</span><span class="frequency-pill">IELTS · 80 WORDS</span></div>
          <h2>${escapeHtml(group.title)}</h2>
          <p class="similar-group-subtitle">${escapeHtml(group.subtitle)}</p>
          <p class="similar-word-preview">第 ${group.sourceStart}–${group.sourceEnd} 条 · ${group.wordCount} 词 · ${group.senseCount} 个 PDF 词义</p>
          <div class="similar-group-meta"><span>全文 ${formatNumber(group.textWordCount)} 词 · ${formatNumber(group.characterCount)} 字符</span><span>${stats.attempted} / ${stats.total} 已作答</span></div>
          <div class="mini-progress" title="已完成 ${stats.percent}%"><span style="width:${stats.percent}%"></span></div>
          ${missing}
        </a>`;
      }).join("")}
    </section>
    <div class="similar-bottom-actions"><a class="secondary-button" href="#/ielts/mistakes">${icon("book")} 查看雅思错词本</a><a class="text-button" href="#/">返回考研词汇 ${icon("arrow")}</a></div>`;
}

function ieltsVisibleParagraphs(document, filter) {
  const result = [];
  for (const paragraph of documentParagraphs(document)) {
    const sentences = paragraph.sentences.filter((occurrence) => {
      if (filter === "unanswered") return !state.ieltsProgress.attempts[occurrence.id];
      if (filter === "wrong") {
        const mistake = state.ieltsProgress.mistakes.ielts[occurrence.id];
        return mistake && !mistake.latestCorrect;
      }
      return true;
    });
    if (sentences.length) result.push({ ...paragraph, sentences });
  }
  return result;
}

function renderIeltsReadingPage(document) {
  setActiveNav("ielts");
  const group = ieltsGroups().find((item) => item.id === document.id);
  state.ieltsProgress.currentGroup = document.id;
  saveIeltsProgress();
  const filter = state.ieltsProgress.filters[document.id] || "all";
  const paragraphs = ieltsVisibleParagraphs(document, filter);
  const pageKey = getIeltsPageKey(document.id, filter);
  const totalPages = Math.max(1, Math.ceil(paragraphs.length / PAGE_SIZE));
  const page = Math.min(Math.max(1, state.ieltsProgress.pages[pageKey] || 1), totalPages);
  setIeltsPage(document.id, filter, page);
  const pageParagraphs = paragraphs.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const stats = ieltsGroupStats(group);
  const wrongCount = Object.values(state.ieltsProgress.mistakes.ielts).filter((item) => item.articleId === document.id && !item.latestCorrect).length;
  const previous = ieltsGroups()[group.index - 1];
  const next = ieltsGroups()[group.index + 1];
  const missing = document.missingSenseWords.map((item) => typeof item === "string" ? item : item.sourceWord || item.word).filter(Boolean);
  let passageHtml;
  if (!pageParagraphs.length) {
    passageHtml = `<div class="empty-state"><div class="empty-symbol">${filter === "wrong" ? "✓" : "页"}</div><h2>${filter === "wrong" ? "这组没有待巩固的错词" : filter === "unanswered" ? "这组已经全部作答" : "暂时没有内容"}</h2><p>可以切换筛选条件，或继续学习下一组。</p><button class="primary-button" data-action="filter" data-filter="all" data-document="${document.id}">查看全部词义</button></div>`;
  } else {
    passageHtml = `<div class="passage">${pageParagraphs.map((paragraph, index) => {
      const visibleIds = new Set(paragraph.sentences.map((occurrence) => occurrence.id));
      return `<div class="passage-paragraph"><span class="paragraph-number" aria-hidden="true">${String((page - 1) * PAGE_SIZE + index + 1).padStart(4, "0")}</span><div class="paragraph-text">${paragraph.mixedSentences.map((mixed) => renderMixedSentence(mixed, "ielts", document.id, visibleIds)).filter(Boolean).join(" ")}</div></div>`;
    }).join("")}</div>`;
  }
  app.innerHTML = `
    <div class="breadcrumb"><a href="#/ielts">雅思词汇分组</a> / ${escapeHtml(group.title)}</div>
    <header class="page-heading">
      <div><span class="eyebrow">IELTS VOCABULARY · PDF MEANINGS</span><h1>${escapeHtml(group.title)}</h1><p>${escapeHtml(document.subtitle)}</p><p class="article-length">全文 ${formatNumber(document.textWordCount)} 词 · ${formatNumber(document.characterCount)} 字符 · ${document.senseCount} 个 PDF 词义</p></div>
      <div class="heading-stat"><strong>${stats.percent}<small style="font-size:15px">%</small></strong><span>已作答 ${stats.attempted} / ${stats.total}</span></div>
    </header>
    <section class="memory-tips" aria-labelledby="ielts-tips-title"><h2 id="ielts-tips-title">分组学习提示</h2><ul>${document.memoryTips.map((tip) => `<li>${escapeHtml(tip)}</li>`).join("")}</ul></section>
    ${missing.length ? `<div class="similar-source-note compact"><strong>无 PDF 释义</strong><p>${missing.map((word) => escapeHtml(word)).join("、")}：原 PDF 没有可读词义，保留在本组词条中，不参与测验。</p></div>` : ""}
    <div class="reading-toolbar">
      ${recitationButton()}
      <div class="segmented" aria-label="筛选词义">${[["all", "全部"], ["unanswered", "未作答"], ["wrong", "错题"]].map(([value, label]) => `<button class="${filter === value ? "active" : ""}" aria-pressed="${filter === value}" data-action="filter" data-filter="${value}" data-document="${document.id}">${label}</button>`).join("")}</div>
      <div class="reading-progress"><span>${stats.attempted} / ${stats.total} 词义</span><div class="progress-track"><span style="width:${stats.percent}%"></span></div><span>${stats.percent}%</span></div>
    </div>
    <article class="article-body">
      <div class="article-intro"><span class="article-number">READ · CHOOSE · REMEMBER</span><h2>${escapeHtml(document.titleEn)}</h2><p class="intro-en">${escapeHtml(document.subtitle)}</p><p class="intro-note">点击虚线单词选择 PDF 词义；开启背诵模式可查看紧贴英文下方的中文译文。</p></div>
      ${passageHtml}
      ${paragraphs.length > PAGE_SIZE ? `<nav class="pagination" aria-label="文章分页"><button data-action="page" data-direction="-1" data-document="${document.id}" data-filter="${filter}" ${page === 1 ? "disabled" : ""} aria-label="上一页">${icon("left")}</button><span>第 ${page} / ${totalPages} 页</span><button data-action="page" data-direction="1" data-document="${document.id}" data-filter="${filter}" ${page === totalPages ? "disabled" : ""} aria-label="下一页">${icon("right")}</button></nav>` : ""}
    </article>
    <nav class="similar-group-nav" aria-label="相邻分组"><div>${previous ? `<a class="secondary-button" href="#/ielts/${previous.id}">${icon("left")} 上一组</a>` : ""}</div><a class="text-button" href="#/ielts/mistakes">雅思错词 ${wrongCount} 个待巩固</a><div>${next ? `<a class="secondary-button" href="#/ielts/${next.id}">下一组 ${icon("right")}</a>` : `<a class="secondary-button" href="#/ielts">返回分组列表 ${icon("arrow")}</a>`}</div></nav>`;
}

function ieltsMistakeGroups() {
  const groups = new Map();
  for (const [occurrenceId, mistake] of Object.entries(state.ieltsProgress.mistakes.ielts)) {
    const key = `${mistake.articleId}:${mistake.wordIndex}`;
    if (!groups.has(key)) groups.set(key, { wordIndex: mistake.wordIndex, articleId: mistake.articleId, senses: [], pending: 0, totalErrors: 0 });
    const group = groups.get(key);
    const word = state.ieltsLibrary.words[mistake.wordIndex];
    const sense = word?.senses[mistake.senseIndex];
    const occurrence = getOccurrence(occurrenceId);
    group.senses.push({ ...mistake, occurrenceId, pos: sense?.pos || "", gloss: sense?.gloss || "", sentence: occurrence?.contextSentence || mistake.sentence || occurrence?.sentence || "" });
    if (!mistake.latestCorrect) group.pending += 1;
    group.totalErrors += mistake.count;
  }
  return [...groups.values()];
}

function renderIeltsMistakesPage() {
  setActiveNav("ielts");
  const groups = ieltsMistakeGroups();
  const pending = groups.reduce((sum, group) => sum + group.pending, 0);
  const mastered = groups.reduce((sum, group) => sum + group.senses.length - group.pending, 0);
  const totalErrors = groups.reduce((sum, group) => sum + group.totalErrors, 0);
  app.innerHTML = `
    <div class="breadcrumb"><a href="#/ielts">雅思词汇分组</a> / 错词本</div>
    <header class="page-heading"><div><span class="eyebrow">IELTS REVIEW NOTEBOOK</span><h1>雅思错词本</h1><p>仅记录雅思模块中的错误，与文章背诵、全词测试和形近词完全独立。后来答对后仍保留历史记录。</p></div><div class="heading-stat"><strong>${groups.length}</strong><span>个词义组合曾出错</span></div></header>
    <div class="list-toolbar"><div class="toolbar-left"><a class="secondary-button" href="#/ielts">${icon("left")} 返回分组列表</a></div><div class="toolbar-right"><button class="secondary-button" data-action="export-ielts-mistakes">${icon("download")} 导出 TXT</button><button class="text-button" data-action="clear-ielts-mistakes">${icon("trash")} 清空记录</button></div></div>
    <section class="mistake-summary"><div class="summary-card"><span>错词记录</span><strong>${groups.length}</strong></div><div class="summary-card"><span>待巩固词义</span><strong>${pending}</strong></div><div class="summary-card"><span>累计错误 / 已纠正</span><strong>${totalErrors} <small style="font-size:14px;color:var(--muted)">/ ${mastered}</small></strong></div></section>
    ${groups.length ? `<div class="list-toolbar"><button class="secondary-button" data-action="review-ielts-mistakes">${icon("refresh")} 回到文章复习</button><span style="font-size:12px;color:var(--muted)">TXT 包含分组、PDF 词义与完整英文原句</span></div><section class="mistake-list">${groups.map((group) => {
      const entry = state.ieltsLibrary.words[group.wordIndex];
      const similarGroup = ieltsGroups().find((item) => item.id === group.articleId);
      return `<article class="mistake-row"><div><div class="mistake-word"><strong>${escapeHtml(entry.word)}</strong><span>${escapeHtml(similarGroup?.title || group.articleId)}</span></div><div class="mistake-meta">累计错误 ${group.totalErrors} 次 · ${group.senses.length} 个词义</div></div><div class="mistake-main"><div class="mistake-senses">${group.senses.map((sense) => `<div class="mistake-sense"><b>${escapeHtml(sense.pos)}</b>${escapeHtml(sense.gloss)}</div>`).join("")}</div><div class="mistake-context">${escapeHtml(group.senses[0].sentence)}</div></div><span class="mistake-badge ${group.pending ? "pending" : "mastered"}">${group.pending ? `${group.pending} 个待巩固` : "已纠正"}</span></article>`;
    }).join("")}</section>` : `<section class="empty-state"><div class="empty-symbol">✓</div><h2>雅思错词本还是空的</h2><p>在雅思文章中选错词义会自动记录在这里，不会影响其他模块。</p><a class="primary-button" href="#/ielts">开始雅思学习 ${icon("arrow")}</a></section>`}`;
}

function exportIeltsMistakes() {
  const groups = ieltsMistakeGroups();
  if (!groups.length) {
    showToast("雅思错词本没有可导出的内容");
    return;
  }
  const lines = ["词间 · 雅思词汇错词", "========================================", `导出时间：${new Date().toLocaleString("zh-CN")}`, `词库来源：${state.catalog.ielts.source}`, `错词记录数量：${groups.length}`, `错义词义数量：${groups.reduce((sum, group) => sum + group.senses.length, 0)}`, ""];
  groups.forEach((group, index) => {
    const entry = state.ieltsLibrary.words[group.wordIndex];
    const similarGroup = ieltsGroups().find((item) => item.id === group.articleId);
    lines.push(`${index + 1}. ${entry.word}  [${similarGroup?.title || group.articleId}]`);
    group.senses.forEach((sense) => {
      lines.push(`   ${sense.pos} ${sense.gloss}  [错误 ${sense.count} 次${sense.latestCorrect ? "，已纠正" : "，待巩固"}]`);
      if (sense.sentence) lines.push(`   语境：${sense.sentence}`);
    });
    lines.push("");
  });
  lines.push("提示：历史错题会保留；已纠正状态以最近一次作答为准。");
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `词间_雅思_错词_${new Date().toISOString().slice(0, 10)}.txt`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`已导出 ${groups.length} 个雅思错词记录`);
}

async function clearIeltsMistakes() {
  const count = ieltsMistakeGroups().length;
  if (!count) {
    showToast("雅思错词本已经是空的");
    return;
  }
  const confirmed = await askConfirm("清空雅思错词？", `将删除 ${count} 个雅思错词记录，作答进度不会受影响。`, "确认清空");
  if (!confirmed) return;
  state.ieltsProgress.mistakes.ielts = {};
  saveIeltsProgress();
  renderIeltsMistakesPage();
  showToast("雅思错词记录已清空");
}

function reviewIeltsMistakes() {
  const group = ieltsMistakeGroups().find((item) => item.pending) || ieltsMistakeGroups()[0];
  if (!group) return;
  state.ieltsProgress.filters[group.articleId] = "wrong";
  setIeltsPage(group.articleId, "wrong", 1);
  location.hash = `#/ielts/${group.articleId}`;
}
