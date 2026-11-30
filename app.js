"use strict";

const STORAGE_KEY = "wordscape.progress.v1";
const SIMILAR_STORAGE_KEY = "wordscape.similar.v1";
const IELTS_STORAGE_KEY = "wordscape.ielts.v1";
const RECITATION_STORAGE_KEY = "wordscape.recitation.v1";
const PAGE_SIZE = 16;
const LIBRARY_PAGE_SIZE = 50;

const icons = {
  arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-5-5 5 5-5 5"/></svg>',
  left: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6"/></svg>',
  right: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m10 6 6 6-6 6"/></svg>',
  download: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4M5 17v3h14v-3"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m16 16 4 4"/></svg>',
  book: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M4 18.5A2.5 2.5 0 0 1 6.5 16H20"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M6.1 7a7 7 0 0 1 11.5-1L20 9M4 15l2.4 3A7 7 0 0 0 18 17"/></svg>',
  trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5"/></svg>',
};

const state = {
  library: null,
  catalog: null,
  articles: [],
  testArticle: null,
  ieltsLibrary: null,
  ieltsDocuments: new Map(),
  ieltsPromises: new Map(),
  similarDocuments: new Map(),
  similarPromises: new Map(),
  loadedDocuments: new Set(),
  documentPromises: new Map(),
  routeToken: 0,
  progress: loadProgress(),
  similarProgress: loadSimilarProgress(),
  ieltsProgress: loadIeltsProgress(),
  recitationEnabled: loadRecitationPreference(),
  occurrenceMap: new Map(),
  activeQuiz: null,
  refreshAfterQuiz: false,
};

const app = document.querySelector("#app");
const quizDialog = document.querySelector("#quiz-dialog");
const helpDialog = document.querySelector("#help-dialog");
const confirmDialog = document.querySelector("#confirm-dialog");
let toastTimer;
let confirmResolver;

function defaultProgress() {
  return {
    version: 1,
    study: {},
    test: {},
    mistakes: { study: {}, test: {} },
    currentArticle: "article-1",
    pages: {},
    filters: {},
    mistakeTab: "study",
    libraryPage: 1,
    libraryQuery: "",
    librarySort: "frequency",
  };
}

function asRecord(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function asInteger(value, fallback, minimum = 0) {
  return Number.isInteger(value) && value >= minimum ? value : fallback;
}

function normalizeAttempts(value) {
  const result = {};
  for (const [id, attempt] of Object.entries(asRecord(value))) {
    if (!attempt || typeof attempt !== "object" || typeof attempt.correct !== "boolean") continue;
    result[id] = {
      correct: attempt.correct,
      wordIndex: asInteger(attempt.wordIndex, 0),
      senseIndex: asInteger(attempt.senseIndex, 0),
      answeredAt: typeof attempt.answeredAt === "string" ? attempt.answeredAt : "",
    };
  }
  return result;
}

function normalizeMistakes(value) {
  const result = {};
  for (const [id, mistake] of Object.entries(asRecord(value))) {
    if (!mistake || typeof mistake !== "object") continue;
    const wordIndex = asInteger(mistake.wordIndex, -1);
    const senseIndex = asInteger(mistake.senseIndex, -1);
    if (wordIndex < 0 || senseIndex < 0 || typeof mistake.articleId !== "string") continue;
    result[id] = {
      count: asInteger(mistake.count, 1, 1),
      firstAt: typeof mistake.firstAt === "string" ? mistake.firstAt : "",
      lastAt: typeof mistake.lastAt === "string" ? mistake.lastAt : "",
      latestCorrect: mistake.latestCorrect === true,
      wordIndex,
      senseIndex,
      articleId: mistake.articleId,
      sentence: typeof mistake.sentence === "string" ? mistake.sentence : "",
    };
  }
  return result;
}

function loadProgress() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (!saved || saved.version !== 1) return defaultProgress();
    const base = defaultProgress();
    const pages = {};
    for (const [key, value] of Object.entries(asRecord(saved.pages))) {
      pages[key] = asInteger(value, 1, 1);
    }
    const filters = {};
    for (const [key, value] of Object.entries(asRecord(saved.filters))) {
      if (["all", "unanswered", "wrong"].includes(value)) filters[key] = value;
    }
    return {
      version: 1,
      study: normalizeAttempts(saved.study),
      test: normalizeAttempts(saved.test),
      mistakes: {
        study: normalizeMistakes(saved.mistakes?.study),
        test: normalizeMistakes(saved.mistakes?.test),
      },
      currentArticle: typeof saved.currentArticle === "string" && saved.currentArticle ? saved.currentArticle : base.currentArticle,
      pages,
      filters,
      mistakeTab: saved.mistakeTab === "test" ? "test" : "study",
      libraryPage: asInteger(saved.libraryPage, 1, 1),
      libraryQuery: typeof saved.libraryQuery === "string" ? saved.libraryQuery : "",
      librarySort: saved.librarySort === "alphabetical" ? "alphabetical" : "frequency",
    };
  } catch {
    return defaultProgress();
  }
}

function defaultSimilarProgress() {
  return { version: 1, attempts: {}, mistakes: { similar: {} }, pages: {}, filters: {}, currentGroup: "conf-con-family" };
}

function normalizeSimilarAttempts(value) {
  const normalized = normalizeAttempts(value);
  return Object.fromEntries(Object.entries(normalized).filter(([id]) => id.startsWith("cf:conf-")));
}

function normalizeSimilarMistakes(value) {
  const normalized = normalizeMistakes(value);
  return Object.fromEntries(Object.entries(normalized).filter(([id, mistake]) => id.startsWith("cf:conf-") && mistake.articleId.startsWith("conf-")));
}

function loadSimilarProgress() {
  try {
    const saved = JSON.parse(localStorage.getItem(SIMILAR_STORAGE_KEY) || "null");
    if (!saved || saved.version !== 1) return defaultSimilarProgress();
    const pages = {};
    for (const [key, value] of Object.entries(asRecord(saved.pages))) {
      if (key.startsWith("conf-")) pages[key] = asInteger(value, 1, 1);
    }
    const filters = {};
    for (const [key, value] of Object.entries(asRecord(saved.filters))) {
      if (key.startsWith("conf-") && ["all", "unanswered", "wrong"].includes(value)) filters[key] = value;
    }
    return {
      version: 1,
      attempts: normalizeSimilarAttempts(saved.attempts),
      mistakes: { similar: normalizeSimilarMistakes(saved.mistakes?.similar) },
      pages,
      filters,
      currentGroup: typeof saved.currentGroup === "string" && saved.currentGroup.startsWith("conf-") ? saved.currentGroup : "conf-con-family",
    };
  } catch {
    return defaultSimilarProgress();
  }
}

function defaultIeltsProgress() {
  return { version: 1, attempts: {}, mistakes: { ielts: {} }, pages: {}, filters: {}, currentGroup: "ielts-001" };
}

function normalizeIeltsAttempts(value) {
  const normalized = normalizeAttempts(value);
  return Object.fromEntries(Object.entries(normalized).filter(([id]) => id.startsWith("ie:ielts-")));
}

function normalizeIeltsMistakes(value) {
  const normalized = normalizeMistakes(value);
  return Object.fromEntries(Object.entries(normalized).filter(([id, mistake]) => id.startsWith("ie:ielts-") && mistake.articleId.startsWith("ielts-")));
}

function loadIeltsProgress() {
  try {
    const saved = JSON.parse(localStorage.getItem(IELTS_STORAGE_KEY) || "null");
    if (!saved || saved.version !== 1) return defaultIeltsProgress();
    const pages = {};
    for (const [key, value] of Object.entries(asRecord(saved.pages))) {
      if (key.startsWith("ielts-")) pages[key] = asInteger(value, 1, 1);
    }
    const filters = {};
    for (const [key, value] of Object.entries(asRecord(saved.filters))) {
      if (key.startsWith("ielts-") && ["all", "unanswered", "wrong"].includes(value)) filters[key] = value;
    }
    return {
      version: 1,
      attempts: normalizeIeltsAttempts(saved.attempts),
      mistakes: { ielts: normalizeIeltsMistakes(saved.mistakes?.ielts) },
      pages,
      filters,
      currentGroup: typeof saved.currentGroup === "string" && saved.currentGroup.startsWith("ielts-") ? saved.currentGroup : "ielts-001",
    };
  } catch {
    return defaultIeltsProgress();
  }
}

