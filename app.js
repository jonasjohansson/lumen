// Lumen Studio: one image or video, two text blocks, every social media format.
// All layout is in each format's own pixel space; previews are the same drawing scaled down.
// A video exports as one MP4 per format, re-encoded frame by frame in the browser (WebCodecs).

// Sizes current as of October 2026. Instagram's profile grid is 3:4 since 2025, so 1080×1440
// shows uncropped in both feed and grid; 4:5 is still the most common feed size (Facebook too).
const FORMATS = [
  { id: "post34", name: "Post 3:4",     w: 1080, h: 1440 },   // Instagram feed and grid
  { id: "post45", name: "Post 4:5",     w: 1080, h: 1350 },   // Instagram and Facebook feed
  { id: "square", name: "Square",       w: 1080, h: 1080 },
  { id: "story",  name: "Story 9:16",   w: 1080, h: 1920, safeTop: 250, safeBottom: 340 },   // story and reel
  { id: "event",  name: "FB event",     w: 1920, h: 1005 },
  { id: "link",   name: "Link preview", w: 1200, h: 630 },
  { id: "wide",   name: "Wide 16:9",    w: 1920, h: 1080 },
];

// Measured from the Lumen Project Instagram posts, in px at 1080 on the short side.
const TYPE = { size: 56, lineHeight: 1.04, tracking: 0.03, marginX: 50, marginY: 88 };
const EMPTY_BG = "#111111";
const MAX_SOURCE = 6000;   // longest side kept for export (3× story is 3240×5760)
const MAX_PREVIEW = 1600;  // longest side used for the live previews
const STORE_KEY = "lumen-studio-v2";
// Video export: Mediabunny reads the clip and writes H.264 MP4 through WebCodecs; loaded on first use.
// Every MP4 stays inside Meta's Instagram video spec (Reel and Story specifications, checked December 2026):
// at most 1920 px wide, 23–60 fps, at most 25 Mbps, AAC at most 48 kHz in 1 or 2 channels, no edit lists.
const MEDIABUNNY = "https://cdn.jsdelivr.net/npm/mediabunny@1.66.6/+esm";
const MAX_VIDEO_RES = 1440;     // 2160 would make a 1080-wide format 2160 px wide; 1440 keeps every ratio exact
const MAX_VIDEO_WIDTH = 1920;   // Instagram's limit, which caps the formats wider than 1080 (FB event, Wide 16:9)
const COMMON_RATES = [24000 / 1001, 24, 25, 30000 / 1001, 30, 48, 50, 60000 / 1001, 60];

const DEFAULTS = {
  top: "LUMEN\nPROJECT\n//",
  bottom: "",
  color: "#f2c12e",
  weight: "600",
  size: 100,
  margin: 100,
  upper: true,
  brightness: 100,
  contrast: 100,
  fileType: "jpeg",
  res: "1440",
  sound: true,
  enabled: { post34: true, post45: true, square: false, story: true, event: false, link: false, wide: false },
};

const $ = (id) => document.getElementById(id);
const state = load();
const views = {};          // per format: { fx, fy, zoom } — image point at frame centre, zoom ≥ 1
const cards = {};          // per format: { el, frame, canvas, size }
let image = null;          // image: { kind, full, small, w, h, name, srcW }; video: { kind, el, file, w, h, srcW, duration, name }
let processed = { key: "", small: null };
let thumbUrl = null;

// Canvas filters draw brightness and contrast on video frames as they are painted; browsers without
// them (Safari) get the same lookup table the photos use, applied to the finished frame.
const CANVAS_FILTER = "filter" in document.createElement("canvas").getContext("2d");

FORMATS.forEach((f) => (views[f.id] = { fx: 0.5, fy: 0.5, zoom: 1 }));

// ---------------------------------------------------------------- state

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
    if (!["400", "600", "700"].includes(saved.weight)) delete saved.weight;   // the DIN kit has no 500 (Barlow Medium)
    return { ...DEFAULTS, ...saved, enabled: { ...DEFAULTS.enabled, ...(saved.enabled || {}) } };
  } catch {
    return structuredClone(DEFAULTS);
  }
}

function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch {}
}

