(() => {
  "use strict";

  function addMapLink() {
    const heading = document.querySelector("article h1");
    if (!heading) {
      return;
    }

    const slugLink = heading.querySelector("a.slug");
    if (!slugLink) {
      return;
    }

    let path = slugLink.getAttribute("href") || "";
    path = path.split("#")[0].split("?")[0];
    path = path.replace(/^\.\//, "").replace(/^\/+/, "").replace(/\.html?$/i, "");

    let slug = path;
    try {
      slug = decodeURIComponent(path);
    } catch (error) {
      slug = path;
    }
    if (!slug) {
      return;
    }

    const titleHeader = heading.closest("header");
    if (!titleHeader || titleHeader.querySelector("a.map-link")) {
      return;
    }

    const mapLink = document.createElement("a");
    mapLink.className = "map-link";
    mapLink.href = "./map/?node=" + encodeURIComponent(slug);
    mapLink.textContent = "地图";
    mapLink.title = "打开地图";
    mapLink.setAttribute("aria-label", "打开地图");

    heading.after(mapLink);
    titleHeader.classList.add("has-map-link");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", addMapLink, { once: true });
  } else {
    addMapLink();
  }
})();