function loadRecitationPreference() {
  try {
    return localStorage.getItem(RECITATION_STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

function saveRecitationPreference() {
  try {
    localStorage.setItem(RECITATION_STORAGE_KEY, state.recitationEnabled ? "on" : "off");
  } catch {
    showToast("浏览器存储空间不足，背诵模式设置未能保存");
  }
}

function syncRecitationState() {
  app.classList.toggle("recitation-off", !state.recitationEnabled);
  document.querySelectorAll('[data-action="recitation"]').forEach((button) => {
    button.setAttribute("aria-pressed", String(state.recitationEnabled));
    button.classList.toggle("active", state.recitationEnabled);
    const status = button.querySelector(".recitation-status");
    if (status) status.textContent = state.recitationEnabled ? "开" : "关";
  });
}

function recitationButton() {
  return `<button class="recitation-toggle ${state.recitationEnabled ? "active" : ""}" data-action="recitation" aria-pressed="${state.recitationEnabled}" title="在英文句子下方显示中文翻译，并标记目标词义">
    ${icon("book")}<span>背诵模式</span><span class="recitation-status">${state.recitationEnabled ? "开" : "关"}</span>
  </button>`;
}

function saveProgress() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.progress));
  } catch {
    showToast("浏览器存储空间不足，进度未能保存");
  }
}

function saveSimilarProgress() {
  try {
    localStorage.setItem(SIMILAR_STORAGE_KEY, JSON.stringify(state.similarProgress));
  } catch {
    showToast("浏览器存储空间不足，形近词进度未能保存");
  }
}