// ---------------------------------------------------------------- image and video

function isVideoFile(file) {
  return file.type.startsWith("video/") || /\.(mov|mp4|m4v|webm)$/i.test(file.name);
}

function isMediaFile(file) {
  return file.type.startsWith("image/") || isVideoFile(file);
}

function loadFile(file) {
  if (!file) return;
  if (isVideoFile(file)) return loadVideo(file);
  return loadImage(file);
}

async function loadImage(file) {
  if (!file || !file.type.startsWith("image/")) return;
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    URL.revokeObjectURL(url);
    $("dropText").textContent = "Couldn't read that image (HEIC? Try a JPG or PNG)";
    return;
  }
  const full = scaledCopy(img, MAX_SOURCE);
  const srcW = img.naturalWidth;
  if (image?.kind === "video") stopVideo();
  image = { kind: "image", full, small: scaledCopy(full, MAX_PREVIEW), w: full.width, h: full.height, name: file.name, srcW };
  mediaLoaded(url);
}

// The clip plays muted and looped in the drop zone; the previews paint its current frame.
async function loadVideo(file) {
  const url = URL.createObjectURL(file);
  const v = document.createElement("video");
  v.className = "drop__thumb";
  v.id = "thumbVideo";
  v.muted = true;
  v.loop = true;
  v.playsInline = true;
  v.preload = "auto";
  const ready = new Promise((resolve, reject) => {
    v.addEventListener("loadeddata", resolve, { once: true });
    v.addEventListener("error", reject, { once: true });
  });
  v.src = url;
  try {
    await ready;
  } catch {
    URL.revokeObjectURL(url);
    $("dropText").textContent = "Couldn't play that video here (try an MP4, or Chrome)";
    return;
  }
  if (image?.kind === "video") stopVideo();
  $("thumbVideo").replaceWith(v);
  image = { kind: "video", el: v, file, w: v.videoWidth, h: v.videoHeight, srcW: v.videoWidth, duration: v.duration, name: file.name };
  mediaLoaded(url);
  if (v.duration < 3) note("Instagram takes videos from 3 seconds; this one is shorter.");
  else if (v.duration > 60) note("Over 60 seconds: too long for one Instagram story, fine as a reel or post.");
  v.play().catch(() => {});
  watchVideo();
}

function stopVideo() {
  const v = $("thumbVideo");
  v.pause();
  v.removeAttribute("src");
  v.load();
}

function mediaLoaded(url) {
  processed = { key: "", small: null };
  FORMATS.forEach((f) => (views[f.id] = { fx: 0.5, fy: 0.5, zoom: 1 }));
  if (thumbUrl && thumbUrl !== url) URL.revokeObjectURL(thumbUrl);
  thumbUrl = url;
  const video = image.kind === "video";
  if (video) $("thumb").removeAttribute("src");
  else $("thumb").src = url;
  $("drop").classList.add("has-image");
  document.body.classList.add("has-image");
  $("dropText").textContent = video ? "Replace video" : "Replace image";
  $("mediaRow").hidden = false;
  note("");
  syncMode();
  render();
}

function clearImage() {
  if (image?.kind === "video") stopVideo();
  image = null;
  processed = { key: "", small: null };
  if (thumbUrl) URL.revokeObjectURL(thumbUrl);
  thumbUrl = null;
  $("thumb").removeAttribute("src");
  $("drop").classList.remove("has-image");
  document.body.classList.remove("has-image");
  $("dropText").textContent = "Drop an image or video, click to choose, or paste";
  $("mediaRow").hidden = true;
  $("file").value = "";
  note("");
  syncMode();
  render();
}

// Repaint the previews whenever the playing clip shows a new frame.
let watching = false;

