(() => {
  const mount = document.getElementById("local-search");
  if (!mount) {
    return;
  }

  const LIMIT = 30;

  const input = document.createElement("input");
  input.type = "search";
  input.className = "local-search-input";
  input.placeholder = "搜索";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.disabled = true;
  input.setAttribute("aria-label", "搜索");

  const status = document.createElement("p");
  status.className = "local-search-status";
  status.setAttribute("aria-live", "polite");

  const results = document.createElement("div");
  results.className = "local-search-results";

  mount.replaceChildren(input, status, results);

  let pages = [];
  let timer = null;
  let composing = false;

  function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function buildRegex(terms) {
    const uniqueTerms = [...new Set(terms)].sort((a, b) => b.length - a.length);
    return new RegExp(uniqueTerms.map(escapeRegExp).join("|"), "gi");
  }

  function appendHighlighted(parent, text, regex) {
    let last = 0;
    for (const match of text.matchAll(regex)) {
      if (match.index > last) {
        parent.append(text.slice(last, match.index));
      }
      const mark = document.createElement("mark");
      mark.textContent = match[0];
      parent.append(mark);
      last = match.index + match[0].length;
    }
    if (last < text.length) {
      parent.append(text.slice(last));
    }
  }

  function makeSnippet(text, terms) {
    const trimmed = text.trim();
    if (!trimmed) {
      return "";
    }

    const lower = trimmed.toLocaleLowerCase();
    let position = -1;
    for (const term of terms) {
      const index = lower.indexOf(term);
      if (index !== -1 && (position === -1 || index < position)) {
        position = index;
      }
    }
    if (position === -1) {
      position = 0;
    }

    const radius = 80;
    let start = Math.max(0, position - radius);
    let end = Math.min(trimmed.length, position + radius);

    if (start > 0) {
      const space = trimmed.indexOf(" ", start);
      if (space !== -1 && space < position) {
        start = space + 1;
      }
    }
    if (end < trimmed.length) {
      const space = trimmed.lastIndexOf(" ", end);
      if (space !== -1 && space > position) {
        end = space;
      }
    }

    return `${start > 0 ? "…" : ""}${trimmed.slice(start, end).trim()}${end < trimmed.length ? "…" : ""}`;
  }

  function renderPage(page, terms, regex) {
    const result = document.createElement("div");
    result.className = "local-search-result";

    const link = document.createElement("a");
    link.className = "local-search-result-link";
    link.href = page.url;

    const title = document.createElement("span");
    title.className = "local-search-result-title";
    appendHighlighted(title, page.title || page.slug, regex);
    link.append(title);

    if (page.tag) {
      const tag = document.createElement("span");
      tag.className = "local-search-result-tag";
      tag.textContent = page.tag;
      link.append(tag);
    }

    const mapLink = document.createElement("a");
    mapLink.className = "local-search-result-map";
    mapLink.href = "./map/?node=" + encodeURIComponent(page.slug);
    mapLink.textContent = "进入地图";

    result.append(link, mapLink);

    const snippet = makeSnippet(page.text || "", terms);
    if (snippet) {
      const paragraph = document.createElement("p");
      paragraph.className = "local-search-result-snippet";
      appendHighlighted(paragraph, snippet, regex);
      result.append(paragraph);
    }

    return result;
  }

  function update() {
    const query = input.value.trim();
    if (!query) {
      status.textContent = "";
      results.replaceChildren();
      return;
    }

    const terms = query.toLocaleLowerCase().split(/\s+/u).filter(Boolean);
    if (!terms.length) {
      status.textContent = "";
      results.replaceChildren();
      return;
    }

    const regex = buildRegex(terms);
    const matches = [];

    for (const page of pages) {
      let score = 0;
      let matched = true;

      for (const term of terms) {
        const inTitle = page._title.includes(term);
        const inTag = page._tag.includes(term);
        const inSlug = page._slug.includes(term);
        const inText = page._text.includes(term);

        if (!inTitle && !inTag && !inSlug && !inText) {
          matched = false;
          break;
        }
        if (inTitle) score += 8;
        if (inTag) score += 4;
        if (inSlug) score += 2;
        if (inText) score += 1;
      }

      if (matched) {
        matches.push({ page, score });
      }
    }

    matches.sort(
      (a, b) =>
        b.score - a.score ||
        a.page.title.length - b.page.title.length ||
        a.page.slug.localeCompare(b.page.slug),
    );

    const visible = matches.slice(0, LIMIT);
    results.replaceChildren(...visible.map(({ page }) => renderPage(page, terms, regex)));

    if (matches.length === 0) {
      status.textContent = "没有找到结果";
    } else if (matches.length > LIMIT) {
      status.textContent = `仅显示前 ${LIMIT} 条，共 ${matches.length} 条`;
    } else {
      status.textContent = "";
    }
  }

  function scheduleUpdate() {
    clearTimeout(timer);
    timer = setTimeout(update, 80);
  }

  input.addEventListener("input", () => {
    if (!composing) {
      scheduleUpdate();
    }
  });
  input.addEventListener("compositionstart", () => {
    composing = true;
  });
  input.addEventListener("compositionend", () => {
    composing = false;
    scheduleUpdate();
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      input.value = "";
      update();
    }
  });

  (async () => {
    try {
      const response = await fetch("./search-index.json");
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = await response.json();
      pages = data.pages.map((page) => ({
        ...page,
        _title: page.title.toLocaleLowerCase(),
        _tag: (page.tag || "").toLocaleLowerCase(),
        _text: (page.text || "").toLocaleLowerCase(),
        _slug: (page.slug || "").toLocaleLowerCase(),
      }));
    } catch (error) {
      console.error("Failed to load the search index", error);
      status.textContent = "搜索索引加载失败";
      return;
    }

    input.disabled = false;
    input.focus();
  })();
})();