function saveIeltsProgress() {
  try {
    localStorage.setItem(IELTS_STORAGE_KEY, JSON.stringify(state.ieltsProgress));
  } catch {
    showToast("浏览器存储空间不足，雅思进度未能保存");
  }
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatNumber(value) {
  return Number(value).toLocaleString("zh-CN");
}

function getAttempts(mode) {
  if (mode === "similar") return state.similarProgress.attempts;
  if (mode === "ielts") return state.ieltsProgress.attempts;
  return mode === "test" ? state.progress.test : state.progress.study;
}

function getMistakes(mode) {
  if (mode === "similar") return state.similarProgress.mistakes.similar;
  if (mode === "ielts") return state.ieltsProgress.mistakes.ielts;
  return state.progress.mistakes[mode];
}

function saveModeProgress(mode) {
  if (mode === "similar") saveSimilarProgress();
  else if (mode === "ielts") saveIeltsProgress();
  else saveProgress();
}

function getWord(index, documentId = "") {
  return documentId.startsWith("ielts-") ? state.ieltsLibrary.words[index] : state.library.words[index];
}

function getOccurrence(id) {
  return state.occurrenceMap.get(id);
}

function getDocument(id) {
  return id === "all-words" ? state.testArticle : state.articles.find((article) => article.id === id);
}

function documentParagraphs(document) {
  return Array.isArray(document.paragraphs) ? document.paragraphs : [];
}

function documentOccurrences(document) {
  const unique = new Map();
  for (const occurrence of documentParagraphs(document).flatMap((paragraph) => paragraph.sentences)) {
    if (!unique.has(occurrence.id)) unique.set(occurrence.id, occurrence);
  }
  return [...unique.values()];
}

function articleOccurrenceIds(article) {
  return Array.isArray(article.occurrenceIds)
    ? article.occurrenceIds
    : documentOccurrences(article).map((item) => item.id);
}

function getPageKey(documentId, filter) {
  return `${documentId}:${filter}`;
}

function setPage(documentId, filter, page) {
  state.progress.pages[getPageKey(documentId, filter)] = page;
  saveProgress();
}

function showToast(message) {
  const toast = document.querySelector("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
}

function setActiveNav(name) {
  document.querySelectorAll("[data-nav]").forEach((link) => {
    const active = link.dataset.nav === name;
    link.classList.toggle("active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
}

function icon(name) {
  return icons[name] || "";
}

function renderLoadingError(error) {
  console.error(error);
  app.innerHTML = `
    <section class="empty-state">
      <div class="empty-symbol">词</div>
      <h2>数据暂时没有加载成功</h2>
      <p>请通过本地服务器打开网站，而不是直接双击 HTML 文件。<br>可在项目目录运行 <code>python -m http.server 8000</code>。</p>
      <button class="primary-button" data-action="reload">重新加载</button>
    </section>`;
}

async function fetchJson(path) {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) throw new Error(path);
  return response.json();
}

function registerDocument(document) {
  for (const paragraph of document.paragraphs) {
    for (const mixed of paragraph.mixedSentences || []) {
      for (const occurrence of mixed.occurrences) {
        state.occurrenceMap.set(occurrence.id, {
          ...occurrence,
          documentId: document.id,
          articleId: paragraph.articleId || document.id,
          contextSentence: mixed.sentence,
        });
      }
    }
    for (const occurrence of paragraph.sentences) {
      if (!state.occurrenceMap.has(occurrence.id)) {
        state.occurrenceMap.set(occurrence.id, {
          ...occurrence,
          documentId: document.id,
          articleId: paragraph.articleId || document.id,
        });
      }
    }
  }
}

async function ensureDocument(id) {
  if (state.loadedDocuments.has(id)) return getDocument(id);
  if (state.documentPromises.has(id)) return state.documentPromises.get(id);
  const request = fetchJson(`./data/documents/${encodeURIComponent(id)}.json`).then((document) => {
    if (!document || document.id !== id || !Array.isArray(document.paragraphs)) throw new Error(`Invalid document: ${id}`);
    if (id === "all-words") {
      state.testArticle = document;
    } else {
      const index = state.articles.findIndex((article) => article.id === id);
      if (index < 0) throw new Error(`Unknown document: ${id}`);
      state.articles[index] = document;
    }
    registerDocument(document);
    state.loadedDocuments.add(id);
    return document;
  }).finally(() => {
    state.documentPromises.delete(id);
  });
  state.documentPromises.set(id, request);
  return request;
}

async function ensureSimilarDocument(id) {
  if (state.similarDocuments.has(id)) return state.similarDocuments.get(id);
  if (state.similarPromises.has(id)) return state.similarPromises.get(id);
  const group = state.catalog.confusables?.groups.find((item) => item.id === id);
  if (!group) throw new Error(`Unknown confusable group: ${id}`);
  const request = fetchJson(`./data/documents/${encodeURIComponent(id)}.json`).then((document) => {
    if (!document || document.id !== id || !Array.isArray(document.paragraphs)) throw new Error(`Invalid document: ${id}`);
    state.similarDocuments.set(id, document);
    registerDocument(document);
    return document;
  }).finally(() => {
    state.similarPromises.delete(id);
  });
  state.similarPromises.set(id, request);
  return request;
}

async function ensureIeltsLibrary() {
  if (state.ieltsLibrary) return state.ieltsLibrary;
  const library = await fetchJson("./data/ielts-words.json");
  if (!library || !Array.isArray(library.words)) throw new Error("Invalid IELTS library");
  state.ieltsLibrary = library;
  return library;
}

async function ensureIeltsDocument(id) {
  if (state.ieltsDocuments.has(id)) return state.ieltsDocuments.get(id);
  if (state.ieltsPromises.has(id)) return state.ieltsPromises.get(id);
  const group = state.catalog.ielts?.groups.find((item) => item.id === id);
  if (!group) throw new Error(`Unknown IELTS group: ${id}`);
  const request = ensureIeltsLibrary().then(() => fetchJson(`./data/documents/${encodeURIComponent(id)}.json`)).then((document) => {
    if (!document || document.id !== id || !Array.isArray(document.paragraphs)) throw new Error(`Invalid document: ${id}`);
    state.ieltsDocuments.set(id, document);
    registerDocument(document);
    return document;
  }).finally(() => {
    state.ieltsPromises.delete(id);
  });
  state.ieltsPromises.set(id, request);
  return request;
}

async function ensureIeltsMistakeDocuments() {
  const ids = new Set();
  for (const mistake of Object.values(getMistakes("ielts"))) {
    if (mistake.articleId && !state.ieltsDocuments.has(mistake.articleId)) ids.add(mistake.articleId);
  }
  await Promise.all([...ids].map((id) => ensureIeltsDocument(id)));
}

async function ensureMistakeDocuments() {
  const ids = new Set();
  for (const mode of ["study", "test"]) {
    for (const mistake of Object.values(getMistakes(mode))) {
      if (mistake.articleId && mistake.articleId !== "all-words" && !state.loadedDocuments.has(mistake.articleId)) {
        ids.add(mistake.articleId);
      }
    }
  }
  await Promise.all([...ids].map((id) => ensureDocument(id)));
}

function setDocumentTitle(title) {
  document.title = `${title} · 词间`;
}

function renderNotFound(message = "这个页面不存在，链接可能已经失效。") {
  setActiveNav("");
  setDocumentTitle("页面不存在");
  app.innerHTML = `
    <section class="empty-state">
      <div class="empty-symbol">404</div>
      <h1>页面不存在</h1>
      <p>${escapeHtml(message)}</p>
      <div class="hero-actions" style="justify-content:center">
        <a class="primary-button" href="#/">返回首页</a>
        <a class="secondary-button" href="#/library">浏览词库</a>
      </div>
    </section>`;
}

function renderRouteLoading() {
  app.innerHTML = `
    <section class="loading-screen" aria-live="polite">
      <div class="loading-mark">词</div>
      <p>正在展开这篇文章…</p>
      <div class="loading-line"><span></span></div>
    </section>`;
}

async function loadData() {
  try {
    const [library, catalog] = await Promise.all([
      fetchJson("./data/words.json"),
      fetchJson("./data/catalog.json"),
    ]);
    state.library = library;
    state.catalog = catalog;
    state.articles = catalog.articles;
    state.testArticle = catalog.testArticle;
    await renderRoute();
  } catch (error) {
    renderLoadingError(error);
  }
}

async function renderRoute() {
  if (!state.catalog) return;
  const token = ++state.routeToken;
  const hash = location.hash || "#/";
  const routePath = hash.replace(/^#\/?/, "").split("?")[0];
  const parts = routePath.split("/");
  const route = parts[0] || "";
  restoreScroll(0);

  try {
    if (route === "similar") {
      if (parts[1] === "mistakes" && parts.length === 2) {
        setDocumentTitle("形近词错词本");
        return renderSimilarMistakesPage();
      }
      if (parts[1]) {
        const group = state.catalog.confusables?.groups.find((item) => item.id === parts[1]);
        if (!group || parts.length !== 2) return renderNotFound("没有找到这个形近词分组，请从分组列表重新选择。");
        renderRouteLoading();
        const document = await ensureSimilarDocument(group.id);
        if (token !== state.routeToken) return;
        setDocumentTitle(group.title);
        return renderSimilarReadingPage(document);
      }
      setDocumentTitle("形近词分组记忆");
      return renderSimilarPage();
    }
    if (route === "ielts") {
      if (parts[1] === "mistakes" && parts.length === 2) {
        setDocumentTitle("雅思错词本");
        renderRouteLoading();
        await ensureIeltsMistakeDocuments();
        if (token !== state.routeToken) return;
        return renderIeltsMistakesPage();
      }
      if (parts[1]) {
        const group = state.catalog.ielts?.groups.find((item) => item.id === parts[1]);
        if (!group || parts.length !== 2) return renderNotFound("没有找到这个雅思词汇组，请从雅思分组列表重新选择。");
        renderRouteLoading();
        const document = await ensureIeltsDocument(group.id);
        if (token !== state.routeToken) return;
        setDocumentTitle(group.title);
        return renderIeltsReadingPage(document);
      }
      setDocumentTitle("雅思词汇分组记忆");
      return renderIeltsPage();
    }
    if (route === "article" && parts[1]) {
      const id = parts[1];
      if (!state.articles.some((item) => item.id === id)) return renderNotFound("没有找到这篇文章，请从首页重新选择。");
      renderRouteLoading();
      const article = await ensureDocument(id);
      if (token !== state.routeToken) return;
      setDocumentTitle(article.title);
      return renderReadingPage(article, "study", "home");
    }
    if (route === "test") {
      renderRouteLoading();
      const article = await ensureDocument("all-words");
      if (token !== state.routeToken) return;
      setDocumentTitle(article.title);
      return renderReadingPage(article, "test", "test");
    }
    if (route === "mistakes") {
      renderRouteLoading();
      await ensureMistakeDocuments();
      if (token !== state.routeToken) return;
      setDocumentTitle("错词本");
      return renderMistakesPage();
    }
    if (route === "library") {
      setDocumentTitle("词库");
      return renderLibraryPage();
    }
    if (!route) {
      setDocumentTitle("在文章里背单词");
      return renderHomePage();
    }
    return renderNotFound();
  } catch (error) {
    if (token !== state.routeToken) return;
    renderLoadingError(error);
  }
}

function masteredWordCount() {
  return state.library.words.filter((word, wordIndex) =>
    word.senses.every((_, senseIndex) => {
      const attempt = state.progress.study[`${wordIndex}:${senseIndex}`];
      return attempt?.correct === true;
    }),
  ).length;
}

function articleStats(article) {
  const ids = articleOccurrenceIds(article);
  const attempted = ids.filter((id) => state.progress.study[id]).length;
  const correct = ids.filter((id) => state.progress.study[id]?.correct).length;
  return { total: ids.length, attempted, correct, percent: ids.length ? Math.round((attempted / ids.length) * 100) : 0 };
}

function articleCard(article, number) {
  const stats = articleStats(article);
  return `
    <a class="article-card" data-number="${escapeHtml(number)}" href="#/article/${article.id}">
      <div class="article-card-top"><span>ARTICLE ${escapeHtml(number)}</span><span class="frequency-pill">${escapeHtml(article.frequencyRange)}</span></div>
      <h3>${escapeHtml(article.title)}</h3>
      <span class="english-title">${escapeHtml(article.titleEn)}</span>
      <p class="article-subtitle">${escapeHtml(article.subtitle)}</p>
      <div class="article-card-bottom"><span>全文 ${formatNumber(article.textWordCount)} 词 · ${formatNumber(article.characterCount)} 字符 · ${formatNumber(article.senseCount)} 词义</span>${icon("arrow")}</div>
      <div class="mini-progress" title="已完成 ${stats.percent}%"><span style="width:${stats.percent}%"></span></div>
    </a>`;
}

function renderHomePage() {
  setActiveNav("home");
  const totalSenses = state.library.senseCount;
  const attempted = Object.keys(state.progress.study).length;
  const mistakeWords = new Set(Object.values(state.progress.mistakes.study).map((item) => item.wordIndex)).size;
  const mastered = masteredWordCount();
  const continueId = state.articles.some((item) => item.id === state.progress.currentArticle)
    ? state.progress.currentArticle
    : "article-1";
  const continueArticle = state.articles.find((item) => item.id === continueId);
  const continueStats = articleStats(continueArticle);

  app.innerHTML = `
    <section class="hero">
      <div class="hero-copy">
        <span class="eyebrow">READ · RECALL · REMEMBER</span>
        <h1>把单词，<br>读成<em>文章</em>。</h1>
        <p class="hero-description">从高频词开始，在真实语境中辨认每一个已考词义。点击文中的虚线单词，选择它在句中的意思，让容易混淆的释义留下清晰印象。</p>
        <div class="hero-actions">
          <a class="primary-button" href="#/article/${continueId}">${continueStats.attempted ? "继续上次阅读" : "开始第一篇文章"} ${icon("arrow")}</a>
          <a class="text-button" href="#/test">进入全词测试 ${icon("arrow")}</a>
        </div>
      </div>
      <div class="hero-visual" aria-hidden="true">
        <div class="orbit"></div>
        <div class="hero-card">
          <span class="card-label">WORD IN CONTEXT · 001</span>
          <div class="card-word">bene<span>fit</span></div>
          <p>The new policy will <strong>benefit</strong> the whole community.</p>
          <div class="card-line"></div>
          <div class="card-foot"><span>n. 益处；好处</span><span>词频 33</span></div>
        </div>
        <span class="floating-tag one">每个词义，都有语境</span>
        <span class="floating-tag two">4274 个词义 · 全部收录</span>
      </div>
    </section>

    <section class="stats-strip" aria-label="学习统计">
      <div class="stat"><strong>${formatNumber(state.library.wordCount)}</strong><span>高频词条</span></div>
      <div class="stat"><strong>${formatNumber(totalSenses)}</strong><span>已考词义</span></div>
      <div class="stat"><strong>${state.articles.length}</strong><span>主题长文</span></div>
      <div class="stat"><strong>${formatNumber(attempted)}</strong><span>已作答词义</span></div>
    </section>

    <section class="section similar-entry">
      <div class="section-heading">
        <div><span class="eyebrow">LOOK-ALIKE WORD FAMILIES</span><h2>把长得像的词放在一起记</h2></div>
        <a class="text-button" href="#/similar">查看全部分组 ${icon("arrow")}</a>
      </div>
      <a class="similar-entry-card" href="#/similar">
        <div><span class="frequency-pill">新增模块</span><h3>形近词分组记忆</h3><p>按词根、前缀和拼写变体分组对比。${state.catalog.confusables?.groupCount || 0} 组文章、${formatNumber(state.catalog.confusables?.senseCount || 0)} 个 PDF 已考词义，学习进度与错词独立保存。</p></div>
        <span class="similar-entry-arrow" aria-hidden="true">${icon("arrow")}</span>
      </a>
    </section>

    <section class="section similar-entry ielts-entry">
      <div class="section-heading">
        <div><span class="eyebrow">IELTS VOCABULARY · SEPARATE LIBRARY</span><h2>雅思词汇，也放进文章里记</h2></div>
        <a class="text-button" href="#/ielts">进入雅思模块 ${icon("arrow")}</a>
      </div>
      <a class="similar-entry-card" href="#/ielts">
        <div><span class="frequency-pill">独立模块</span><h3>雅思词汇分组记忆</h3><p>按 PDF 顺序每 80 词一组，共 ${state.catalog.ielts?.groupCount || 0} 组、${formatNumber(state.catalog.ielts?.sourceWordCount || 0)} 个词条。独立词库、独立进度、独立错词，不与考研词汇混合。</p></div>
        <span class="similar-entry-arrow" aria-hidden="true">${icon("arrow")}</span>
      </a>
    </section>

    <section class="section">
      <div class="section-heading">
        <div><span class="eyebrow">FREQUENCY FIRST</span><h2>从最常考的词开始</h2></div>
        <p>每篇 500 词 · 按 PDF 原始考频降序排列</p>
      </div>
      <div class="article-grid">
        ${state.articles.filter((article) => article.id.startsWith("article-")).map((article) => articleCard(article, String(article.index + 1).padStart(2, "0"))).join("")}
      </div>
    </section>

    <section class="section">
      <div class="section-heading">
        <div><span class="eyebrow">FREQUENCY BANDS</span><h2>按考频混合复习</h2></div>
        <p>10 次及以上 / 5–9 次 / 5 次以下 · 每篇包含单词全部词义</p>
      </div>
      <div class="article-grid">
        ${state.articles.filter((article) => article.id.startsWith("frequency-")).map((article) => articleCard(article, article.id === "frequency-10-plus" ? "B1" : article.id === "frequency-5-to-9" ? "B2" : "B3")).join("")}
      </div>
    </section>

    <section class="section">
      <div class="section-heading"><div><span class="eyebrow">A SIMPLE ROUTINE</span><h2>读一篇，记住一片</h2></div></div>
      <div class="method-grid">
        <div class="method-item"><span class="step">01 / READ</span><h3>先读语境，再点单词</h3><p>每一个虚线都对应一个原表词义。固定搭配使用 PDF 中的短语语境，其余词义按词性编排为阅读句。</p></div>
        <div class="method-item"><span class="step">02 / CHOOSE</span><h3>在选项中辨清差别</h3><p>同一单词的多个意思会优先出现在选项中，训练你在具体句子中区分引申义、词性和搭配。</p></div>
        <div class="method-item"><span class="step">03 / REVIEW</span><h3>把错词变成下一步</h3><p>背诵和测试分开记录错题，随时导出 TXT。目前 ${mistakeWords} 个背诵错词、${mastered} 个单词已全部掌握。</p></div>
      </div>
    </section>`;
}

function visibleParagraphs(document, mode, filter) {
  const attempts = getAttempts(mode);
  const mistakes = getMistakes(mode);
  const result = [];
  for (const paragraph of documentParagraphs(document)) {
    const sentences = paragraph.sentences.filter((occurrence) => {
      if (filter === "unanswered") return !attempts[occurrence.id];
      if (filter === "wrong") return mistakes[occurrence.id] && !mistakes[occurrence.id].latestCorrect;
      return true;
    });
    if (sentences.length) result.push({ ...paragraph, sentences });
  }
  return result;
}

function findTargetPosition(sentence, word) {
  const target = word.replaceAll("’", "'");
  const forms = [target, target.toLowerCase(), target.charAt(0).toUpperCase() + target.slice(1).toLowerCase()];
  if (target.toLowerCase().endsWith("y")) {
    const stem = target.slice(0, -1);
    forms.push(`${stem}ies`, `${stem}ied`, `${target}s`, `${target}ed`, `${target}ing`, `${stem}ying`);
  } else if (target.toLowerCase().endsWith("e")) {
    forms.push(`${target}s`, `${target}d`, `${target.slice(0, -1)}ing`, `${target}ing`);
  } else {
    forms.push(`${target}s`, `${target}es`, `${target}ed`, `${target}ing`);
  }
  if (target.toLowerCase() === "good") forms.push("best", "better");
  if (target.toLowerCase() === "bad") forms.push("worse", "worst");
  if (target.toLowerCase() === "mean") forms.push("meant");
  if (target.toLowerCase() === "stick") forms.push("stuck");
  for (const form of [...new Set(forms)]) {
    const escaped = form.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = new RegExp(`(^|[^A-Za-z])(${escaped})(?![A-Za-z])`, "i").exec(sentence);
    if (match) return match.index + match[1].length;
  }
  return -1;
}

function renderSentenceTranslation(mixed, documentId, visibleIds) {
  const parts = Array.isArray(mixed.translationParts) ? mixed.translationParts : [];
  if (!parts.length) return "";
  return `<span class="sentence-translation" lang="zh-CN">${parts.map((part) => {
    const text = typeof part.text === "string" ? part.text : "";
    if (!part.occurrenceId || !visibleIds.has(part.occurrenceId)) return escapeHtml(text);
    const occurrence = getOccurrence(part.occurrenceId);
    const entry = occurrence ? getWord(occurrence.wordIndex, documentId) : null;
    const label = entry?.word || "目标词";
    return `${escapeHtml(text)}<span class="translation-target" data-translation-for="${occurrence.id}" title="对应英文 ${escapeHtml(label)}">${escapeHtml(part.text)}</span>`;
  }).join("")}</span>`;
}

function renderMixedSentence(mixed, mode, documentId, visibleIds) {
  const sentence = mixed.sentence;
  const targets = [];
  const notes = [];
  for (const occurrence of mixed.occurrences) {
    if (!visibleIds.has(occurrence.id)) continue;
    const entry = getWord(occurrence.wordIndex, documentId);
    const sense = entry.senses[occurrence.senseIndex];
    const clauseStart = sentence.indexOf(occurrence.sentence.replace(/[.?!]$/, ""));
    const targetText = occurrence.targetText || entry.word;
    const localPosition = Number.isInteger(occurrence.targetStart) && occurrence.targetStart >= 0
      ? occurrence.targetStart
      : findTargetPosition(occurrence.sentence, entry.word);
    if (clauseStart >= 0 && localPosition >= 0) {
      targets.push({ occurrence, word: entry.word, text: targetText, start: clauseStart + localPosition });
    }
    const attempt = getAttempts(mode)[occurrence.id];
    if (attempt) {
      notes.push(`<span class="sense-note ${attempt.correct ? "" : "wrong"}">${attempt.correct ? "✓" : "✕"} ${escapeHtml(entry.word)} · ${escapeHtml(sense.pos)} ${escapeHtml(sense.gloss)}</span>`);
    }
  }
  if (!targets.length && !notes.length && !(Array.isArray(mixed.translationParts) && mixed.translationParts.length)) return "";
  targets.sort((left, right) => left.start - right.start);
  let html = "";
  let cursor = 0;
  for (const target of targets) {
    const occurrence = target.occurrence;
    const attempt = getAttempts(mode)[occurrence.id];
    const targetClass = attempt ? (attempt.correct ? "correct" : "wrong") : "";
    html += escapeHtml(sentence.slice(cursor, target.start));
    html += `<button class="word-target ${targetClass}" data-action="quiz" data-id="${occurrence.id}" data-document="${documentId}" aria-label="选择 ${escapeHtml(target.word)} 在句中的意思">${escapeHtml(sentence.slice(target.start, target.start + target.text.length))}</button>`;
    cursor = target.start + target.text.length;
  }
  html += escapeHtml(sentence.slice(cursor));
  const translation = renderSentenceTranslation(mixed, documentId, visibleIds);
  return `<span class="sentence-block"><span class="sentence">${html}</span>${translation}${notes.join("")}</span>`;
}

function renderReadingPage(document, mode, navName) {
  setActiveNav(navName);
  const isTest = mode === "test";
  state.progress.currentArticle = document.id;
  saveProgress();
  const filter = state.progress.filters[document.id] || "all";
  const paragraphs = visibleParagraphs(document, mode, filter);
  const pageSize = isTest ? 50 : PAGE_SIZE;
  const pageKey = getPageKey(document.id, filter);
  const totalPages = Math.max(1, Math.ceil(paragraphs.length / pageSize));
  let page = Math.min(Math.max(1, state.progress.pages[pageKey] || 1), totalPages);
  state.progress.pages[pageKey] = page;
  saveProgress();
  const pageParagraphs = paragraphs.slice((page - 1) * pageSize, page * pageSize);
  const allOccurrences = documentOccurrences(document);
  const attempts = getAttempts(mode);
  const attemptedCount = allOccurrences.filter((item) => attempts[item.id]).length;
  const correctCount = allOccurrences.filter((item) => attempts[item.id]?.correct).length;
  const percent = allOccurrences.length ? Math.round((attemptedCount / allOccurrences.length) * 100) : 0;
  const wrongCount = Object.values(getMistakes(mode)).filter((item) => !item.latestCorrect).length;
  const currentArticle = isTest ? null : document;

  let passageHtml;
  if (!pageParagraphs.length) {
    passageHtml = `
      <div class="empty-state">
        <div class="empty-symbol">${filter === "wrong" ? "✓" : "页"}</div>
        <h2>${filter === "wrong" ? "这里没有待巩固的错词" : filter === "unanswered" ? "这一篇已经全部作答" : "暂时没有内容"}</h2>
        <p>${filter === "wrong" ? "继续保持，新的错题会自动出现在这里。" : "可以切换筛选条件，或前往下一篇文章。"}</p>
        <button class="primary-button" data-action="filter" data-filter="all" data-document="${document.id}">查看全部词义</button>
      </div>`;
  } else {
    passageHtml = `<div class="passage">${pageParagraphs.map((paragraph, index) => {
      const visibleIds = new Set(paragraph.sentences.map((occurrence) => occurrence.id));
      const divider = isTest && (index === 0 || pageParagraphs[index - 1].articleId !== paragraph.articleId)
        ? `<div class="article-divider"><h3>${escapeHtml(paragraph.articleTitle)}</h3><span>第 ${escapeHtml(paragraph.articleId.split("-")[1])} 篇</span></div>`
        : "";
      return `${divider}
        <div class="passage-paragraph">
          <span class="paragraph-number" aria-hidden="true">${String((page - 1) * pageSize + index + 1).padStart(4, "0")}</span>
          <div class="paragraph-text">${paragraph.mixedSentences.map((mixed) => renderMixedSentence(mixed, mode, document.id, visibleIds)).filter(Boolean).join(" ")}</div>
        </div>`;
    }).join("")}</div>`;
  }

  app.innerHTML = `
    <div class="breadcrumb"><a href="#/">文章背诵</a> ${isTest ? "/ 全词测试" : `/ ${escapeHtml(currentArticle.title)}`}</div>
    <header class="page-heading">
      <div>
        <span class="eyebrow">${isTest ? "COMPLETE VOCABULARY TEST" : `ARTICLE ${String(document.index + 1).padStart(2, "0")} · FREQUENCY ${escapeHtml(document.frequencyRange)}`}</span>
        <h1>${isTest ? "全词语境测试" : escapeHtml(document.title)}</h1>
        <p>${isTest ? `${formatNumber(document.wordCount)} 个单词汇成同一篇长文 · 测试错题单独记录` : `${escapeHtml(document.titleEn)} · ${document.range} · ${escapeHtml(document.subtitle)}`}</p>
        <p class="article-length">全文 ${formatNumber(document.textWordCount)} 词 · ${formatNumber(document.characterCount)} 字符（不含空格与换行）</p>
      </div>
      <div class="heading-stat"><strong>${percent}<small style="font-size:15px">%</small></strong><span>已作答 ${attemptedCount} / ${allOccurrences.length}</span></div>
    </header>

    ${isTest ? `
      <section class="test-banner">
        <div><h2>一篇长文，测完所有单词。</h2><p>按词频从高到低排列 · 当前答对 ${correctCount} 题 · 待巩固错词 ${wrongCount} 个</p></div>
        <a class="secondary-button" href="#/mistakes" data-set-mistake-tab="test">查看测试错词本 ${icon("arrow")}</a>
      </section>` : ""}

    <div class="reading-toolbar">
      ${recitationButton()}
      <div class="segmented" aria-label="筛选词义">
        ${[["all", "全部"], ["unanswered", "未作答"], ["wrong", "错题"]].map(([value, label]) => `<button class="${filter === value ? "active" : ""}" aria-pressed="${filter === value}" data-action="filter" data-filter="${value}" data-document="${document.id}">${label}</button>`).join("")}
      </div>
      <div class="reading-progress"><span>${attemptedCount} / ${allOccurrences.length} 词义</span><div class="progress-track"><span style="width:${percent}%"></span></div><span>${percent}%</span></div>
    </div>

    <article class="article-body">
      <div class="article-intro">
        <span class="article-number">${isTest ? "THE COMPLETE READING" : `READING ${String(document.index + 1).padStart(2, "0")}`}</span>
        <h2>${isTest ? "The Complete Reading" : escapeHtml(document.titleEn)}</h2>
        <p class="intro-en">${isTest ? "Every word, every tested meaning." : escapeHtml(document.subtitle)}</p>
        <p class="intro-note">点击虚线单词，选择它在这句话中的意思。开启背诵模式可查看下方译文与词义标记。</p>
      </div>
      ${passageHtml}
      ${paragraphs.length > pageSize ? `
        <nav class="pagination" aria-label="文章分页">
          <button data-action="page" data-direction="-1" data-document="${document.id}" data-filter="${filter}" ${page === 1 ? "disabled" : ""} aria-label="上一页">${icon("left")}</button>
          <span>第 ${page} / ${totalPages} 页</span>
          <button data-action="page" data-direction="1" data-document="${document.id}" data-filter="${filter}" ${page === totalPages ? "disabled" : ""} aria-label="下一页">${icon("right")}</button>
        </nav>` : ""}
    </article>`;
}

function openQuiz(occurrenceId, documentId) {
  const occurrence = getOccurrence(occurrenceId);
  if (!occurrence) return;
  const entry = getWord(occurrence.wordIndex, documentId);
  const mode = documentId === "all-words" ? "test" : documentId.startsWith("conf-") ? "similar" : documentId.startsWith("ielts-") ? "ielts" : "study";
  const attempt = getAttempts(mode)[occurrenceId];
  const sense = entry.senses[occurrence.senseIndex];
  const previousQuiz = state.activeQuiz;
  const sameQuiz = previousQuiz?.occurrenceId === occurrenceId && previousQuiz.documentId === documentId;
  state.activeQuiz = {
    occurrenceId,
    documentId,
    mode,
    answered: Boolean(attempt),
    scrollY: sameQuiz ? previousQuiz.scrollY : window.scrollY,
    anchor: sameQuiz ? previousQuiz.anchor : captureQuizAnchor(occurrenceId),
  };
  state.refreshAfterQuiz = false;

  document.querySelector("#quiz-context").textContent = mode === "test" ? "全词测试 · 独立记录" : mode === "similar" ? "形近词分组 · 独立记录" : mode === "ielts" ? "雅思词汇 · 独立记录" : "文章背诵";
  document.querySelector("#quiz-title").textContent = entry.word;
  document.querySelector("#quiz-sentence").textContent = occurrence.contextSentence || occurrence.sentence;
  document.querySelector("#quiz-hint").textContent = attempt ? "这道题已经作答，可继续阅读" : "选择后自动保存，可稍后继续";
  document.querySelector("#quiz-continue").textContent = attempt ? "继续阅读" : "选择词义";
  document.querySelector("#quiz-continue").disabled = !attempt;
  document.querySelector("#quiz-retry").hidden = !(attempt && !attempt.correct);

  const options = buildOptions(occurrence);
  document.querySelector("#quiz-options").innerHTML = options.map((option, index) => {
    const isCorrect = option.wordIndex === occurrence.wordIndex && option.senseIndex === occurrence.senseIndex;
    const isSelected = attempt && attempt.wordIndex === option.wordIndex && attempt.senseIndex === option.senseIndex;
    let statusClass = "";
    let mark = String.fromCharCode(65 + index);
    if (attempt) {
      statusClass = isCorrect ? "correct" : isSelected ? "wrong" : "dimmed";
      mark = isCorrect ? "✓" : isSelected ? "✕" : "·";
    }
    return `<button class="quiz-option ${statusClass}" data-option="${index}" ${attempt ? "disabled" : ""}>
      <span class="option-letter">${String.fromCharCode(65 + index)}</span>
      <span class="option-content"><span class="option-pos">${escapeHtml(option.pos)}</span><span class="option-text">${escapeHtml(option.gloss)}</span></span>
      <span class="option-mark">${mark}</span>
    </button>`;
  }).join("");

  const feedback = document.querySelector("#quiz-feedback");
  feedback.hidden = !attempt;
  if (attempt) {
    feedback.className = `quiz-feedback ${attempt.correct ? "success" : "error"}`;
    feedback.innerHTML = `<strong>${attempt.correct ? "回答正确" : "这次选错了，已加入错词本"}</strong>
      ${attempt.correct ? "" : `正确词义：${escapeHtml(sense.pos)} ${escapeHtml(sense.gloss)}<br>`}
      <span style="opacity:.8">本词共 ${entry.senses.length} 个已考词义：${entry.senses.map((item) => `${escapeHtml(item.pos)} ${escapeHtml(item.gloss)}`).join("；")}</span>`;
  }
  state.activeQuiz.options = options;
  quizDialog.showModal();
}

function buildOptions(occurrence) {
  const entry = getWord(occurrence.wordIndex, occurrence.documentId);
  const grouped = occurrence.documentId.startsWith("conf-") || occurrence.documentId.startsWith("ielts-");
  const isSimilar = occurrence.documentId.startsWith("conf-");
  const stableSimilar = grouped;
  const correct = { ...entry.senses[occurrence.senseIndex], wordIndex: occurrence.wordIndex, senseIndex: occurrence.senseIndex };
  const selected = new Set([`${occurrence.wordIndex}:${occurrence.senseIndex}`]);
  const candidates = [];
  for (let senseIndex = 0; senseIndex < entry.senses.length; senseIndex += 1) {
    if (senseIndex === occurrence.senseIndex || entry.senses[senseIndex].gloss === correct.gloss) continue;
    candidates.push({ ...entry.senses[senseIndex], wordIndex: occurrence.wordIndex, senseIndex });
  }
  const preferred = [];
  if (occurrence.documentId.startsWith("conf-")) {
    const previous = getAttempts("similar")[occurrence.id];
    const previousSense = previous && getWord(previous.wordIndex, occurrence.documentId)?.senses[previous.senseIndex];
    if (previousSense && previousSense.gloss !== correct.gloss && (previous.wordIndex !== occurrence.wordIndex || previous.senseIndex !== occurrence.senseIndex)) {
      const key = `${previous.wordIndex}:${previous.senseIndex}`;
      preferred.push({ ...previousSense, wordIndex: previous.wordIndex, senseIndex: previous.senseIndex });
      selected.add(key);
    }
  }
  if (!stableSimilar) candidates.sort(() => Math.random() - 0.5);
  const distractors = [...preferred, ...candidates.filter((item) => !selected.has(`${item.wordIndex}:${item.senseIndex}`)).slice(0, 3 - preferred.length)];
  distractors.forEach((item) => selected.add(`${item.wordIndex}:${item.senseIndex}`));

  if (distractors.length < 3 && grouped) {
    const groupDocument = isSimilar ? state.similarDocuments.get(occurrence.documentId) : state.ieltsDocuments.get(occurrence.documentId);
    const wordIndices = [...new Set(documentOccurrences(groupDocument).map((item) => item.wordIndex))];
    for (const wordIndex of stableSimilar ? wordIndices : shuffle(wordIndices)) {
      if (distractors.length >= 3) break;
      if (wordIndex === occurrence.wordIndex) continue;
      const item = getWord(wordIndex, occurrence.documentId);
      const senseIndices = item.senses.map((_, index) => index);
      for (const senseIndex of stableSimilar ? senseIndices : shuffle(senseIndices)) {
        if (distractors.length >= 3) break;
        const key = `${wordIndex}:${senseIndex}`;
        const sense = item.senses[senseIndex];
        if (selected.has(key) || sense.gloss === correct.gloss) continue;
        distractors.push({ ...sense, wordIndex, senseIndex });
        selected.add(key);
      }
    }
  }

  if (distractors.length < 3) {
    const words = occurrence.documentId.startsWith("ielts-") ? state.ieltsLibrary.words : state.library.words;
    const start = stableSimilar ? 0 : Math.floor(Math.random() * words.length);
    for (let offset = 0; offset < words.length && distractors.length < 3; offset += 1) {
      const wordIndex = (start + offset) % words.length;
      if (wordIndex === occurrence.wordIndex) continue;
      const item = words[wordIndex];
      const senseIndex = stableSimilar ? 0 : Math.floor(Math.random() * item.senses.length);
      const key = `${wordIndex}:${senseIndex}`;
      if (selected.has(key)) continue;
      const sense = item.senses[senseIndex];
      if (sense.gloss === correct.gloss) continue;
      distractors.push({ ...sense, wordIndex, senseIndex });
      selected.add(key);
    }
  }
  const result = shuffle([correct, ...distractors]);
  return grouped
    ? result.sort((left, right) => left.wordIndex - right.wordIndex || left.senseIndex - right.senseIndex)
    : result;
}

function shuffle(items) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(Math.random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

function answerQuiz(optionIndex) {
  if (!state.activeQuiz || state.activeQuiz.answered) return;
  const { occurrenceId, mode, documentId, options } = state.activeQuiz;
  const occurrence = getOccurrence(occurrenceId);
  const entry = getWord(occurrence.wordIndex, documentId);
  const selected = options[optionIndex];
  const correct = selected.wordIndex === occurrence.wordIndex && selected.senseIndex === occurrence.senseIndex;
  const now = new Date().toISOString();
  getAttempts(mode)[occurrenceId] = {
    correct,
    wordIndex: selected.wordIndex,
    senseIndex: selected.senseIndex,
    answeredAt: now,
  };
  const mistakes = getMistakes(mode);
  const previous = mistakes[occurrenceId];
  if (!correct) {
    mistakes[occurrenceId] = {
      count: (previous?.count || 0) + 1,
      firstAt: previous?.firstAt || now,
      lastAt: now,
      latestCorrect: false,
      wordIndex: occurrence.wordIndex,
      senseIndex: occurrence.senseIndex,
      articleId: previous?.articleId || documentId,
      sentence: previous?.sentence || (mode === "similar" || mode === "ielts" ? occurrence.contextSentence || occurrence.sentence : occurrence.sentence),
    };
  } else if (previous) {
    previous.latestCorrect = true;
    previous.lastAt = now;
  }
  state.activeQuiz.answered = true;
  saveModeProgress(mode);
  openQuiz(occurrenceId, documentId);
  state.refreshAfterQuiz = true;
}

function mistakeGroups(mode) {
  const groups = new Map();
  for (const [occurrenceId, mistake] of Object.entries(getMistakes(mode))) {
    if (!groups.has(mistake.wordIndex)) {
      groups.set(mistake.wordIndex, {
        wordIndex: mistake.wordIndex,
        senses: [],
        pending: 0,
        totalErrors: 0,
        firstArticle: mistake.articleId,
      });
    }
    const group = groups.get(mistake.wordIndex);
    const occurrence = getOccurrence(occurrenceId);
    group.senses.push({
      ...mistake,
      occurrenceId,
      pos: getWord(mistake.wordIndex, mistake.articleId).senses[mistake.senseIndex].pos,
      gloss: getWord(mistake.wordIndex, mistake.articleId).senses[mistake.senseIndex].gloss,
      sentence: mistake.sentence || occurrence?.sentence || "",
    });
    if (!mistake.latestCorrect) group.pending += 1;
    group.totalErrors += mistake.count;
  }
  return [...groups.values()];
}

function renderMistakesPage() {
  setActiveNav("mistakes");
  const mode = state.progress.mistakeTab === "test" ? "test" : "study";
  state.progress.mistakeTab = mode;
  saveProgress();
  const allGroups = mistakeGroups(mode);
  const pending = allGroups.reduce((sum, group) => sum + group.pending, 0);
  const mastered = allGroups.reduce((sum, group) => sum + group.senses.length - group.pending, 0);
  const totalErrors = allGroups.reduce((sum, group) => sum + group.totalErrors, 0);

  app.innerHTML = `
    <header class="page-heading">
      <div><span class="eyebrow">REVIEW NOTEBOOK</span><h1>错词本</h1><p>背诵与测试分别记录。即使后来答对，历史错题也会保留，方便回顾。</p></div>
      <div class="heading-stat"><strong>${allGroups.length}</strong><span>个单词曾被记录</span></div>
    </header>
    <div class="list-toolbar">
      <div class="segmented">
        <button class="${mode === "study" ? "active" : ""}" aria-pressed="${mode === "study"}" data-action="mistake-tab" data-mode="study">文章背诵错词</button>
        <button class="${mode === "test" ? "active" : ""}" aria-pressed="${mode === "test"}" data-action="mistake-tab" data-mode="test">全词测试错词</button>
      </div>
      <div class="toolbar-right">
        <button class="secondary-button" data-action="export-mistakes" data-mode="${mode}">${icon("download")} 导出 TXT</button>
        <button class="text-button" data-action="clear-mistakes" data-mode="${mode}">${icon("trash")} 清空记录</button>
      </div>
    </div>
    <section class="mistake-summary">
      <div class="summary-card"><span>错词</span><strong>${allGroups.length}</strong></div>
      <div class="summary-card"><span>待巩固词义</span><strong>${pending}</strong></div>
      <div class="summary-card"><span>累计错误 / 已纠正</span><strong>${totalErrors} <small style="font-size:14px;color:var(--muted)">/ ${mastered}</small></strong></div>
    </section>
    ${allGroups.length ? `
      <div class="list-toolbar">
        <div class="toolbar-left"><button class="secondary-button" data-action="review-mistakes" data-mode="${mode}">${icon("refresh")} 回到文章复习</button></div>
        <span style="font-size:12px;color:var(--muted)">TXT 包含词频、错误词义与原句</span>
      </div>
      <section class="mistake-list">
        ${allGroups.map((group) => {
          const entry = getWord(group.wordIndex);
          return `<article class="mistake-row">
            <div>
              <div class="mistake-word"><strong>${escapeHtml(entry.word)}</strong><span>词频 ${entry.frequency}</span></div>
              <div class="mistake-meta">累计错误 ${group.totalErrors} 次 · ${group.senses.length} 个词义</div>
            </div>
            <div class="mistake-main">
              <div class="mistake-senses">
                ${group.senses.map((sense) => `<div class="mistake-sense"><b>${escapeHtml(sense.pos)}</b>${escapeHtml(sense.gloss)}</div>`).join("")}
              </div>
              <div class="mistake-context">${escapeHtml(group.senses[0].sentence)}</div>
            </div>
            <span class="mistake-badge ${group.pending ? "pending" : "mastered"}">${group.pending ? `${group.pending} 个待巩固` : "已纠正"}</span>
          </article>`;
        }).join("")}
      </section>` : `
      <section class="empty-state">
        <div class="empty-symbol">✓</div>
        <h2>${mode === "study" ? "背诵错词本还是空的" : "测试错词本还是空的"}</h2>
        <p>选择错误的词义会自动记录在这里，不会和另一组学习记录混在一起。</p>
        <a class="primary-button" href="${mode === "study" ? "#/article/article-1" : "#/test"}">${mode === "study" ? "开始文章背诵" : "开始全词测试"} ${icon("arrow")}</a>
      </section>`}`;
}

function filteredLibraryWords() {
  const query = state.progress.libraryQuery.trim().toLocaleLowerCase();
  let words = state.library.words.filter((entry) => {
    if (!query) return true;
    return entry.word.toLocaleLowerCase().includes(query) || entry.senses.some((sense) => sense.gloss.toLocaleLowerCase().includes(query));
  });
  if (state.progress.librarySort === "alphabetical") {
    words = [...words].sort((a, b) => a.word.localeCompare(b.word));
  }
  return words;
}

function renderLibraryPage() {
  setActiveNav("library");
  const words = filteredLibraryWords();
  const totalPages = Math.max(1, Math.ceil(words.length / LIBRARY_PAGE_SIZE));
  const page = Math.min(Math.max(1, state.progress.libraryPage || 1), totalPages);
  state.progress.libraryPage = page;
  saveProgress();
  const pageWords = words.slice((page - 1) * LIBRARY_PAGE_SIZE, page * LIBRARY_PAGE_SIZE);

  app.innerHTML = `
    <header class="page-heading">
      <div><span class="eyebrow">COMPLETE WORD LIST</span><h1>词库</h1><p>${formatNumber(state.library.wordCount)} 个词条，${formatNumber(state.library.senseCount)} 个已考词义。完整保留原表词性、释义与考频。</p></div>
      <div class="heading-stat"><strong>${formatNumber(state.library.wordCount)}</strong><span>按词频降序收录</span></div>
    </header>
    <div class="list-toolbar">
      <div class="toolbar-left">
        <label class="search-field">${icon("search")}<input id="library-search" type="search" aria-label="搜索单词或中文释义" placeholder="搜索单词或中文释义" value="${escapeHtml(state.progress.libraryQuery)}" autocomplete="off" /></label>
        <select id="library-sort" class="sort-select" aria-label="排序方式">
          <option value="frequency" ${state.progress.librarySort === "frequency" ? "selected" : ""}>按词频排序</option>
          <option value="alphabetical" ${state.progress.librarySort === "alphabetical" ? "selected" : ""}>按字母排序</option>
        </select>
      </div>
      <span style="font-size:12px;color:var(--muted)">找到 ${formatNumber(words.length)} 个词条</span>
    </div>
    ${pageWords.length ? `<section class="library-list">
      ${pageWords.map((entry) => `<article class="library-row">
        <div class="library-word"><strong>${escapeHtml(entry.word)}</strong><span>词频 ${entry.frequency}</span></div>
        <div class="library-senses">${entry.senses.map((sense) => `<span class="meaning-chip"><b>${escapeHtml(sense.pos)}</b>${escapeHtml(sense.gloss)}</span>`).join("")}</div>
      </article>`).join("")}
    </section>` : `<section class="empty-state"><div class="empty-symbol">?</div><h2>没有找到匹配的词</h2><p>换一个单词或中文关键词试试。</p></section>`}
    <div class="library-footer">
      <span>第 ${page} / ${totalPages} 页 · 每页 ${LIBRARY_PAGE_SIZE} 词</span>
      <div class="toolbar-right">
        <button class="secondary-button" data-action="library-page" data-direction="-1" ${page === 1 ? "disabled" : ""}>上一页</button>
        <button class="secondary-button" data-action="library-page" data-direction="1" ${page === totalPages ? "disabled" : ""}>下一页</button>
      </div>
    </div>`;
}

function exportMistakes(mode) {
  const groups = mistakeGroups(mode);
  if (!groups.length) {
    showToast("当前错词本没有可导出的内容");
    return;
  }
  const lines = [
    mode === "test" ? "词间 · 全词测试错词" : "词间 · 文章背诵错词",
    "========================================",
    `导出时间：${new Date().toLocaleString("zh-CN")}`,
    `词库来源：${state.library.source}`,
    `错词数量：${groups.length}`,
    `错义词义数量：${groups.reduce((sum, group) => sum + group.senses.length, 0)}`,
    "",
  ];
  groups.forEach((group, index) => {
    const entry = getWord(group.wordIndex);
    lines.push(`${index + 1}. ${entry.word}  [词频 ${entry.frequency}]`);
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
  link.download = `词间_${mode === "test" ? "全词测试" : "文章背诵"}_错词_${new Date().toISOString().slice(0, 10)}.txt`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`已导出 ${groups.length} 个错词`);
}

function restoreScroll(position) {
  window.scrollTo({ top: position, behavior: "instant" });
}

function findQuizTarget(quiz) {
  if (!quiz) return null;
  const ids = [quiz.occurrenceId, ...(quiz.anchor?.fallbackIds || [])];
  for (const id of ids) {
    const target = [...document.querySelectorAll('[data-action="quiz"]')]
      .find((button) => button.dataset.id === id);
    if (target) return target;
  }
  return null;
}

function focusQuizTarget(quiz) {
  findQuizTarget(quiz)?.focus({ preventScroll: true });
}

function captureQuizAnchor(occurrenceId) {
  const buttons = [...document.querySelectorAll('[data-action="quiz"]')];
  const index = buttons.findIndex((button) => button.dataset.id === occurrenceId);
  if (index < 0) return null;
  return {
    occurrenceId,
    offset: buttons[index].getBoundingClientRect().top,
    fallbackIds: [
      ...buttons.slice(index + 1, index + 9).map((button) => button.dataset.id),
      ...buttons.slice(Math.max(0, index - 8), index).reverse().map((button) => button.dataset.id),
    ],
  };
}

function restoreQuizPosition(quiz) {
  const target = findQuizTarget(quiz);
  if (target && quiz.anchor) {
    const targetTop = target.getBoundingClientRect().top + window.scrollY;
    restoreScroll(Math.max(0, targetTop - quiz.anchor.offset));
    return;
  }
  restoreScroll(quiz.scrollY);
}

async function finishQuizClose() {
  const quiz = state.activeQuiz;
  if (!quiz) return;
  state.activeQuiz = null;
  if (quizDialog.open) quizDialog.close();
  try {
    if (state.refreshAfterQuiz) {
      state.refreshAfterQuiz = false;
      await renderRoute();
    }
  } finally {
    restoreQuizPosition(quiz);
    requestAnimationFrame(() => {
      restoreQuizPosition(quiz);
      focusQuizTarget(quiz);
    });
  }
}

function closeQuizDialog() {
  return finishQuizClose();
}

function askConfirm(title, message, confirmText = "确认") {
  document.querySelector("#confirm-title").textContent = title;
  document.querySelector("#confirm-message").textContent = message;
  document.querySelector("#confirm-ok").textContent = confirmText;
  confirmDialog.showModal();
  return new Promise((resolve) => {
    confirmResolver = resolve;
  });
}

async function clearMistakes(mode) {
  const count = mistakeGroups(mode).length;
  if (!count) {
    showToast("当前错词本已经是空的");
    return;
  }
  const confirmed = await askConfirm("清空这组错词？", `将删除${mode === "test" ? "全词测试" : "文章背诵"}错词本中的 ${count} 个单词记录，作答进度不会受影响。`, "确认清空");
  if (confirmed) {
    state.progress.mistakes[mode] = {};
    saveProgress();
    renderMistakesPage();
    showToast("错词记录已清空");
  }
}

function reviewMistakes(mode) {
  const groups = mistakeGroups(mode);
  const pendingGroup = groups.find((group) => group.pending) || groups[0];
  if (!pendingGroup) return;
  const pendingSense = pendingGroup.senses.find((sense) => !sense.latestCorrect) || pendingGroup.senses[0];
  if (mode === "test") {
    state.progress.filters["all-words"] = "wrong";
    setPage("all-words", "wrong", 1);
    location.hash = "#/test";
  } else {
    const articleId = pendingSense.articleId || pendingGroup.firstArticle || "article-1";
    state.progress.filters[articleId] = "wrong";
    setPage(articleId, "wrong", 1);
    location.hash = `#/article/${articleId}`;
  }
}

app.addEventListener("click", async (event) => {
  const quizButton = event.target.closest('[data-action="quiz"]');
  if (quizButton) {
    openQuiz(quizButton.dataset.id, quizButton.dataset.document);
    return;
  }
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const { action, document: documentId, filter, direction, mode } = button.dataset;
  if (action === "recitation") {
    state.recitationEnabled = !state.recitationEnabled;
    saveRecitationPreference();
    syncRecitationState();
  } else if (action === "filter") {
    if (documentId.startsWith("conf-")) {
      state.similarProgress.filters[documentId] = filter;
      setSimilarPage(documentId, filter, 1);
    } else if (documentId.startsWith("ielts-")) {
      state.ieltsProgress.filters[documentId] = filter;
      setIeltsPage(documentId, filter, 1);
    } else {
      state.progress.filters[documentId] = filter;
      setPage(documentId, filter, 1);
    }
    renderRoute();
  } else if (action === "page") {
    if (documentId.startsWith("conf-")) {
      const key = getSimilarPageKey(documentId, filter);
      const nextPage = (state.similarProgress.pages[key] || 1) + Number(direction);
      setSimilarPage(documentId, filter, Math.max(1, nextPage));
    } else if (documentId.startsWith("ielts-")) {
      const key = getIeltsPageKey(documentId, filter);
      const nextPage = (state.ieltsProgress.pages[key] || 1) + Number(direction);
      setIeltsPage(documentId, filter, Math.max(1, nextPage));
    } else {
      const key = getPageKey(documentId, filter);
      const nextPage = (state.progress.pages[key] || 1) + Number(direction);
      setPage(documentId, filter, Math.max(1, nextPage));
    }
    renderRoute();
    document.querySelector(".reading-toolbar")?.scrollIntoView({ behavior: "smooth", block: "start" });
  } else if (action === "mistake-tab") {
    state.progress.mistakeTab = mode;
    saveProgress();
    renderMistakesPage();
  } else if (action === "export-mistakes") {
    exportMistakes(mode);
  } else if (action === "clear-mistakes") {
    await clearMistakes(mode);
  } else if (action === "review-mistakes") {
    reviewMistakes(mode);
  } else if (action === "export-similar-mistakes") {
    exportSimilarMistakes();
  } else if (action === "clear-similar-mistakes") {
    await clearSimilarMistakes();
  } else if (action === "review-similar-mistakes") {
    reviewSimilarMistakes();
  } else if (action === "export-ielts-mistakes") {
    exportIeltsMistakes();
  } else if (action === "clear-ielts-mistakes") {
    await clearIeltsMistakes();
  } else if (action === "review-ielts-mistakes") {
    reviewIeltsMistakes();
  } else if (action === "library-page") {
    state.progress.libraryPage += Number(direction);
    saveProgress();
    renderLibraryPage();
    document.querySelector(".list-toolbar")?.scrollIntoView({ behavior: "smooth", block: "start" });
  } else if (action === "reload") {
    location.reload();
  }
});

app.addEventListener("input", (event) => {
  if (event.target.id !== "library-search") return;
  state.progress.libraryQuery = event.target.value;
  state.progress.libraryPage = 1;
  saveProgress();
  const cursor = event.target.selectionStart;
  renderLibraryPage();
  const input = document.querySelector("#library-search");
  input.focus();
  input.setSelectionRange(cursor, cursor);
});

app.addEventListener("change", (event) => {
  if (event.target.id !== "library-sort") return;
  state.progress.librarySort = event.target.value;
  state.progress.libraryPage = 1;
  saveProgress();
  renderLibraryPage();
});

app.addEventListener("click", (event) => {
  const link = event.target.closest("[data-set-mistake-tab]");
  if (link) {
    state.progress.mistakeTab = link.dataset.setMistakeTab;
    saveProgress();
  }
});

document.querySelector("#quiz-options").addEventListener("click", (event) => {
  const option = event.target.closest("[data-option]");
  if (option) answerQuiz(Number(option.dataset.option));
});

document.querySelector("#quiz-retry").addEventListener("click", () => {
  const quiz = state.activeQuiz;
  if (!quiz) return;
  delete getAttempts(quiz.mode)[quiz.occurrenceId];
  const mistake = getMistakes(quiz.mode)[quiz.occurrenceId];
  if (mistake) mistake.latestCorrect = false;
  saveModeProgress(quiz.mode);
  openQuiz(quiz.occurrenceId, quiz.documentId);
  state.refreshAfterQuiz = true;
});

quizDialog.addEventListener("close", finishQuizClose);
new MutationObserver(() => {
  if (!quizDialog.open) finishQuizClose();
}).observe(quizDialog, { attributes: true, attributeFilter: ["open"] });
quizDialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  closeQuizDialog();
});

document.querySelector(".skip-link").addEventListener("click", (event) => {
  event.preventDefault();
  document.querySelector("#app").focus();
});

document.querySelector("#help-button").addEventListener("click", () => helpDialog.showModal());

document.querySelectorAll("[data-close-dialog]").forEach((button) => {
  button.addEventListener("click", () => {
    if (button.closest("#quiz-dialog")) closeQuizDialog();
    else button.closest("dialog").close();
  });
});

document.querySelector("#confirm-ok").addEventListener("click", () => {
  confirmDialog.close();
  confirmResolver?.(true);
  confirmResolver = null;
});

confirmDialog.addEventListener("close", () => {
  if (confirmResolver) {
    confirmResolver(false);
    confirmResolver = null;
  }
});

[quizDialog, helpDialog, confirmDialog].forEach((dialog) => {
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) {
      const rect = dialog.getBoundingClientRect();
      const inside = event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
      if (!inside) {
        if (dialog === quizDialog) closeQuizDialog();
        else dialog.close();
      }
    }
  });
});

window.addEventListener("hashchange", renderRoute);
syncRecitationState();