function watchVideo() {
  if (watching) return;
  watching = true;
  let last = -1;
  const step = () => {
    if (image?.kind !== "video") {
      watching = false;
      return;
    }
    const t = image.el.currentTime;
    if (t !== last) {
      last = t;
      render();
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function note(text) {
  $("note").textContent = text;
  $("note").hidden = !text;
}

function scaledCopy(src, max) {
  const sw = src.naturalWidth || src.width, sh = src.naturalHeight || src.height;
  const k = Math.min(1, max / Math.max(sw, sh));
  const c = document.createElement("canvas");
  c.width = Math.round(sw * k);
  c.height = Math.round(sh * k);
  const ctx = c.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

// Brightness and contrast, done on pixels so every browser exports the same thing.
function filterKey() {
  return `${state.brightness}|${state.contrast}`;
}

function isNeutral() {
  return +state.brightness === 100 && +state.contrast === 100;
}

function applyFilters(src) {
  if (isNeutral()) return src;
  const c = document.createElement("canvas");
  c.width = src.width;
  c.height = src.height;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(src, 0, 0);
  applyLut(ctx, c.width, c.height);
  return c;
}

function applyLut(ctx, w, h) {
  const data = ctx.getImageData(0, 0, w, h);
  const px = data.data;
  const b = state.brightness / 100, k = state.contrast / 100;
  const lut = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) lut[i] = (i * b - 128) * k + 128;
  for (let i = 0; i < px.length; i += 4) {
    px[i] = lut[px[i]];
    px[i + 1] = lut[px[i + 1]];
    px[i + 2] = lut[px[i + 2]];
  }
  ctx.putImageData(data, 0, 0);
}

function cssFilter() {
  return `brightness(${state.brightness / 100}) contrast(${state.contrast / 100})`;
}

function previewSource() {
  if (image.kind === "video") return image.el;
  const key = filterKey();
  if (processed.key !== key) processed = { key, small: applyFilters(image.small) };
  return processed.small;
}

// ---------------------------------------------------------------- layout + drawing

function coverScale(fmt) {
  return Math.max(fmt.w / image.w, fmt.h / image.h);
}

// Keep the image covering the frame; returns its placement in format pixels.
function place(fmt, view) {
  const s = coverScale(fmt) * view.zoom;
  const dw = image.w * s, dh = image.h * s;
  const x = clamp(fmt.w / 2 - view.fx * dw, fmt.w - dw, 0);
  const y = clamp(fmt.h / 2 - view.fy * dh, fmt.h - dh, 0);
  view.fx = (fmt.w / 2 - x) / dw;
  view.fy = (fmt.h / 2 - y) / dh;
  return { x, y, dw, dh };
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

function lines(text) {
  const t = text.replace(/\s+$/, "");
  if (!t) return [];
  return (state.upper ? t.toUpperCase() : t).split("\n");
}

function fontSpec(px) {
  return `${state.weight} ${px}px din-2014, "Helvetica Neue", Arial, sans-serif`;
}

function draw(ctx, fmt, source) {
  ctx.fillStyle = EMPTY_BG;
  ctx.fillRect(0, 0, fmt.w, fmt.h);

  if (image && source) {
    const p = place(fmt, views[fmt.id]);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    const grade = image.kind === "video" && !isNeutral();   // photos arrive already graded
    if (grade && CANVAS_FILTER) ctx.filter = cssFilter();
    if (typeof source.draw === "function") source.draw(ctx, p.x, p.y, p.dw, p.dh);   // a decoded export frame
    else ctx.drawImage(source, p.x, p.y, p.dw, p.dh);
    if (grade && CANVAS_FILTER) ctx.filter = "none";
    else if (grade) applyLut(ctx, ctx.canvas.width, ctx.canvas.height);
  }

  const u = Math.min(fmt.w, fmt.h) / 1080;
  const m = state.margin / 100;
  const fs = TYPE.size * u * (state.size / 100);
  const lh = fs * TYPE.lineHeight;
  const mx = TYPE.marginX * u * m;
  const top = Math.max(TYPE.marginY * u * m, fmt.safeTop || 0);
  const bottom = Math.max(TYPE.marginY * u * m, fmt.safeBottom || 0);

  ctx.font = fontSpec(fs);
  ctx.fillStyle = state.color;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  const cap = ctx.measureText("H").actualBoundingBoxAscent || fs * 0.7;
  const track = fs * TYPE.tracking;

  lines(state.top).forEach((line, i) => drawLine(ctx, line, mx, top + cap + i * lh, track));
  const low = lines(state.bottom);
  low.forEach((line, i) => drawLine(ctx, line, mx, fmt.h - bottom - (low.length - 1 - i) * lh, track));
}

function drawLine(ctx, text, x, y, track) {
  if ("letterSpacing" in ctx) {
    ctx.letterSpacing = `${track}px`;
    ctx.fillText(text, x, y);
    return;
  }
  for (const ch of text) {
    ctx.fillText(ch, x, y);
    x += ctx.measureText(ch).width + track;
  }
}

// ---------------------------------------------------------------- fonts

let fontReady = Promise.resolve();

function loadFont() {
  const text = lines(state.top).join("") + lines(state.bottom).join("") + "H";
  fontReady = document.fonts.load(fontSpec(56), text).catch(() => {});
  return fontReady;
}

// ---------------------------------------------------------------- previews

let queued = false;

function render() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    const source = image ? previewSource() : null;
    FORMATS.forEach((fmt) => {
      const card = cards[fmt.id];
      if (!state.enabled[fmt.id]) return;
      const cssW = card.frame.clientWidth;
      if (!cssW) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(cssW * dpr), h = Math.round((cssW * fmt.h) / fmt.w * dpr);
      if (card.canvas.width !== w || card.canvas.height !== h) {
        card.canvas.width = w;
        card.canvas.height = h;
      }
      const ctx = card.canvas.getContext("2d");
      ctx.setTransform(w / fmt.w, 0, 0, h / fmt.h, 0, 0);
      draw(ctx, fmt, source);
    });
  });
}

function buildCards() {
  const tpl = $("cardTpl");
  const stage = $("cards");
  const toggles = $("formatToggles");
  const ro = new ResizeObserver(render);
  new ResizeObserver(layout).observe(stage);

  FORMATS.forEach((fmt) => {
    const el = tpl.content.firstElementChild.cloneNode(true);
    el.style.setProperty("--ar", `${fmt.w} / ${fmt.h}`);
    el.querySelector(".card__name").textContent = fmt.name;
    const card = {
      el,
      frame: el.querySelector(".card__frame"),
      canvas: el.querySelector(".card__canvas"),
      size: el.querySelector(".card__size"),
    };
    cards[fmt.id] = card;
    stage.append(el);
    ro.observe(card.frame);
    el.querySelector(".card__dl").addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        const blob = await exportBlob(fmt, (p) => (btn.textContent = `${Math.round(p * 100)} %`));
        downloadBlob(blob, fileName(fmt));
      } catch (err) {
        note(err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Download";
      }
    });
    attachGestures(fmt, card);

    const label = document.createElement("label");
    label.className = "check";
    label.innerHTML = `<input type="checkbox"> ${fmt.name}`;
    label.title = `${fmt.w}×${fmt.h}`;
    const box = label.querySelector("input");
    syncers.push(() => (box.checked = !!state.enabled[fmt.id]));
    box.addEventListener("change", () => {
      state.enabled[fmt.id] = box.checked;
      save();
      syncCards();
    });
    toggles.append(label);
  });
  syncCards();
}

