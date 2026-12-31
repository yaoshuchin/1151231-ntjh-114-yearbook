(() => {
  "use strict";

  const ACCESS_HASH = "3c241d2674142a5f160c29ede81c822e8a834b88c254dff24c0ed4eb313970a7";
  const SESSION_KEY = "ntjh_114_yearbook_verified";

  // Pure-JS SHA-256 fallback (works in both https and local file:// contexts)
  function sha256Fallback(ascii) {
    function rightRotate(value, amount) {
      return (value >>> amount) | (value << (32 - amount));
    }
    const maxWord = Math.pow(2, 32);
    let result = "";
    const words = [];
    const asciiBitLength = ascii.length * 8;
    const hash = [];
    const k = [];
    let primeCounter = 0;
    const isComposite = {};
    for (let candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
        hash[primeCounter] = (Math.pow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (Math.pow(candidate, 1 / 3) * maxWord) | 0;
      }
    }
    ascii += "\x80";
    while ((ascii.length % 64) - 56) ascii += "\x00";
    for (let i = 0; i < ascii.length; i++) {
      const j = ascii.charCodeAt(i);
      words[i >> 2] |= j << (((3 - i) % 4) * 8);
    }
    words[words.length] = (asciiBitLength / maxWord) | 0;
    words[words.length] = asciiBitLength;

    for (let j = 0; j < words.length; ) {
      const w = words.slice(j, (j += 16));
      const oldHash = hash.slice(0);
      for (let i = 0; i < 64; i++) {
        const w15 = w[i - 15], w2 = w[i - 2];
        const a = hash[0], e = hash[4];
        const temp1 =
          hash[7] +
          (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
          ((e & hash[5]) ^ (~e & hash[6])) +
          k[i] +
          (w[i] =
            i < 16
              ? w[i]
              : (w[i - 16] +
                  (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                  w[i - 7] +
                  (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
                0);
        const temp2 =
          (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
          ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash[7] = hash[6];
        hash[6] = hash[5];
        hash[5] = hash[4];
        hash[4] = (hash[3] + temp1) | 0;
        hash[3] = hash[2];
        hash[2] = hash[1];
        hash[1] = hash[0];
        hash[0] = (temp1 + temp2) | 0;
      }
      for (let i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }
    for (let i = 0; i < 8; i++) {
      for (let j = 3; j + 1; j--) {
        const b = (hash[i] >> (j * 8)) & 255;
        result += (b < 16 ? "0" : "") + b.toString(16);
      }
    }
    return result;
  }

  async function hashText(text) {
    if (window.crypto && window.crypto.subtle) {
      const buf = await window.crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(text)
      );
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    }
    return sha256Fallback(text);
  }

  // DOM References
  const authGate = document.getElementById("auth-gate");
  const authForm = document.getElementById("auth-form");
  const authInput = document.getElementById("auth-input");
  const authError = document.getElementById("auth-error");
  const togglePwBtn = document.getElementById("toggle-pw");
  const appEl = document.getElementById("app");
  const lockBtn = document.getElementById("lock-btn");

  let appInitialized = false;
  let allIndexedPhotos = []; // Flat index for global search

  // Lightbox state
  const lb = {
    el: document.getElementById("lightbox"),
    stage: document.getElementById("lb-stage"),
    canvas: document.getElementById("lb-canvas"),
    img: document.getElementById("lb-img"),
    spinner: document.getElementById("lb-spinner"),
    chapter: document.getElementById("lb-chapter"),
    counter: document.getElementById("lb-counter"),
    caption: document.getElementById("lb-caption"),
    zoomReset: document.getElementById("lb-zoom-reset"),
    download: document.getElementById("lb-download"),
    slideshowBtn: document.getElementById("lb-slideshow"),
    items: [],
    index: 0,
    scale: 1,
    tx: 0,
    ty: 0,
    dragging: false,
    startX: 0,
    startY: 0,
    touchStartX: 0,
    slideshowTimer: null
  };

  function showApp() {
    authGate.classList.add("hidden");
    appEl.classList.remove("hidden");
    if (!appInitialized) {
      initYearbook();
      appInitialized = true;
    }
  }

  function lockApp() {
    sessionStorage.removeItem(SESSION_KEY);
    closeLightbox();
    appEl.classList.add("hidden");
    authGate.classList.remove("hidden");
    authInput.value = "";
    authError.textContent = "";
    authInput.focus();
  }

  togglePwBtn.addEventListener("click", () => {
    const isPw = authInput.type === "password";
    authInput.type = isPw ? "text" : "password";
    authInput.focus();
  });

  authForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const val = authInput.value.trim();
    if (!val) return;
    const digest = await hashText(val);
    if (digest === ACCESS_HASH) {
      sessionStorage.setItem(SESSION_KEY, "1");
      authError.textContent = "";
      showApp();
    } else {
      authError.textContent = "密碼不正確，請重新輸入";
      const card = authGate.querySelector(".auth-card");
      card.classList.remove("shake");
      void card.offsetWidth;
      card.classList.add("shake");
      authInput.select();
    }
  });

  lockBtn.addEventListener("click", lockApp);

  // Check existing session
  if (sessionStorage.getItem(SESSION_KEY) === "1") {
    showApp();
  }

  // ==================== Render Yearbook ====================
  function initYearbook() {
    const data = window.YEARBOOK_DATA;
    if (!data) return;

    // 1. Hero Stats
    const statsEl = document.getElementById("hero-stats");
    const staffCount = data.staffGroups.reduce((s, g) => s + g.photos.length, 0);
    const evCount = data.eveningSections.reduce((s, g) => s + g.photos.length, 0);
    statsEl.innerHTML = `
      <div class="stat-chip"><strong>${data.meta.totalPhotos}</strong><span>精選高畫質照片</span></div>
      <div class="stat-chip"><strong>${data.activities.length}</strong><span>校園活動主題</span></div>
      <div class="stat-chip"><strong>${staffCount}</strong><span>師長與處室紀錄</span></div>
      <div class="stat-chip"><strong>${evCount}</strong><span>進修部專頁照片</span></div>
    `;

    // 2. Cover Showcase
    const coverImg = document.getElementById("cover-img");
    const coverStage = document.getElementById("cover-stage");
    const coverTabs = document.querySelectorAll(".cover-tab");
    const coverList = [
      { ...data.covers.front, chapter: "封面設計" },
      { ...data.covers.back, chapter: "封底設計" },
      { ...data.covers.spread, chapter: "封面與封底展開" }
    ];
    let currentCoverKey = "front";

    function setCover(key) {
      currentCoverKey = key;
      const item = data.covers[key];
      coverImg.src = item.src;
      coverImg.alt = item.caption;
      coverTabs.forEach((btn) => btn.classList.toggle("active", btn.dataset.cover === key));
    }
    setCover("front");

    coverTabs.forEach((btn) => {
      btn.addEventListener("click", () => setCover(btn.dataset.cover));
    });

    const openCoverLb = () => {
      const idx = currentCoverKey === "front" ? 0 : currentCoverKey === "back" ? 1 : 2;
      openLightbox(coverList, idx);
    };
    coverStage.addEventListener("click", openCoverLb);
    coverStage.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openCoverLb();
      }
    });

    // Back cover closing section
    const backCoverImg = document.getElementById("back-cover-img");
    backCoverImg.src = data.covers.back.src;
    const backTrigger = document.getElementById("back-cover-trigger");
    backTrigger.addEventListener("click", () => openLightbox(coverList, 1));
    backTrigger.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openLightbox(coverList, 1);
      }
    });

    // 3. School History
    const historyEl = document.getElementById("history-content");
    historyEl.innerHTML = data.history.map((p) => `<p>${escapeHtml(p)}</p>`).join("");

    // 4. Blessings
    const blessingsGrid = document.getElementById("blessings-grid");
    const blessingPhotos = data.blessings.map((b) => ({
      ...b.photo,
      caption: `${b.role} — ${b.name}`,
      chapter: "卷首祝福語"
    }));
    allIndexedPhotos.push(...blessingPhotos);

    blessingsGrid.innerHTML = "";
    data.blessings.forEach((b, idx) => {
      const card = document.createElement("article");
      card.className = "blessing-card";
      card.innerHTML = `
        <div class="blessing-photo" role="button" tabindex="0" aria-label="放大檢視 ${escapeHtml(b.name)}">
          <img src="${b.photo.thumb}" alt="${escapeHtml(b.name)}" loading="lazy" />
        </div>
        <div class="blessing-body">
          <span class="blessing-role">${escapeHtml(b.role)}</span>
          <blockquote class="blessing-quote">${escapeHtml(b.quote)}</blockquote>
          <div class="blessing-author">${escapeHtml(b.name)}</div>
          <div class="blessing-date">${escapeHtml(b.date)}</div>
        </div>
      `;
      const photoBtn = card.querySelector(".blessing-photo");
      photoBtn.addEventListener("click", () => openLightbox(blessingPhotos, idx));
      photoBtn.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openLightbox(blessingPhotos, idx);
        }
      });
      blessingsGrid.appendChild(card);
    });

    // 5. All-Staff Group Photos
    const allStaffGrid = document.getElementById("allstaff-grid");
    const allStaffList = data.allStaff.map((p, i) => ({
      ...p,
      caption: i === 0 ? "全校教職員合照（一）" : "全校教職員合照（二）",
      chapter: "全校教職員合照"
    }));
    allIndexedPhotos.push(...allStaffList);

    allStaffGrid.innerHTML = "";
    allStaffList.forEach((p, idx) => {
      const card = document.createElement("div");
      card.className = "wide-photo-card";
      card.tabIndex = 0;
      card.setAttribute("role", "button");
      card.innerHTML = `
        <img src="${p.thumb}" alt="${escapeHtml(p.caption)}" loading="lazy" />
        <div class="wide-photo-caption">
          <span>${escapeHtml(p.caption)}</span>
          <span class="zoom-tag">點擊放大</span>
        </div>
      `;
      card.addEventListener("click", () => openLightbox(allStaffList, idx));
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openLightbox(allStaffList, idx);
        }
      });
      allStaffGrid.appendChild(card);
    });

    // 6. Activities Chapter
    renderFilterableChapter({
      sections: data.activities,
      pillsEl: document.getElementById("activity-pills"),
      containerEl: document.getElementById("activities-container"),
      mode: "activity"
    });

    // 7. Staff Chapter
    renderFilterableChapter({
      sections: data.staffGroups,
      pillsEl: document.getElementById("staff-pills"),
      containerEl: document.getElementById("staff-container"),
      mode: "staff"
    });

    // 8. Evening School Chapter
    renderFilterableChapter({
      sections: data.eveningSections,
      pillsEl: document.getElementById("evening-pills"),
      containerEl: document.getElementById("evening-container"),
      mode: "evening"
    });

    // 9. Search, Mobile Menu, Scroll Spy & Back-to-top
    setupSearch();
    setupNavigation();
  }

  function renderFilterableChapter({ sections, pillsEl, containerEl, mode }) {
    let activeId = "all";

    // Index photos for search
    sections.forEach((sec) => {
      sec.photos.forEach((p) => {
        allIndexedPhotos.push({
          ...p,
          chapter: sec.title,
          searchText: `${sec.title} ${p.caption} ${p.origName}`.toLowerCase()
        });
      });
    });

    function buildPills() {
      pillsEl.innerHTML = "";
      const allBtn = document.createElement("button");
      allBtn.type = "button";
      allBtn.className = "pill-btn" + (activeId === "all" ? " active" : "");
      allBtn.textContent = `全部 (${sections.reduce((s, x) => s + x.photos.length, 0)})`;
      allBtn.addEventListener("click", () => {
        activeId = "all";
        buildPills();
        renderBlocks();
      });
      pillsEl.appendChild(allBtn);

      sections.forEach((sec) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "pill-btn" + (activeId === sec.id ? " active" : "");
        btn.textContent = `${sec.title} (${sec.photos.length})`;
        btn.addEventListener("click", () => {
          activeId = sec.id;
          buildPills();
          renderBlocks();
        });
        pillsEl.appendChild(btn);
      });
    }

    function renderBlocks() {
      containerEl.innerHTML = "";
      const visible = activeId === "all" ? sections : sections.filter((s) => s.id === activeId);

      visible.forEach((sec) => {
        const block = document.createElement("div");
        block.className = "album-block";
        block.id = `album-${sec.id}`;

        const listForLb = sec.photos.map((p) => ({ ...p, chapter: sec.title }));

        const headerHtml = `
          <div class="album-header">
            <div class="album-header-left">
              ${sec.page ? `<span class="page-badge">${escapeHtml(sec.page)}</span>` : ""}
              <h3>${escapeHtml(sec.title)}</h3>
              ${sec.subtitle ? `<span class="album-sub">${escapeHtml(sec.subtitle)}</span>` : ""}
            </div>
            <span class="album-count">${sec.photos.length} 張照片</span>
          </div>
        `;
        block.innerHTML = headerHtml;

        if (mode === "staff") {
          // Separate office group photos from individual portraits
          const groupPhotos = [];
          const portraits = [];
          listForLb.forEach((p, idx) => {
            if (p.isGroup) groupPhotos.push({ p, idx });
            else portraits.push({ p, idx });
          });

          if (groupPhotos.length > 0) {
            const bannerWrap = document.createElement("div");
            bannerWrap.className = "staff-group-banner";
            groupPhotos.forEach(({ p, idx }) => {
              const card = document.createElement("div");
              card.className = "wide-photo-card";
              card.tabIndex = 0;
              card.setAttribute("role", "button");
              card.innerHTML = `
                <img src="${p.thumb}" alt="${escapeHtml(sec.title + ' ' + p.caption)}" loading="lazy" />
                <div class="wide-photo-caption">
                  <span>${escapeHtml(sec.title)}・${escapeHtml(p.caption)}</span>
                  <span class="zoom-tag">點擊放大</span>
                </div>
              `;
              card.addEventListener("click", () => openLightbox(listForLb, idx));
              card.addEventListener("keydown", (e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  openLightbox(listForLb, idx);
                }
              });
              bannerWrap.appendChild(card);
            });
            block.appendChild(bannerWrap);
          }

          const grid = document.createElement("div");
          grid.className = "staff-grid";
          portraits.forEach(({ p, idx }) => {
            const card = document.createElement("div");
            card.className = "staff-card";
            card.tabIndex = 0;
            card.setAttribute("role", "button");
            card.innerHTML = `
              <div class="staff-thumb-wrap">
                <img src="${p.thumb}" alt="${escapeHtml(p.caption)}" loading="lazy" />
              </div>
              <div class="staff-info">
                <div class="staff-name">${escapeHtml(p.caption)}</div>
              </div>
            `;
            card.addEventListener("click", () => openLightbox(listForLb, idx));
            card.addEventListener("keydown", (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                openLightbox(listForLb, idx);
              }
            });
            grid.appendChild(card);
          });
          block.appendChild(grid);
        } else {
          const grid = document.createElement("div");
          grid.className = "photo-grid";
          listForLb.forEach((p, idx) => {
            const card = createPhotoCard(p, () => openLightbox(listForLb, idx));
            grid.appendChild(card);
          });
          block.appendChild(grid);
        }

        containerEl.appendChild(block);
      });
    }

    buildPills();
    renderBlocks();
  }

  function createPhotoCard(p, onClick) {
    const card = document.createElement("div");
    card.className = "photo-card";
    card.tabIndex = 0;
    card.setAttribute("role", "button");
    card.innerHTML = `
      <div class="photo-thumb-wrap">
        <img src="${p.thumb}" alt="${escapeHtml(p.caption)}" loading="lazy" />
      </div>
      <div class="photo-caption" title="${escapeHtml(p.caption)}">${escapeHtml(p.caption)}</div>
    `;
    card.addEventListener("click", onClick);
    card.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onClick();
      }
    });
    return card;
  }

  // ==================== Search ====================
  function setupSearch() {
    const input = document.getElementById("search-input");
    const clearBtn = document.getElementById("search-clear");
    const closeBtn = document.getElementById("close-search-btn");
    const mainEl = document.getElementById("yearbook-main");
    const resSection = document.getElementById("search-results-section");
    const resTitle = document.getElementById("search-results-title");
    const resGrid = document.getElementById("search-results-grid");
    const emptyEl = document.getElementById("search-empty");

    function runSearch() {
      const q = input.value.trim().toLowerCase();
      clearBtn.classList.toggle("hidden", !q);
      if (!q) {
        resSection.classList.add("hidden");
        mainEl.classList.remove("hidden");
        return;
      }

      const matches = allIndexedPhotos.filter((item) => {
        const hay = item.searchText || `${item.chapter} ${item.caption}`.toLowerCase();
        return hay.includes(q);
      });

      mainEl.classList.add("hidden");
      resSection.classList.remove("hidden");
      resTitle.textContent = `搜尋「${input.value.trim()}」找到 ${matches.length} 張照片`;
      resGrid.innerHTML = "";
      emptyEl.classList.toggle("hidden", matches.length > 0);

      matches.forEach((p, idx) => {
        const card = createPhotoCard(
          { ...p, caption: `[${p.chapter}] ${p.caption}` },
          () => openLightbox(matches, idx)
        );
        resGrid.appendChild(card);
      });
    }

    function clearSearch() {
      input.value = "";
      runSearch();
    }

    input.addEventListener("input", runSearch);
    clearBtn.addEventListener("click", clearSearch);
    closeBtn.addEventListener("click", clearSearch);
  }

  // ==================== Navigation & Back to Top ====================
  function setupNavigation() {
    const menuBtn = document.getElementById("mobile-menu-btn");
    const mobileNav = document.getElementById("mobile-nav");
    const backToTop = document.getElementById("back-to-top");

    menuBtn.addEventListener("click", () => {
      const isHidden = mobileNav.classList.toggle("hidden");
      menuBtn.setAttribute("aria-expanded", String(!isHidden));
    });

    mobileNav.querySelectorAll("a").forEach((a) => {
      a.addEventListener("click", () => {
        mobileNav.classList.add("hidden");
        menuBtn.setAttribute("aria-expanded", "false");
      });
    });

    window.addEventListener("scroll", () => {
      backToTop.classList.toggle("hidden", window.scrollY < 500);
    }, { passive: true });

    backToTop.addEventListener("click", () => {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  // ==================== Lightbox with Zoom & Pan ====================
  function openLightbox(items, startIndex) {
    lb.items = items;
    lb.index = startIndex;
    lb.el.classList.remove("hidden");
    document.body.style.overflow = "hidden";
    renderLightboxSlide();
  }

  function closeLightbox() {
    stopSlideshow();
    lb.el.classList.add("hidden");
    document.body.style.overflow = "";
    resetZoom();
  }

  function resetZoom() {
    lb.scale = 1;
    lb.tx = 0;
    lb.ty = 0;
    applyTransform();
  }

  function applyTransform() {
    lb.img.style.transform = `translate(${lb.tx}px, ${lb.ty}px) scale(${lb.scale})`;
    lb.zoomReset.textContent = `${Math.round(lb.scale * 100)}%`;
    lb.canvas.classList.toggle("zoomed", lb.scale > 1);
  }

  function zoomBy(delta) {
    lb.scale = Math.min(4, Math.max(1, +(lb.scale + delta).toFixed(2)));
    if (lb.scale === 1) {
      lb.tx = 0;
      lb.ty = 0;
    }
    applyTransform();
  }

  function renderLightboxSlide() {
    resetZoom();
    const item = lb.items[lb.index];
    if (!item) return;

    lb.chapter.textContent = item.chapter || "畢業紀念冊";
    lb.counter.textContent = `${lb.index + 1} / ${lb.items.length}`;
    lb.caption.textContent = item.caption || "";
    lb.download.href = item.src;
    lb.download.download = (item.caption || "photo") + ".jpg";

    lb.spinner.classList.remove("hidden");
    lb.img.style.opacity = "0.25";
    lb.img.onload = () => {
      lb.spinner.classList.add("hidden");
      lb.img.style.opacity = "1";
    };
    lb.img.src = item.src;
    lb.img.alt = item.caption || "";

    // Preload adjacent slides
    const nextItem = lb.items[(lb.index + 1) % lb.items.length];
    if (nextItem) { const pre = new Image(); pre.src = nextItem.src; }
  }

  function nextSlide() {
    if (!lb.items.length) return;
    lb.index = (lb.index + 1) % lb.items.length;
    renderLightboxSlide();
  }

  function prevSlide() {
    if (!lb.items.length) return;
    lb.index = (lb.index - 1 + lb.items.length) % lb.items.length;
    renderLightboxSlide();
  }

  function toggleSlideshow() {
    if (lb.slideshowTimer) {
      stopSlideshow();
    } else {
      lb.slideshowBtn.classList.add("active");
      lb.slideshowTimer = setInterval(nextSlide, 4000);
    }
  }

  function stopSlideshow() {
    if (lb.slideshowTimer) {
      clearInterval(lb.slideshowTimer);
      lb.slideshowTimer = null;
      lb.slideshowBtn.classList.remove("active");
    }
  }

  document.getElementById("lb-close").addEventListener("click", closeLightbox);
  document.getElementById("lb-prev").addEventListener("click", prevSlide);
  document.getElementById("lb-next").addEventListener("click", nextSlide);
  document.getElementById("lb-zoom-in").addEventListener("click", () => zoomBy(0.5));
  document.getElementById("lb-zoom-out").addEventListener("click", () => zoomBy(-0.5));
  lb.zoomReset.addEventListener("click", resetZoom);
  lb.slideshowBtn.addEventListener("click", toggleSlideshow);

  // Double-click to toggle zoom
  lb.canvas.addEventListener("dblclick", () => {
    if (lb.scale > 1) resetZoom();
    else zoomBy(1.2);
  });

  // Mouse wheel zoom
  lb.canvas.addEventListener("wheel", (e) => {
    if (lb.el.classList.contains("hidden")) return;
    e.preventDefault();
    zoomBy(e.deltaY < 0 ? 0.25 : -0.25);
  }, { passive: false });

  // Pan when zoomed
  lb.canvas.addEventListener("pointerdown", (e) => {
    if (lb.scale <= 1) return;
    lb.dragging = true;
    lb.startX = e.clientX - lb.tx;
    lb.startY = e.clientY - lb.ty;
    lb.canvas.classList.add("dragging");
    lb.canvas.setPointerCapture(e.pointerId);
  });

  lb.canvas.addEventListener("pointermove", (e) => {
    if (!lb.dragging) return;
    lb.tx = e.clientX - lb.startX;
    lb.ty = e.clientY - lb.startY;
    applyTransform();
  });

  const endDrag = () => {
    lb.dragging = false;
    lb.canvas.classList.remove("dragging");
  };
  lb.canvas.addEventListener("pointerup", endDrag);
  lb.canvas.addEventListener("pointercancel", endDrag);

  // Touch swipe on mobile when not zoomed
  lb.stage.addEventListener("touchstart", (e) => {
    if (lb.scale > 1 || e.touches.length !== 1) return;
    lb.touchStartX = e.touches[0].clientX;
  }, { passive: true });

  lb.stage.addEventListener("touchend", (e) => {
    if (lb.scale > 1 || !lb.touchStartX) return;
    const dx = e.changedTouches[0].clientX - lb.touchStartX;
    lb.touchStartX = 0;
    if (Math.abs(dx) > 50) {
      if (dx < 0) nextSlide();
      else prevSlide();
    }
  }, { passive: true });

  // Click backdrop to close (only when not zoomed and clicking directly on canvas)
  lb.canvas.addEventListener("click", (e) => {
    if (e.target === lb.canvas && lb.scale === 1) closeLightbox();
  });

  // Keyboard shortcuts
  document.addEventListener("keydown", (e) => {
    if (lb.el.classList.contains("hidden")) return;
    if (e.key === "Escape") closeLightbox();
    else if (e.key === "ArrowRight") nextSlide();
    else if (e.key === "ArrowLeft") prevSlide();
    else if (e.key === "+" || e.key === "=") zoomBy(0.5);
    else if (e.key === "-") zoomBy(-0.5);
    else if (e.key === "0") resetZoom();
  });

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
})();
