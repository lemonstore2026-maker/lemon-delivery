/* LEMON 2027 — drag-&-drop layout customization (shared pattern for all panels).
 *
 * Markup contract:
 *   container: data-dnd-group="nav" data-dnd-axis="x|y|grid" data-dnd-label="التنقل"
 *   item:      data-dnd-item="home" data-dnd-name="الرئيسية"
 * The same group name on several containers keeps them in sync (e.g. the
 * service cards on the home page and on the services page).
 *
 * Persistence is localStorage ONLY: the site is static with no server, so a
 * layout lives on this device/browser and survives app updates because item
 * ids are stable (unknown ids are dropped, new ids are appended). Moving a
 * layout to another device is export/import JSON from the customize bar.
 *
 * Input: pointer drag from the handle (mouse + touch), keyboard arrows on a
 * focused handle, eye toggle to hide/show. One approved library icon per
 * function (drag-handle / eye / eye-off from lemon-2027-icons).
 */
(function (global) {
  "use strict";

  var opts = { storageKey: "lemon.layout.v1", sprite: "./lemon-2027-icons/sprite.svg",
               toggle: "#customizeToggle", bar: "#customizeBar", live: "#dndLive" };
  var groups = {};        /* name -> {containers:[], defaults:[ids], order:[], hidden:[]} */
  var customizing = false;
  var picked = null;      /* item picked up with the keyboard */
  var drag = null;        /* active pointer drag */

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function icon(name, size) {
    return '<svg class="lemon-icon lemon-icon--' + size + '" width="' + size + '" height="' + size +
      '" aria-hidden="true"><use href="' + opts.sprite + '#lemon-' + name + '-outline"/></svg>';
  }
  function itemName(item) {
    return item.getAttribute("data-dnd-name") ||
      (item.textContent || "").replace(/\s+/g, " ").trim().slice(0, 40);
  }
  function announce(msg) {
    var live = $(opts.live);
    if (live) { live.textContent = ""; setTimeout(function () { live.textContent = msg; }, 30); }
  }

  /* ---------- state: load / merge / save ---------- */
  function loadSaved() {
    try {
      var raw = localStorage.getItem(opts.storageKey);
      var data = raw ? JSON.parse(raw) : null;
      return (data && data.groups && typeof data.groups === "object") ? data.groups : {};
    } catch (e) { return {}; }
  }
  function save() {
    var out = { version: 1, groups: {} };
    Object.keys(groups).forEach(function (name) {
      out.groups[name] = { order: groups[name].order.slice(), hidden: groups[name].hidden.slice() };
    });
    try { localStorage.setItem(opts.storageKey, JSON.stringify(out)); } catch (e) { /* private mode: layout just won't persist */ }
  }
  function mergeOrder(defaults, savedOrder) {
    var known = {}, order = [];
    defaults.forEach(function (id) { known[id] = 1; });
    (Array.isArray(savedOrder) ? savedOrder : []).forEach(function (id) {
      if (known[id] && order.indexOf(id) === -1) order.push(id);
    });
    defaults.forEach(function (id) { if (order.indexOf(id) === -1) order.push(id); });
    return order;
  }

  /* ---------- apply a group's order/hidden to every container ---------- */
  function applyGroup(name) {
    var g = groups[name];
    g.containers.forEach(function (container) {
      var byId = {};
      $all(":scope > [data-dnd-item]", container).forEach(function (item) {
        byId[item.getAttribute("data-dnd-item")] = item;
      });
      g.order.forEach(function (id) { if (byId[id]) container.appendChild(byId[id]); });
      Object.keys(byId).forEach(function (id) {
        var item = byId[id], hidden = g.hidden.indexOf(id) !== -1;
        if (hidden) item.setAttribute("data-dnd-hidden", "true");
        else item.removeAttribute("data-dnd-hidden");
        var eye = $(".dnd-eye", item);
        if (eye) {
          eye.innerHTML = icon(hidden ? "eye-off" : "eye", 20);
          eye.setAttribute("aria-label", (hidden ? "إظهار " : "إخفاء ") + itemName(item));
          eye.setAttribute("aria-pressed", hidden ? "true" : "false");
          eye.title = hidden ? "إظهار" : "إخفاء";
        }
      });
    });
  }
  function applyAll() { Object.keys(groups).forEach(applyGroup); }

  /* ---------- injected controls: drag handle + eye ---------- */
  function injectControls(item) {
    if ($(":scope > .dnd-controls", item)) return;
    var block = /^(SECTION|DIV)$/.test(item.tagName);
    var wrap = document.createElement("span");
    wrap.className = "dnd-controls" + (block ? " dnd-controls--block" : "");
    wrap.innerHTML =
      '<span class="dnd-handle" role="button" tabindex="0" aria-pressed="false" title="اسحب للترتيب" aria-label="سحب وترتيب ' +
        itemName(item).replace(/"/g, "") + '">' + icon("drag-handle", 20) + "</span>" +
      '<span class="dnd-eye" role="button" tabindex="0" aria-pressed="false">' + icon("eye", 20) + "</span>";
    item.insertBefore(wrap, item.firstChild);
  }

  /* ---------- hide / show ---------- */
  function toggleHidden(item) {
    var container = item.closest("[data-dnd-group]");
    var g = groups[container.getAttribute("data-dnd-group")];
    var id = item.getAttribute("data-dnd-item");
    var at = g.hidden.indexOf(id);
    if (at === -1) {
      if (g.order.length - g.hidden.length <= 1) {
        announce("لازم عنصر واحد على الأقل يفضل ظاهر في " + (container.getAttribute("data-dnd-label") || "القسم ده") + ".");
        return;
      }
      g.hidden.push(id);
      announce("اتخفى: " + itemName(item) + ". تقدر تظهره تاني من وضع التخصيص.");
    } else {
      g.hidden.splice(at, 1);
      announce("ظهر: " + itemName(item) + ".");
    }
    applyGroup(container.getAttribute("data-dnd-group"));
    save();
  }

  /* ---------- reorder (shared by pointer + keyboard) ---------- */
  function commitOrder(container) {
    var name = container.getAttribute("data-dnd-group");
    groups[name].order = $all(":scope > [data-dnd-item]", container)
      .map(function (item) { return item.getAttribute("data-dnd-item"); });
    applyGroup(name);   /* syncs the other containers of the same group */
    save();
  }
  function announcePosition(item) {
    var container = item.closest("[data-dnd-group]");
    var items = $all(":scope > [data-dnd-item]", container);
    announce(itemName(item) + " بقى رقم " + (items.indexOf(item) + 1) + " من " + items.length +
      " في " + (container.getAttribute("data-dnd-label") || "القائمة") + ".");
  }
  function moveItem(item, dir) {           /* dir: +1 later, -1 earlier (RTL reading order) */
    var container = item.closest("[data-dnd-group]");
    var items = $all(":scope > [data-dnd-item]", container);
    var i = items.indexOf(item), j = i + dir;
    if (j < 0 || j >= items.length) { announcePosition(item); return; }
    if (dir > 0) container.insertBefore(items[j], item);
    else container.insertBefore(item, items[j]);
    commitOrder(container);
    announcePosition(item);
    var handle = $(".dnd-handle", item);
    if (handle && document.activeElement !== handle) handle.focus();
  }
  function moveItemTo(item, edge) {        /* edge: "start" | "end" */
    var container = item.closest("[data-dnd-group]");
    if (edge === "start") container.insertBefore(item, container.firstElementChild);
    else container.appendChild(item);
    commitOrder(container);
    announcePosition(item);
    var handle = $(".dnd-handle", item);
    if (handle && document.activeElement !== handle) handle.focus();
  }

  /* ---------- pointer drag (mouse + touch, from the handle only) ---------- */
  function placeholderFor(item, axis) {
    var ph = document.createElement("div");
    ph.className = "dnd-placeholder" + (axis === "y" ? " dnd-placeholder--bar" : "");
    ph.setAttribute("aria-hidden", "true");
    if (axis !== "y") {
      var r = item.getBoundingClientRect();
      ph.style.width = r.width + "px";
      ph.style.height = r.height + "px";
    }
    return ph;
  }
  function retarget(x, y) {
    if (!drag || !drag.active) return;
    var el = document.elementFromPoint(x, y);
    var target = el && el.closest ? el.closest("[data-dnd-item]") : null;
    if (!target || target === drag.item || target.closest("[data-dnd-group]") !== drag.container) {
      /* over a gap inside the container: use the nearest item by centre */
      if (el && drag.container.contains(el)) {
        var best = null, bestD = Infinity;
        $all(":scope > [data-dnd-item]", drag.container).forEach(function (it) {
          if (it === drag.item) return;
          var r = it.getBoundingClientRect();
          var d = Math.pow(x - (r.left + r.width / 2), 2) + Math.pow(y - (r.top + r.height / 2), 2);
          if (d < bestD) { bestD = d; best = it; }
        });
        target = best;
      } else return;
    }
    if (!target) return;
    var r = target.getBoundingClientRect();
    var cx = r.left + r.width / 2, cy = r.top + r.height / 2, before;
    if (drag.axis === "y") before = y < cy;
    else if (drag.axis === "x") before = x > cx;                    /* RTL: right half = earlier */
    else before = Math.abs(x - cx) > Math.abs(y - cy) ? x > cx : y < cy;
    var ref = before ? target : target.nextSibling;
    if (drag.placeholder.nextSibling !== ref && drag.placeholder !== ref)
      drag.container.insertBefore(drag.placeholder, ref);
  }
  function startDrag(e, handle) {
    var item = handle.closest("[data-dnd-item]");
    var container = item.closest("[data-dnd-group]");
    drag = { item: item, container: container, handle: handle, pointerId: e.pointerId,
             startX: e.clientX, startY: e.clientY, lastX: e.clientX, lastY: e.clientY,
             active: false, axis: container.getAttribute("data-dnd-axis") || "y",
             placeholder: null, ghost: null, scrollTimer: null };
    try { handle.setPointerCapture(e.pointerId); } catch (err) {}
  }
  function activateDrag(e) {
    var item = drag.item, r = item.getBoundingClientRect();
    drag.active = true;
    drag.offsetX = drag.startX - r.left;
    drag.offsetY = drag.startY - r.top;
    drag.placeholder = placeholderFor(item, drag.axis);
    drag.container.insertBefore(drag.placeholder, item);
    var ghost = item.cloneNode(true);
    ghost.removeAttribute("id");
    $all("[id]", ghost).forEach(function (n) { n.removeAttribute("id"); });
    ghost.classList.add("dnd-ghost");
    ghost.style.width = r.width + "px";
    ghost.style.height = r.height + "px";
    ghost.style.left = r.left + "px";
    ghost.style.top = r.top + "px";
    document.body.appendChild(ghost);
    drag.ghost = ghost;
    item.style.display = "none";
    document.body.classList.add("dnd-dragging");
    drag.scrollTimer = setInterval(function () {
      if (!drag || !drag.active) return;
      if (drag.lastY < 72) window.scrollBy(0, -14);
      else if (drag.lastY > window.innerHeight - 72) window.scrollBy(0, 14);
      else return;
      retarget(drag.lastX, drag.lastY);
    }, 50);
    announce("بتسحب " + itemName(item) + ". سيّبه في المكان اللي عايزه.");
  }
  function endDrag(commit) {
    if (!drag) return;
    var d = drag; drag = null;
    if (d.scrollTimer) clearInterval(d.scrollTimer);
    document.body.classList.remove("dnd-dragging");
    if (d.ghost) d.ghost.remove();
    d.item.style.display = "";
    if (d.placeholder) {
      if (commit && d.active) d.container.insertBefore(d.item, d.placeholder);
      d.placeholder.remove();
    }
    if (commit && d.active) { commitOrder(d.container); announcePosition(d.item); }
    else if (d.active) announce("اتلغى السحب، " + itemName(d.item) + " رجع مكانه.");
  }

  /* ---------- keyboard ---------- */
  function setPicked(item) {
    if (picked && picked !== item) {
      picked.classList.remove("dnd-picked");
      var old = $(".dnd-handle", picked);
      if (old) old.setAttribute("aria-pressed", "false");
    }
    picked = item;
    if (item) {
      item.classList.add("dnd-picked");
      var h = $(".dnd-handle", item);
      if (h) h.setAttribute("aria-pressed", "true");
      announce("مسكت " + itemName(item) + ". حرّكه بالأسهم، ودوس مسافة أو إنتر عشان تسيّبه.");
    }
  }

  /* ---------- customize mode ---------- */
  function setCustomizing(on) {
    customizing = on;
    document.body.classList.toggle("customizing", on);
    var bar = $(opts.bar), toggle = $(opts.toggle);
    if (bar) bar.classList.toggle("hidden", !on);
    if (toggle) {
      toggle.setAttribute("aria-pressed", on ? "true" : "false");
      toggle.innerHTML = icon(on ? "check" : "settings", 20) +
        "<span>" + (on ? "تم التخصيص" : "تخصيص الترتيب") + "</span>";
    }
    if (!on) { endDrag(false); setPicked(null); }
    announce(on
      ? "وضع التخصيص شغال. اسحب العناصر من مقبض السحب، أو ركّز عليه واستخدم الأسهم. العين بتخفي وتظهر. الترتيب بيتحفظ على الجهاز ده بس."
      : "خلص التخصيص، والترتيب اتحفظ على الجهاز ده.");
  }

  /* ---------- restore / export / import ---------- */
  function restoreDefaults() {
    Object.keys(groups).forEach(function (name) {
      groups[name].order = groups[name].defaults.slice();
      groups[name].hidden = [];
    });
    try { localStorage.removeItem(opts.storageKey); } catch (e) {}
    applyAll();
    announce("رجع الترتيب الافتراضي وكل العناصر بقت ظاهرة.");
  }
  function exportLayout() {
    var data = { app: "lemon-delivery", version: 1, exportedAt: new Date().toISOString(), groups: {} };
    Object.keys(groups).forEach(function (name) {
      data.groups[name] = { order: groups[name].order.slice(), hidden: groups[name].hidden.slice() };
    });
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    var url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = "lemon-delivery-layout.json";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 500);
    announce("اتصدّر ملف الترتيب. تقدر تستورده على جهاز تاني.");
  }
  function importLayout(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var data = JSON.parse(String(reader.result || ""));
        if (!data || typeof data.groups !== "object") throw new Error("bad file");
        Object.keys(groups).forEach(function (name) {
          var saved = data.groups[name] || {};
          groups[name].order = mergeOrder(groups[name].defaults, saved.order);
          groups[name].hidden = (Array.isArray(saved.hidden) ? saved.hidden : [])
            .filter(function (id) { return groups[name].defaults.indexOf(id) !== -1; });
          if (groups[name].hidden.length >= groups[name].order.length) groups[name].hidden = [];
        });
        applyAll(); save();
        announce("اتستورد الترتيب واتحفظ على الجهاز ده.");
      } catch (e) { announce("الملف ده مش ملف ترتيب صالح، مفيش حاجة اتغيرت."); }
    };
    reader.readAsText(file);
  }

  /* ---------- wiring ---------- */
  function init(userOpts) {
    if (userOpts) Object.keys(userOpts).forEach(function (k) { opts[k] = userOpts[k]; });

    $all("[data-dnd-group]").forEach(function (container) {
      var name = container.getAttribute("data-dnd-group");
      if (!groups[name]) groups[name] = { containers: [], defaults: [], order: [], hidden: [] };
      groups[name].containers.push(container);
      $all(":scope > [data-dnd-item]", container).forEach(injectControls);
    });
    var saved = loadSaved();
    Object.keys(groups).forEach(function (name) {
      var first = groups[name].containers[0];
      groups[name].defaults = $all(":scope > [data-dnd-item]", first)
        .map(function (item) { return item.getAttribute("data-dnd-item"); });
      groups[name].order = mergeOrder(groups[name].defaults, (saved[name] || {}).order);
      groups[name].hidden = (Array.isArray((saved[name] || {}).hidden) ? saved[name].hidden : [])
        .filter(function (id) { return groups[name].defaults.indexOf(id) !== -1; });
      if (groups[name].hidden.length >= groups[name].order.length) groups[name].hidden = [];
    });
    applyAll();

    var toggle = $(opts.toggle);
    if (toggle) toggle.addEventListener("click", function () { setCustomizing(!customizing); });
    var bar = $(opts.bar);
    if (bar) {
      var done = $("[data-layout-done]", bar), restore = $("[data-layout-restore]", bar),
          exp = $("[data-layout-export]", bar), imp = $("[data-layout-import]", bar),
          file = $("[data-layout-file]", bar);
      if (done) done.addEventListener("click", function () { setCustomizing(false); if (toggle) toggle.focus(); });
      if (exp) exp.addEventListener("click", exportLayout);
      if (imp && file) {
        imp.addEventListener("click", function () { file.click(); });
        file.addEventListener("change", function () {
          if (file.files && file.files[0]) importLayout(file.files[0]);
          file.value = "";
        });
      }
      if (restore) {
        var armed = null;
        restore.addEventListener("click", function () {
          if (!armed) {
            restore.classList.add("is-armed");
            restore.querySelector("span").textContent = "متأكد؟ دوس تاني";
            armed = setTimeout(function () {
              armed = null; restore.classList.remove("is-armed");
              restore.querySelector("span").textContent = "استعادة الافتراضي";
            }, 3500);
            return;
          }
          clearTimeout(armed); armed = null;
          restore.classList.remove("is-armed");
          restore.querySelector("span").textContent = "استعادة الافتراضي";
          restoreDefaults();
        });
      }
    }

    /* In customize mode items don't activate (no navigation / selection);
       the eye and handle are the only live controls inside an item. */
    document.addEventListener("click", function (e) {
      if (!customizing) return;
      var eye = e.target.closest ? e.target.closest(".dnd-eye") : null;
      if (eye) { e.preventDefault(); e.stopPropagation(); toggleHidden(eye.closest("[data-dnd-item]")); return; }
      if (e.target.closest && e.target.closest("[data-dnd-item]")) {
        e.preventDefault(); e.stopPropagation();
      }
    }, true);

    document.addEventListener("pointerdown", function (e) {
      if (!customizing || e.button > 0) return;
      var handle = e.target.closest ? e.target.closest(".dnd-handle") : null;
      if (!handle) return;
      e.preventDefault();
      handle.focus();
      startDrag(e, handle);
    });
    document.addEventListener("pointermove", function (e) {
      if (!drag || e.pointerId !== drag.pointerId) return;
      drag.lastX = e.clientX; drag.lastY = e.clientY;
      if (!drag.active) {
        if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 6) return;
        activateDrag(e);
      }
      e.preventDefault();
      drag.ghost.style.left = (e.clientX - drag.offsetX) + "px";
      drag.ghost.style.top = (e.clientY - drag.offsetY) + "px";
      retarget(e.clientX, e.clientY);
    }, { passive: false });
    document.addEventListener("pointerup", function (e) {
      if (!drag || e.pointerId !== drag.pointerId) return;
      var wasActive = drag.active, item = drag.item;
      endDrag(true);
      if (!wasActive) setPicked(picked === item ? null : item);  /* tap handle = pick up / drop */
    });
    document.addEventListener("pointercancel", function () { endDrag(false); });

    document.addEventListener("keydown", function (e) {
      if (!customizing) return;
      if (e.key === "Escape") {
        if (drag && drag.active) { endDrag(false); e.preventDefault(); }
        else if (picked) { setPicked(null); e.preventDefault(); }
        return;
      }
      var handle = e.target.closest ? e.target.closest(".dnd-handle") : null;
      var eye = e.target.closest ? e.target.closest(".dnd-eye") : null;
      if (eye && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault(); toggleHidden(eye.closest("[data-dnd-item]")); return;
      }
      if (!handle) return;
      var item = handle.closest("[data-dnd-item]");
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault(); setPicked(picked === item ? null : item);
      } else if (e.key === "ArrowDown" || e.key === "ArrowLeft") {
        e.preventDefault(); if (picked !== item) setPicked(item); moveItem(item, +1);
      } else if (e.key === "ArrowUp" || e.key === "ArrowRight") {
        e.preventDefault(); if (picked !== item) setPicked(item); moveItem(item, -1);
      } else if (e.key === "Home") {
        e.preventDefault(); moveItemTo(item, "start");
      } else if (e.key === "End") {
        e.preventDefault(); moveItemTo(item, "end");
      }
    });
  }

  global.LemonLayout = { init: init, setCustomizing: setCustomizing,
    restoreDefaults: restoreDefaults,
    isCustomizing: function () { return customizing; } };
})(typeof window !== "undefined" ? window : this);