function syncCards() {
  FORMATS.forEach((f) => (cards[f.id].el.hidden = !state.enabled[f.id]));
  const n = FORMATS.filter((f) => state.enabled[f.id]).length;
  $("exportAll").textContent = n > 1 ? `Download all (${n})` : "Download";
  $("exportAll").disabled = !n;
  syncSizes();
  layout();
  render();
}

// Place the chosen formats so all of them fit the stage at one shared height, the largest that fits. Every way of splitting them, in order, into rows is tried (at most 64 for 7 formats).
const CARD_GAP = 28;   // between cards, both ways
const CARD_BAR = 26;   // caption line under each preview, with its gap

// Between two splits of the same size: fewer rows, then the earlier rows fuller (reads left to right).
function fuller(a, b) {
  if (a.length !== b.length) return a.length < b.length;
  for (let i = 0; i < a.length; i++) if (a[i].length !== b[i].length) return a[i].length > b[i].length;
  return false;
}

function layout() {
  if (matchMedia("(max-width: 760px)").matches) return;   // narrow windows stack (style.css)
  const box = $("cards");
  const W = box.clientWidth, H = box.clientHeight;
  const list = FORMATS.filter((f) => state.enabled[f.id]);
  if (!list.length || !W || !H) return;
  const ar = (f) => f.w / f.h;
  let best = null;
  for (let mask = 0; mask < 1 << (list.length - 1); mask++) {
    const rows = [[list[0]]];
    for (let i = 1; i < list.length; i++) {
      if (mask & (1 << (i - 1))) rows.push([]);
      rows[rows.length - 1].push(list[i]);
    }
    const byHeight = (H - (rows.length - 1) * CARD_GAP) / rows.length - CARD_BAR;
    const byWidth = Math.min(...rows.map((row) => (W - (row.length - 1) * CARD_GAP) / row.reduce((s, f) => s + ar(f), 0)));
    const h = Math.min(byHeight, byWidth);
    if (h > 0 && (!best || h > best.h + 0.5 || (h > best.h - 0.5 && fuller(rows, best.rows)))) best = { h, rows };
  }
  if (!best) return;
  const { h, rows } = best;
  let y = 0;   // rows start top left, on the same edge as the hint above them
  for (const row of rows) {
    let x = 0;
    for (const f of row) {
      const c = cards[f.id];
      const w = Math.floor(h * ar(f));
      c.el.style.left = `${Math.round(x)}px`;
      c.el.style.top = `${Math.round(y)}px`;
      c.el.style.width = `${w}px`;
      c.frame.style.height = `${Math.floor(h)}px`;
      x += h * ar(f) + CARD_GAP;
    }
    y += h + CARD_BAR + CARD_GAP;
  }
}

