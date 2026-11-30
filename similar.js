"use strict";

function similarGroups() {
  return state.catalog.confusables?.groups || [];
}

function getSimilarPageKey(documentId, filter) {
  return `${documentId}:${filter}`;
}

function setSimilarPage(documentId, filter, page) {
  state.similarProgress.pages[getSimilarPageKey(documentId, filter)] = page;
  saveSimilarProgress();
}

function similarGroupStats(group) {
  const ids = [...new Set(group.occurrenceIds || [])];
  const attempted = ids.filter((id) => state.similarProgress.attempts[id]).length;
  const correct = ids.filter((id) => state.similarProgress.attempts[id]?.correct).length;
  return { total: ids.length, attempted, correct, percent: ids.length ? Math.round(attempted / ids.length * 100) : 0 };
}

function similarGroupWords(group) {
  return [...new Set((group.occurrenceIds || []).map((id) => Number(id.split(":")[2])))];
}

function renderSimilarPage() {
  setActiveNav("similar");
  const groups = similarGroups();
  const catalog = state.catalog.confusables;
  const totalAttempted = Object.keys(state.similarProgress.attempts).length;
  app.innerHTML = `
    <header class="page-heading similar-heading">
      <div><span class="eyebrow">LOOK-ALIKE WORD FAMILIES</span><h1>形近词分组记忆</h1><p>按词根、前缀和拼写变体放在一起对比。1127 表保留原始空行分组，释义全部以项目 PDF 为准。</p></div>
      <div class="heading-stat"><strong>${groups.length}</strong><span>组对比记忆文章</span></div>
    </header>
    <section class="similar-overview" aria-label="形近词模块统计">
      <div class="summary-card"><span>源表词条</span><strong>${formatNumber(catalog.sourceWordCount)}</strong></div>
      <div class="summary-card"><span>PDF 已收录</span><strong>${formatNumber(catalog.matchedWordCount)}</strong></div>
      <div class="summary-card"><span>PDF 已考词义</span><strong>${formatNumber(catalog.senseCount)}</strong></div>
      <div class="summary-card"><span>已作答词义</span><strong>${formatNumber(totalAttempted)}</strong></div>
    </section>
    <div class="similar-source-note"><strong>释义来源说明</strong><p>仅收录 PDF 中存在的独立词条与已考词义；源表中未收录的 ${catalog.unmatchedWordCount} 个词会明确标注，不补造释义。形近词进度与错词独立保存，不影响文章背诵和全词测试。</p></div>
    <section class="similar-group-grid" aria-label="全部分组">
      ${groups.map((group) => {
        const stats = similarGroupStats(group);
        const words = similarGroupWords(group).map((index) => getWord(index)?.word).filter(Boolean);
        const preview = words.slice(0, 8).join(" · ");
        return `<a class="similar-group-card" href="#/similar/${group.id}">
          <div class="similar-group-top"><span>SET ${String(group.index).padStart(2, "0")}</span><span class="frequency-pill">${escapeHtml(group.sourceFile)}</span></div>
          <h2>${escapeHtml(group.title)}</h2>
          <p class="similar-group-subtitle">${escapeHtml(group.subtitle)}</p>
          <p class="similar-word-preview">${escapeHtml(preview)}${words.length > 8 ? ` … 共 ${words.length} 词` : ""}</p>
          <div class="similar-group-meta"><span>${group.wordCount} 词 · ${group.senseCount} 词义</span><span>${stats.attempted} / ${stats.total} 已作答</span></div>
          <div class="mini-progress" title="已完成 ${stats.percent}%"><span style="width:${stats.percent}%"></span></div>
          ${group.unmatchedWords.length ? `<p class="similar-missing">PDF 未收录：${group.unmatchedWords.map((item) => escapeHtml(item.sourceWord)).join("、")}</p>` : ""}
          ${group.corrections.length ? `<p class="similar-correction">已校正：${group.corrections.map((item) => `${escapeHtml(item.sourceWord)} → ${escapeHtml(item.pdfWord)}`).join("、")}</p>` : ""}
        </a>`;
      }).join("")}
    </section>
    <div class="similar-bottom-actions"><a class="secondary-button" href="#/similar/mistakes">${icon("book")} 查看形近词错词本</a><a class="text-button" href="#/library">浏览完整 PDF 词库 ${icon("arrow")}</a></div>`;
}

