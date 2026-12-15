/* LEMON 2027 — central icon library runtime.
   One approved icon per function across all panels. Real SVG only — no PNG, no Emoji.
   Custom uploads are strictly sanitized and saved on-device (localStorage);
   server-side persistence after updates comes in a later phase (export/import JSON below). */
(function (global) {
  "use strict";
  var STORE_KEY = "lemon2027.customIcons.v1";
  var ALLOWED_TAGS = { svg:1, g:1, path:1, circle:1, rect:1, line:1, polyline:1,
    polygon:1, ellipse:1, title:1, desc:1, defs:1, lineargradient:1,
    radialgradient:1, stop:1, clippath:1, symbol:1, use:1 };
  var ALLOWED_ATTRS = { viewbox:1, xmlns:1, d:1, cx:1, cy:1, r:1, x:1, y:1, x1:1, y1:1,
    x2:1, y2:1, width:1, height:1, rx:1, ry:1, points:1, fill:1, "fill-opacity":1,
    "fill-rule":1, stroke:1, "stroke-width":1, "stroke-linecap":1, "stroke-linejoin":1,
    "stroke-opacity":1, "stroke-dasharray":1, opacity:1, transform:1, id:1,
    "clip-path":1, offset:1, "stop-color":1, "stop-opacity":1, gradientunits:1,
    gradienttransform:1, role:1, "aria-label":1, "aria-hidden":1, class:1, style:1, href:1 };
  var MAX_BYTES = 200 * 1024;

  function badValue(v) {
    var s = String(v).toLowerCase();
    return s.indexOf("javascript:") > -1 || s.indexOf("data:") > -1 ||
      s.indexOf("url(") > -1 && s.indexOf("url(#") === -1 ||
      s.indexOf("expression(") > -1 || s.indexOf("http:") > -1 ||
      s.indexOf("https:") > -1 || s.indexOf("//") === 0;
  }

  /* Strict sanitizer: removes script/event handlers/external refs and any
     non-whitelisted tag or attribute. Returns {ok, svg, error}. */
  function sanitizeSVG(text) {
    if (typeof text !== "string" || !text.trim()) return { ok:false, error:"ملف فارغ" };
    if (text.length > MAX_BYTES) return { ok:false, error:"الملف أكبر من 200KB" };
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) return { ok:false, error:"DOCTYPE/ENTITY غير مسموح" };
    var doc = new DOMParser().parseFromString(text, "image/svg+xml");
    if (doc.querySelector("parsererror")) return { ok:false, error:"SVG غير صالح" };
    var root = doc.documentElement;
    if (!root || root.tagName.toLowerCase() !== "svg")
      return { ok:false, error:"الملف مش SVG (لازم جذر <svg>)" };
    (function walk(node) {
      Array.prototype.slice.call(node.childNodes).forEach(function (child) {
        if (child.nodeType === 8) { node.removeChild(child); return; }       // comments
        if (child.nodeType !== 1) return;
        var tag = child.tagName.toLowerCase();
        if (!ALLOWED_TAGS[tag]) { node.removeChild(child); return; }          // script, image, use, foreignObject…
        Array.prototype.slice.call(child.attributes).forEach(function (attr) {
          var name = attr.name.toLowerCase();
          if (name.indexOf("on") === 0 || !ALLOWED_ATTRS[name] || badValue(attr.value) ||
              (name === "href" && attr.value.charAt(0) !== "#"))
            child.removeAttribute(attr.name);
        });
        walk(child);
      });
    })(root);
    Array.prototype.slice.call(root.attributes).forEach(function (attr) {
      var name = attr.name.toLowerCase();
      if (name.indexOf("on") === 0 || !ALLOWED_ATTRS[name] || badValue(attr.value))
        root.removeAttribute(attr.name);
    });
    if (!root.getAttribute("viewBox")) {
      var w = parseFloat(root.getAttribute("width")) || 24;
      var h = parseFloat(root.getAttribute("height")) || 24;
      root.setAttribute("viewBox", "0 0 " + w + " " + h);
    }
    root.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    root.removeAttribute("width"); root.removeAttribute("height");
    return { ok:true, svg:new XMLSerializer().serializeToString(root) };
  }

  function loadCustom() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY) || "[]"); }
    catch (e) { return []; }
  }
  function saveCustom(list) { localStorage.setItem(STORE_KEY, JSON.stringify(list)); }
  function addCustom(name, svgText) {
    var clean = sanitizeSVG(svgText);
    if (!clean.ok) return clean;
    var list = loadCustom();
    var id = "custom-" + String(name || "icon").toLowerCase().replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") + "-" + Date.now().toString(36);
    list.push({ id:id, name:name || id, svg:clean.svg, addedAt:new Date().toISOString() });
    saveCustom(list);
    return { ok:true, id:id, svg:clean.svg };
  }
  function removeCustom(id) { saveCustom(loadCustom().filter(function (i) { return i.id !== id; })); }
  function exportCustom() { return JSON.stringify({ version:1, icons:loadCustom() }, null, 2); }
  function importCustom(json) {
    var data = JSON.parse(json), added = 0;
    (data.icons || []).forEach(function (i) { if (addCustom(i.name, i.svg).ok) added++; });
    return added;
  }

  /* <svg class="lemon-icon"><use href="sprite.svg#lemon-home-outline"/></svg> */
  function icon(name, opts) {
    opts = opts || {};
    var variant = opts.variant || "outline", size = opts.size || 24;
    var base = opts.sprite || "sprite.svg";
    return '<svg class="lemon-icon lemon-icon--' + size + '" width="' + size + '" height="' + size +
      '" aria-hidden="true"><use href="' + base + "#lemon-" + name + "-" + variant + '"/></svg>';
  }
  /* Inline the sprite once (same-origin fetch), then <use href="#lemon-…"> works everywhere. */
  function injectSprite(url) {
    return fetch(url || "sprite.svg").then(function (r) { return r.text(); }).then(function (t) {
      var clean = sanitizeSVG(t.replace('style="display:none"', ""));
      var holder = document.createElement("div");
      holder.style.display = "none"; holder.innerHTML = clean.ok ? clean.svg : t;
      document.body.insertBefore(holder, document.body.firstChild);
    });
  }
  /* Drag source helper for the later drag-&-drop phase: carries name + SVG markup. */
  function makeDraggable(el, name, svgMarkup) {
    el.setAttribute("draggable", "true");
    el.addEventListener("dragstart", function (e) {
      e.dataTransfer.setData("application/x-lemon-icon", name);
      e.dataTransfer.setData("text/plain", svgMarkup || name);
      e.dataTransfer.effectAllowed = "copy";
    });
  }

  global.LemonIcons = { sanitizeSVG:sanitizeSVG, loadCustom:loadCustom, addCustom:addCustom,
    removeCustom:removeCustom, exportCustom:exportCustom, importCustom:importCustom,
    icon:icon, injectSprite:injectSprite, makeDraggable:makeDraggable, STORE_KEY:STORE_KEY };
})(typeof window !== "undefined" ? window : this);