// Output size per card, flagged when the crop has fewer pixels than the export (upscaled = soft).
function exportRes() {
  return image?.kind === "video" ? Math.min(+state.res, MAX_VIDEO_RES) : +state.res;
}

function exportScale() {
  return exportRes() / 1080;
}

// H.264 needs even dimensions (the Facebook event is 1005 high); a video is at most 1920 px wide.
function outSize(fmt) {
  let k = exportScale();
  if (image?.kind !== "video") return { w: Math.round(fmt.w * k), h: Math.round(fmt.h * k), k };
  k = Math.min(k, MAX_VIDEO_WIDTH / fmt.w);
  return { w: 2 * Math.round((fmt.w * k) / 2), h: 2 * Math.round((fmt.h * k) / 2), k };
}

function clock(seconds) {
  const s = Math.round(seconds || 0);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

// Image or video: file type, sound switch and the resolutions a video can take.
function syncMode() {
  const video = image?.kind === "video";
  $("thumb").hidden = !image || video;
  $("thumbVideo").hidden = !video;
  $("soundRow").hidden = !video;
  $("fileType").hidden = video;
  $("videoType").hidden = !video;
  $("clearImage").textContent = video ? "Remove video" : "Remove image";
  $("hint").textContent = image ? "Drag to move · scroll or pinch to zoom · double-click to reset" : "Drop an image or video anywhere";
  $("res").querySelectorAll("option").forEach((o) => (o.disabled = video && +o.value > MAX_VIDEO_RES));
  $("res").value = String(exportRes());
  syncSizes();
}

function syncSizes() {
  FORMATS.forEach((fmt) => {
    const o = outSize(fmt);
    let text = `${o.w}×${o.h}`;
    if (image?.kind === "video") text += ` · ${clock(image.duration)}`;
    if (image) {
      const up = (coverScale(fmt) * views[fmt.id].zoom * o.k * image.w) / image.srcW;
      if (up > 1.05) text += ` · upscaled ${up.toFixed(1)}×`;
    }
    cards[fmt.id].size.textContent = text;
  });
}

// Drag to move the image; scroll, trackpad pinch or two fingers to zoom; double-click to reset.
function attachGestures(fmt, card) {
  const pointers = new Map();
  let pinch = null;

  const setZoom = (z) => {
    const v = views[fmt.id];
    v.zoom = clamp(z, 1, 4);
    syncSizes();
    render();
  };

  card.frame.addEventListener("click", () => {
    if (!image) $("file").click();
  });

  card.frame.addEventListener("pointerdown", (e) => {
    if (!image) return;
    card.frame.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    card.frame.classList.add("is-dragging");
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: views[fmt.id].zoom };
    }
  });

  card.frame.addEventListener("pointermove", (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev || !image) return;
    const now = { x: e.clientX, y: e.clientY };
    pointers.set(e.pointerId, now);
    if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()];
      setZoom(pinch.zoom * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.dist));
      return;
    }
    const k = fmt.w / card.frame.clientWidth;
    const p = place(fmt, views[fmt.id]);
    views[fmt.id].fx -= ((now.x - prev.x) * k) / p.dw;
    views[fmt.id].fy -= ((now.y - prev.y) * k) / p.dh;
    render();
  });

  const end = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (!pointers.size) card.frame.classList.remove("is-dragging");
  };
  card.frame.addEventListener("pointerup", end);
  card.frame.addEventListener("pointercancel", end);

  // The page does not scroll, so a plain scroll over a preview zooms it. Trackpad pinch arrives as ctrl+wheel.
  card.frame.addEventListener("wheel", (e) => {
    if (!image) return;
    e.preventDefault();
    const dy = clamp(e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY, -120, 120);
    setZoom(views[fmt.id].zoom * Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.003)));
  }, { passive: false });

  card.frame.addEventListener("dblclick", () => {
    views[fmt.id] = { fx: 0.5, fy: 0.5, zoom: 1 };
    syncSizes();
    render();
  });
}