function similarVisibleParagraphs(document, filter) {
  const result = [];
  for (const paragraph of documentParagraphs(document)) {
    const sentences = paragraph.sentences.filter((occurrence) => {
      if (filter === "unanswered") return !state.similarProgress.attempts[occurrence.id];
      if (filter === "wrong") {
        const mistake = state.similarProgress.mistakes.similar[occurrence.id];
        return mistake && !mistake.latestCorrect;
      }
      return true;
    });
    if (sentences.length) result.push({ ...paragraph, sentences });
  }
  return result;
}

function renderSimilarReadingPage(document) {
  setActiveNav("similar");
  const group = similarGroups().find((item) => item.id === document.id);
  state.similarProgress.currentGroup = document.id;
  saveSimilarProgress();
  const filter = state.similarProgress.filters[document.id] || "all";
  const paragraphs = similarVisibleParagraphs(document, filter);
  const pageKey = getSimilarPageKey(document.id, filter);
  const totalPages = Math.max(1, Math.ceil(paragraphs.length / PAGE_SIZE));
  const page = Math.min(Math.max(1, state.similarProgress.pages[pageKey] || 1), totalPages);
  setSimilarPage(document.id, filter, page);
  const pageParagraphs = paragraphs.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const stats = similarGroupStats(group);
  const wrongCount = Object.values(state.similarProgress.mistakes.similar).filter((item) => item.articleId === document.id && !item.latestCorrect).length;
  const previous = similarGroups()[group.index - 2];
  const next = similarGroups()[group.index];
  let passageHtml;
  if (!pageParagraphs.length) {
    passageHtml = `<div class="empty-state"><div class="empty-symbol">${filter === "wrong" ? "✓" : "页"}</div><h2>${filter === "wrong" ? "这组没有待巩固的错词" : filter === "unanswered" ? "这组已经全部作答" : "暂时没有内容"}</h2><p>可以切换筛选条件，或继续学习下一组。</p><button class="primary-button" data-action="filter" data-filter="all" data-document="${document.id}">查看全部词义</button></div>`;
  } else {
    passageHtml = `<div class="passage">${pageParagraphs.map((paragraph, index) => {
      const visibleIds = new Set(paragraph.sentences.map((occurrence) => occurrence.id));
      return `<div class="passage-paragraph"><span class="paragraph-number" aria-hidden="true">${String((page - 1) * PAGE_SIZE + index + 1).padStart(4, "0")}</span><div class="paragraph-text">${paragraph.mixedSentences.map((mixed) => renderMixedSentence(mixed, "similar", document.id, visibleIds)).filter(Boolean).join(" ")}</div></div>`;
    }).join("")}</div>`;
  }
  app.innerHTML = `
    <div class="breadcrumb"><a href="#/similar">形近词分组</a> / ${escapeHtml(group.title)}</div>
    <header class="page-heading">
      <div><span class="eyebrow">CONFUSABLE SET ${String(group.index).padStart(2, "0")} · PDF MEANINGS</span><h1>${escapeHtml(group.title)}</h1><p>${escapeHtml(group.subtitle)} · ${escapeHtml(group.sourceNote)}</p><p class="article-length">全文 ${formatNumber(document.textWordCount)} 词 · ${formatNumber(document.characterCount)} 字符 · ${document.senseCount} 个 PDF 已考词义</p></div>
      <div class="heading-stat"><strong>${stats.percent}<small style="font-size:15px">%</small></strong><span>已作答 ${stats.attempted} / ${stats.total}</span></div>
    </header>
    <section class="memory-tips" aria-labelledby="memory-tips-title"><h2 id="memory-tips-title">对比记忆提示</h2><ul>${document.memoryTips.map((tip) => `<li>${escapeHtml(tip)}</li>`).join("")}</ul></section>
    ${document.unmatchedWords.length ? `<div class="similar-source-note compact"><strong>PDF 未收录</strong><p>${document.unmatchedWords.map((item) => `${escapeHtml(item.sourceWord)}：${escapeHtml(item.reason)}`).join("；")}。这些词不参与测验。</p></div>` : ""}
    ${document.corrections.length ? `<div class="similar-source-note compact"><strong>源表校正</strong><p>${document.corrections.map((item) => `${escapeHtml(item.sourceWord)} 按 PDF 校正为 ${escapeHtml(item.pdfWord)}`).join("；")}。</p></div>` : ""}
    <div class="reading-toolbar">
      ${recitationButton()}
      <div class="segmented" aria-label="筛选词义">${[["all", "全部"], ["unanswered", "未作答"], ["wrong", "错题"]].map(([value, label]) => `<button class="${filter === value ? "active" : ""}" aria-pressed="${filter === value}" data-action="filter" data-filter="${value}" data-document="${document.id}">${label}</button>`).join("")}</div>
      <div class="reading-progress"><span>${stats.attempted} / ${stats.total} 词义</span><div class="progress-track"><span style="width:${stats.percent}%"></span></div><span>${stats.percent}%</span></div>
    </div>
    <article class="article-body">
      <div class="article-intro"><span class="article-number">COMPARE · CONTRAST · REMEMBER</span><h2>${escapeHtml(document.titleEn)}</h2><p class="intro-en">${escapeHtml(document.subtitle)}</p><p class="intro-note">每组语境至少混合两个不同目标词。点击虚线单词选择 PDF 词义；背诵模式会在下方显示译文。</p></div>
      ${passageHtml}
      ${paragraphs.length > PAGE_SIZE ? `<nav class="pagination" aria-label="文章分页"><button data-action="page" data-direction="-1" data-document="${document.id}" data-filter="${filter}" ${page === 1 ? "disabled" : ""} aria-label="上一页">${icon("left")}</button><span>第 ${page} / ${totalPages} 页</span><button data-action="page" data-direction="1" data-document="${document.id}" data-filter="${filter}" ${page === totalPages ? "disabled" : ""} aria-label="下一页">${icon("right")}</button></nav>` : ""}
    </article>
    <nav class="similar-group-nav" aria-label="相邻分组"><div>${previous ? `<a class="secondary-button" href="#/similar/${previous.id}">${icon("left")} 上一组</a>` : ""}</div><a class="text-button" href="#/similar/mistakes">形近词错词 ${wrongCount} 个待巩固</a><div>${next ? `<a class="secondary-button" href="#/similar/${next.id}">下一组 ${icon("right")}</a>` : `<a class="secondary-button" href="#/similar">返回分组列表 ${icon("arrow")}</a>`}</div></nav>`;
}

