"use strict";
const toggle = document.querySelector("#menu-toggle");
const menu = document.querySelector("#menu");
function setOpen(open) {
  toggle.setAttribute("aria-expanded", String(open));
  menu.classList.toggle("open", open);
}
if (toggle && menu) {
  toggle.addEventListener("click", () =>
    setOpen(!menu.classList.contains("open")),
  );
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && menu.classList.contains("open")) {
      setOpen(false);
      toggle.focus();
    }
  });
  document.addEventListener("click", (e) => {
    if (!toggle.contains(e.target)) setOpen(false);
  });
  document.addEventListener("focusin", (e) => {
    if (!menu.contains(e.target) && !toggle.contains(e.target)) setOpen(false);
  });
}
for (const input of document.querySelectorAll(".access input[type=password]")) {
  const wrap = document.createElement("span"),
    show = document.createElement("button");
  wrap.className = "secret-field";
  show.type = "button";
  show.textContent = "Show";
  show.setAttribute(
    "aria-label",
    "Show " + input.parentNode.textContent.trim().toLowerCase(),
  );
  input.before(wrap);
  wrap.append(input, show);
  show.onclick = () => {
    input.type = input.type === "password" ? "text" : "password";
    show.textContent = input.type === "password" ? "Show" : "Hide";
    show.setAttribute("aria-pressed", String(input.type === "text"));
  };
}
// One drawing surface. Never layer a finished still over the moving artwork.
const surface = document.querySelector("canvas.drawing");
if (surface) {
  const ctx = surface.getContext("2d"),
    art = document.createElement("video"),
    pause = document.querySelector("#motion");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let source,
    progress = 1,
    playing = false,
    fallback = false;
  function draw() {
    if (!source) return;
    const w = surface.clientWidth,
      h = surface.clientHeight,
      ratio = Math.min(devicePixelRatio, 2);
    if (!w || !h) return;
    const sw = source.videoWidth || source.naturalWidth,
      sh = source.videoHeight || source.naturalHeight;
    if (!sw || !sh) return;
    if (
      surface.width !== Math.round(w * ratio) ||
      surface.height !== Math.round(h * ratio)
    ) {
      surface.width = Math.round(w * ratio);
      surface.height = Math.round(h * ratio);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    if (progress < 1) {
      ctx.beginPath();
      ctx.rect(0, 0, (w * progress) / 2, h);
      ctx.rect(w - (w * progress) / 2, 0, (w * progress) / 2, h);
      ctx.clip();
    }
    if (w / h > 1.31) {
      const width = w * 1.225;
      ctx.drawImage(
        source,
        (w - width) / 2,
        -w * 0.009,
        width,
        (width * sh) / sw,
      );
    } else {
      const login = surface.closest(".identity");
      const width = w * (login ? 1.09 : w / h < 0.83 ? 1.32 : 1.23);
      const top = login
        ? 0
        : Math.min(h * 0.16, Math.max(42, h * 0.24 - w * 0.13));
      const lowerWidth = w * (login ? 1.09 : 1.18);
      // The roof begins above the last leaf on the opposite side.
      // Split each half in its own strip of empty background.
      for (const [side, cut] of [
        [0, 0.555],
        [1, 0.469],
      ]) {
        const split = Math.round(sh * cut),
          x = (side * sw) / 2;
        const upperHeight = Math.min((split * width) / sw, h * 0.53 - top);
        const bottomHeight = Math.min(
          ((sh - split) * lowerWidth) / sw,
          h * 0.455,
        );
        ctx.drawImage(
          source,
          x,
          0,
          sw / 2,
          split,
          (w - width) / 2 + (side * width) / 2,
          top,
          width / 2,
          upperHeight,
        );
        ctx.drawImage(
          source,
          x,
          split,
          sw / 2,
          sh - split,
          (w - lowerWidth) / 2 + (side * lowerWidth) / 2,
          h - bottomHeight,
          lowerWidth / 2,
          bottomHeight,
        );
      }
    }
    ctx.restore();
  }
  new ResizeObserver(draw).observe(surface);
  function tick() {
    if (!playing || fallback) return;
    draw();
    if (art.requestVideoFrameCallback) art.requestVideoFrameCallback(tick);
    else requestAnimationFrame(tick);
  }
  function useStill() {
    if (fallback) return;
    fallback = true;
    playing = false;
    if (pause) pause.hidden = true;
    const img = new Image();
    img.onload = () => {
      source = img;
      progress = reduced ? 1 : 0;
      if (reduced) {
        draw();
        return;
      }
      const start = performance.now() + 900;
      function reveal(now) {
        progress = Math.min(1, Math.max(0, (now - start) / 14000));
        draw();
        if (progress < 1) requestAnimationFrame(reveal);
      }
      requestAnimationFrame(reveal);
    };
    img.src = "/static/leaves.webp";
  }
  if (reduced) setTimeout(useStill, 1400);
  else {
    art.muted = true;
    art.playsInline = true;
    art.preload = "auto";
    art.onplaying = () => {
      if (fallback || playing) return;
      source = art;
      playing = true;
      if (pause) pause.hidden = false;
      tick();
    };
    art.onpause = () => {
      playing = false;
    };
    art.onended = () => {
      playing = false;
      draw();
      if (pause) pause.hidden = true;
    };
    art.onerror = useStill;
    if (pause)
      pause.onclick = () => {
        if (art.paused) art.play().catch(useStill);
        else art.pause();
        pause.textContent = art.paused ? "▷" : "Ⅱ";
        pause.title = art.paused ? "Play animation" : "Pause animation";
        pause.setAttribute("aria-label", pause.title);
      };
    art.src = "/static/leaves.mp4";
    setTimeout(() => {
      if (!fallback) art.play().catch(useStill);
    }, 1400);
  }
}
const feature = document.getElementById("feature");
if (feature) {
  try {
    const key = "wlc-highlight-" + feature.dataset.revision;
    if (!sessionStorage.getItem(key)) {
      feature.showModal();
      sessionStorage.setItem(key, "1");
    }
  } catch {
    feature.showModal();
  }
}

const sectionEditor = document.querySelector("#section form");
if (sectionEditor) {
  const demo = document.querySelector("#sample");
  const refresh = () => {
    const inputs = sectionEditor.elements;
    demo.className =
      "story " +
      (inputs.layout.value === "Burgundy"
        ? "wine"
        : inputs.layout.value === "Photo right"
          ? "reverse"
          : "");
    demo.querySelector("h2").textContent =
      inputs.heading.value || "Section preview";
    demo.querySelector("p").textContent = inputs.copy.value;
    demo.querySelector("strong").textContent = inputs.label.value;
  };
  sectionEditor.addEventListener("input", refresh);
  sectionEditor.elements.file.onchange = (e) => {
    const img = demo.querySelector("img");
    if (e.target.files[0]) {
      img.src = URL.createObjectURL(e.target.files[0]);
      img.hidden = false;
    }
  };
  refresh();
}