// ---------------------------------------------------------------- export

let fullProcessed = { key: "", canvas: null };

async function exportBlob(fmt, onProgress) {
  if (image?.kind === "video") return exportVideo(fmt, onProgress);
  await loadFont();
  let source = null;
  if (image) {
    const key = filterKey();
    if (fullProcessed.key !== key || fullProcessed.image !== image) {
      fullProcessed = { key, image, canvas: applyFilters(image.full) };
    }
    source = fullProcessed.canvas;
  }
  const c = document.createElement("canvas");
  const o = outSize(fmt);
  c.width = o.w;
  c.height = o.h;
  const ctx = c.getContext("2d");
  ctx.scale(o.w / fmt.w, o.h / fmt.h);
  draw(ctx, fmt, source);
  const type = state.fileType === "png" ? "image/png" : "image/jpeg";
  return new Promise((resolve) => c.toBlob(resolve, type, 0.95));
}

let mediabunny = null;

// Instagram takes 23–60 fps: a slow-motion rate is halved, a slow one doubled, then set to the nearest common rate.
function outputFrameRate(rate) {
  let r = rate > 0 && Number.isFinite(rate) ? rate : 30;
  while (r > 60.5) r /= 2;
  while (r < 23) r *= 2;
  return COMMON_RATES.reduce((a, b) => (Math.abs(b - r) < Math.abs(a - r) ? b : a));
}