function similarMistakeGroups() {
  const groups = new Map();
  for (const [occurrenceId, mistake] of Object.entries(state.similarProgress.mistakes.similar)) {
    const key = `${mistake.articleId}:${mistake.wordIndex}`;
    if (!groups.has(key)) groups.set(key, { wordIndex: mistake.wordIndex, articleId: mistake.articleId, senses: [], pending: 0, totalErrors: 0 });
    const group = groups.get(key);
    const word = getWord(mistake.wordIndex);
    const sense = word?.senses[mistake.senseIndex];
    const occurrence = getOccurrence(occurrenceId);
    group.senses.push({
      ...mistake,
      occurrenceId,
      pos: sense?.pos || "",
      gloss: sense?.gloss || "",
      sentence: occurrence?.contextSentence || mistake.sentence || occurrence?.sentence || "",
    });
    if (!mistake.latestCorrect) group.pending += 1;
    group.totalErrors += mistake.count;
  }
  return [...groups.values()];
}

function renderSimilarMistakesPage() {
  setActiveNav("similar");
  const groups = similarMistakeGroups();
  const pending = groups.reduce((sum, group) => sum + group.pending, 0);
  const mastered = groups.reduce((sum, group) => sum + group.senses.length - group.pending, 0);
  const totalErrors = groups.reduce((sum, group) => sum + group.totalErrors, 0);
  app.innerHTML = `
    <div class="breadcrumb"><a href="#/similar">形近词分组</a> / 错词本</div>
    <header class="page-heading"><div><span class="eyebrow">CONFUSABLE REVIEW NOTEBOOK</span><h1>形近词错词本</h1><p>独立记录形近词模块中的错误。即使后来答对，历史错题也会保留。</p></div><div class="heading-stat"><strong>${groups.length}</strong><span>个词义组合曾出错</span></div></header>
    <div class="list-toolbar"><div class="toolbar-left"><a class="secondary-button" href="#/similar">${icon("left")} 返回分组列表</a></div><div class="toolbar-right"><button class="secondary-button" data-action="export-similar-mistakes">${icon("download")} 导出 TXT</button><button class="text-button" data-action="clear-similar-mistakes">${icon("trash")} 清空记录</button></div></div>
    <section class="mistake-summary"><div class="summary-card"><span>错词记录</span><strong>${groups.length}</strong></div><div class="summary-card"><span>待巩固词义</span><strong>${pending}</strong></div><div class="summary-card"><span>累计错误 / 已纠正</span><strong>${totalErrors} <small style="font-size:14px;color:var(--muted)">/ ${mastered}</small></strong></div></section>
    ${groups.length ? `<div class="list-toolbar"><button class="secondary-button" data-action="review-similar-mistakes">${icon("refresh")} 回到文章复习</button><span style="font-size:12px;color:var(--muted)">TXT 包含分组、PDF 词义与原句</span></div><section class="mistake-list">${groups.map((group) => {
      const entry = getWord(group.wordIndex);
      const similarGroup = similarGroups().find((item) => item.id === group.articleId);
      return `<article class="mistake-row"><div><div class="mistake-word"><strong>${escapeHtml(entry.word)}</strong><span>${escapeHtml(similarGroup?.title || group.articleId)}</span></div><div class="mistake-meta">累计错误 ${group.totalErrors} 次 · ${group.senses.length} 个词义</div></div><div class="mistake-main"><div class="mistake-senses">${group.senses.map((sense) => `<div class="mistake-sense"><b>${escapeHtml(sense.pos)}</b>${escapeHtml(sense.gloss)}</div>`).join("")}</div><div class="mistake-context">${escapeHtml(group.senses[0].sentence)}</div></div><span class="mistake-badge ${group.pending ? "pending" : "mastered"}">${group.pending ? `${group.pending} 个待巩固` : "已纠正"}</span></article>`;
    }).join("")}</section>` : `<section class="empty-state"><div class="empty-symbol">✓</div><h2>形近词错词本还是空的</h2><p>选择错误的词义会自动记录在这里，不会和文章背诵或全词测试混在一起。</p><a class="primary-button" href="#/similar">开始分组学习 ${icon("arrow")}</a></section>`}`;
}