// Decode the clip, paint every frame through draw() at the format's size, encode H.264 MP4.
// Video: constant frame rate, bitrate-controlled (QUALITY_HIGH's fixed quantizer gave a phone clip 21 to 47 Mbps).
// Sound: always re-encoded to AAC, 48 kHz stereo at 128 kbps, so any source lands inside the spec.
async function exportVideo(fmt, onProgress) {
  if (!("VideoEncoder" in window)) throw new Error("Video export needs a recent Chrome, Edge, Safari or Firefox.");
  mediabunny ||= import(MEDIABUNNY).catch(() => {
    mediabunny = null;
    throw new Error("Couldn't load the video encoder. Check the connection and try again.");
  });
  const M = await mediabunny;
  await loadFont();
  const media = image;
  const o = outSize(fmt);
  const c = document.createElement("canvas");
  c.width = o.w;
  c.height = o.h;
  const ctx = c.getContext("2d", { willReadFrequently: !CANVAS_FILTER });
  const input = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(media.file) });
  const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: "in-memory" }), target: new M.BufferTarget() });
  const track = await input.getPrimaryVideoTrack();
  const rate = track ? (await track.computePacketStats(240)).averagePacketRate : 30;
  const conversion = await M.Conversion.init({
    input,
    output,
    video: {
      codec: "avc",
      quality: new M.Quality({ quality: "high", preferBitrate: true }),
      frameRate: outputFrameRate(rate),
      forceTranscode: true,
      allowTransformationMetadata: false,   // frames arrive upright (phone clips), so the crop matches the preview
      processedWidth: o.w,
      processedHeight: o.h,
      process: (sample) => {
        if (image !== media) throw new Error("The video was replaced during the export.");
        ctx.setTransform(o.w / fmt.w, 0, 0, o.h / fmt.h, 0, 0);
        draw(ctx, fmt, sample);
        return c;
      },
    },
    audio: state.sound
      ? { codec: "aac", forceTranscode: true, numberOfChannels: 2, sampleRate: 48000, quality: new M.Quality({ bitrate: 128000 }) }
      : { discard: true },
  });
  const used = (type) => conversion.utilizedTracks.some((t) => t.type === type);
  const lost = conversion.discardedTracks.filter((d) => d.reason !== "discarded_by_user");
  if (!conversion.isValid || !used("video")) {
    const why = lost.map((d) => `${d.track.type}: ${d.reason.replaceAll("_", " ")}`).join(", ");
    throw new Error(`Couldn't convert this video here (${why || "no video track"}). Try Chrome, or an H.264 MP4.`);
  }
  if (!used("audio") && lost.some((d) => d.track.type === "audio")) note("The sound was left out: this browser can't encode it as AAC. Chrome can.");
  conversion.onProgress = (p) => onProgress?.(p);
  await conversion.execute();
  const bytes = new Uint8Array(output.target.buffer);
  dropEditLists(bytes);
  return new Blob([bytes], { type: "video/mp4" });
}

// Instagram takes no edit lists. Mediabunny writes one for a track that doesn't start at 0, which the AAC
// encoder's priming always causes (2112 samples, 44 ms, in Chrome on a Mac). Renaming each trak's edts box to
// free keeps every size and offset valid; the sound then starts those 44 ms late, inside lip-sync tolerance.
function dropEditLists(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const walk = (start, end) => {
    for (let at = start; at + 8 <= end; ) {
      let size = view.getUint32(at);
      let header = 8;
      if (size === 1) {
        size = Number(view.getBigUint64(at + 8));
        header = 16;
      } else if (size === 0) {
        size = end - at;
      }
      if (size < header || at + size > end) return;
      const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
      if (type === "edts") bytes.set([0x66, 0x72, 0x65, 0x65], at + 4);   // "free"
      else if (type === "moov" || type === "trak") walk(at + header, at + size);
      at += size;
    }
  };
  walk(0, bytes.length);
}