function exportSimilarMistakes() {
  const groups = similarMistakeGroups();
  if (!groups.length) {
    showToast("形近词错词本没有可导出的内容");
    return;
  }
  const lines = ["词间 · 形近词分组错词", "========================================", `导出时间：${new Date().toLocaleString("zh-CN")}`, `词库来源：${state.library.source}`, `错词记录数量：${groups.length}`, `错义词义数量：${groups.reduce((sum, group) => sum + group.senses.length, 0)}`, ""];
  groups.forEach((group, index) => {
    const entry = getWord(group.wordIndex);
    const similarGroup = similarGroups().find((item) => item.id === group.articleId);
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
  link.download = `词间_形近词_错词_${new Date().toISOString().slice(0, 10)}.txt`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`已导出 ${groups.length} 个形近词错词记录`);
}

async function clearSimilarMistakes() {
  const count = similarMistakeGroups().length;
  if (!count) {
    showToast("形近词错词本已经是空的");
    return;
  }
  const confirmed = await askConfirm("清空形近词错词？", `将删除 ${count} 个错词记录，作答进度不会受影响。`, "确认清空");
  if (!confirmed) return;
  state.similarProgress.mistakes.similar = {};
  saveSimilarProgress();
  renderSimilarMistakesPage();
  showToast("形近词错词记录已清空");
}

function reviewSimilarMistakes() {
  const groups = similarMistakeGroups();
  const group = groups.find((item) => item.pending) || groups[0];
  if (!group) return;
  state.similarProgress.filters[group.articleId] = "wrong";
  setSimilarPage(group.articleId, "wrong", 1);
  location.hash = `#/similar/${group.articleId}`;
}

loadData();