function slug(text) {
  return text
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

function fileName(fmt) {
  const name = slug(state.bottom) || slug(state.top) || "lumen";
  const ext = image?.kind === "video" ? "mp4" : state.fileType === "png" ? "png" : "jpg";
  const o = outSize(fmt);
  return `${name}-${fmt.id}-${o.w}x${o.h}.${ext}`;
}

function downloadBlob(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

async function exportAll() {
  const btn = $("exportAll");
  const chosen = FORMATS.filter((f) => state.enabled[f.id]);
  if (!chosen.length) return;
  btn.disabled = true;
  btn.textContent = "Exporting…";
  const progress = (i) => (p) => (btn.textContent = `Exporting ${i + 1}/${chosen.length} · ${Math.round(p * 100)} %`);
  try {
    if (window.JSZip && chosen.length > 1) {
      const zip = new JSZip();
      for (const [i, fmt] of chosen.entries()) zip.file(fileName(fmt), await exportBlob(fmt, progress(i)));
      const name = slug(state.bottom) || slug(state.top) || "lumen";
      downloadBlob(await zip.generateAsync({ type: "blob" }), `${name}-social.zip`);
    } else {
      for (const [i, fmt] of chosen.entries()) downloadBlob(await exportBlob(fmt, progress(i)), fileName(fmt));
    }
  } catch (err) {
    note(err.message);
  } finally {
    syncCards();
  }
}

// ---------------------------------------------------------------- controls

const syncers = [];

function syncControls() {
  syncers.forEach((fn) => fn());
}

function resetSettings() {
  const enabled = { ...DEFAULTS.enabled };
  Object.assign(state, structuredClone(DEFAULTS), { enabled });
  save();
  syncControls();
  syncMode();
  syncCards();
  loadFont().then(render);
}

function bindControls() {
  const text = (id, key) => {
    const el = $(id);
    syncers.push(() => (el.value = state[key]));
    el.addEventListener("input", () => {
      state[key] = el.value;
      save();
      loadFont().then(render);
      render();
    });
  };
  text("topText", "top");
  text("bottomText", "bottom");

  const range = (id, key) => {
    const el = $(id), out = $(id + "Out");
    syncers.push(() => {
      el.value = state[key];
      out.textContent = state[key];
    });
    el.addEventListener("input", () => {
      state[key] = +el.value;
      out.textContent = el.value;
      save();
      render();
    });
  };
  range("size", "size");
  range("margin", "margin");
  range("brightness", "brightness");
  range("contrast", "contrast");

  const check = (id, key, after) => {
    const el = $(id);
    syncers.push(() => (el.checked = state[key]));
    el.addEventListener("change", () => {
      state[key] = el.checked;
      save();
      after?.();
      render();
    });
  };
  check("upper", "upper", syncCase);
  check("sound", "sound");

  const select = (id, key, after) => {
    const el = $(id);
    syncers.push(() => (el.value = state[key]));
    el.addEventListener("change", () => {
      state[key] = el.value;
      save();
      after?.();
      render();
    });
  };
  select("weight", "weight", () => loadFont().then(render));
  select("fileType", "fileType");
  select("res", "res", syncSizes);

  const showColor = () => {
    const c = state.color;
    $("color").value = c;
    let preset = false;
    document.querySelectorAll(".swatch[data-color]").forEach((s) => {
      const on = s.dataset.color === c;
      s.classList.toggle("is-active", on);
      preset ||= on;
    });
    const custom = document.querySelector(".swatch--custom");
    custom.classList.toggle("is-active", !preset);
    custom.style.setProperty("--c", c);
  };
  syncers.push(showColor, syncCase);
  const setColor = (c) => {
    state.color = c;
    showColor();
    save();
    render();
  };
  document.querySelectorAll(".swatch[data-color]").forEach((s) => s.addEventListener("click", () => setColor(s.dataset.color)));
  $("color").addEventListener("input", (e) => setColor(e.target.value));
  syncControls();

  $("file").addEventListener("change", (e) => loadFile(e.target.files[0]));
  $("clearImage").addEventListener("click", clearImage);
  $("exportAll").addEventListener("click", exportAll);
  $("resetAll").addEventListener("click", resetSettings);
  $("openMore").addEventListener("click", () => showMore(true));
  $("closeMore").addEventListener("click", () => showMore(false));

  // Drop anywhere on the page (the image goes to every format); paste from the clipboard.
  let depth = 0;
  const overCard = (el) => document.querySelectorAll(".card__frame").forEach((f) => f.classList.toggle("is-over", f === el));
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
  window.addEventListener("dragenter", (e) => {
    if (!hasFiles(e)) return;
    depth++;
    document.body.classList.add("is-dropping");
  });
  window.addEventListener("dragover", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    overCard(e.target.closest?.(".card__frame"));
  });
  window.addEventListener("dragleave", (e) => {
    if (!hasFiles(e) || --depth > 0) return;
    document.body.classList.remove("is-dropping");
    overCard(null);
  });
  window.addEventListener("drop", (e) => {
    e.preventDefault();
    depth = 0;
    document.body.classList.remove("is-dropping");
    overCard(null);
    loadFile([...e.dataTransfer.files].find(isMediaFile));
  });
  window.addEventListener("paste", (e) => {
    const file = [...(e.clipboardData?.files || [])].find(isMediaFile);
    if (file) loadFile(file);
  });
}

// The finer settings sit in a second view of the panel, so the main one fits without scrolling.
function showMore(on) {
  $("mainView").hidden = on;
  $("moreView").hidden = !on;
}

function syncCase() {
  ["topText", "bottomText"].forEach((id) => $(id).classList.toggle("is-mixed", !state.upper));
}

bindControls();
buildCards();
syncControls();
loadFont().then(render);
