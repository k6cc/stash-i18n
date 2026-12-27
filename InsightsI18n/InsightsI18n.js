/**
 * Insights - Stash UI plugin
 *
 * A stats dashboard on Stash's Stats page, below Stash's own numbers:
 * You (O's, streaks, a calendar, a day's timeline, watch time, what works
 * for you, your queue), Library (what you have and its records), Files and
 * quality (codecs, resolutions, bitrates, upgrades, space hogs, duplicates),
 * Metadata health (what is filled in, what is probably wrong) and
 * Collection (growth, tags, studio networks, who is in it). Everything is
 * computed in the browser from one paged read of the library plus a few
 * counts; every bar, day and row leads into Stash.
 *
 * Watch time per day is tracked here, while the scene player plays (not
 * card previews), and saved into this plugin's Stash config, so it is the
 * same on every device. History from the O Stats plugin can be imported.
 *
 * Replaces the O Stats and Stats Enhancer plugins; see the README.
 */
(function () {
  "use strict";
  if (window.__InsightsI18nLoaded) return;
  window.__InsightsI18nLoaded = true;

  // ==================== i18n ====================
  var PLUGIN_VERSION = '2.23.0-1';
  var _intlLocale = '';
  function tc(zh, en) {
    if (_intlLocale.indexOf('zh') === 0) return zh;
    return en;
  }
  function isZh() {
    return _intlLocale.indexOf('zh') === 0;
  }
  // the suite's "ago" in Chinese (RT.ago is the shared English wording)
  function agoZh(at, now) {
    const m = Math.floor(((now == null ? Date.now() : now) - at) / 60000);
    if (!(m >= 1)) return "刚刚";
    if (m < 60) return `${m} 分钟前`;
    if (m < 24 * 60) return `${Math.round(m / 60)} 小时前`;
    if (m < 48 * 60) return "昨天";
    return `${Math.round(m / 1440)} 天前`;
  }
  ;(function initIntlBridge() {
    try {
      var api = window.PluginApi;
      if (!api || !api.React || !api.patch || !api.libraries || !api.libraries.Intl) return;
      var React = api.React;
      function IntlBridge() {
        var intl = api.libraries.Intl.useIntl();
        React.useEffect(function () { _intlLocale = intl.locale || ''; });
        return null;
      }
      api.patch.before('App', function (props) {
        return [{ children: React.createElement(React.Fragment, null, React.createElement(IntlBridge), props.children) }];
      });
    } catch (e) {
      console.warn('[InsightsI18n] i18n bridge failed:', e);
    }
  })();
  console.log('[InsightsI18n] Insights I18n v' + PLUGIN_VERSION + ' loaded');

  const PLUGIN_ID = "InsightsI18n";
  const DATA_KEYS = ["watch", "ostatsImported", "dupLog", "prefs", "watchScenes", "pics"];   // in Suite Data's store when it is installed
  const DEBUG = (() => { try { return localStorage.getItem("insightsI18nDebug") === "1"; } catch (_) { return false; } })();
  const log = (m, lvl = "log") => { if (DEBUG || lvl === "error") console[lvl](`[${PLUGIN_ID}]`, m); };
  // the suite's shared runtime (2.15.0): GraphQL with a timeout, the toast,
  // "ago" and the route signal (MAINTENANCE §4.14i)
  const RT = suiteRuntime({ id: PLUGIN_ID });
  // the browser tab names the dashboard on Stash's Statistics page (the runtime's pageTitle, 2026-12-15)
  RT.pageTitle("/stats", "Insights");
  // everything a click acts on (onClick); 2.15.0 makes the same targets keyboard ones
  const ACT_SEL = "[data-tab],[data-set],[data-nav],[data-daynav],[data-day],[data-bar],[data-go],[data-act],[data-jump],[data-hub]";

  // The suite's shared runtime (audit 2026-11-03, docs/audit-2026-11-03.md, Ideas 1).
  // Every plugin carries this same copy, checked by scripts/check_shared.py against
  // scripts/shared/suiteRuntime.js. The first copy to load publishes it as
  // window.StashSuite and every other plugin uses that one, so there is one toast
  // stack, one keyboard owner, one route signal and one GraphQL helper with a
  // timeout. A copy with a higher RT_VER replaces an older one. Nothing here writes
  // data, and nothing here can start a device. o: { id: the plugin's id }.
  function suiteRuntime(o) {
    const RT_VER = 4;
    const W = typeof window !== "undefined" ? window : null;
    const have = W && W.StashSuite;
    let R = have;
    if (!(have && typeof have.ver === "number" && have.ver >= RT_VER && typeof have.toast === "function")) {
      // merged into what is there: the toolkits keep their registry on
      // window.StashSuite.toolkits, and replacing the object lost it
      const m = make();
      R = have && typeof have === "object" ? Object.assign(have, m) : m;
    }
    if (W && R !== have) { try { W.StashSuite = R; } catch (_) {} }
    const id = String((o && o.id) || "plugin");
    return {
      ver: R.ver,
      // toast(text, kind "info"|"done"|"warn"|"error", { action: { label, fn }, ms, id })
      // -> { close }. One design (THEME: Feedback); an `id` replaces that toast
      toast: (text, kind, opts) => R.toast(text, kind, { ...(opts || {}), from: id }),
      isTextEntry: (el) => R.isTextEntry(el),
      // the keyboard: one owner at a time, on <html data-owns-keys>
      keysOwner: () => R.keysOwner(),
      keysFree: () => R.keysFree(id),
      claimKeys: () => R.claimKeys(id),
      releaseKeys: () => R.releaseKeys(id),
      // gql(query, variables, { timeout ms }) -> data; throws a readable Error
      gql: (q, v, op) => R.gql(q, v, op),
      ago: (at, now) => R.ago(at, now),
      // onRoute(fn(location)) -> unsubscribe: after every SPA navigation
      onRoute: (fn) => R.onRoute(fn),
      // onPage("StudioPage", fn(props)) -> unsubscribe | false: after every render
      // of a patchable Stash page (0.32: PerformerPage, StudioPage, TagPage, GroupPage...)
      onPage: (name, fn) => R.onPage(name, fn),
      uiHost: () => R.uiHost(),
      // pageTitle(path, name): the browser tab reads "<name> | Stash" on the plugin's
      // own page (RT_VER 3, 2026-12-15; it read "Stash")
      pageTitle: (path, name) => R.pageTitle(path, name),
    };

    function make() {
      const D = typeof document !== "undefined" ? document : null;
      const later = (f, ms) => setTimeout(f, ms);
      // ── what counts as typing: text entry only. A range input keeps focus after
      // a drag, and treating it as typing made Stop (IntifaceSync's 0) do nothing.
      const NOT_TEXT = new Set(["range", "checkbox", "radio", "button", "submit", "reset", "color", "file", "image"]);
      function isTextEntry(el) {
        if (!el || !el.tagName) return false;
        const t = el.tagName;
        if (t === "INPUT") return !NOT_TEXT.has(String(el.type || "text").toLowerCase());
        return t === "TEXTAREA" || t === "SELECT" || !!el.isContentEditable;
      }
      // a fullscreen <video> paints none of its children: then the body
      function uiHost() {
        const fs = D && D.fullscreenElement;
        return fs && fs.tagName !== "VIDEO" ? fs : D && D.body;
      }
      // ── the toast. RT_VER 2 (2026-12-03, the user: "not dismissable", and
      // Funscript Toolkit's sat on the player's seek bar and blocked seeking):
      // a pill at the top centre under Stash's menu bar, away from every
      // player's controls; a dot in the kind's colour, the action as a quiet
      // button, a close button on every toast; the timer stops while the
      // pointer or focus is on it.
      const LIFE = { info: 3000, done: 3000, warn: 8000, error: 8000 };
      const CSS = "#sx-toasts { position: fixed; left: 50%; top: 12px; transform: translateX(-50%); z-index: 2147483000; display: flex;" +
        " flex-direction: column; align-items: center; gap: 6px; pointer-events: none; width: max-content; max-width: calc(100vw - 16px); }" +
        " #sx-toasts .sx-toast { pointer-events: auto; display: flex; align-items: center; gap: 8px; max-width: min(520px, calc(100vw - 16px));" +
        " min-height: 34px; padding: 4px 4px 4px 12px; color: var(--sx-tx, #CECDC3); font: 13px/1.4 system-ui, sans-serif; text-align: left;" +
        " box-sizing: border-box; background: var(--sx-raise, #343331); border: 1px solid var(--sx-line, #403E3C); border-top-color: var(--sx-edge, #575653);" +
        " border-radius: 18px; box-shadow: 0 1px 0 rgba(0,0,0,.45), 0 10px 28px -10px rgba(0,0,0,.6); animation: sx-toast-in .16s ease-out; }" +
        " #sx-toasts .sx-toast::before { content: \"\"; flex: none; width: 8px; height: 8px; border-radius: 8px; background: var(--tk, var(--sx-bl, #4385BE)); }" +
        " #sx-toasts .sx-toast[data-kind=done] { --tk: var(--sx-gr, #879A39); } #sx-toasts .sx-toast[data-kind=warn] { --tk: var(--sx-ye, #D0A215); }" +
        " #sx-toasts .sx-toast[data-kind=error] { --tk: var(--sx-re, #D14D41); }" +
        " #sx-toasts .sx-toast > span { min-width: 0; padding: 3px 0; overflow-wrap: anywhere; }" +
        " #sx-toasts .sx-toast button { flex: none; font: inherit; margin: 0; border: 0; background: none; cursor: pointer; border-radius: 12px; }" +
        " #sx-toasts .sx-toast .sx-act { padding: 3px 9px; font-size: 13px; font-weight: 600; color: var(--sx-bl-tx, var(--sx-bl, #4385BE)); }" +
        " #sx-toasts .sx-toast .sx-act:hover, #sx-toasts .sx-toast .sx-act:focus-visible { background: rgba(67,133,190,.16); }" +
        " #sx-toasts .sx-toast .sx-x { position: relative; width: 26px; height: 26px; padding: 0; color: var(--sx-tx2, #878580); }" +
        " #sx-toasts .sx-toast .sx-x::before, #sx-toasts .sx-toast .sx-x::after { content: \"\"; position: absolute; left: 8px; right: 8px; top: 12.25px;" +
        " height: 1.5px; border-radius: 1px; background: currentColor; transform: rotate(45deg); }" +
        " #sx-toasts .sx-toast .sx-x::after { transform: rotate(-45deg); }" +
        " #sx-toasts .sx-toast .sx-x:hover, #sx-toasts .sx-toast .sx-x:focus-visible { color: var(--sx-tx, #CECDC3); background: rgba(255,255,255,.08); }" +
        " #sx-toasts button:focus-visible { outline: 2px solid var(--sx-bl, #4385BE); outline-offset: 2px; }" +
        " @keyframes sx-toast-in { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: none; } }" +
        " @media (prefers-reduced-motion: reduce) { #sx-toasts .sx-toast { animation: none; } }" +
        " @media (max-width: 575.98px) { #sx-toasts .sx-toast .sx-x { width: 32px; height: 32px; } #sx-toasts .sx-toast .sx-x::before," +
        " #sx-toasts .sx-toast .sx-x::after { left: 10px; right: 10px; top: 15.25px; } }";
      let host = null;
      const named = new Map();
      // Under Stash's menu bar when it is at the top (it sits at the bottom
      // on some phone layouts); 12 px down in fullscreen. Pure, tested.
      function toastTop(nav, fs) {
        if (fs || !nav || !(nav.height > 0)) return 12;
        return nav.top < 24 && nav.bottom < 200 ? Math.round(nav.bottom + 10) : 12;
      }
      function ensureHost() {
        if (!D || typeof D.createElement !== "function" || !D.body) return null;
        if (!host) {
          // an older runtime's stack and style may be on the page already: take them over
          host = (D.getElementById && D.getElementById("sx-toasts")) || D.createElement("div");
          host.id = "sx-toasts";
          let st = D.getElementById && D.getElementById("sx-toasts-css");
          if (!st) {
            st = D.createElement("style");
            st.id = "sx-toasts-css";
            (D.head || D.body).appendChild(st);
          }
          if (st.getAttribute && st.getAttribute("data-v") !== String(RT_VER)) { st.textContent = CSS; st.setAttribute("data-v", String(RT_VER)); }
          try { D.addEventListener("fullscreenchange", () => { const p = uiHost(); if (host && p && host.parentNode !== p) p.appendChild(host); place(); }); } catch (_) {}
        }
        const p = uiHost();
        if (p && host.parentNode !== p) p.appendChild(host);
        place();
        return host;
      }
      function place() {
        if (!host || !host.style) return;
        let nav = null;
        try { const n = D.querySelector && D.querySelector(".top-nav, nav.navbar"); nav = n && n.getBoundingClientRect ? n.getBoundingClientRect() : null; } catch (_) {}
        host.style.top = `${toastTop(nav, host.parentNode !== D.body)}px`;
        host.style.bottom = "";
      }
      function closeToast(el) {
        if (!el) return;
        clearTimeout(el.__sxT);
        if (el.parentNode) el.parentNode.removeChild(el);
        for (const [k, v] of named) if (v === el) named.delete(k);
      }
      // the timer: stopped while the pointer or focus is on the toast, the rest after
      function arm(el, ms) {
        clearTimeout(el.__sxT);
        el.__sxLeft = ms;
        el.__sxEnd = Date.now() + ms;
        el.__sxT = ms > 0 && !el.__sxHold ? later(() => closeToast(el), ms) : null;
      }
      function hold(el, on) {
        if (on === !!el.__sxHold) return;
        el.__sxHold = on;
        if (!(el.__sxLeft > 0)) return;
        if (on) { clearTimeout(el.__sxT); el.__sxLeft = Math.max(800, el.__sxEnd - Date.now()); }
        else arm(el, Math.max(1500, el.__sxLeft));
      }
      function toast(text, kind, opts) {
        const k = LIFE[kind] ? kind : "info", op = opts || {};
        const h = ensureHost();
        if (!h) return { close() {} };
        const key = op.id ? `${op.from || ""}:${op.id}` : "";
        let el = key ? named.get(key) : null;
        if (!el || el.parentNode !== h) {
          el = D.createElement("div");
          el.className = "sx-toast";
          h.appendChild(el);
          if (key) named.set(key, el);
          el.addEventListener("mouseenter", () => hold(el, true));
          el.addEventListener("mouseleave", () => hold(el, false));
          el.addEventListener("focusin", () => hold(el, true));
          el.addEventListener("focusout", () => hold(el, false));
        }
        // three at most: the oldest plain message goes. 2026-12-22 (review S23):
        // an error, a warning or one with a button (Undo) stays until read, so
        // there may be up to five of those; then the oldest of them goes
        while (h.children && h.children.length > 3) {
          const old = Array.from(h.children).filter((x) => x !== el);
          const plain = old.find((x) => !x.__sxKeep);
          if (!plain && h.children.length <= 5) break;
          closeToast(plain || old[0]);
        }
        el.setAttribute("role", k === "error" ? "alert" : "status");
        el.setAttribute("data-kind", k);
        if (op.from) el.setAttribute("data-from", op.from);
        while (el.firstChild) el.removeChild(el.firstChild);
        const span = D.createElement("span");
        span.textContent = String(text == null ? "" : text);
        el.appendChild(span);
        const act = op.action && op.action.label && typeof op.action.fn === "function" ? op.action : null;
        el.__sxKeep = !!act || k === "error" || k === "warn";
        if (act) {
          const b = D.createElement("button");
          b.type = "button";
          b.className = "sx-act";
          b.textContent = String(act.label);
          b.addEventListener("click", (ev) => { if (ev && ev.stopPropagation) ev.stopPropagation(); closeToast(el); try { act.fn(); } catch (_) {} });
          el.appendChild(b);
        }
        const x = D.createElement("button");
        x.type = "button";
        x.className = "sx-x";
        x.setAttribute("aria-label", tc("关闭", "Close"));
        x.setAttribute("title", tc("关闭", "Close"));
        x.addEventListener("click", (ev) => { if (ev && ev.stopPropagation) ev.stopPropagation(); closeToast(el); });
        el.appendChild(x);
        arm(el, typeof op.ms === "number" ? op.ms : act ? 8000 : LIFE[k]);
        return { close: () => closeToast(el), el };
      }
      // ── the keyboard owner
      const root = () => (D && D.documentElement) || null;
      const keysOwner = () => { const r = root(); return (r && r.getAttribute && r.getAttribute("data-owns-keys")) || ""; };
      const keysFree = (who) => { const w = keysOwner(); return !w || w === who; };
      const claimKeys = (who) => { const r = root(); if (r && r.setAttribute) r.setAttribute("data-owns-keys", who); };
      const releaseKeys = (who) => { const r = root(); if (r && r.removeAttribute && keysOwner() === who) r.removeAttribute("data-owns-keys"); };
      // ── GraphQL, with a timeout: a hung request used to freeze a page and
      // stall its plugin's saves until a reload
      function httpWords(st) {
        if (st === 401) return "Stash returned 401: logged out?";
        if (st === 403) return "Stash refused this address (403): check public_whitelist in Stash's settings";
        return `Stash returned ${st}`;
      }
      async function gql(query, variables, op) {
        const ms = (op && op.timeout) || (/runPlugin(Operation|Task)/.test(String(query)) ? 180000 : 60000);
        const ac = typeof AbortController !== "undefined" ? new AbortController() : null;
        let timer = null;
        const late = new Promise((_, no) => {
          timer = later(() => { try { if (ac) ac.abort(); } catch (_) {} no(new Error(`Stash did not answer in ${Math.round(ms / 1000)} s`)); }, ms);
        });
        const run = (async () => {
          const res = await fetch("/graphql", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ query, variables: variables || {} }), signal: ac ? ac.signal : undefined });
          let json = null;
          try { json = await res.json(); } catch (_) {}
          if (!json) throw new Error(httpWords(res.status));
          if (json.errors && json.errors.length) throw new Error((json.errors[0] && json.errors[0].message) || "Stash error");
          return json.data == null ? null : json.data;
        })();
        try { return await Promise.race([run, late]); } finally { clearTimeout(timer); }
      }
      // ── "how long ago", one wording for the suite
      function ago(at, now) {
        const m = Math.floor(((now == null ? Date.now() : now) - at) / 60000);
        if (!(m >= 1)) return "just now";
        if (m < 60) return `${m} min ago`;
        if (m < 24 * 60) return `${Math.round(m / 60)} h ago`;
        if (m < 48 * 60) return "yesterday";
        return `${Math.round(m / 1440)} days ago`;
      }
      // ── one route signal: history's push/replace, Back/Forward, and a 1 s
      // look as a fallback (instead of every plugin's own poll and body observer)
      const routeSubs = new Set();
      let routeOn = false, lastHref = "";
      function fireRoute() {
        const loc = W && W.location;
        if (!loc || loc.href === lastHref) return;
        lastHref = loc.href;
        for (const f of [...routeSubs]) { try { f(loc); } catch (_) {} }
      }
      function routeInstall() {
        if (routeOn || !W || !W.history) return;
        routeOn = true;
        lastHref = W.location ? W.location.href : "";
        for (const m of ["pushState", "replaceState"]) {
          const orig = W.history[m];
          if (typeof orig !== "function") continue;
          try { W.history[m] = function () { const r = orig.apply(this, arguments); Promise.resolve().then(fireRoute); return r; }; } catch (_) {}
        }
        try { W.addEventListener("popstate", () => Promise.resolve().then(fireRoute)); } catch (_) {}
        try { setInterval(fireRoute, 1000); } catch (_) {}
      }
      function onRoute(fn) {
        if (typeof fn !== "function") return () => {};
        routeInstall();
        routeSubs.add(fn);
        return () => { routeSubs.delete(fn); };
      }
      // ── a patchable Stash page, once per page however many plugins ask: a host
      // after it that calls each subscriber after every render (never changing what
      // Stash draws). Performers Toolkit's PerformerPage host, made shared.
      const pages = new Map();
      function onPage(name, fn) {
        const api = W && W.PluginApi;
        if (typeof fn !== "function" || !api || !api.patch || typeof api.patch.after !== "function" || !api.React) return false;
        let set = pages.get(name);
        if (!set) {
          set = new Set();
          pages.set(name, set);
          const Rc = api.React, subs = set;
          const Host = function SuiteRuntimePageHost(p) {
            Rc.useEffect(() => { for (const f of [...subs]) { try { f(p.pageProps || {}); } catch (_) {} } });
            return null;
          };
          try {
            api.patch.after(name, function () {
              const props = arguments[0], result = arguments[arguments.length - 1];
              try { return Rc.createElement(Rc.Fragment, null, result, Rc.createElement(Host, { key: "sx-page-host", pageProps: props })); } catch (_) { return result; }
            });
          } catch (_) { pages.delete(name); return false; }
        }
        set.add(fn);
        return () => { set.delete(fn); };
      }
      // ── the tab's title on a plugin's own page. Stash names its own pages
      // ("Scenes | Stash") and leaves a plugin's route at its default, "Stash". A
      // title Stash made (that one, or one ending " | Stash") is replaced there by
      // "<name> | Stash"; any other title (Lockdown's run title) is left alone. On
      // leaving, ours goes back to "Stash" for Stash to name the next page. Checked
      // after every route change and whenever the page's <title> changes.
      const titles = new Map();
      let titleMine = "", titleWatch = false;
      function syncTitle() {
        if (!D || !W || !W.location) return;
        const p = String(W.location.pathname || "");
        let name = "";
        for (const [path, n] of titles) if (p === path || p.startsWith(path + "/")) { name = n; break; }
        const cur = String(D.title || "");
        if (name) {
          const want = `${name} | Stash`;
          if (cur !== want && (cur === "" || cur === "Stash" || / \| Stash$/.test(cur) || cur === titleMine)) { D.title = want; titleMine = want; }
        } else if (titleMine && cur === titleMine) { D.title = "Stash"; titleMine = ""; }
        else if (titleMine && cur !== titleMine) titleMine = "";
      }
      function pageTitle(path, name) {
        if (!path || !name) return () => {};
        titles.set(String(path), String(name));
        onRoute(syncTitle);
        if (!titleWatch && D && D.head && typeof MutationObserver === "function") {
          titleWatch = true;
          try { new MutationObserver(syncTitle).observe(D.head, { childList: true, subtree: true, characterData: true }); } catch (_) {}
        }
        syncTitle();
        return () => { titles.delete(String(path)); syncTitle(); };
      }
      return { ver: RT_VER, toast, toastTop, isTextEntry, keysOwner, keysFree, claimKeys, releaseKeys, gql, ago, onRoute, onPage, uiHost, pageTitle };
    }
  }

  const DAY = 86400000;

  // ═══ Pure helpers (tested) ═════════════════════════════════════════════════
  // Every day is a LOCAL calendar day. O Stats parsed "YYYY-MM-DD" with
  // new Date(), which is UTC, and filed O's under the wrong month and year
  // for anyone west of UTC; nothing here does that.

  const pad2 = (n) => String(n).padStart(2, "0");
  function dayKey(ms) {
    const d = new Date(ms);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }
  function dayStart(ms) { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); }
  // "YYYY-MM-DD" as local midnight.
  function parseDay(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || "");
    return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : null;
  }
  // A scene's release date (2.22.0, N3): Stash also keeps a year or a year and
  // month alone, which parseDay (birth dates read through it too) does not
  // take; 1 Jan 1970 is a computer's empty date, not a release.
  // { y, mo (1-12 or null), day (one is given), ms } or null.
  const isEpoch = (s) => String(s || "").slice(0, 10) === "1970-01-01";
  function releaseOf(s) {
    const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?(?:$|T| )/.exec(s || "");
    if (!m || +m[1] < 1901 || isEpoch(s)) return null;
    const ms = new Date(+m[1], (+m[2] || 1) - 1, +m[3] || 1).getTime();
    return { y: +m[1], mo: m[2] ? +m[2] : null, day: !!m[3], ms };
  }
  const releaseText = (s) => { const x = releaseOf(s); return !x ? "" : x.day ? fmtDate(x.ms) : x.mo ? fmtDate(x.ms, { month: "long", year: "numeric" }) : String(x.y); };
  // Calendar days between two day starts, safe across DST changes.
  function daysBetween(a, b) { return Math.round((dayStart(b) - dayStart(a)) / DAY); }
  function addDays(ms, n) { const d = new Date(ms); d.setDate(d.getDate() + n); return d.getTime(); }
  // Monday-start week containing ms.
  function weekStart(ms) { const d = new Date(dayStart(ms)); const wd = (d.getDay() + 6) % 7; return addDays(d.getTime(), -wd); }
  function toMs(t) {
    if (t === null || t === undefined || t === "") return null;
    const v = typeof t === "number" ? t : Date.parse(t);
    return Number.isFinite(v) ? v : null;
  }

  function fmtDur(sec) {
    const s = Math.max(0, Math.round(sec || 0));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    if (h >= 100) return `${h.toLocaleString()}h`;
    if (h) return `${h}h ${m}m`;
    if (m) return `${m}m`;
    return `${s}s`;
  }
  function fmtBytes(b) {
    const u = ["B", "KB", "MB", "GB", "TB", "PB"];
    let v = b || 0, i = 0;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`;
  }
  const pct = (x) => `${Math.round((x || 0) * 100)}%`;
  // some, but too few to round to 1 (2.22.0)
  const pctLess = (x) => (x > 0 && x < 0.005 ? "<1%" : pct(x));

  // ── O's over time ─────────────────────────────────────────────────────────

  // Every dated O as { t, scene }, plus the O's Stash counts that have no
  // date (older Stash versions, imports). Those still count in totals and
  // per-scene figures; day-based charts say how many they could not place.
  function collectOs(scenes) { return collectTimes(scenes, "oh", "o"); }
  // The same for plays (2.4): with "Hide O's" on, the You tab's calendar,
  // streaks and charts count plays instead. Stash's play_count can run ahead
  // of play_history the same way o_counter runs ahead of o_history.
  function collectPlays(scenes) { return collectTimes(scenes, "ph", "plays"); }
  function collectTimes(scenes, hist, count) {
    const events = [];
    let undated = 0;
    for (const s of scenes) {
      const times = (s[hist] || []).map(toMs).filter((x) => x !== null);
      for (const t of times) events.push({ t, scene: s.id });
      undated += Math.max(0, (s[count] || 0) - times.length);
    }
    events.sort((a, b) => a.t - b.t);
    return { events, undated };
  }
  // Everything the You tab draws from one kind of event.
  function activity({ events, undated }, now) {
    const byDay = countByDay(events);
    return { events, undated, byDay, st: streaks(byDay, now), record: recordDay(byDay), cal: calendar(byDay, now), wh: weekdayHour(events) };
  }

  function countByDay(events) {
    const m = new Map();
    for (const e of events) { const k = dayKey(e.t); m.set(k, (m.get(k) || 0) + 1); }
    return m;
  }

  // Current streak (consecutive days with an O, ending today, or yesterday
  // if today has none yet: still alive), best streak with its dates, and
  // the longest break between O days.
  function streaks(byDay, now) {
    const days = [...byDay.keys()].map(parseDay).sort((a, b) => a - b);
    let best = { len: 0, from: null, to: null }, run = 0, runFrom = null, prev = null, longestBreak = 0, gaps = [];
    for (const d of days) {
      // 2.22.0 (review 2026-12-22, N3): a day after a day is a step of one; left out, "usually" came out far too high
      if (prev !== null && daysBetween(prev, d) === 1) { run += 1; gaps.push(1); }
      else {
        if (prev !== null) { const gap = daysBetween(prev, d) - 1; longestBreak = Math.max(longestBreak, gap); gaps.push(gap + 1); }
        run = 1; runFrom = d;
      }
      if (run > best.len) best = { len: run, from: runFrom, to: d };
      prev = d;
    }
    const today = dayStart(now);
    let current = 0;
    if (days.length) {
      const last = days[days.length - 1];
      const since = daysBetween(last, today);
      if (since <= 1) {
        current = 1;
        for (let i = days.length - 2; i >= 0 && daysBetween(days[i], days[i + 1]) === 1; i--) current += 1;
      }
    }
    const lastDay = days.length ? days[days.length - 1] : null;
    return {
      current,
      atRisk: current > 0 && lastDay !== null && daysBetween(lastDay, today) === 1,
      best,
      longestBreak,
      daysSinceLast: lastDay === null ? null : daysBetween(lastDay, today),
      // 2.16.1 (design audit): "usually" from one or two gaps is not a habit yet
      avgGapDays: gaps.length >= 3 ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null,
    };
  }

  function recordDay(byDay) {
    let best = null;
    for (const [k, n] of byDay) if (!best || n > best.n || (n === best.n && k < best.day)) best = { day: k, n };
    return best;
  }

  // Bars for a period: { label, key, value, from, to } in order. kind:
  // "week" (7 days), "month" (its days), "year" (12 months). offset 0 is the
  // current one, -1 the one before.
  function periodBars(byDay, kind, offset, now) {
    const out = [];
    if (kind === "year") {
      const y = new Date(now).getFullYear() + offset;
      for (let m = 0; m < 12; m++) {
        const from = new Date(y, m, 1).getTime(), to = new Date(y, m + 1, 1).getTime();
        let v = 0;
        for (let d = from; d < to; d = addDays(d, 1)) v += byDay.get(dayKey(d)) || 0;
        out.push({ key: `${y}-${pad2(m + 1)}`, label: new Date(y, m, 1).toLocaleDateString(undefined, { month: "short" }), value: v, from, to });
      }
      return { title: String(y), bars: out };
    }
    if (kind === "month") {
      const base = new Date(now); const y = base.getFullYear(), m = base.getMonth() + offset;
      const first = new Date(y, m, 1).getTime(), next = new Date(y, m + 1, 1).getTime();
      for (let d = first; d < next; d = addDays(d, 1)) {
        out.push({ key: dayKey(d), label: String(new Date(d).getDate()), value: byDay.get(dayKey(d)) || 0, from: d, to: addDays(d, 1) });
      }
      return { title: new Date(first).toLocaleDateString(undefined, { month: "long", year: "numeric" }), bars: out };
    }
    const ws = addDays(weekStart(now), offset * 7);
    for (let i = 0; i < 7; i++) {
      const d = addDays(ws, i);
      out.push({ key: dayKey(d), label: new Date(d).toLocaleDateString(undefined, { weekday: "short" }), value: byDay.get(dayKey(d)) || 0, from: d, to: addDays(d, 1) });
    }
    const end = addDays(ws, 6);
    const f = (x) => new Date(x).toLocaleDateString(undefined, { month: "short", day: "numeric" });
    return { title: `${f(ws)} – ${f(end)}`, bars: out };
  }

  // GitHub-style year: 53 Monday-start columns ending this week.
  function calendar(byDay, now, weeks = 53) {
    const start = addDays(weekStart(now), -(weeks - 1) * 7);
    const cells = [];
    for (let i = 0; i < weeks * 7; i++) {
      const d = addDays(start, i);
      cells.push({ key: dayKey(d), value: byDay.get(dayKey(d)) || 0, future: d > dayStart(now), from: d });
    }
    return { start, cells, max: Math.max(1, ...cells.map((c) => c.value)) };
  }

  // 7 x 24: Monday first, local hours.
  function weekdayHour(events) {
    const m = Array.from({ length: 7 }, () => new Array(24).fill(0));
    for (const e of events) { const d = new Date(e.t); m[(d.getDay() + 6) % 7][d.getHours()] += 1; }
    return m;
  }

  // A day's events for the timeline: O's, and plays not already explained
  // by an O on the same scene or another play of it within 30 minutes (O
  // Stats' rule, kept). With `noO` (Hide O's) only the plays.
  function dayEvents(scenes, key, noO) {
    const os = [], plays = [];
    for (const s of scenes) {
      if (!noO) for (const t of (s.oh || []).map(toMs)) if (t !== null && dayKey(t) === key) os.push({ t, scene: s, o: true });
      for (const t of (s.ph || []).map(toMs)) if (t !== null && dayKey(t) === key) plays.push({ t, scene: s, o: false });
    }
    const near = (a, b) => Math.abs(a - b) < 30 * 60000;
    const kept = [];
    for (const p of plays.sort((a, b) => a.t - b.t)) {
      if (os.some((o) => o.scene === p.scene && near(o.t, p.t))) continue;
      if (kept.some((k) => k.scene === p.scene && near(k.t, p.t))) continue;
      kept.push(p);
    }
    return os.concat(kept).sort((a, b) => a.t - b.t);
  }

  // ── Traits: what works for you ────────────────────────────────────────────

  // "34C-24-34", "32DD", "34 E" -> cup group. Band-only or nonsense -> null.
  function cupOf(measurements) {
    // 2.20.2: past K too (Performers Toolkit 0.64.2's forum report: "34L" and "36HH" fell out of every
    // group), and only a real cup: any run of letters took "cm", "kg" and "in" for one ("55 kg" read DD+)
    const m = /\b(\d{2,3})\s*(AA|A|B|C|D{1,4}|EE?|FF?|GG?|HH?|I|JJ?|KK?|[L-Q])\b/i.exec(measurements || "");
    if (!m) return null;
    const c = m[2].toUpperCase();
    if (c === "AA" || c === "A") return "A";
    if (c === "B" || c === "C" || c === "D") return c;
    return "DD+";
  }
  function heightGroup(cm) {
    if (!cm) return null;
    if (cm < 155) return "under 155 cm";
    if (cm < 165) return "155–164 cm";
    if (cm < 175) return "165–174 cm";
    return "175 cm and up";
  }
  function weightGroup(kg) {
    if (!kg) return null;
    if (kg < 50) return "under 50 kg";
    if (kg < 60) return "50–59 kg";
    if (kg < 70) return "60–69 kg";
    return "70 kg and up";
  }
  // Whole years old on the day of the scene.
  function ageAt(birth, onDay) {
    const a = rawAge(birth, onDay);
    return a !== null && a >= 16 && a < 100 ? a : null;
  }
  function ageGroup(a) {
    // 2.11: an age under 18 can only be a wrong birthdate; it used to land
    // in "18–21" (ageAt keeps 16 and 17 for the timeline's sake), now it is
    // left out like an unknown one (forum, sashi)
    if (a === null || a === undefined || a < 18) return null;
    if (a < 22) return "18–21";
    if (a < 26) return "22–25";
    if (a < 31) return "26–30";
    if (a < 36) return "31–35";
    if (a < 41) return "36–40";
    if (a < 46) return "41–45";
    if (a < 51) return "46–50";
    return "51 and up";
  }
  // Years into a career when the scene came out.
  function careerGroup(careerStart, onDay) {
    const cs = parseInt(String(careerStart || "").slice(0, 4), 10);
    const y = parseInt(String(onDay || "").slice(0, 4), 10);
    if (!cs || !y || y < cs) return null;
    const n = y - cs;
    if (n < 2) return "first 2 years";
    if (n < 6) return "years 3–5";
    if (n < 11) return "years 6–10";
    return "over 10 years in";
  }
  const yesNo = (s, yes, no) => (s === null || s === undefined ? null : String(s).trim() && !/^(no|none|n\/a)$/i.test(String(s).trim()) ? yes : no);
  function naturalGroup(fake) {
    const f = String(fake || "").trim().toLowerCase();
    if (!f) return null;
    return /^(n|no|natural)/.test(f) ? "natural" : "enhanced";
  }
  // ISO country code -> regional indicator flag. Names stay as they are.
  function flagOf(code) {
    const c = String(code || "").trim().toUpperCase();
    return /^[A-Z]{2}$/.test(c) ? String.fromCodePoint(...[...c].map((ch) => 127397 + ch.charCodeAt(0))) : "";
  }
  function lengthGroup(sec) {
    if (!sec) return null;
    if (sec < 600) return "under 10 min";
    if (sec < 1800) return "10–30 min";
    if (sec < 3600) return "30–60 min";
    return "over an hour";
  }
  // 2.22.0 (N5): from the Files tab's buckets, so a wide film or an upright
  // clip is in the same group there and here (this read the height alone)
  function resolutionGroup(w, h) {
    const b = h ? resBucket(w || h, h) : null;
    if (!b) return null;
    return b === "8K" || b === "5K+" || b === "4K" ? "4K and up" : b === "1440p" || b === "1080p" ? "1080p" : b === "720p" ? "720p" : "SD";
  }
  function eraGroup(date) {
    const y = parseInt(String(date || "").slice(0, 4), 10);
    if (!y || isEpoch(date)) return null;
    if (y < 2005) return "before 2005";
    const from = y - ((y - 2005) % 5);
    return `${from}–${from + 4}`;
  }
  function castGroup(n) {
    if (!n) return null;
    return n === 1 ? "solo" : n === 2 ? "two performers" : "three or more";
  }

  // The trait each performer dimension reads, per (performer, scene).
  const PERFORMER_TRAITS = [
    { id: "country", label: "Nationality", labelZh: "国籍", get: (p) => countryCode(p.country) },
    { id: "ethnicity", label: "Ethnicity", labelZh: "族裔", get: (p) => p.ethnicity || null },
    { id: "hair", label: "Hair", labelZh: "头发", get: (p) => p.hair || null },
    { id: "eyes", label: "Eyes", labelZh: "眼睛", get: (p) => p.eyes || null },
    { id: "height", label: "Height", labelZh: "身高", get: (p) => heightGroup(p.height) },
    { id: "weight", label: "Weight", labelZh: "体重", get: (p) => weightGroup(p.weight) },
    { id: "cup", label: "Cup size", labelZh: "罩杯", get: (p) => cupOf(p.measurements) },
    { id: "natural", label: "Natural or enhanced", labelZh: "天然或隆胸", get: (p) => naturalGroup(p.fake) },
    { id: "tattoos", label: "Tattoos", labelZh: "纹身", get: (p) => yesNo(p.tattoos, "tattoos", "no tattoos") },
    { id: "piercings", label: "Piercings", labelZh: "穿孔", get: (p) => yesNo(p.piercings, "piercings", "no piercings") },
    { id: "age", label: "Age in the scene", labelZh: "场景中的年龄", get: (p, s) => ageGroup(ageAt(p.birth, shotOn(s))) },
    { id: "career", label: "Career stage in the scene", labelZh: "场景中的职业阶段", get: (p, s) => careerGroup(p.careerStart, shotOn(s)) },
    { id: "favourite", label: "Favourites", labelZh: "最爱", get: (p) => (p.fav ? "favourites" : "not favourites") },
    { id: "ptags", label: "Performer tags", labelZh: "演员标签", multi: (p) => (p.tags || []).map((t) => t[1]) },
  ];
  const SCENE_TRAITS = [
    { scene: true, id: "tags", label: "Scene tags", labelZh: "场景标签", multi: (s) => (s.tags || []).map((t) => t[1]) },
    { scene: true, id: "studio", label: "Studios", labelZh: "工作室", get: (s) => (s.studio ? s.studio.name : null) },
    { scene: true, id: "cast", label: "Cast", labelZh: "参演人数", get: (s) => castGroup((s.perf || []).length) },
    { scene: true, id: "length", label: "Length", labelZh: "时长", get: (s) => lengthGroup(s.dur) },
    { scene: true, id: "resolution", label: "Resolution", labelZh: "分辨率", get: (s) => resolutionGroup(s.w, s.h) },
    { scene: true, id: "era", label: "Released", labelZh: "发行年份", get: (s) => eraGroup(s.date) },
    { scene: true, id: "interactive", label: "Interactive", labelZh: "可交互", get: (s) => (s.interactive ? "interactive" : "not interactive") },
  ];

  // 2.16.1 (design audit; Performers Toolkit 0.32.2's rule): a lift is worth printing only on enough to
  // tell. With 2 O's in a handful of scenes a group read as "12×" and led Your strongest pulls, because
  // `small` let a group through on 3 plays whatever metric was shown. A lift needs the library to have
  // 10 of the metric in all (under that one O is over a tenth of the share), and the group 3 of its own,
  // or 3 expected from its size: 0 O's where 15 were expected is a real "less", 0 where 0.2 were is not.
  // Watch time counts its plays. Rows that fail keep their place with a plain count, no "×", tone or rank.
  const LIFT_ROW_MIN = 3, LIFT_TOT_MIN = 10;
  const liftCount = (r, metric) => (metric === "o" ? +r.o || 0 : +r.plays || 0);
  const liftTotal = (tot, metric) => (metric === "o" ? +(tot && tot.o) || 0 : +(tot && tot.plays) || 0);
  function liftSure(r, tot, metric) {
    const all = liftTotal(tot, metric);
    if (all < LIFT_TOT_MIN) return false;
    return liftCount(r, metric) >= LIFT_ROW_MIN || (+r.libShare || 0) * all >= LIFT_ROW_MIN;
  }

  // One dimension's rows. A scene counts once per value, however many of
  // its performers share it. Shares are of the library's scenes, O's,
  // plays and watch time; lift = share of O's / share of scenes (and the
  // same for plays). Rows under the sample size are marked `small`.
  // 2.11 opts.gender (a Stash gender, "" for not set): only scenes with a
  // performer of that gender count, and only those performers give the
  // performer traits, so the shares compare like with like (forum: age in
  // the scene for women and men apart; user: trans performers on their own).
  function traitRows(scenes, perfById, dim, opts = {}) {
    const minScenes = opts.minScenes ?? 5;
    const g = opts.gender ?? null;
    const fits = (pid) => { const p = perfById.get(pid); return !!p && (p.gender || "") === g; };
    // 2.22.0 (review 2026-12-22, N4): the totals are of the scenes where the
    // detail is known (`unknown` counts the others). Measured against every
    // scene, the ones nobody has filled in, mostly unwatched too, pushed every
    // known value over its share.
    const tot = { scenes: 0, o: 0, plays: 0, watch: 0, unknown: 0 };
    const rows = new Map();
    for (const s of scenes) {
      if (g !== null && !(s.perf || []).some(fits)) continue;
      const vals = new Set();
      if (dim.scene) {
        if (dim.multi) for (const v of dim.multi(s)) vals.add(v);
        else { const v = dim.get(s); if (v) vals.add(v); }
      } else {
        for (const pid of s.perf || []) {
          const p = perfById.get(pid);
          if (!p || (g !== null && (p.gender || "") !== g)) continue;
          if (dim.multi) for (const v of dim.multi(p, s)) vals.add(v);
          else { const v = dim.get(p, s); if (v) vals.add(v); }
        }
      }
      if (!vals.size) { tot.unknown += 1; continue; }
      tot.scenes += 1; tot.o += s.o || 0; tot.plays += s.plays || 0; tot.watch += s.playDur || 0;
      for (const v of vals) {
        let r = rows.get(v);
        if (!r) rows.set(v, (r = { value: v, scenes: 0, o: 0, plays: 0, watch: 0 }));
        r.scenes += 1; r.o += s.o || 0; r.plays += s.plays || 0; r.watch += s.playDur || 0;
      }
    }
    const out = [...rows.values()].map((r) => {
      const libShare = tot.scenes ? r.scenes / tot.scenes : 0;
      const oShare = tot.o ? r.o / tot.o : 0;
      const playShare = tot.plays ? r.plays / tot.plays : 0;
      const watchShare = tot.watch ? r.watch / tot.watch : 0;
      return { ...r, libShare, oShare, playShare, watchShare,
               lift: libShare ? oShare / libShare : 0, playLift: libShare ? playShare / libShare : 0,
               small: r.scenes < minScenes || (r.o < 2 && r.plays < 3) };
    });
    return { rows: out, total: tot };
  }

  // Green above 1.25, coral below 0.8, neutral between.
  function liftTone(lift) { return lift >= 1.25 ? "up" : lift <= 0.8 ? "down" : "even"; }

  // ── People and scenes ─────────────────────────────────────────────────────

  function performerTable(scenes, perfById, now) {
    const m = new Map();
    for (const s of scenes) {
      const lastO = Math.max(0, ...(s.oh || []).map(toMs).filter((x) => x !== null));
      for (const pid of s.perf || []) {
        let r = m.get(pid);
        if (!r) m.set(pid, (r = { id: pid, o: 0, scenes: 0, plays: 0, watch: 0, lastO: 0 }));
        r.o += s.o || 0; r.scenes += 1; r.plays += s.plays || 0; r.watch += s.playDur || 0;
        if (lastO > r.lastO) r.lastO = lastO;
      }
    }
    const rows = [...m.values()].map((r) => ({ ...r, p: perfById.get(r.id) || null, perScene: r.scenes ? r.o / r.scenes : 0 }));
    const sixMonths = 182 * DAY;
    return {
      byId: new Map(rows.map((r) => [r.id, r])),
      byO: rows.filter((r) => r.o > 0).sort((a, b) => b.o - a.o || b.scenes - a.scenes),
      byRate: rows.filter((r) => r.scenes >= 3 && r.o > 0).sort((a, b) => b.perScene - a.perScene || b.o - a.o),
      byWatch: rows.filter((r) => r.watch > 0).sort((a, b) => b.watch - a.watch),
      byPlays: rows.filter((r) => r.plays > 0).sort((a, b) => b.plays - a.plays || b.watch - a.watch),
      neglected: rows.filter((r) => r.p && r.p.fav && (r.lastO === 0 || now - r.lastO > sixMonths))
        .sort((a, b) => (a.lastO || 0) - (b.lastO || 0)),
    };
  }

  function topScenes(scenes, now) {
    const lastOf = (s) => Math.max(0, ...(s.oh || []).map(toMs).filter((x) => x !== null));
    return {
      byO: scenes.filter((s) => s.o > 0).sort((a, b) => b.o - a.o).slice(0, 10),
      byPlays: scenes.filter((s) => s.plays > 0).sort((a, b) => b.plays - a.plays || b.playDur - a.playDur).slice(0, 10),
      unvisited: scenes.filter((s) => s.o >= 2 && lastOf(s) && now - lastOf(s) > 90 * DAY)
        .sort((a, b) => b.o - a.o).slice(0, 10).map((s) => ({ ...s, lastO: lastOf(s) })),
    };
  }

  // ── Library ───────────────────────────────────────────────────────────────

  // 2.13.1 (a forum report: "Longest" 26 h, from DVD VOB files): ffprobe reads some MPEG program streams'
  // length wrongly. A duration over 6 hours, or over 4 hours in a VOB / MPEG-PS file, is not a scene's:
  // left out of Longest, the totals, the averages, the median and the per-hour figures, and counted in a
  // note instead (the scene itself stays everywhere else).
  const ODD_DUR = 6 * 3600, ODD_DUR_PS = 4 * 3600;
  const PS_FMT = /^(vob|mpeg|mpg|mpegps|mpeg-ps|m2p|ps|dvd)$/i;
  function oddDur(s) {
    const d = +(s && s.dur) || 0;
    if (!(d > 0)) return false;
    return d > ODD_DUR || (d > ODD_DUR_PS && PS_FMT.test(String(s.fmt || "")));
  }
  const durOf = (s) => (oddDur(s) ? 0 : +s.dur || 0);

  function library(scenes) {
    const t = { scenes: scenes.length, size: 0, secs: 0, rated: 0, organized: 0, played: 0, withO: 0, odd: 0 };
    const released = new Map(), added = new Map();
    for (const s of scenes) {
      if (oddDur(s)) t.odd += 1;
      t.size += s.size || 0; t.secs += durOf(s);
      if (s.rating !== null && s.rating !== undefined) t.rated += 1;
      if (s.organized) t.organized += 1;
      if (s.plays > 0) t.played += 1;
      if (s.o > 0) t.withO += 1;
      const rel = releaseOf(s.date), ry = rel ? rel.y : 0;
      if (ry) released.set(ry, (released.get(ry) || 0) + 1);
      if (s.created) { const ay = new Date(s.created).getFullYear(); added.set(ay, (added.get(ay) || 0) + 1); }
    }
    const years = (m) => [...m.entries()].sort((a, b) => a[0] - b[0]).map(([year, n]) => ({ year, n }));
    return { totals: t, released: years(released), added: years(added) };
  }

  // O's per scene and share played, by rating band.
  function ratingBands(scenes) {
    const bands = [
      { label: tc("5 星", "5 stars"), test: (r) => r >= 90 }, { label: tc("4 星", "4 stars"), test: (r) => r >= 70 && r < 90 },
      { label: tc("3 星", "3 stars"), test: (r) => r >= 50 && r < 70 }, { label: tc("2 星及以下", "2 stars and below"), test: (r) => r < 50 },
      { label: tc("未评分", "not rated"), test: (r) => r === null || r === undefined },
    ];
    return bands.map((b) => {
      const ss = scenes.filter((s) => b.test(s.rating));
      const o = ss.reduce((a, s) => a + (s.o || 0), 0);
      return { label: b.label, scenes: ss.length, o, perScene: ss.length ? o / ss.length : 0,
               played: ss.length ? ss.filter((s) => s.plays > 0).length / ss.length : 0 };
    });
  }

  // ── Backlog ───────────────────────────────────────────────────────────────
  // Each row carries the scene-list filter that shows the same scenes, so a
  // click lands on exactly what was counted.
  const BACKLOG = [
    { id: "unwatched", label: "Never watched", icon: "eye-off", test: (s) => !s.plays,
      criteria: [{ type: "play_count", modifier: "EQUALS", value: { value: 0 } }], sort: "created_at" },
    { id: "unrated", label: "Watched, not rated", icon: "star", test: (s) => s.plays > 0 && (s.rating === null || s.rating === undefined),
      criteria: [{ type: "play_count", modifier: "GREATER_THAN", value: { value: 0 } }, { type: "rating100", modifier: "IS_NULL" }], sort: "last_played_at" },
    { id: "started", label: "Started, not finished", icon: "player-pause", test: (s) => s.resume > 0,
      criteria: [{ type: "resume_time", modifier: "GREATER_THAN", value: { value: 0 } }], sort: "last_played_at" },
    { id: "teasers", o: true, label: "Played 3+ times, no O", icon: "drop-off", test: (s) => s.plays >= 3 && !s.o,
      criteria: [{ type: "play_count", modifier: "GREATER_THAN", value: { value: 2 } }, { type: "o_counter", modifier: "EQUALS", value: { value: 0 } }], sort: "play_count" },
    { id: "loved", o: true, label: "Rated 3.5 stars and up, never an O", icon: "heart", test: (s) => s.rating >= 70 && !s.o,
      criteria: [{ type: "rating100", modifier: "GREATER_THAN", value: { value: 69 } }, { type: "o_counter", modifier: "EQUALS", value: { value: 0 } }], sort: "rating" },
    { id: "unorganized", label: "Not organized", icon: "folder", test: (s) => !s.organized,
      criteria: [{ type: "organized", value: "false" }], sort: "created_at" },
  ];
  // The queue's labels in Chinese, by row id (the array itself is read for
  // its filter and its test, so its labels stay as they are).
  const BACKLOG_ZH = {
    unwatched: "从未观看", unrated: "看过但未评分", started: "看了一半没看完",
    teasers: "播放 3 次以上，却从未有过 O", loved: "评分 4 星及以上，却从未有过 O", unorganized: "未整理",
  };
  // Rows marked `o` are about O's and go with "Hide O's".
  function backlog(scenes, now, noO) {
    return BACKLOG.filter((b) => !(noO && b.o)).map((b) => {
      const hits = scenes.filter(b.test);
      const oldest = hits.reduce((m, s) => (s.created && (!m || s.created < m) ? s.created : m), null);
      return { ...b, label: (isZh() && BACKLOG_ZH[b.id]) || b.label, n: hits.length, oldestDays: oldest ? daysBetween(oldest, now) : null };
    });
  }

  // Stash's list URLs carry each criterion as JSON with { } swapped for ( )
  // outside strings, URL-encoded with ?#&;=+ escaped (the same encoding
  // QuickTools and Collections use).
  function encodeCriterion(obj) {
    let inString = false, escaped = false, out = "";
    for (const ch of JSON.stringify(obj)) {
      if (escaped) { escaped = false; out += ch; continue; }
      if (ch === "\\" && inString) { escaped = true; out += ch; continue; }
      if (ch === '"') inString = !inString;
      out += (!inString && ch === "{") ? "(" : (!inString && ch === "}") ? ")" : ch;
    }
    let s = encodeURI(out);
    for (const c of "?#&;=+") s = s.split(c).join(encodeURIComponent(c));
    return s;
  }
  function listUrl(base, criteria, sort, dir = "desc") {
    return `${base}?${criteria.map((c) => "c=" + encodeCriterion(c)).join("&")}${sort ? `&sortby=${sort}&sortdir=${dir}` : ""}`;
  }

  // Watch per O over the last `days`: tracked seconds / dated O's on the
  // days that have tracking (so days before tracking began do not count).
  // 2.16.1 (design audit): an average needs LIFT_ROW_MIN O's; one O in a month made "about 9 h per O".
  function watchPerO(watchByDay, byDay, now, days = 30) {
    let secs = 0, os = 0;
    for (let i = 0; i < days; i++) {
      const k = dayKey(addDays(now, -i));
      if (!watchByDay[k]) continue;
      secs += watchByDay[k];
      os += byDay.get(k) || 0;
    }
    return os >= LIFT_ROW_MIN ? secs / os : null;
  }

  // Merge O Stats' watch_data.json into ours: per day, the larger of the
  // two (both trackers may have run on the same day; adding would count it
  // twice). Accepts its two formats.
  function mergeOStats(ours, theirs) {
    const out = { ...(ours || {}) };
    const src = theirs && theirs.data && typeof theirs.data === "object" ? theirs.data : theirs || {};
    let days = 0;
    for (const [k, v] of Object.entries(src)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) continue;
      const secs = typeof v === "number" ? v : typeof v === "string" ? parseFloat(v.split(",")[0]) : v && typeof v.totalTime === "number" ? v.totalTime : NaN;
      if (!Number.isFinite(secs) || secs <= 0) continue;
      if (!out[k] || secs > out[k]) { out[k] = Math.round(secs); days += 1; }
    }
    return { merged: out, days };
  }

  // Add pending seconds per day onto what is stored (read-merge-write: two
  // devices both add, neither overwrites).
  function addWatch(stored, pending) {
    const out = { ...(stored || {}) };
    for (const [k, v] of Object.entries(pending || {})) out[k] = Math.round((out[k] || 0) + v);
    return out;
  }
  // 2.16.0: the same seconds per scene, `{day: {sceneId: [seconds, first]}}`
  // (first = when that scene's player first played that day, ms). Stash's
  // play_duration is a scene's lifetime total and play_history has no
  // lengths, so a day's time per scene can only come from this tracker; the
  // tick that adds a second to `watch` adds it here too, so a day's rows add
  // up to its total. Seconds add, first keeps the earlier; other days and
  // scenes ride through untouched (rule 5), a value that is not a pair is kept.
  function addWatchScenes(stored, pending) {
    const out = { ...(stored || {}) };
    for (const [day, per] of Object.entries(pending || {})) {
      if (!per || typeof per !== "object") continue;
      const d = out[day] && typeof out[day] === "object" && !Array.isArray(out[day]) ? { ...out[day] } : {};
      for (const [id, v] of Object.entries(per)) {
        if (!Array.isArray(v) || !Number.isFinite(v[0])) continue;
        const was = Array.isArray(d[id]) ? d[id] : [0, 0];
        const firsts = [was[1], v[1]].filter((x) => Number.isFinite(x) && x > 0);
        d[id] = [Math.round((Number(was[0]) || 0) + v[0]), firsts.length ? Math.min(...firsts) : 0];
      }
      out[day] = d;
    }
    return out;
  }
  // Seconds watched as a phone-short phrase: "<1 min", "30 min", "1 h 5 min", "2 h".
  // Floored like fmtDur, so rows never read more than the day's total.
  function fmtWatched(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    if (s < 60) return tc("不到 1 分钟", "<1 min");
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return h ? (m ? tc(`${h} 小时 ${m} 分`, `${h} h ${m} min`) : tc(`${h} 小时`, `${h} h`)) : tc(`${m} 分钟`, `${m} min`);
  }
  // The day window's list (2.16.0, forum): one row per scene, from the
  // timeline's events and the tracker's seconds for that day. t is the
  // first of them (first play, O or tracked second), so a scene played three
  // times shows when it was first played; secs is the day's time on it; o
  // its O's that day. A scene watched but with no play in Stash's history
  // (Stash counts a play only past its threshold) still gets its row, so the
  // rows add up to the day's tracked total. Scenes no longer in the library
  // are left out.
  function dayRows(ev, perDay, byId) {
    const rows = new Map();
    const row = (scene) => { let r = rows.get(scene.id); if (!r) rows.set(scene.id, (r = { scene, t: Infinity, o: 0, plays: 0, secs: 0 })); return r; };
    for (const e of ev || []) { const r = row(e.scene); r.t = Math.min(r.t, e.t); if (e.o) r.o += 1; else r.plays += 1; }
    for (const [id, v] of Object.entries(perDay && typeof perDay === "object" ? perDay : {})) {
      const scene = rows.has(String(id)) ? rows.get(String(id)).scene : byId.get(String(id));
      if (!scene || !Array.isArray(v)) continue;
      const r = row(scene);
      r.secs += Math.max(0, Number(v[0]) || 0);
      if (Number.isFinite(v[1]) && v[1] > 0) r.t = Math.min(r.t, v[1]);
    }
    return [...rows.values()].sort((a, b) => a.t - b.t).map((r) => (r.t === Infinity ? { ...r, t: null } : r));
  }

  // Stash's interface language (Settings > Interface > Language, "en-GB") as a locale, or "" (2.13.1)
  const uiLang = { v: "" };
  function uiLangOf(v) {
    const t = String(v == null ? "" : v).trim().replace(/_/g, "-");
    if (!t) return "";
    try { return Intl.getCanonicalLocales(t)[0] || ""; } catch (_) { return ""; }
  }

  // ── Countries ─────────────────────────────────────────────────────────────
  // Stash stores an ISO code, but older data and imports have names
  // ("United States", "czech republic"); both become the code.
  let regionCodes = null;
  function countryCode(raw) {
    const s = String(raw || "").trim();
    if (!s) return null;
    if (/^[A-Za-z]{2}$/.test(s)) return s.toUpperCase();
    if (!regionCodes) {
      regionCodes = new Map();
      try {
        const dn = new Intl.DisplayNames(["en"], { type: "region" });
        for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) {
          const code = String.fromCharCode(a, b);
          let name = null;
          try { name = dn.of(code); } catch (_) {}
          if (name && name !== code) regionCodes.set(name.toLowerCase(), code);
        }
      } catch (_) {}
      for (const [k, v] of [["usa", "US"], ["united states of america", "US"], ["uk", "GB"], ["england", "GB"], ["great britain", "GB"],
                            ["czech republic", "CZ"], ["russian federation", "RU"], ["holland", "NL"]]) regionCodes.set(k, v);
    }
    return regionCodes.get(s.toLowerCase()) || s;
  }

  // ── Files ─────────────────────────────────────────────────────────────────

  // Names as the rest of the suite writes them (Flexoki.js VIDEO_NAME,
  // THEME "Suite conventions"): H264, not H.264; Real, not RealVideo.
  const VCODEC = { h264: "H264", avc1: "H264", hevc: "HEVC", h265: "HEVC", av1: "AV1", vp9: "VP9", vp8: "VP8",
    vp6: "VP6", vp6f: "VP6", mpeg4: "MPEG-4", msmpeg4: "MPEG-4", msmpeg4v1: "MPEG-4", msmpeg4v2: "MPEG-4", msmpeg4v3: "MPEG-4",
    wmv1: "WMV", wmv2: "WMV", wmv3: "WMV", vc1: "VC-1", mpeg2video: "MPEG-2", mpeg1video: "MPEG-1", prores: "ProRes",
    h263: "H263", flv1: "FLV", theora: "Theora", rv30: "Real", rv40: "Real" };
  const ACODEC = { aac: "AAC", opus: "Opus", ac3: "AC-3", eac3: "E-AC-3", mp3: "MP3", mp2: "MP2", flac: "FLAC",
    vorbis: "Vorbis", wmav1: "WMA", wmav2: "WMA", wmapro: "WMA", dts: "DTS", truehd: "TrueHD", alac: "ALAC" };
  function codecName(raw, audio) {
    const c = String(raw || "").trim().toLowerCase();
    if (!c) return audio ? "none" : "unknown";
    if (audio && c.startsWith("pcm")) return "PCM";
    return (audio ? ACODEC : VCODEC)[c] || c.toUpperCase();
  }
  // The suite's three codec tiers (user: HEVC and AV1 ideal, H264 second,
  // the rest bad; Flexoki.js VIDEO_TIER draws them on scene cards). Up to
  // 2.5 Insights had its own "legacy" list, which left VP9, VP8, ProRes
  // and any codec it did not know out of "Worth upgrading"; they count as
  // poor now. "unknown" (no codec recorded) is no tier: nothing to judge.
  const VIDEO_TIER = { HEVC: "good", AV1: "good", H264: "ok" };
  const codecTier = (name) => (!name || name === "unknown" ? null : VIDEO_TIER[name] || "poor");
  const isPoor = (name) => codecTier(name) === "poor";
  // the tiers' colours, as on Flexoki's cards: the ideal case quiet grey,
  // H264 yellow, poor red; no tier the faint grey
  const TIER_COLOR = { good: "var(--sx-grey)", ok: "var(--sx-ye-l)", poor: "var(--sx-re-l)" };
  const tierColor = (name) => TIER_COLOR[codecTier(name)] || "var(--sx-tx3)";
  // Audio is fine unless it is one of the poor ones (Flexoki.js AUDIO_FINE).
  const AUDIO_FINE = new Set(["AAC", "MP3", "AC-3", "E-AC-3", "Opus", "FLAC", "DTS", "Vorbis", "ALAC", "TrueHD"]);
  const audioColor = (name) => (AUDIO_FINE.has(name) ? TIER_COLOR.good : TIER_COLOR.poor);
  // How well a codec packs a picture, for picking which duplicate to keep:
  // the tiers' order (VP9 sat with HEVC up to 2.5), VP9/VP8 still above
  // the older poor ones.
  const CODEC_RANK = { AV1: 5, HEVC: 4, H264: 3, VP9: 2, VP8: 2 };

  // Stash reports ffprobe's container names; "matroska" is an .mkv.
  function containerName(format, basename) {
    const f = String(format || "").trim().toLowerCase();
    const named = { matroska: "mkv", mpegts: "ts", "matroska,webm": "mkv", "mov,mp4,m4a,3gp,3g2,mj2": "mp4" }[f];
    if (named) return named;
    if (f && f.length <= 5) return f;
    const ext = (/\.([a-z0-9]{2,5})$/i.exec(basename || "") || [])[1];
    return ext ? ext.toLowerCase() : f || "unknown";
  }

  // By the shorter side, or the long side as if it were 16:9, whichever is
  // more: a portrait 1080x1920 is 1080p like its landscape twin, and a
  // 1920x800 cinema crop is 1080p, not 720p.
  const RES_ORDER = ["8K", "5K+", "4K", "1440p", "1080p", "720p", "480p", "below 480p"];
  // The suite's resolution colours, red to magenta (Flexoki's fx-res chips:
  // 480p #F89A8A ... 8K #F4A4C2). Below 480p is the next red down, so the
  // two lowest still tell apart in the ring and the legend.
  const RES_COLOR = { "8K": "var(--sx-ma-l)", "5K+": "var(--sx-pu-l)", "4K": "var(--sx-bl-l)", "1440p": "var(--sx-cy-l)", "1080p": "var(--sx-gr-l)", "720p": "var(--sx-ye-l)",
                      "480p": "var(--sx-re-l)", "below 480p": "var(--sx-re-tx)" };
  function resBucket(w, h) {
    const short = w && h ? Math.min(w, h) : h || w || 0;
    if (!short) return null;
    const s = Math.max(short, w && h ? Math.round(Math.max(w, h) * 9 / 16) : 0);
    if (s >= 4000) return "8K";
    if (s >= 2600) return "5K+";
    if (s >= 2000) return "4K";
    if (s >= 1300) return "1440p";
    if (s >= 1000) return "1080p";
    if (s >= 700) return "720p";
    if (s >= 460) return "480p";
    return "below 480p";
  }
  // one table for the buckets and the lists they open (2.22.0, N5): Stash's
  // frame rate filter takes whole numbers, so the rate is rounded first
  const FPS_BUCKETS = [["24/25", 1, 25], ["30", 26, 39], ["50", 40, 54], ["60", 55, 64], ["over 60", 65, null]];
  const FPS_ORDER = FPS_BUCKETS.map((b) => b[0]);
  function fpsBucket(f) {
    if (!f) return null;
    const n = Math.max(1, Math.round(f));
    return FPS_BUCKETS.find((b) => b[2] === null || n <= b[2])[0];
  }
  // VR is told by shape and size: side-by-side 2:1 at 4K wide or more, or
  // over-under 1:1 at 2.8K or more. Phones make portrait.
  function shapeOf(w, h) {
    if (!w || !h) return null;
    const r = w / h, long = Math.max(w, h);
    if ((r >= 1.9 && r <= 2.1 && long >= 3800) || (r >= 0.95 && r <= 1.05 && long >= 2800)) return "VR";
    if (r < 0.95) return "portrait";
    if (r <= 1.05) return "square";
    return "landscape";
  }
  function percentile(sorted, p) {
    if (!sorted.length) return 0;
    return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))];
  }
  // Bits per second, from Stash or worked out from size and length.
  const bitrateOf = (s) => s.br || (s.fsize && s.dur ? (s.fsize * 8) / s.dur : 0);

  function fileStats(scenes) {
    const st = { scenes: scenes.length, files: 0, size: 0, secs: 0, multi: 0, noFile: 0, noPhash: 0, brSum: 0, brN: 0,
      vcodec: new Map(), acodec: new Map(), container: new Map(), res: new Map(), fps: new Map(), shape: new Map(), bitrate: {} };
    const add = (m, key, s, raw) => {
      if (key === null || key === undefined) return;
      let r = m.get(key);
      if (!r) m.set(key, (r = { key, n: 0, size: 0, secs: 0, short: 0, raw: raw || "" }));
      r.n += 1; r.size += s.fsize || 0; r.secs += durOf(s); r.short += Math.min(s.w || s.h, s.h || s.w) || 0;
    };
    const brs = new Map(), eff = new Map();
    for (const s of scenes) {
      st.files += s.nfiles || 0; st.size += s.size || 0;
      if (!s.nfiles) { st.noFile += 1; continue; }
      if (s.nfiles > 1) st.multi += 1;
      if (s.phash === false) st.noPhash += 1;
      st.secs += durOf(s);
      const vc = codecName(s.vc), res = resBucket(s.w, s.h), br = bitrateOf(s);
      add(st.vcodec, vc, s, s.vc); add(st.acodec, codecName(s.ac, true), s, s.ac); add(st.container, s.fmt || "unknown", s);
      add(st.res, res, s); add(st.fps, fpsBucket(s.fps), s); add(st.shape, shapeOf(s.w, s.h), s);
      if (br && res) {
        st.brSum += br; st.brN += 1;
        if (!brs.has(res)) brs.set(res, []);
        brs.get(res).push(br);
        if (vc === "HEVC" || vc === "AV1") { if (!eff.has(res)) eff.set(res, []); eff.get(res).push(br); }
      }
    }
    for (const [res, list] of brs) {
      list.sort((a, b) => a - b);
      const e = (eff.get(res) || []).sort((a, b) => a - b);
      st.bitrate[res] = { n: list.length, p10: percentile(list, 0.1), p50: percentile(list, 0.5), p90: percentile(list, 0.9),
                          efficient: e.length >= 5 ? percentile(e, 0.5) : percentile(list, 0.5) * 0.5 };
    }
    return st;
  }

  // Worth upgrading: below 720p or a poor codec. The ones you watch come
  // first, since those are the ones a better copy would improve. With `noO`
  // (Hide O's) plays alone decide, so no O ranking shows through the order.
  function upgrades(scenes, noO) {
    const hits = scenes.filter((s) => s.nfiles && (["480p", "below 480p"].includes(resBucket(s.w, s.h)) || isPoor(codecName(s.vc))));
    hits.sort((a, b) => (noO ? 0 : (b.o || 0) - (a.o || 0)) || (b.plays || 0) - (a.plays || 0) || (b.fsize || 0) - (a.fsize || 0));
    return { n: hits.length, size: hits.reduce((a, s) => a + (s.fsize || 0), 0), list: hits };
  }

  // Space hogs: over 2.5x the median bitrate for their resolution and over
  // 1 GB. The saving is what the file would be at the median HEVC/AV1
  // bitrate of that resolution in this library (half the median if there
  // are too few of those to tell).
  function spaceHogs(scenes, fs) {
    const out = [];
    for (const s of scenes) {
      if (!s.nfiles || (s.fsize || 0) < 1e9 || !s.dur) continue;
      const res = resBucket(s.w, s.h), b = fs.bitrate[res], br = bitrateOf(s);
      if (!b || b.n < 10 || br <= b.p50 * 2.5) continue;
      const saving = s.fsize - (s.dur * b.efficient) / 8;
      if (saving > 0) out.push({ s, ratio: br / b.p50, saving });
    }
    out.sort((a, b) => b.saving - a.saving);
    return { n: out.length, saving: out.reduce((a, x) => a + x.saving, 0), list: out };
  }

  const resRank = (s) => { const r = resBucket(s.w, s.h); return r ? RES_ORDER.length - RES_ORDER.indexOf(r) : 0; };

  // ── Metadata health ───────────────────────────────────────────────────────

  // parts: [{ missing, total, weight }] -> 0..1 filled, weighted.
  function healthScore(parts) {
    let w = 0, have = 0;
    for (const p of parts) {
      if (!p.total || p.missing === null || p.missing === undefined) continue;
      w += p.weight; have += p.weight * (1 - Math.min(p.missing, p.total) / p.total);
    }
    return w ? have / w : null;
  }
  function gradeOf(score) {
    if (score === null || score === undefined) return "–";
    const bands = [[0.92, "A"], [0.86, "A-"], [0.8, "B+"], [0.72, "B"], [0.66, "B-"], [0.58, "C+"], [0.5, "C"], [0.4, "D"]];
    for (const [min, g] of bands) if (score >= min) return g;
    return "E";
  }

  // Whole years between a birthdate and a day, unfiltered (ageAt drops
  // implausible ages; the checks want exactly those).
  function rawAge(birth, onDay) {
    const b = parseDay(birth), d = parseDay(onDay);
    if (b === null || d === null) return null;
    const bd = new Date(b), dd = new Date(d);
    let a = dd.getFullYear() - bd.getFullYear();
    if (dd.getMonth() < bd.getMonth() || (dd.getMonth() === bd.getMonth() && dd.getDate() < bd.getDate())) a -= 1;
    return a;
  }
  // Scenes dated before one of their performers turned 18: nearly always a
  // wrong birthdate or a wrong scene date (a re-release, a typo).
  function dateConflicts(scenes, perfById) {
    const out = [];
    for (const s of scenes) {
      const day = shotOn(s);
      if (!day || isEpoch(day)) continue;   // its own row under Probably wrong
      for (const pid of s.perf || []) {
        const p = perfById.get(pid);
        const a = p ? rawAge(p.birth, day) : null;
        if (a !== null && a < 18) out.push({ s, p, age: a });
      }
    }
    return out;
  }
  // Same name and the same disambiguation (or none): probably one person
  // added twice.
  function sameNames(performers) {
    const m = new Map();
    for (const p of performers) {
      const k = `${String(p.name || "").trim().toLowerCase()}|${String(p.disamb || "").trim().toLowerCase()}`;
      if (!p.name) continue;
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(p);
    }
    return [...m.values()].filter((g) => g.length > 1).sort((a, b) => b.length - a.length || a[0].name.localeCompare(b[0].name));
  }
  // 2.15.0: a release date in the future can be a pre-release; a production
  // date (Stash 0.32, when it was shot) in the future is a typo either way
  function futureDates(scenes, now) {
    const today = dayKey(now);
    return scenes.filter((s) => (s.date && s.date.slice(0, 10) > today) || (s.pdate && s.pdate.slice(0, 10) > today));
  }

  // The day a scene was shot: Stash 0.32's production date when it is set,
  // else the release date (2.15.0, audit Idea 3). Ages at the scene use it, so
  // a re-release no longer makes a performer older (or a check fire) by its
  // release date.
  const shotOn = (s) => (s && (s.pdate || s.date)) || null;

  // Studios with no scenes at all: none of their own and none in any studio
  // under them (2.15.0). Stash's scene_count filter counts a studio's own
  // scenes only, so a network whose sub-studios hold every scene was listed
  // (127 of the user's 169). `scenes` is the whole cached library.
  // -> { empty: [studio], networks: own-empty studios whose sub-studios have scenes }
  function emptyStudios(studios, scenes) {
    const byId = new Map((studios || []).map((x) => [x.id, x]));
    const own = new Set(), any = new Set();
    for (const s of scenes || []) if (s.studio) own.add(String(s.studio.id));
    for (const id of own) {
      let cur = id, guard = 0;
      while (cur && !any.has(cur) && guard++ < 50) {
        any.add(cur);
        const st = byId.get(cur);
        cur = st && st.parent ? st.parent : null;
      }
    }
    const empty = [], networks = [];
    for (const st of studios || []) {
      if (own.has(st.id)) continue;
      if (any.has(st.id)) networks.push(st); else empty.push(st);
    }
    empty.sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
    return { empty, networks: networks.length };
  }

  // ── Collection ────────────────────────────────────────────────────────────

  // Scenes added per month from the first month to this one, and the
  // running total.
  // 2.20.1 (forum, Insights #38: "'Videos Over Time' does not handle scene
  // deletions correctly ... the scene count for Oct, Nov and Dec went down"):
  // the months were counted from the scenes there now, so a scene deleted
  // left every month it had been in. `gone` (the cache's record of scenes
  // deleted since, syncLibrary: { c created, s size, d when it went}) puts
  // each back in the month it came and takes it off the month it went.
  function growth(scenes, now, gone) {
    const m = new Map();
    let first = null;
    const mk = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`; };
    const add = (created, size) => {
      const k = mk(created), r = m.get(k) || { added: 0, size: 0, out: 0, outSize: 0 };
      r.added += 1; r.size += size || 0; m.set(k, r);
      if (first === null || created < first) first = created;
    };
    for (const s of scenes) if (s.created) add(s.created, s.size);
    for (const g of gone || []) {
      if (!g || !g.c || !g.d) continue;
      add(g.c, g.s);
      const k = mk(g.d), r = m.get(k) || { added: 0, size: 0, out: 0, outSize: 0 };
      r.out += 1; r.outSize += g.s || 0; m.set(k, r);
    }
    if (first === null) return [];
    const out = [];
    const end = new Date(now);
    let total = 0, size = 0;
    for (let d = new Date(new Date(first).getFullYear(), new Date(first).getMonth(), 1); d <= end; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
      const k = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
      const r = m.get(k) || { added: 0, size: 0, out: 0, outSize: 0 };
      total += r.added - (r.out || 0); size += r.size - (r.outSize || 0);
      out.push({ key: k, from: d.getTime(), added: r.added, total, size, ...(r.out ? { out: r.out } : {}) });
    }
    return out;
  }

  function tagCounts(scenes) {
    const m = new Map();
    for (const s of scenes) for (const [id, name] of s.tags || []) {
      const r = m.get(id) || { id, name, n: 0 };
      r.n += 1; m.set(id, r);
    }
    return [...m.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  }
  // What else turns up with a tag: lift = how often B is on A's scenes,
  // over how often B is on any scene. Pairs seen fewer than `min` times say
  // nothing and are left out.
  function coTags(scenes, tagId, min = 3) {
    const n = scenes.length;
    const all = new Map(), withA = new Map();
    let a = 0;
    for (const s of scenes) {
      const ids = (s.tags || []).map((t) => t[0]);
      const has = ids.includes(tagId);
      if (has) a += 1;
      for (const [id, name] of s.tags || []) {
        if (id === tagId) continue;
        const r = all.get(id) || { id, name, n: 0 };
        r.n += 1; all.set(id, r);
        if (has) withA.set(id, (withA.get(id) || 0) + 1);
      }
    }
    if (!a) return { n: 0, rows: [] };
    // 2.22.0 (N3): at least 1% of the tag's scenes, and by strength (lift and
    // count together, as What works): by lift alone a common tag listed its
    // rarest neighbours, every one "0%"
    const least = Math.max(min, Math.ceil(a * 0.01));
    const rows = [...withA.entries()].filter(([, t]) => t >= least).map(([id, together]) => {
      const b = all.get(id);
      return { id, name: b.name, together, share: together / a, lift: (together / a) / (b.n / n) };
    });
    rows.sort((x, y) => strength(y.lift, y.together) - strength(x.lift, x.together) || y.together - x.together);
    // 2.16.1 (design audit): with under LIFT_TOT_MIN scenes of its own every share is a few scenes, so no lift
    return { n: a, rows, sure: a >= LIFT_TOT_MIN };
  }

  // Studios grouped under their top parent. A network is a parent with at
  // least one child that has scenes; everything else is independent.
  function networks(studios, scenes) {
    const byId = new Map(studios.map((s) => [s.id, s]));
    const rootOf = (id) => {
      let cur = byId.get(id), guard = 0;
      while (cur && cur.parent && byId.has(cur.parent) && guard++ < 12) cur = byId.get(cur.parent);
      return cur ? cur.id : id;
    };
    const per = new Map();
    for (const s of scenes) {
      if (!s.studio) continue;
      const r = per.get(s.studio.id) || { n: 0, size: 0, name: s.studio.name };
      r.n += 1; r.size += s.size || 0; per.set(s.studio.id, r);
    }
    const nets = new Map();
    for (const [id, r] of per) {
      const root = rootOf(id);
      const net = nets.get(root) || { id: root, name: (byId.get(root) || {}).name || r.name, sites: new Set(), scenes: 0, size: 0 };
      if (id !== root) net.sites.add(id);
      net.scenes += r.n; net.size += r.size; nets.set(root, net);
    }
    const list = [...nets.values()].map((x) => ({ ...x, sites: x.sites.size }));
    const groups = list.filter((x) => x.sites > 0).sort((a, b) => b.scenes - a.scenes);
    const indep = list.filter((x) => x.sites === 0);
    const studiosOut = [...per.entries()].map(([id, r]) => ({ id, name: r.name, scenes: r.n, size: r.size })).sort((a, b) => b.scenes - a.scenes);
    return { networks: groups, studios: studiosOut,
             independent: { studios: indep.length, scenes: indep.reduce((a, x) => a + x.scenes, 0), list: indep.sort((a, b) => b.scenes - a.scenes) } };
  }

  // Performers who share scenes. Scenes with more than six performers are
  // left out: one big cast would otherwise make dozens of "pairs".
  // 2.14.0 (a forum request): `o.mf` (the performers by id) counts only the
  // pairs of one female and one male performer; the cast-size rule still
  // counts everyone in the scene.
  function pairs(scenes, o) {
    const m = new Map(), by = o && o.mf;
    const g = (id) => { const p = by && by.get(id); return p ? p.gender || "" : ""; };
    for (const s of scenes) {
      const p = [...new Set(s.perf || [])].sort();
      if (p.length < 2 || p.length > 6) continue;
      for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) {
        if (by && [g(p[i]), g(p[j])].sort().join() !== "FEMALE,MALE") continue;
        const k = `${p[i]}|${p[j]}`;
        m.set(k, (m.get(k) || 0) + 1);
      }
    }
    return [...m.entries()].map(([k, n]) => ({ a: k.split("|")[0], b: k.split("|")[1], n })).sort((x, y) => y.n - x.n);
  }

  // The year of each performer's first scene here (by release date).
  function newFaces(scenes) {
    const first = new Map();
    for (const s of scenes) {
      const y = parseInt(String(s.date || "").slice(0, 4), 10);
      if (!y) continue;
      for (const pid of s.perf || []) if (!first.has(pid) || y < first.get(pid)) first.set(pid, y);
    }
    const m = new Map();
    for (const y of first.values()) m.set(y, (m.get(y) || 0) + 1);
    return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([year, n]) => ({ year, n }));
  }

  // Each performer in each scene, by age on the scene's date (18 to 50).
  function ageCounts(scenes, perfById) {
    const m = new Map();
    for (const s of scenes) for (const pid of s.perf || []) {
      const a = ageAt(perfById.get(pid)?.birth, shotOn(s));
      if (a === null || a < 18 || a > 50) continue;
      const r = m.get(a) || { n: 0, o: 0 };
      r.n += 1; r.o += s.o || 0; m.set(a, r);
    }
    return m;
  }

  // The records: longest, biggest and so on. Each points at a scene,
  // performer or studio.
  function notable(scenes, perfById) {
    const best = (f, ok = () => true) => scenes.reduce((m, s) => (ok(s) && (m === null || f(s) > f(m)) ? s : m), null);
    const perfN = new Map(), studioN = new Map();
    for (const s of scenes) {
      for (const pid of s.perf || []) perfN.set(pid, (perfN.get(pid) || 0) + 1);
      if (s.studio) { const r = studioN.get(s.studio.id) || { ...s.studio, n: 0 }; r.n += 1; studioN.set(s.studio.id, r); }
    }
    const topPerf = [...perfN.entries()].sort((a, b) => b[1] - a[1])[0];
    const topStudio = [...studioN.values()].sort((a, b) => b.n - a.n)[0];
    return {
      longest: best((s) => s.dur || 0, (s) => s.dur > 0 && !oddDur(s)),
      // 2.11: 10 s and up; DVD rips have menu VOBs a fraction of a second
      // long, which showed as "0s" (forum, sashi)
      shortest: best((s) => -(s.dur || 0), (s) => s.dur >= 10),
      biggest: best((s) => s.fsize || 0, (s) => s.fsize > 0),
      oldest: best((s) => -releaseOf(s.date).ms, (s) => releaseOf(s.date) !== null),
      newest: best((s) => s.created || 0, (s) => !!s.created),
      cast: best((s) => (s.perf || []).length, (s) => (s.perf || []).length > 1),
      played: best((s) => s.plays || 0, (s) => s.plays > 0),
      tagged: best((s) => (s.tags || []).length, (s) => (s.tags || []).length > 0),
      performer: topPerf ? { p: perfById.get(topPerf[0]) || { id: topPerf[0], name: tc(`演员 ${topPerf[0]}`, `Performer ${topPerf[0]}`) }, n: topPerf[1] } : null,
      studio: topStudio || null,
    };
  }

  // "4 months and 10 days": how long the library would take to watch.
  function nonstop(secs) {
    const days = (secs || 0) / 86400;
    const link = () => (isZh() ? "零" : " and ");
    if (days < 1) return plural(Math.round(secs / 3600), "hour");
    if (days < 60) { const d = Math.floor(days), h = Math.round((days - d) * 24); return h ? `${plural(d, "day")}${link()}${plural(h, "hour")}` : plural(d, "day"); }
    if (days < 365) { const mo = Math.floor(days / 30.44), d = Math.round(days - mo * 30.44); return d ? `${plural(mo, "month")}${link()}${plural(d, "day")}` : plural(mo, "month"); }
    const y = Math.floor(days / 365.25), mo = Math.round((days - y * 365.25) / 30.44);
    return mo ? `${plural(y, "year")}${link()}${plural(mo, "month")}` : plural(y, "year");
  }

  // ── 2.2: actions ──────────────────────────────────────────────────────────

  // HEVC and AV1 are both the target: either is a copy worth keeping.
  const isEfficient = (vc) => { const n = codecName(vc); return n === "HEVC" || n === "AV1"; };

  // ── 2.13: which copy of a duplicate to keep ────────────────────────────────
  // User (2026-10-21): "If I add a new video duplicate but in 1080p H264 and
  // the source is HEVC but 720p, the 1080p is still the better pick because
  // it will eventually be transcoded" (everything goes to HEVC through
  // Tdarr/FileFlows). "Better quality is better, and 1080p is the target."
  // So the picture comes first and the codec only between copies of the same
  // resolution. The order, each step only when the ones before tie:
  //  1. resolution class (the shorter side, resBucket): higher wins. At or
  //     above 1080p beats anything below whatever the codec; above 1080p
  //     still wins over 1080p, with a note that it will be transcoded down.
  //  2. same class: how much picture the bits hold. When both bitrates are
  //     known and one is 1.5x the other or more, bits per pixel per second
  //     weighed by the codec (CODEC_EFF) decide, if they differ by 10% or
  //     more; otherwise the codec order (CODEC_RANK: AV1, HEVC, H264, VP9,
  //     the rest; the user's tiers, so H264 stays over VP9 as since 2.6).
  //  3. longer by more than 2 s (a cut or trimmed copy loses),
  //  4. higher frame rate (counted up to 60),
  //  5. already organized, then linked to a stash-box,
  //  6. the older Stash entry (created_at, then the lower id): ids stay put.
  // Each pick says why in words; `note` is extra (transcode, shorter).
  const TARGET_RES = 1080;
  const RES_LINES = { "8K": 4320, "5K+": 2880, "4K": 2160, "1440p": 1440, "1080p": 1080, "720p": 720, "480p": 480, "below 480p": 360 };
  // How much better than H264 a codec packs the same picture, roughly.
  const CODEC_EFF = { AV1: 1.8, HEVC: 1.5, VP9: 1.5, H264: 1.0, VP8: 0.9 };
  const resLines = (s) => RES_LINES[resBucket(s.w, s.h)] || 0;
  const effOf = (vc) => CODEC_EFF[codecName(vc)] || 0.7;
  // bits per pixel per second, codec-weighed; 0 when it cannot be worked out
  const picQuality = (s) => (s.br && s.w && s.h ? (s.br * effOf(s.vc)) / (s.w * s.h * Math.min(Math.max(s.fps || 30, 1), 240)) : 0);
  function mmss(sec) {
    const t = Math.round(Math.abs(sec || 0)), m = Math.floor(t / 60), s = t % 60;
    return m ? `${m}:${String(s).padStart(2, "0")}` : `${s} s`;
  }
  const mbps = (br) => `${(br / 1e6).toFixed(br >= 1e8 ? 0 : 1)} Mbps`;
  const createdMs = (s) => { const t = s.created ? Date.parse(s.created) : NaN; return Number.isFinite(t) ? t : Infinity; };

  // a and b: two copies (scan shape: w, h, vc, br, dur, fps, organized,
  // linked, created, id). Returns { keep, drop, rule, why, note }.
  function dupPick(a, b) {
    const out = (keep, rule, why) => {
      const drop = keep === a ? b : a;
      const notes = [];
      if (resLines(keep) > TARGET_RES) notes.push(tc(`之后会转码降到 ${TARGET_RES}p`, `will be transcoded down to ${TARGET_RES}p`));
      if (rule !== "length" && keep.dur && drop.dur && drop.dur - keep.dur > 2) notes.push(tc(`比另一份短 ${mmss(drop.dur - keep.dur)}`, `it is ${mmss(drop.dur - keep.dur)} shorter than the other copy`));
      return { keep, drop, rule, why, note: notes.join("; ") };
    };
    const ra = resLines(a), rb = resLines(b);
    if (ra !== rb) {
      const keep = ra > rb ? a : b, drop = keep === a ? b : a;
      const K = resBucket(keep.w, keep.h), O = resBucket(drop.w, drop.h) || tc("未知尺寸", "an unknown size");
      const kc = codecName(keep.vc), dc = codecName(drop.vc);
      const worseCodec = (CODEC_RANK[kc] || 1) < (CODEC_RANK[dc] || 1);
      let why;
      if (resLines(keep) >= TARGET_RES && resLines(drop) < TARGET_RES) {
        why = worseCodec ? tc(`${K} 优于 ${O}：保留 ${K} 这份，尽管它是 ${kc}，之后会转码`, `${K} beats ${O}: the ${K} copy is kept even though it's ${kc}; it will be transcoded`)
          : tc(`${K} 优于 ${O}：${TARGET_RES}p 是目标`, `${K} beats ${O}: ${TARGET_RES}p is the target`);
      } else if (resLines(drop) >= TARGET_RES) {
        why = tc(`${K} 优于 ${O}：画质更好就是更好${worseCodec ? `，即便是 ${kc}` : ""}`, `${K} beats ${O}: better quality is better${worseCodec ? `, even in ${kc}` : ""}`);
      } else {
        why = tc(`${K} 优于 ${O}：两者都低于 ${TARGET_RES}p，保留更清晰的那份${worseCodec ? `，尽管它是 ${kc}` : ""}`, `${K} beats ${O}: both are below ${TARGET_RES}p, the sharper one is kept${worseCodec ? ` even though it's ${kc}` : ""}`);
      }
      return out(keep, "resolution", why);
    }
    const rawR = resBucket(a.w, a.h);
    const both = rawR ? tc(`都是 ${rawR}`, `Both ${rawR}`) : tc("同尺寸", "Same size");
    const ca = codecName(a.vc), cb = codecName(b.vc);
    if (a.br && b.br && Math.max(a.br, b.br) / Math.min(a.br, b.br) >= 1.5) {
      const qa = picQuality(a), qb = picQuality(b);
      if (qa && qb && Math.max(qa, qb) / Math.min(qa, qb) >= 1.1) {
        const keep = qa > qb ? a : b, drop = keep === a ? b : a;
        return out(keep, "bitrate", tc(`${both}：${codecName(keep.vc)} 那份画面信息更多（${mbps(keep.br)} ${codecName(keep.vc)} 对 ${mbps(drop.br)} ${codecName(drop.vc)}，已按各编码的压缩效率折算）`, `${both}: the ${codecName(keep.vc)} copy holds more picture (${mbps(keep.br)} ${codecName(keep.vc)} against ${mbps(drop.br)} ${codecName(drop.vc)}, weighed by how well each codec packs)`));
      }
    }
    const ka = CODEC_RANK[ca] || 1, kb = CODEC_RANK[cb] || 1;
    if (ka !== kb) {
      const keep = ka > kb ? a : b, drop = keep === a ? b : a;
      return out(keep, "codec", tc(`${both}：同样码率下 ${codecName(keep.vc)} 比 ${codecName(drop.vc)} 保留的画面信息更多`, `${both}: ${codecName(keep.vc)} holds more picture than ${codecName(drop.vc)} at the same bitrate`));
    }
    if (a.dur && b.dur && Math.abs(a.dur - b.dur) > 2) {
      const keep = a.dur > b.dur ? a : b, drop = keep === a ? b : a;
      return out(keep, "length", tc(`画面相同；另一份短了 ${mmss(keep.dur - drop.dur)}（被剪过或裁过）`, `Same picture; the other copy is ${mmss(keep.dur - drop.dur)} shorter (cut or trimmed)`));
    }
    const fa = Math.min(a.fps || 0, 60), fb = Math.min(b.fps || 0, 60);
    if (fa && fb && Math.abs(fa - fb) >= 1) {
      const keep = fa > fb ? a : b, drop = keep === a ? b : a;
      return out(keep, "fps", tc(`画面和时长相同；${Math.round(Math.min(keep.fps, 60))} fps 优于 ${Math.round(Math.min(drop.fps, 60))} fps`, `Same picture and length; ${Math.round(Math.min(keep.fps, 60))} fps beats ${Math.round(Math.min(drop.fps, 60))} fps`));
    }
    if (!!a.organized !== !!b.organized) return out(a.organized ? a : b, "organized", tc("文件质量相同；这份已经整理过", "Same file quality; this one is already organized"));
    if (!!a.linked !== !!b.linked) return out(a.linked ? a : b, "linked", tc("文件质量相同；这份已关联 stash-box", "Same file quality; this one is linked to a stash-box"));
    const ta = createdMs(a), tb = createdMs(b);
    const older = ta !== tb ? (ta < tb ? a : b) : (Number(a.id) || 0) <= (Number(b.id) || 0) ? a : b;
    return out(older, "older", tc("各方面都相同；保留 Stash 中较早的条目，让它的 id 不变", "Same in every way; the older Stash entry is kept so its id stays"));
  }

  // Which copies of a duplicate group to keep and which to remove.
  // mode "best" (default since 2.13): dupPick, the 1080p-target rules above;
  //   a group whose kept copy is more than 10 s shorter than one removed
  //   is left for a look (a cut copy might be the sharp one).
  // mode "hevc": keep the sharpest HEVC/AV1 copy; remove the others, but
  //   with `sharp` on, never one sharper than what is kept, and a group with
  //   no HEVC/AV1 copy at all is left for a look, nothing ticked.
  // mode "smallest": keep the smallest file among the sharpest copies.
  // Returns { keep, items: [{ s, remove, why, note }], review, reason }.
  // 2.22.0 (review 2026-12-22, N1): Stash finds a funscript by its video's file
  // name, so removing the only copy that has one leaves the kept video without
  // it. Whatever the keep rule, such a group is left for a look, nothing ticked.
  function dupChoose(group, mode = "best", opts = {}) {
    const r = dupByRule(group, mode, opts);
    if (!r.keep || r.keep.script || !r.items.some((i) => i.s.script)) return r;
    const n = r.items.filter((i) => i.s.script).length;
    return { ...r, review: true, reason: tc(`要删除的${n > 1 ? `${n} 份副本` : "副本"}带有 Funscript 脚本${r.reason ? `。${r.reason}` : ""}`, `Only ${n > 1 ? `the ${n} copies` : "the copy"} to remove ${n > 1 ? "have" : "has"} a funscript${r.reason ? `. ${r.reason}` : ""}`),
             items: r.items.map((i) => ({ ...i, remove: false })) };
  }
  function dupByRule(group, mode = "best", opts = {}) {
    const sharp = opts.sharp !== false;
    const hist = (s) => (s.o || 0) + (s.plays || 0);
    const byQuality = (a, b) => resRank(b) - resRank(a) || (CODEC_RANK[codecName(b.vc)] || 1) - (CODEC_RANK[codecName(a.vc)] || 1) ||
      (b.br || 0) - (a.br || 0) || hist(b) - hist(a) || (Number(a.id) || 0) - (Number(b.id) || 0);
    let keep, review = false, reason = "";
    if (mode === "smallest") {
      const top = Math.max(...group.map(resRank));
      keep = group.filter((s) => resRank(s) === top).sort((a, b) => (a.fsize || 0) - (b.fsize || 0) || byQuality(a, b))[0];
    } else if (mode === "best") {
      // a knockout in id order, so the same group always ends the same way
      const ordered = group.slice().sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0));
      keep = ordered.slice(1).reduce((best, s) => dupPick(best, s).keep, ordered[0]);
      const items = group.filter((s) => s !== keep).map((s) => {
        const p = dupPick(keep, s);
        if (keep.dur && s.dur && s.dur - keep.dur > 10) {
          review = true;
          reason = tc(`保留的 ${resBucket(keep.w, keep.h) || ""} 那份比另一份短了 ${mmss(s.dur - keep.dur)}，确认它没有被剪过`, `The kept ${resBucket(keep.w, keep.h) || ""} copy is ${mmss(s.dur - keep.dur)} shorter than another; check it is not cut`);
          return { s, remove: false, why: p.why, note: p.note };
        }
        return { s, remove: true, why: p.why, note: p.note };
      });
      return { keep, items, review, reason };
    } else {
      const eff = group.filter((s) => isEfficient(s.vc)).sort(byQuality);
      if (!eff.length) {
        keep = group.slice().sort(byQuality)[0];
        return { keep, items: group.filter((s) => s !== keep).map((s) => ({ s, remove: false, why: tc("没有 HEVC 或 AV1 副本", "no HEVC or AV1 copy") })),
                 review: true, reason: tc("这一组里没有 HEVC 或 AV1 副本", "No HEVC or AV1 copy in this group") };
      }
      keep = eff[0];
    }
    const items = group.filter((s) => s !== keep).map((s) => {
      if (mode === "hevc" && sharp && resRank(s) > resRank(keep)) {
        review = true;
        reason = tc(`${resBucket(s.w, s.h)} 的副本比保留的 ${resBucket(keep.w, keep.h)} ${codecName(keep.vc)} 那份更清晰`, `A ${resBucket(s.w, s.h)} copy is sharper than the ${resBucket(keep.w, keep.h)} ${codecName(keep.vc)} one`);
        return { s, remove: false, why: tc("比保留的那份更清晰", "sharper than the kept copy") };
      }
      return { s, remove: true, why: "" };
    });
    return { keep, items, review, reason };
  }

  // What the kept scene should look like after a merge: its own fields win;
  // empty ones are filled from the copies; lists (tags, performers,
  // galleries, groups, URLs, StashDB ids) are the union, so removing a copy
  // never loses anything set on it (rule 5). `have` is the set of
  // SceneUpdateInput fields this Stash accepts.
  function mergeValues(keep, drops, have) {
    const all = [keep].concat(drops);
    const ok = (f) => !have || have.has(f);
    const v = { id: keep.id };
    const first = (get) => { for (const s of all) { const x = get(s); if (x !== null && x !== undefined && x !== "") return x; } return undefined; };
    const uniq = (list) => [...new Set(list.map(String))];
    if (ok("title")) { const x = first((s) => s.title); if (x !== undefined) v.title = x; }
    if (ok("code")) { const x = first((s) => s.code); if (x !== undefined) v.code = x; }
    if (ok("details")) { const x = first((s) => s.details); if (x !== undefined) v.details = x; }
    if (ok("director")) { const x = first((s) => s.director); if (x !== undefined) v.director = x; }
    if (ok("date")) { const x = first((s) => s.date); if (x !== undefined) v.date = x; }
    // 2.14.2 (audit): Stash 0.32's production date, or the copy's was lost (rule 5)
    if (ok("production_date")) { const x = first((s) => s.production_date); if (x !== undefined) v.production_date = x; }
    // 2.13: the higher rating when both are rated (the kept one's alone was
    // kept up to 2.12; the user wants the better score to survive)
    if (ok("rating100")) { const r = all.map((s) => s.rating100).filter((x) => typeof x === "number"); if (r.length) v.rating100 = Math.max(...r); }
    if (ok("studio_id")) { const x = first((s) => s.studio && s.studio.id); if (x !== undefined) v.studio_id = String(x); }
    if (ok("organized")) v.organized = all.some((s) => s.organized);
    if (ok("tag_ids")) v.tag_ids = uniq(all.flatMap((s) => (s.tags || []).map((t) => t.id)));
    if (ok("performer_ids")) v.performer_ids = uniq(all.flatMap((s) => (s.performers || []).map((p) => p.id)));
    if (ok("gallery_ids")) v.gallery_ids = uniq(all.flatMap((s) => (s.galleries || []).map((g) => g.id)));
    if (ok("urls")) v.urls = [...new Set(all.flatMap((s) => s.urls || []))];
    if (ok("groups")) {
      const seen = new Map();
      for (const s of all) for (const g of s.groups || []) {
        const id = String(g.group ? g.group.id : g.group_id);
        if (!seen.has(id)) seen.set(id, { group_id: id, ...(g.scene_index !== null && g.scene_index !== undefined ? { scene_index: g.scene_index } : {}) });
      }
      v.groups = [...seen.values()];
    }
    // 2.17.2 (the user: removing duplicates "keeps giving errors"): Stash
    // keeps one id per stash-box on a scene (UNIQUE scene_id, endpoint), and
    // a copy linked to another StashDB entry failed the whole merge. The kept
    // scene's link wins, then the first copy's; mergePlan names the ones left
    // out and they go into the merge history.
    if (ok("stash_ids")) {
      const seen = new Map();
      for (const s of all) for (const x of s.stash_ids || []) {
        if (!seen.has(x.endpoint)) seen.set(x.endpoint, { endpoint: x.endpoint, stash_id: x.stash_id });
      }
      v.stash_ids = [...seen.values()];
    }
    // 2.13. sceneMerge moves the play and O history but not these two: the
    // resume point is the kept one's unless it has none; time played adds up.
    if (ok("resume_time")) { const x = first((s) => (s.resume_time > 0 ? s.resume_time : undefined)); if (x !== undefined) v.resume_time = x; }
    if (ok("play_duration") && all.some((s) => s.play_duration > 0)) v.play_duration = all.reduce((n, s) => n + (s.play_duration > 0 ? s.play_duration : 0), 0);
    // the kept file stays the one Stash plays (the copies' files come over first)
    if (ok("primary_file_id") && keep.files && keep.files[0] && keep.files[0].id) v.primary_file_id = String(keep.files[0].id);
    // custom fields: only keys the kept scene does not have, added (partial)
    if (ok("custom_fields")) {
      const own = keep.custom_fields && typeof keep.custom_fields === "object" ? keep.custom_fields : {};
      const add = {};
      for (const s of drops) for (const [k, x] of Object.entries(s.custom_fields && typeof s.custom_fields === "object" ? s.custom_fields : {})) {
        if (!(k in own) && !(k in add) && x !== null && x !== undefined && x !== "") add[k] = x;
      }
      if (Object.keys(add).length) v.custom_fields = { partial: add };
    }
    return v;
  }

  // 2.13: what a merge will do, worked out before it runs, so the user sees
  // it ("Keeps A (1080p H264). Moves 3 markers, rating 4, 2 O's, 5 plays
  // and 2 tags from B (720p HEVC), then deletes B's file."). keep and drops
  // are Stash scenes (GraphQL shape: o_counter, play_count, scene_markers,
  // tags, files { width height video_codec }...). `have` as mergeValues.
  // Returns { values, moves: {...}, text, parts }.
  // a stash-box's name from its endpoint: StashDB, or its host. Pure, tested.
  function boxName(url) {
    const h = (/^[a-z]+:\/\/([^/:]+)/i.exec(String(url || "")) || [])[1] || String(url || "");
    return /(^|\.)stashdb\.org$/i.test(h) ? "StashDB" : h.replace(/^www\./i, "");
  }
  // 2.22.0: a file's path without its ending, for comparing: Stash looks for a
  // video's funscript under this name. Lower case, so a disk that does not tell
  // case apart is safe too (the worst it does is refuse a group).
  function fileStem(file) {
    const p = String((file && (file.path || file.basename)) || "").replace(/\\/g, "/");
    return p.replace(/\.[^./]+$/, "").toLowerCase();
  }
  // the copies' files that share their name with a file that stays
  function sharedStems(stay, drops) {
    const own = new Set((stay || []).flatMap((s) => (s && s.files) || []).map(fileStem).filter(Boolean));
    return (drops || []).flatMap((s) => (s && s.files) || []).filter((x) => own.has(fileStem(x)));
  }
  function mergePlan(keep, drops, have, opts = {}) {
    const values = mergeValues(keep, drops, have);
    const ids = (s, k) => (s[k] || []).map((x) => String(x.id));
    const extra = (k) => { const own = new Set(ids(keep, k)); return new Set(drops.flatMap((s) => ids(s, k)).filter((x) => !own.has(x))).size; };
    const sum = (f) => drops.reduce((n, s) => n + (Number(f(s)) || 0), 0);
    const empty = (x) => x === null || x === undefined || x === "";
    const filled = ["title", "code", "details", "director", "date"].filter((f) => empty(keep[f]) && !empty(values[f]));
    if (empty(keep.studio && keep.studio.id) && values.studio_id) filled.push("studio");
    const ratings = drops.map((s) => s.rating100).filter((x) => typeof x === "number");
    let rating = null;
    if (ratings.length && typeof values.rating100 === "number" && values.rating100 !== keep.rating100) {
      rating = { from: keep.rating100 ?? null, to: values.rating100,
                 note: typeof keep.rating100 === "number" ? tc(`两份都有评分；保留较高的 ${stars(values.rating100)}`, `both were rated; the higher, ${stars(values.rating100)}, is kept`) : "" };
    }
    const moves = {
      markers: sum((s) => (s.scene_markers || []).length), o: sum((s) => s.o_counter), plays: sum((s) => s.play_count),
      tags: extra("tags"), performers: extra("performers"), galleries: extra("galleries"),
      groups: (values.groups || []).length - (keep.groups || []).length,
      stashIds: (values.stash_ids || []).length - (keep.stash_ids || []).length,
      urls: (values.urls || []).length - (keep.urls || []).length,
      organized: !keep.organized && !!values.organized, rating, filled,
    };
    // 2.17.2: links Stash cannot hold beside the kept one (one per stash-box)
    const keptIds = new Set((values.stash_ids || []).map((x) => `${x.endpoint}|${x.stash_id}`));
    const lostIds = [];
    if (values.stash_ids) for (const s of drops) for (const x of s.stash_ids || []) {
      const k = `${x.endpoint}|${x.stash_id}`;
      if (!keptIds.has(k) && !lostIds.some((y) => `${y.endpoint}|${y.stash_id}` === k)) lostIds.push({ endpoint: x.endpoint, stash_id: x.stash_id, scene: String(s.id) });
    }
    moves.lostIds = lostIds;
    const n = (x, zh, w, ws = `${w}s`) => tc(`${x} ${zh}`, `${x} ${x === 1 ? w : ws}`);
    const FIELD_ZH = { title: "标题", code: "编号", details: "详情", director: "导演", date: "日期", studio: "工作室" };
    const parts = [];
    if (moves.markers) parts.push(n(moves.markers, "个标记", "marker"));
    if (rating) parts.push(tc(`评分 ${stars(rating.to)}`, `rating ${stars(rating.to)}`));
    if (moves.o && !opts.noO) parts.push(n(moves.o, "次 O", "O", "O's"));
    if (moves.plays) parts.push(n(moves.plays, "次播放", "play"));
    if (moves.tags) parts.push(n(moves.tags, "个标签", "tag"));
    if (moves.performers) parts.push(n(moves.performers, "位演员", "performer"));
    if (moves.galleries) parts.push(n(moves.galleries, "个图库", "gallery", "galleries"));
    if (moves.groups > 0) parts.push(n(moves.groups, "个合集", "group"));
    if (moves.stashIds > 0) parts.push(n(moves.stashIds, "条 stash-box 关联", "stash-box link"));
    if (moves.urls > 0) parts.push(n(moves.urls, "个链接", "URL", "URLs"));
    if (filled.length) parts.push(tc(`补全${filled.map((f) => FIELD_ZH[f]).join("、")}`, `the ${filled.join(", ")}`));
    if (moves.organized) parts.push(tc("已整理标记", "the organized mark"));
    const name = (s) => s.title || ((s.files || [])[0] || {}).basename || tc(`场景 ${s.id}`, `scene ${s.id}`);
    const desc = (s) => { const f = (s.files || [])[0] || {}; return [resBucket(f.width, f.height), f.video_codec ? codecName(f.video_codec) : ""].filter(Boolean).join(" "); };
    const label = (s) => `${name(s)}${desc(s) ? ` (${desc(s)})` : ""}`;
    const list = (xs) => (xs.length < 2 ? xs.join("") : tc(`${xs.slice(0, -1).join("、")}和${xs[xs.length - 1]}`, `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`));
    const from = list(drops.map(label));
    const whose = drops.length === 1 ? tc(`${name(drops[0])} 的文件`, `${name(drops[0])}'s file`) : tc("它们各自的文件", "their files");
    const loser = (x) => `${boxName(x.endpoint)} ${x.stash_id}`;
    const text = tc(
      `保留 ${label(keep)}。${parts.length ? `从 ${from} 转移 ${list(parts)}` : `没有可从 ${from} 转移的内容`}，然后删除 ${whose}。` +
        (drops.some((s) => s.interactive) ? ` ${drops.length === 1 ? "它的 Funscript 脚本" : "它们的 Funscript 脚本"}仍会以旧文件名留在磁盘上。` : "") +
        (rating && rating.note ? ` 两份评分不同：${rating.note}。` : "") +
        (lostIds.length ? ` Stash 每个 stash-box 只保留一条关联，因此${lostIds.length === 1 ? "这一条" : "这几条"}不保留：${list(lostIds.map(loser))}。` : ""),
      `Keeps ${label(keep)}. ${parts.length ? `Moves ${list(parts)} from ${from}` : `Nothing to move from ${from}`}, then deletes ${whose}.` +
        (drops.some((s) => s.interactive) ? ` ${drops.length === 1 ? "Its funscript stays" : "Their funscripts stay"} on the disk under the old name.` : "") +
        (rating && rating.note ? ` The ratings differ: ${rating.note}.` : "") +
        (lostIds.length ? ` Stash keeps one link per stash-box, so ${lostIds.length === 1 ? "this one stays out" : "these stay out"}: ${lostIds.map(loser).join(", ")}.` : "")
    );
    return { values, moves, text, parts };
  }
  // rating100 as stars, the way Stash shows five: 80 is 4, 70 is 3.5
  function stars(r) { const x = Math.round((r / 20) * 10) / 10; return String(x); }

  // 2.13: one line of the merge history (Suite Data key dupLog), newest
  // first, capped; whatever is stored and cannot be read is replaced only
  // by refusing (rule 5: the write throws, nothing is lost).
  const DUP_LOG_MAX = 200;
  function parseDupLog(raw) {
    if (raw === undefined || raw === null || raw === "") return [];
    try { const v = typeof raw === "string" ? JSON.parse(raw) : raw; return Array.isArray(v) ? v : null; } catch (_) { return null; }
  }
  function withDupLog(mine, entries) {
    const stored = parseDupLog(mine.dupLog);
    if (stored === null) throw new Error(tc("无法读取已存储的合并历史，已保持原样", "the stored merge history could not be read; left as it was"));
    return { ...mine, dupLog: JSON.stringify(entries.concat(stored).slice(0, DUP_LOG_MAX)) };
  }

  // Files not in HEVC or AV1 yet, with what they would take at this
  // library's usual HEVC/AV1 bitrate for their resolution. Biggest gain first.
  function notEfficient(scenes, fs) {
    const out = [];
    for (const s of scenes) {
      if (!s.nfiles || !s.dur || isEfficient(s.vc)) continue;
      const b = fs.bitrate[resBucket(s.w, s.h)];
      const gain = b ? Math.max(0, (s.fsize || 0) - (s.dur * b.efficient) / 8) : 0;
      out.push({ s, gain });
    }
    out.sort((a, b) => b.gain - a.gain);
    return { n: out.length, gain: out.reduce((a, x) => a + x.gain, 0), size: out.reduce((a, x) => a + (x.s.fsize || 0), 0), list: out };
  }

  // ── 2.2: what works for you, read better ──────────────────────────────────

  // Dimensions with a natural order keep it (height runs short to tall);
  // the rest sort strongest first.
  const ORDER = {
    height: ["under 155 cm", "155–164 cm", "165–174 cm", "175 cm and up"],
    weight: ["under 50 kg", "50–59 kg", "60–69 kg", "70 kg and up"],
    cup: ["A", "B", "C", "D", "DD+"],
    age: ["18–21", "22–25", "26–30", "31–35", "36–40", "41–45", "46–50", "51 and up"],
    career: ["first 2 years", "years 3–5", "years 6–10", "over 10 years in"],
    length: ["under 10 min", "10–30 min", "30–60 min", "over an hour"],
    resolution: ["SD", "720p", "1080p", "4K and up"],
    cast: ["solo", "two performers", "three or more"],
  };
  const isOrdinal = (dimId) => !!ORDER[dimId] || dimId === "era";
  function ordinalKey(dimId, value) {
    if (dimId === "era") return value === "before 2005" ? 0 : parseInt(value, 10) || 0;
    const i = (ORDER[dimId] || []).indexOf(value);
    return i < 0 ? 999 : i;
  }

  // Strength: how far above its share a group is, on a log scale (2x and
  // 0.5x are equally far from even), weighted by how many scenes back it,
  // so six scenes at 12x do not outrank 600 at 1.7x.
  const strength = (lift, scenes) => (lift > 0 ? Math.log(lift) : -5) * Math.sqrt(scenes);

  // rows from traitRows plus the metric ("o", "plays" or "watch") -> rows
  // with lift, score and rank (1 = strongest), the top three flagged, in
  // display order. Small groups: under max(5, 0.1% of the library) scenes,
  // or too little activity to say anything.
  function rankTraits(T, dimId, metric = "o", opts = {}) {
    const minScenes = Math.max(5, Math.round((T.total.scenes || 0) * 0.001));
    const share = (r) => (metric === "watch" ? r.watchShare : metric === "plays" ? r.playShare : r.oShare);
    const rows = T.rows.map((r) => {
      const lift = r.libShare ? share(r) / r.libShare : 0;
      const small = r.scenes < minScenes || (r.o < 2 && r.plays < 3);
      return { ...r, mShare: share(r), mLift: lift, score: strength(lift, r.scenes), small,
               sure: !small && liftSure(r, T.total, metric === "o" ? "o" : "plays") };
    });
    const shown = rows.filter((r) => opts.small || !r.small);
    // 2.16.1: the sure ones by strength, then the rest by size; only a sure one has a rank or the highlight
    const byScore = shown.slice().sort((a, b) => Number(!a.sure) - Number(!b.sure) || (a.sure ? b.score - a.score : 0) || b.scenes - a.scenes);
    let rank = 0;
    byScore.forEach((r) => { r.rank = r.sure ? ++rank : null; r.top = !!r.sure && r.rank <= 3 && r.mLift >= 1.25; });
    let ordered;
    if (opts.sort === "size") ordered = shown.slice().sort((a, b) => b.scenes - a.scenes);
    else if (isOrdinal(dimId) && opts.sort !== "pull") ordered = shown.slice().sort((a, b) => ordinalKey(dimId, a.value) - ordinalKey(dimId, b.value));
    else ordered = byScore;
    return { rows: ordered, hidden: rows.length - shown.length, small: rows.filter((r) => r.small).length, minScenes, unknown: T.total.unknown || 0,
             unsure: shown.filter((r) => !r.sure && !r.small).length, enough: liftTotal(T.total, metric === "o" ? "o" : "plays") >= LIFT_TOT_MIN };
  }

  // Position on a log scale centred on 1x: 1/4x is -1, 4x is +1.
  const liftPos = (lift) => (lift > 0 ? Math.max(-1, Math.min(1, Math.log(lift) / Math.log(4))) : -1);

  // ── 2.3: reading only what changed ────────────────────────────────────────
  // What the cached scenes add up to, to hold against Stash's own totals.
  function sceneTotals(scenes) {
    let o = 0, plays = 0, dur = 0;
    for (const s of scenes) { o += s.o || 0; plays += s.plays || 0; dur += s.playDur || 0; }
    return { scenes: scenes.length, o, plays, dur };
  }
  // A total this Stash does not report is not held against the cache.
  function totalsMatch(t, stats) {
    const st = stats || {};
    return st.scene_count === t.scenes && (st.total_o_count ?? t.o) === t.o &&
      (st.total_play_count ?? t.plays) === t.plays && Math.abs((st.total_play_duration ?? t.dur) - t.dur) < 1;
  }
  // Light rows ({id, o, plays, playDur, resume}) against the cache: the
  // scenes to read again (new, or played or O'd since) and the ones gone.
  function activityDiff(cached, light) {
    const byId = new Map(cached.map((x) => [x.id, x]));
    const seen = new Set(), changed = [];
    for (const r of light) {
      seen.add(r.id);
      const c = byId.get(r.id);
      if (!c || c.o !== r.o || c.plays !== r.plays || Math.abs((c.playDur || 0) - (r.playDur || 0)) >= 1 ||
          Math.abs((c.resume || 0) - (r.resume || 0)) >= 1) changed.push(r.id);
    }
    return { changed, gone: cached.filter((x) => !seen.has(x.id)).map((x) => x.id) };
  }
  // The cache with fresh scenes put in by id and gone ones taken out, in id
  // order like a full read.
  function mergeScenes(cached, fresh, gone) {
    const m = new Map(cached.map((x) => [x.id, x]));
    for (const id of gone || []) m.delete(id);
    for (const x of fresh) m.set(x.id, x);
    return [...m.values()].sort((a, b) => Number(a.id) - Number(b.id));
  }

  // ── 2.3: Lockdown, when that plugin is used ───────────────────────────────
  // Its config keeps `history` (the latest 200 runs) and `stats` (totals for
  // every run ever) as JSON. Read only. Nothing there: no Lockdown parts.
  function parseLockdown(cfg) {
    if (!cfg || !cfg.history) return null;
    let list, stats = {};
    try { list = JSON.parse(cfg.history); } catch (_) { return null; }
    if (!Array.isArray(list) || !list.length) return null;
    try { stats = JSON.parse(cfg.stats || "{}") || {}; } catch (_) {}
    return { list, stats };
  }
  // Watched time exists from the first Lockdown's 2.1 (v 3); its 2.0 kept it for Edge only.
  const ldHasWatch = (e) => e.v >= 3 || (!!e.goal && e.goal.type === "edge" && e.watchedMs > 0);
  // 2.22.0 (review 2026-12-22, N7): a Lockdown 2 fight is stored as an Edge
  // run with `fight` ({won, ko, fv: average Focus...}); it has its own board
  // there, so its own kind here
  const ldKind = (e) => (e.fight ? "fight" : (e.goal && e.goal.type) || "run");
  const LD_KINDS = ["fight", "edge", "timer", "finish", "run"];
  function lockdownModel(ld, now) {
    if (!ld) return null;
    const runs = ld.list.filter((e) => e && e.at && (e.result === "done" || e.result === "gaveup"));
    if (!runs.length) return null;
    let done = 0, gaveUp = 0, lockedMs = 0, watchedMs = 0, watchLockedMs = 0, bestHeat = 0, best = null;
    const targets = new Map(), perf = new Map(), weeks = new Map(), byDay = new Map();
    const bestBy = {}, fights = { n: 0, won: 0, lost: 0, fv: null, fvN: 0 };
    let fvSum = 0;
    for (const e of runs) {
      const kd = ldKind(e);
      if (e.result === "done" && e.score > 0 && (!bestBy[kd] || e.score > bestBy[kd].score)) bestBy[kd] = e;
      if (e.fight) {
        fights.n += 1;
        if (e.result === "done" && e.fight.won) fights.won += 1; else fights.lost += 1;
        // older fights kept no average: left out, not counted as 0
        if (typeof e.fight.fv === "number") { fvSum += e.fight.fv; fights.fvN += 1; fights.fv = fvSum / fights.fvN; }
      }
      const ok = e.result === "done", ms = e.ms || 0, w = ldHasWatch(e) ? e.watchedMs || 0 : 0;
      if (ok) done += 1; else gaveUp += 1;
      lockedMs += ms;
      if (ldHasWatch(e)) { watchedMs += w; watchLockedMs += ms; }
      if (ok && typeof e.heat === "number" && e.heat > bestHeat) bestHeat = e.heat;
      if (ok && e.score > 0 && (!best || e.score > best.score)) best = e;
      const kind = e.kind || "performer", id = String(e.tid || e.pid || "");
      // several tags (Lockdown 2.2) are their own target; the link goes to the first.
      // A duo (Lockdown 2.14) too, the same pair either way round, and it is
      // not either performer's own run (the user's choice)
      const duo = kind === "performer" && Array.isArray(e.duo) && e.duo.length > 1;
      const key = e.tags && e.tags.length > 1 ? `${kind}:${e.tags.map((x) => x.id).join(e.mode === "or" ? "|" : "+")}`
        : duo ? `${kind}:${e.duo.map((x) => String(x.id)).sort((a, b) => Number(a) - Number(b)).join("&")}` : `${kind}:${id}`;
      const t = targets.get(key) || { kind, id, name: e.name || "?", image: e.image || "", runs: 0, done: 0, ms: 0, watched: 0 };
      t.runs += 1; if (ok) t.done += 1; t.ms += ms; t.watched += w;
      targets.set(key, t);
      if (kind === "performer" && id && !duo) {
        const x = perf.get(id) || { runs: 0, ms: 0, watched: 0 };
        x.runs += 1; x.ms += ms; x.watched += w;
        perf.set(id, x);
      }
      const wk = dayKey(weekStart(e.at)), b = weeks.get(wk) || { done: 0, gaveUp: 0 };
      if (ok) b.done += 1; else b.gaveUp += 1;
      weeks.set(wk, b);
      // every day the run was on, so a run past midnight shows on both
      for (let d = dayStart(e.at); d <= e.at + ms; d = addDays(d, 1)) {
        const k = dayKey(d);
        if (!byDay.has(k)) byDay.set(k, []);
        byDay.get(k).push(e);
      }
    }
    // the totals cover runs the 200-run list has dropped
    const st = ld.stats || {};
    const ws = weekStart(now), wk = runs.filter((e) => e.at >= ws);
    return {
      runs: Math.max(runs.length, (st.done || 0) + (st.gaveUp || 0)), done: Math.max(done, st.done || 0), gaveUp: Math.max(gaveUp, st.gaveUp || 0),
      fights, bestBy, kept: runs.length, lockedMs: Math.max(lockedMs, st.totalMs || 0), watchedMs, watchLockedMs, bestHeat: Math.max(bestHeat, st.bestHeat || 0), best,
      targets: [...targets.values()].sort((a, b) => b.runs - a.runs || b.ms - a.ms),
      perf, weeks, byDay, week: { runs: wk.length, done: wk.filter((e) => e.result === "done").length },
    };
  }

  // ── 2.4: settings, choices without O's, who is in the library ────────────
  // Stash saves a BOOLEAN setting as true or false, but a value written any
  // other way (a config import, a plugin writing its own map) can be the
  // string "true"; both mean on. Anything else, missing included, is off.
  const isOn = (v) => v === true || v === "true";
  function parseSettings(cfg) {
    const c = cfg && typeof cfg === "object" ? cfg : {};
    return { showNative: isOn(c.showStashNumbers), hideO: isOn(c.hideO), imagePerformers: isOn(c.imagePerformers), hideBox: isOn(c.hideStashBox) };
  }

  // The You tab's choices as [value, label, when]: "o" only while O's show,
  // "noO" only with "Hide O's" on (plays stand in for O's), none: always.
  // A choice that is not shown cannot be in effect, so a remembered "O's"
  // falls back to the first one shown rather than drawing O's anyway.
  const CHOICES = {
    metric: [["o", "O's", "o"], ["plays", "Plays", "noO"], ["watch", "Watch time"]],
    wmetric: [["o", "O's", "o"], ["plays", "Played", "noO"], ["watch", "Watched"]],
    mode: [["byO", "O's", "o"], ["byRate", "Per scene", "o"], ["byPlays", "Played", "noO"], ["byWatch", "Watched"],
           ["lockdown", "Lockdown", "o"], ["neglected", "Gone quiet", "o"]],
    top: [["byO", "Most O's", "o"], ["byPlays", "Most played"], ["unvisited", "Not revisited", "o"]],
  };
  const CHOICES_ZH = {
    metric: [["o", "O 次数", "o"], ["plays", "播放次数", "noO"], ["watch", "观看时长"]],
    wmetric: [["o", "O 次数", "o"], ["plays", "播放", "noO"], ["watch", "观看"]],
    mode: [["byO", "O 次数", "o"], ["byRate", "每次 O", "o"], ["byPlays", "播放次数", "noO"], ["byWatch", "观看时长"],
           ["lockdown", "Lockdown", "o"], ["neglected", "沉寂已久", "o"]],
    top: [["byO", "O 最多", "o"], ["byPlays", "播放最多"], ["unvisited", "未重温", "o"]],
  };
  // `table`: another set of choices worked the same way (the Movies tab's).
  const choiceTable = (table) => table || (isZh() ? CHOICES_ZH : CHOICES);
  const choices = (key, noO, table) => choiceTable(table)[key].filter(([, , when]) => !when || (when === "noO") === !!noO);
  function choice(key, value, noO, table) {
    const list = choices(key, noO, table);
    return (list.find((c) => c[0] === value) || list[0])[0];
  }

  // Who counts as in the library. Off: performers in a scene here. With
  // `withImages`: also performers Stash counts in an image or a gallery
  // (their own image_count and gallery_count, read with the performers, so
  // no image has to be downloaded). imageOnly: performers with images or
  // galleries and no scene; idle: performers with nothing at all, with
  // `withImages` meaning no image or gallery either. Both are null when this
  // Stash gave no image counts (an older one, or a cache from before 2.4).
  function performerReach(scenes, performers, withImages) {
    const ids = new Set();
    for (const s of scenes) for (const pid of s.perf || []) ids.add(pid);
    const list = performers || [];
    const counted = list.some((p) => typeof p.images === "number");
    let imageOnly = 0, idle = 0;
    for (const p of list) {
      const pics = (p.images || 0) + (p.galleries || 0) > 0;
      if (withImages && pics) ids.add(p.id);
      if (pics && !p.sceneCount) imageOnly += 1;
      if (!p.sceneCount && !(withImages && pics)) idle += 1;
    }
    return { ids, imageOnly: counted ? imageOnly : null, idle: counted ? idle : null };
  }

  // ── 2.5: Movies, with the Movies Toolkit plugin ──────────────────────────
  // Stash calls them groups; Movies Toolkit (plugin id "Movies") turns
  // scenes into movies with them, so the tab is only there with that plugin
  // installed and enabled, and says "movies" throughout. Read only.
  const MOVIES_ID = "Movies";
  // Stash's `plugins` list, as [{id, enabled}]. A Stash too old to report
  // `enabled` lists only what it loaded, so a missing flag counts as on.
  function moviesInstalled(list) {
    return Array.isArray(list) && list.some((p) => p && String(p.id) === MOVIES_ID && p.enabled !== false);
  }
  // Kept apart from parseSettings so the three 2.4 settings read as before.
  function parseMovieSetting(cfg) { return { hideMovies: isOn(cfg && typeof cfg === "object" ? cfg.hideMovies : undefined) }; }
  const moviesShown = (set) => !!(set && set.movies && !set.hideMovies);
  // Movies Toolkit renames Stash's Groups to Movies in Stash's menus and
  // tabs unless its own setting keepGroupsName is on; Insights' Library
  // tile follows, so one page does not say both (audit C11). Read only.
  function moviesRenamed(installed, plugins) {
    const cfg = plugins && typeof plugins === "object" ? plugins[MOVIES_ID] : null;
    return moviesInstalled(installed) && !isOn(cfg && typeof cfg === "object" ? cfg.keepGroupsName : undefined);
  }

  // Movies Toolkit 1.1 keeps chapters in the scene custom field "chapters",
  // a JSON string of [{t, s}]. Counted the way its own parseChapters reads
  // them: malformed rows are dropped, not fatal.
  function chapterCount(customFields) {
    let v = customFields && customFields.chapters;
    if (typeof v === "string") { try { v = JSON.parse(v); } catch (_) { return 0; } }
    if (!Array.isArray(v)) return 0;
    return v.filter((x) => {
      const t = String((x && (x.t ?? x.title)) || "").trim(), s = Number(x && (x.s ?? x.seconds));
      return !!t && Number.isFinite(s) && s >= 0;
    }).length;
  }

  // A file that is the whole movie: Movies Toolkit's own rule (its
  // `wholeMovie`), so this tab and its Chapters tab count the same files.
  // A file named "... Scene 5" is a scene; a whole movie runs an hour or
  // more; then at least 70% of the movie's length when Stash has one, else
  // only as the movie's only scene of 70 minutes or more.
  const FULL_MOVIE_SEC = 3600, ONLY_SCENE_SEC = 70 * 60;
  // Movies Toolkit's "Title - Scene 3" pattern (SCENE_RX in Movies.js)
  const SCENE_NO_RX = /^(.*?[a-z0-9)\]!?'])\s*(?:[-_.,:|~]+\s*|\s+)(?:scene|sc|szene|escena)\s*[-_.#]?\s*0*(\d{1,2})(?!\d)/i;
  function numberedScene(...names) {
    return names.some((t) => {
      const x = String(t || "").replace(/\.[a-z0-9]{2,4}$/i, "").replace(/[._]+/g, " ").replace(/\s+/g, " ").trim();
      const m = x.match(SCENE_NO_RX);
      return !!m && Number(m[2]) > 0 && m[1].replace(/[^a-z0-9]/gi, "").length >= 2;
    });
  }
  function isFullMovieFile(fileSec, groupScenes, groupSec, numbered) {
    if (!(fileSec >= FULL_MOVIE_SEC) || numbered) return false;
    if (groupSec > 0) return fileSec >= groupSec * 0.7;
    return groupScenes === 1 && fileSec >= ONLY_SCENE_SEC;
  }

  // Scene numbers in a movie: the ones missing below the highest. Numbers
  // start at 1 (as Movies Toolkit numbers them); a movie with none is "not
  // numbered", neither complete nor not. A typo like 2007 would list two
  // thousand gaps, so the list is cut at 50 and `n` keeps the true count.
  function indexGaps(indexes) {
    const have = new Set((indexes || []).filter((n) => Number.isInteger(n) && n >= 1));
    if (!have.size) return { numbered: false, max: 0, n: 0, missing: [] };
    const max = Math.max(...have), missing = [];
    for (let i = 1; i < max && missing.length < 50; i++) if (!have.has(i)) missing.push(i);
    return { numbered: true, max, n: max - have.size, missing };
  }

  // One group from Stash, small enough to keep: what each section needs, the
  // scene's place in this movie and its chapter count, and no synopsis text.
  function compactGroup(g) {
    const id = String(g.id), img = g.front_image_path || "";
    const cover = !!img && !/default=true/.test(img);
    return {
      id, name: g.name || `Movie ${id}`, date: g.date || null, dur: g.duration || 0, director: !!String(g.director || "").trim(),
      synopsis: !!String(g.synopsis || "").trim(), cover, poster: cover ? img : null, created: toMs(g.created_at),
      studio: g.studio ? { id: String(g.studio.id), name: g.studio.name } : null,
      scenes: (g.scenes || []).map((s) => {
        const link = (s.groups || []).find((x) => x && x.group && String(x.group.id) === id);
        const idx = link && link.scene_index !== null && link.scene_index !== undefined ? Number(link.scene_index) : null;
        return { id: String(s.id), idx, ch: chapterCount(s.custom_fields),
                 num: numberedScene(s.title, ...((s.files || []).map((f) => f && f.basename))) };
      }),
    };
  }

  // Movies joined with Insights' scenes by id: what each owns, plays, watch
  // time, O's, how far it has been watched, its numbering, its full-movie
  // files and their chapters. `legacy` maps a scene to its old [Chapter]
  // markers (Movies Toolkit 1.0), counted when there are more of them.
  const MOVIE_META = [["cover", "Cover", (g) => g.cover], ["date", "Release date", (g) => !!g.date], ["studio", "Studio", (g) => !!g.studio],
                      ["synopsis", "Synopsis", (g) => g.synopsis], ["director", "Director", (g) => g.director]];
  const MOVIE_META_ZH = { cover: "封面", date: "发行日期", studio: "工作室", synopsis: "简介", director: "导演" };
  function movieModel(groups, scenes, opts = {}) {
    const byId = scenes instanceof Map ? scenes : new Map((scenes || []).map((s) => [s.id, s]));
    const legacy = opts.legacy || new Map();
    const movies = [], inMovie = new Set(), full = new Map();
    for (const g of groups || []) {
      const own = g.scenes || [];
      let plays = 0, watch = 0, o = 0, last = 0, played = 0, started = 0, sum = 0, longest = 0;
      const files = [];
      for (const x of own) {
        inMovie.add(x.id);
        const s = byId.get(x.id), dur = s ? s.dur || 0 : 0;
        if (s) {
          plays += s.plays || 0; watch += s.playDur || 0; o += s.o || 0;
          if ((s.last || 0) > last) last = s.last;
          if (s.plays > 0) played += 1;
          if (s.plays > 0 || s.playDur > 0 || s.resume > 0) started += 1;
        }
        sum += dur; if (dur > longest) longest = dur;
        if (isFullMovieFile(dur, own.length, g.dur || 0, !!x.num)) {
          const f = { id: x.id, dur, ch: Math.max(x.ch || 0, legacy.get(x.id) || 0), old: legacy.get(x.id) || 0, movie: g.id };
          files.push(f);
          if (!full.has(x.id) || f.ch > full.get(x.id).ch) full.set(x.id, f);
        }
      }
      // the movie's length when Stash has it; else its full file, or its
      // scenes added up (a full file and its scenes would count twice)
      const runtime = g.dur || (files.length ? longest : sum);
      const year = parseInt(String(g.date || "").slice(0, 4), 10) || null;
      movies.push({ ...g, owned: own.length, plays, watch, o, last: last || null, played, started, runtime, year, files,
        state: !own.length ? "empty" : played === own.length ? "finished" : started ? "part" : "never",
        gaps: indexGaps(own.map((x) => x.idx)) });
    }
    const by = (state) => movies.filter((x) => x.state === state);
    const fullList = [...full.values()];
    const studios = new Map();
    for (const x of movies) if (x.studio) { const r = studios.get(x.studio.id) || { ...x.studio, n: 0 }; r.n += 1; studios.set(x.studio.id, r); }
    return {
      movies,
      totals: { movies: movies.length, inMovie: inMovie.size, runtime: movies.reduce((a, x) => a + x.runtime, 0),
                fullFiles: fullList.length, withChapters: fullList.filter((f) => f.ch > 0).length },
      watching: {
        finished: by("finished").sort((a, b) => (b.last || 0) - (a.last || 0)),
        part: by("part").sort((a, b) => b.played / b.owned - a.played / a.owned || (b.last || 0) - (a.last || 0)),
        never: by("never").sort((a, b) => (b.created || 0) - (a.created || 0) || a.name.localeCompare(b.name)),
        empty: by("empty"),
      },
      complete: movies.filter((x) => x.gaps.numbered && !x.gaps.n).length,
      // closest to complete first: one missing scene is the one worth finding
      incomplete: movies.filter((x) => x.gaps.n > 0).sort((a, b) => a.gaps.n - b.gaps.n || a.name.localeCompare(b.name)),
      unnumbered: movies.filter((x) => x.owned && !x.gaps.numbered).length,
      meta: MOVIE_META.map(([key, label, has]) => ({ key, label, n: movies.filter((x) => !has(x)).length })),
      studios: [...studios.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)),
      noStudio: movies.filter((x) => !x.studio).length,
      chapters: { files: fullList, with: fullList.filter((f) => f.ch > 0), without: fullList.filter((f) => !f.ch).sort((a, b) => b.dur - a.dur),
                  old: fullList.filter((f) => f.old > 0).length },
    };
  }

  // Your movies, ranked: plays, watch time or O's added up over their
  // scenes. Movies with nothing to rank by are left out.
  const MOVIE_CHOICES = { mrank: [["plays", "Plays"], ["watch", "Watch time"], ["o", "O's", "o"]] };
  const MOVIE_CHOICES_ZH = { mrank: [["plays", "播放次数"], ["watch", "观看时长"], ["o", "O 次数", "o"]] };
  const movieValue = (x, by) => (by === "watch" ? x.watch : by === "o" ? x.o : x.plays);
  function rankMovies(movies, by) {
    return movies.filter((x) => movieValue(x, by) > 0)
      .sort((a, b) => movieValue(b, by) - movieValue(a, by) || (b.watch - a.watch) || a.name.localeCompare(b.name));
  }

  // Movies by release year, every year from the first to the last; past 40
  // years, by decade, so the bars stay readable.
  function movieYears(movies) {
    const years = movies.map((x) => x.year).filter((y) => y > 1900);
    const undated = movies.length - years.length;
    if (!years.length) return { unit: "year", bars: [], undated };
    const lo = Math.min(...years), hi = Math.max(...years), decade = hi - lo > 40;
    const step = decade ? 10 : 1, from = decade ? lo - (lo % 10) : lo;
    const bars = [];
    for (let y = from; y <= hi; y += step) {
      const n = years.filter((v) => v >= y && v < y + step).length;
      bars.push({ label: decade ? `${y}s` : String(y), from: y, to: y + step - 1, n });
    }
    return { unit: decade ? "decade" : "year", bars, undated };
  }

  // ── 2.7: Pictures, with the Slideshow plugin ─────────────────────────────
  // Slideshow keeps in its own config, as JSON, `days` ({day: {s, n, p:
  // {performer id: [s, n]}}}, its last 120 days) and `tot` (the same for
  // all time): seconds pictures were on screen and pictures seen for the
  // first time. Read only. The card is there while Slideshow is installed
  // and enabled.
  const SLIDESHOW_ID = "Slideshow";
  function slideshowInstalled(list) {
    return Array.isArray(list) && list.some((p) => p && String(p.id) === SLIDESHOW_ID && p.enabled !== false);
  }
  // `bad`: a stored value that does not read (the card says so and shows
  // the rest); a missing one is nothing yet.
  function parseSlideshow(cfg) {
    const read = (raw) => {
      if (raw === undefined || raw === null || raw === "") return {};
      if (typeof raw === "object" && !Array.isArray(raw)) return raw;
      try { const v = JSON.parse(raw); return v && typeof v === "object" && !Array.isArray(v) ? v : null; } catch (_) { return null; }
    };
    const c = cfg && typeof cfg === "object" ? cfg : {};
    const days = read(c.days), tot = read(c.tot);
    let picOs = c.picOs;
    if (typeof picOs === "string") try { picOs = JSON.parse(picOs); } catch (_) { picOs = []; }
    return { days: days || {}, tot: tot || {}, picOs: Array.isArray(picOs) ? picOs : [], bad: days === null || tot === null };
  }
  const posNum = (v) => (typeof v === "number" && isFinite(v) && v > 0 ? v : 0);
  // 2.22.0 (review 2026-12-22, N6): O's given to a picture, with their time.
  // Stash keeps only a count for an image, so Slideshow (0.14.0) keeps the time
  // in its data key picOs, [[ms, imageId], ...], which outlives its 120 days.
  // Nothing there (an older Slideshow): none, as before. An O given in
  // Stash's own viewer stays without a date.
  function pictureOs(ss) {
    const out = [];
    for (const x of (ss && Array.isArray(ss.picOs) ? ss.picOs : [])) if (Array.isArray(x) && posNum(x[0]) && x[1]) out.push({ t: x[0], image: String(x[1]) });
    return out.sort((a, b) => a.t - b.t);
  }
  // What the Pictures card shows: totals, this week, today, the last 30 days
  // as bars, and performers by time on their pictures, each with how many
  // of theirs were seen (counted as each was first seen) out of their image
  // count now ("340 of 1,200").
  function picturesModel(ss, now, perfById) {
    if (!ss) return null;
    const tot = ss.tot && typeof ss.tot === "object" ? ss.tot : {}, days = ss.days && typeof ss.days === "object" ? ss.days : {};
    const day = (k) => (days[k] && typeof days[k] === "object" ? days[k] : {});
    const bars = [];
    for (let i = 29; i >= 0; i--) {
      const t = addDays(dayStart(now), -i), k = dayKey(t), d = day(k);
      bars.push({ key: k, from: t, value: posNum(d.s), n: posNum(d.n) });
    }
    let week = 0, weekN = 0;
    const ws = weekStart(now);
    for (let i = 0; i < 7; i++) { const d = day(dayKey(addDays(ws, i))); week += posNum(d.s); weekN += posNum(d.n); }
    const daysViewed = Object.keys(days).filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k) && (posNum(day(k).s) > 0 || posNum(day(k).n) > 0)).length;
    const top = Object.entries(tot.p && typeof tot.p === "object" ? tot.p : {})
      .map(([id, v]) => {
        const p = perfById ? perfById.get(String(id)) || null : null;
        return { id: String(id), s: posNum(Array.isArray(v) ? v[0] : 0), n: posNum(Array.isArray(v) ? v[1] : 0), p,
                 total: p && typeof p.images === "number" ? p.images : null };
      })
      .filter((r) => r.s > 0 || r.n > 0)
      .sort((a, b) => b.s - a.s || b.n - a.n);
    return { secs: posNum(tot.s), seen: posNum(tot.n), week, weekN, today: posNum(day(dayKey(now)).s), bars, daysViewed, top, bad: !!ss.bad };
  }

  // ── 2.21.0: pictures from any viewer ──────────────────────────────────────
  // Forum: "I mostly watch images and galleries ... could you have the plugin
  // expose an api ... so that another plugin lightbox could send the data for
  // image seens / time spent". The contract (README, "For plugin authors"):
  //   window.dispatchEvent(new CustomEvent("stash:imageviewed", { detail: { imageId, ms, source, galleryId } }))
  //   or window.Insights.imageViewed(detail)
  // imageId: Stash's image id; ms: time the picture was on screen since the
  // viewer's last report for it (one picture may be reported in pieces);
  // source: a short name for the viewer ("other" when missing); galleryId:
  // the gallery it was opened from, if any. Stash's own image page and image
  // viewer are measured here (source "stash"); Slideshow's "slideshow:viewed"
  // is taken as source "slideshow", so a stash:imageviewed that says
  // "slideshow" is left out (the same seconds twice).
  //
  // Stored under `pics` (JSON):
  //   days {day: [s, n, ss]}: seconds from every viewer but Slideshow, views
  //        (every viewer), seconds from Slideshow. Slideshow keeps its own
  //        time per day (`days`, its last 120, and `tot`) from before Insights
  //        listened, so a day's time is s + max(ss, Slideshow's own that day):
  //        the same seconds heard twice count once, and days before 2.21.0
  //        still show.
  //   old [s, n, ss]: the days older than PIC_DAYS, added up
  //   img {id: [s, n, last, gid]}: per image, every viewer (Slideshow too);
  //        last = the day (days since 1970) it was last viewed, gid the gallery
  //        it was last opened from ("" none). Past PIC_IMG_MAX plus a slack
  //        the least recently viewed go, their time and views added to `rest`
  //        [s, n, images]: the totals never shrink, and a new image is never
  //        pushed out before it can add up (a "top N by time" cap would).
  //   src {source: [s, n]}: per viewer, all time
  // A view: a report for another picture than that viewer's last one, or for
  // the same one after PIC_VIEW_GAP (Slideshow reports a picture every half
  // minute and when the tab is left: one view).
  const PIC_EVENT_MAX_MS = 6 * 3600000, PIC_VIEW_GAP = 10 * 60000, PIC_STASH_MIN_MS = 1000;
  const PIC_IMG_MAX = 3000, PIC_IMG_SLACK = 300, PIC_DAYS = 400;
  const PIC_ID = /^\d{1,12}$/, PIC_SRC = /^[a-z0-9][a-z0-9_.-]{0,31}$/;
  const picObj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
  const picRound = (x) => Math.round(x * 10) / 10;
  const picDay = (now) => Math.round(dayStart(now) / DAY);
  function picSum(was, add, n) {
    const a = Array.isArray(was) ? was : [];
    return Array.from({ length: n }, (_, i) => picRound((+a[i] || 0) + (+add[i] || 0)));
  }
  // A report as it came -> { imageId, ms, source, galleryId }, or null when it
  // cannot be counted. `source` forces the viewer (Slideshow's own event).
  function picEvent(d, source) {
    if (!d || typeof d !== "object") return null;
    const id = String(d.imageId ?? "").trim(), ms = Number(d.ms);
    if (!PIC_ID.test(id) || !Number.isFinite(ms) || ms <= 0) return null;
    const s = String(source || d.source || "other").trim().toLowerCase(), g = String(d.galleryId ?? "").trim();
    return { imageId: id, ms: Math.min(ms, PIC_EVENT_MAX_MS), source: PIC_SRC.test(s) ? s : "other", galleryId: PIC_ID.test(g) ? g : "" };
  }
  const picBatch = () => ({ days: {}, img: {}, src: {} });
  // One report into a tab's waiting batch (the stored shape); `last` is that
  // tab's {source: [image id, ms]} for telling a new view. True: a view.
  function notePic(b, ev, now, last) {
    const k = dayKey(now), secs = ev.ms / 1000, prev = last[ev.source];
    const view = !prev || prev[0] !== ev.imageId || now - prev[1] > PIC_VIEW_GAP;
    last[ev.source] = [ev.imageId, now];
    const d = b.days[k] || (b.days[k] = [0, 0, 0]);
    d[ev.source === "slideshow" ? 2 : 0] += secs;
    const im = b.img[ev.imageId] || (b.img[ev.imageId] = [0, 0, 0, ""]);
    im[0] += secs; im[2] = Math.max(im[2], picDay(now));
    if (ev.galleryId) im[3] = ev.galleryId;
    const sr = b.src[ev.source] || (b.src[ev.source] = [0, 0]);
    sr[0] += secs;
    if (view) { d[1] += 1; im[1] += 1; sr[1] += 1; }
    return view;
  }
  // The stored value: {} for nothing yet, null for one that does not read
  // (the write then stops and leaves it as it is, as watch time does)
  function parsePics(raw) {
    if (raw === undefined || raw === null || raw === "") return {};
    let v = raw;
    if (typeof raw === "string") { try { v = JSON.parse(raw); } catch (_) { return null; } }
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  }
  // A batch added onto what is stored (read-merge-write: two browsers both
  // add); keys it does not know ride through. `noPrune`: two batches merged.
  function addPics(stored, b, now, noPrune) {
    const s = picObj(stored), add = picObj(b);
    const out = { ...s, v: 1, days: { ...picObj(s.days) }, img: { ...picObj(s.img) }, src: { ...picObj(s.src) } };
    for (const [k, v] of Object.entries(picObj(add.days))) if (Array.isArray(v)) out.days[k] = picSum(out.days[k], v, 3);
    for (const [id, v] of Object.entries(picObj(add.img))) {
      if (!Array.isArray(v)) continue;
      const was = Array.isArray(out.img[id]) ? out.img[id] : [0, 0, 0, ""];
      out.img[id] = [picRound((+was[0] || 0) + (+v[0] || 0)), Math.round((+was[1] || 0) + (+v[1] || 0)),
                     Math.max(+was[2] || 0, +v[2] || 0), String(v[3] || was[3] || "")];
    }
    for (const [k, v] of Object.entries(picObj(add.src))) if (Array.isArray(v)) out.src[k] = picSum(out.src[k], v, 2);
    if (Array.isArray(add.old)) out.old = picSum(s.old, add.old, 3);
    if (Array.isArray(add.rest)) out.rest = picSum(s.rest, add.rest, 3);
    return noPrune ? out : prunePics(out, now);
  }
  function prunePics(p, now) {
    const out = { ...p, days: { ...picObj(p.days) }, img: { ...picObj(p.img) } };
    const cut = dayKey(addDays(dayStart(now), -PIC_DAYS));
    for (const k of Object.keys(out.days)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(k) && k < cut && Array.isArray(out.days[k])) { out.old = picSum(out.old, out.days[k], 3); delete out.days[k]; }
    }
    const ids = Object.keys(out.img);
    if (ids.length > PIC_IMG_MAX + PIC_IMG_SLACK) {
      const v = (id) => (Array.isArray(out.img[id]) ? out.img[id] : [0, 0, 0]);
      ids.sort((a, b) => (+v(a)[2] || 0) - (+v(b)[2] || 0) || (+v(a)[0] || 0) - (+v(b)[0] || 0));
      for (const id of ids.slice(0, ids.length - PIC_IMG_MAX)) { const x = v(id); out.rest = picSum(out.rest, [x[0], x[1], 1], 3); delete out.img[id]; }
    }
    return out;
  }
  // The Pictures card's numbers: Insights' own record with Slideshow's (`ss`,
  // parseSlideshow's) by the max rule above.
  function picsModel(pics, ss, now) {
    const p = picObj(pics), days = picObj(p.days), ssDays = picObj(ss && ss.days), ssTot = picObj(ss && ss.tot);
    const own = (k) => (Array.isArray(days[k]) ? days[k] : [0, 0, 0]);
    const secsOn = (k) => posNum(+own(k)[0]) + Math.max(posNum(+own(k)[2]), posNum(+picObj(ssDays[k]).s));
    const viewsOn = (k) => posNum(+own(k)[1]);
    const bars = [];
    for (let i = 29; i >= 0; i--) { const t = addDays(dayStart(now), -i), k = dayKey(t); bars.push({ key: k, from: t, value: secsOn(k), n: viewsOn(k) }); }
    let week = 0, weekN = 0;
    for (let i = 0; i < 7; i++) { const k = dayKey(addDays(weekStart(now), i)); week += secsOn(k); weekN += viewsOn(k); }
    const old = Array.isArray(p.old) ? p.old : [];
    let ownS = posNum(+old[0]), ownSS = posNum(+old[2]), views = posNum(+old[1]);
    for (const k of Object.keys(days)) { ownS += posNum(+own(k)[0]); ownSS += posNum(+own(k)[2]); views += viewsOn(k); }
    // all time: Slideshow's own total or what was heard from it, whichever is more
    const ssAll = Math.max(ownSS, posNum(ssTot.s));
    const keys = [...new Set(Object.keys(days).concat(Object.keys(ssDays)))].filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k));
    const img = picObj(p.img), rest = Array.isArray(p.rest) ? p.rest : [];
    const src = Object.entries(picObj(p.src)).filter(([, v]) => Array.isArray(v))
      .map(([k, v]) => ({ source: k, s: k === "slideshow" ? ssAll : posNum(+v[0]), n: posNum(+v[1]) }));
    if (ssAll > 0 && !src.some((x) => x.source === "slideshow")) src.push({ source: "slideshow", s: ssAll, n: 0 });
    src.sort((a, b) => b.s - a.s || b.n - a.n);
    const top = Object.entries(img).filter(([, v]) => Array.isArray(v))
      .map(([id, v]) => ({ id, s: posNum(+v[0]), n: posNum(+v[1]), gid: String(v[3] || "") }))
      .sort((a, b) => b.s - a.s || b.n - a.n);
    const secs = ownS + ssAll;
    // the first day views were counted (2.22.0, N5); days folded into `old` are earlier still, so then none
    const since = old.length ? "" : Object.keys(days).filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k)).sort()[0] || "";
    return { since, secs, views, images: Object.keys(img).length + posNum(+rest[2]), today: secsOn(dayKey(now)), week, weekN, bars,
             daysViewed: keys.filter((k) => secsOn(k) > 0 || viewsOn(k) > 0).length, src, top, ssSeen: posNum(+ssTot.n), any: secs > 0 || views > 0 };
  }
  // Stash's viewer: the picture its lightbox shows (its footer links the
  // image; open without that link: nothing, never the page behind it), else
  // an image's own page. Lockdown's rule.
  function pictureHere(pathname, lightboxHref, lightboxOpen) {
    const m = /\/images\/(\d+)/.exec(lightboxHref || "");
    if (m) return m[1];
    if (lightboxOpen) return null;
    const p = /^\/images\/(\d+)\/?$/.exec(pathname || "");
    return p ? p[1] : null;
  }
  // The gallery it was opened from: the lightbox's gallery link, else a gallery's page
  function galleryHere(pathname, galleryHref) {
    const m = /\/galleries\/(\d+)/.exec(galleryHref || "") || /^\/galleries\/(\d+)(?:\/|$)/.exec(pathname || "");
    return m ? m[1] : "";
  }
  // The pictures joined to Stash: each image read by id (aliased findImage:
  // findImages(ids:) fails whole on one deleted id, as findPerformers does)
  const IMAGE_WANT = ["id", "title", "date", "o_counter", "paths { thumbnail }", "studio { id name }", "tags { id name }", "performers { id }",
    "galleries { id title folder { path } }", "visual_files { ... on ImageFile { basename width height } ... on VideoFile { basename width height } }"];
  const IMAGE_BATCH = 100;
  function imageQuery(ids, fields) {
    const ok = (ids || []).map(String).filter((id) => PIC_ID.test(id));
    return ok.length ? `query { ${ok.map((id, i) => `i${i}: findImage(id: "${id}") { ${fields} }`).join(" ")} }` : "";
  }
  const lastPart = (p) => String(p || "").split(/[\\/]/).filter(Boolean).pop() || "";
  function compactImage(x) {
    const f = (x.visual_files || [])[0] || {};
    return { id: String(x.id), title: x.title || f.basename || tc(`图片 ${x.id}`, `Image ${x.id}`), date: x.date || null, o: x.o_counter || 0,
      shot: (x.paths && x.paths.thumbnail) || null, w: f.width || 0, h: f.height || 0,
      studio: x.studio ? { id: String(x.studio.id), name: x.studio.name } : null,
      tags: (x.tags || []).map((t) => [String(t.id), t.name]), perf: (x.performers || []).map((q) => String(q.id)),
      gals: (x.galleries || []).map((g) => [String(g.id), g.title || lastPart(g.folder && g.folder.path) || tc(`图库 ${g.id}`, `Gallery ${g.id}`)]) };
  }
  // What works for you on pictures: each image viewed (or with an O) shaped
  // as a scene, its views as plays and its seconds as time watched, so
  // traitRows and rankTraits read it unchanged. Images Stash no longer has
  // are left out.
  function imageRows(pics, meta, oImages) {
    const img = picObj(picObj(pics).img), out = [], seen = new Set();
    for (const [id, v] of Object.entries(img)) {
      const m = meta.get(id);
      if (!m || !Array.isArray(v)) continue;
      seen.add(id);
      out.push({ ...m, plays: posNum(+v[1]), playDur: posNum(+v[0]), gid: String(v[3] || "") });
    }
    for (const m of oImages || []) if (m && !seen.has(m.id)) { seen.add(m.id); out.push({ ...m, plays: 0, playDur: 0, gid: "" }); }
    return out;
  }
  // Galleries by time on their pictures: the gallery a picture was opened
  // from when the viewer said, else every gallery it is in
  function imageGalleries(list) {
    const by = new Map();
    for (const r of list || []) {
      if (!(r.playDur > 0 || r.plays > 0)) continue;   // an O'd picture never viewed adds nothing here
      const named = r.gid ? r.gals.filter((g) => g[0] === r.gid) : [];
      const gs = r.gid ? (named.length ? named : [[r.gid, tc(`图库 ${r.gid}`, `Gallery ${r.gid}`)]]) : r.gals;
      for (const [id, name] of gs) {
        if (!by.has(id)) by.set(id, { id, name, s: 0, n: 0, images: 0 });
        const g = by.get(id);
        g.s += r.playDur; g.n += r.plays; g.images += 1;
      }
    }
    return [...by.values()].sort((a, b) => b.s - a.s || b.n - a.n);
  }
  // Performers by time on their pictures, from the join (without Slideshow's own list)
  function imagePeople(list) {
    const by = new Map();
    for (const r of list || []) for (const pid of (r.playDur > 0 || r.plays > 0 ? r.perf : [])) {
      if (!by.has(pid)) by.set(pid, { id: pid, s: 0, n: 0, images: 0 });
      const x = by.get(pid);
      x.s += r.playDur; x.n += r.plays; x.images += 1;
    }
    return [...by.values()].sort((a, b) => b.s - a.s || b.n - a.n);
  }
  // The groupings a picture has: the performer ones, and of the scene ones those an image has too
  const IMAGE_TRAITS = SCENE_TRAITS.filter((d) => ["tags", "studio", "cast", "resolution", "era"].includes(d.id))
    .map((d) => (d.id === "tags" ? { ...d, label: "Image tags", labelZh: "图片标签" } : d));

  // ── 2.8: Library to-do, the suite's hub (audit D1) ─────────────────────────
  // Each toolkit registers a connector on load, window.StashSuite.toolkits[id]
  // (every plugin script loads on every Stash page): summary() from what its
  // last scan stored, status() of its background job, scan(), run(key). The
  // hub shows one card per toolkit that is installed, enabled and has one.
  // Known ones are listed for the quiet "not installed" line; any other
  // plugin that registers shows too.
  const HUB_KNOWN = [
    ["SceneToolkit", "Scenes Toolkit", "finds details for scenes without a match"],
    ["Movies", "Movies Toolkit", "turns scenes into movies"],
    ["PerformersToolkit", "Performers Toolkit", "links performers and fills in their details"],
    ["StudiosToolkit", "Studios Toolkit", "fills in studios"],
    ["GalleriesToolkit", "Galleries Toolkit", "fills in image galleries"],
    ["TagAtlas", "Tags Toolkit", "tidies up tags"],
  ];
  // Display-only Chinese for what each toolkit does (names stay as they are:
  // they are the plugins' own).
  const HUB_KNOWN_DOES_ZH = {
    SceneToolkit: "为没有匹配的场景查找详情",
    Movies: "把场景整理成影片",
    PerformersToolkit: "关联演员并补全他们的资料",
    StudiosToolkit: "补全工作室",
    GalleriesToolkit: "补全图库",
    TagAtlas: "整理标签",
  };
  const HUB_TONES = ["ready", "look", "info"];
  // 2.8.1 (user: "toolkits need their own icons so they are easier to
  // spot"): each toolkit's own page icon (the one in its page title, copied
  // from its source) and a colour of its own. A connector may bring `icon`
  // (SVG markup, inner paths or a whole <svg>) and `color` (a palette key or
  // #rrggbb) instead; these are for today's connectors, which do not.
  const HUB_LOOK = {
    SceneToolkit: ['<rect x="2" y="3.5" width="12" height="9" rx="1.5"/><path d="M6.5 6.2v3.6L9.7 8z"/>', "bl"],
    Movies: ['<rect x="2.5" y="3" width="11" height="10" rx="1.5"/><path d="M5 3v10M11 3v10M2.5 6h2.5M2.5 10h2.5M11 6h2.5M11 10h2.5"/>', "pu"],
    PerformersToolkit: ['<circle cx="6" cy="5.5" r="2.3"/><path d="M1.8 13c.5-2.3 2.2-3.6 4.2-3.6s3.7 1.3 4.2 3.6"/><path d="M10.5 3.6a2.2 2.2 0 0 1 0 4.2M12 9.6c1.2.5 2 1.6 2.3 3.2"/>', "ma"],
    StudiosToolkit: ['<path d="M2.5 13.5h11M3.5 13.5V6l4.5-3 4.5 3v7.5"/><path d="M6.5 13.5V10h3v3.5"/>', "or"],
    GalleriesToolkit: ['<rect x="2" y="3" width="12" height="10" rx="1.5"/><circle cx="6" cy="6.5" r="1.2"/><path d="M2.5 11.5l3.5-3.5 3 3 2-2 2.5 2.5"/>', "cy"],
    TagAtlas: ['<path d="M2.5 2.5h5l6 6-5 5-6-6z"/><circle cx="5.3" cy="5.3" r="1"/>', "gr"],
  };
  const HUB_DEFAULT = ['<path d="M3 4.5h10M3 8h10M3 11.5h7"/>', "ye"];
  const PALETTE = { re: "var(--sx-re)", or: "var(--sx-or)", ye: "var(--sx-ye)", gr: "var(--sx-gr)", cy: "var(--sx-cy)", bl: "var(--sx-bl)", pu: "var(--sx-pu)", ma: "var(--sx-ma)" };
  // -> { svg: the inside of a 16-grid <svg>, or a whole <svg>; color: a theme token var() or a connector's #rrggbb }
  function hubLook(id, conn) {
    const [svg0, c0] = HUB_LOOK[id] || HUB_DEFAULT;
    const own = conn && typeof conn.icon === "string" && /^\s*<(svg|path|rect|circle|g|polyline|line|ellipse|polygon)\b/i.test(conn.icon) && !/<script|\son\w+\s*=/i.test(conn.icon) ? conn.icon.trim() : "";
    const c = conn && typeof conn.color === "string" ? conn.color.trim() : "";
    const color = PALETTE[c] || (/^#[0-9a-f]{6}$/i.test(c) ? c : PALETTE[c0] || PALETTE.ye);
    return { svg: own || svg0, color };
  }
  // Which toolkits get a card. `list` is Stash's plugins [{id, enabled}]
  // (null when that read failed: then a connector alone counts, since Stash
  // loads only enabled plugins' scripts); `conns` the registered connectors.
  // Installed and on without a connector: a version older than the hub.
  function hubPresent(list, conns) {
    const has = (id) => !!(conns && conns[id] && typeof conns[id].summary === "function");
    const on = new Set(Array.isArray(list) ? list.filter((p) => p && p.enabled !== false).map((p) => String(p.id)) : []);
    const known = HUB_KNOWN.map((k) => k[0]);
    const ids = [...known, ...Object.keys(conns || {}).filter((id) => !known.includes(id)).sort()]
      .filter((id) => has(id) && (!Array.isArray(list) || on.has(id)));
    const missing = Array.isArray(list) ? HUB_KNOWN.filter(([id]) => !on.has(id)).map(([id, name, does]) => ({ id, name, does })) : [];
    const stale = Array.isArray(list) ? HUB_KNOWN.filter(([id]) => on.has(id) && !has(id)).map(([id, name]) => ({ id, name })) : [];
    return { ids, missing, stale };
  }
  // A connector's summary made safe to draw: only items with a count and a
  // known tone, ready first, then needing a look, then information; quick
  // actions first within a tone, then by count. `fix` counts what can be
  // done (ready and look), `oneClick` what a quick action does.
  // `o.noBox` (2.13.1, "Hide stash-box information"): the toolkits' rows about stash-boxes (to link, may be
  // on, linked ones to fill from, found by fingerprint...) left out of the list and its totals
  const BOX_ROW = /\b(stash-?box|StashDB|ThePornDB|FansDB|PMVStash|linked|fingerprint)\b|\bmay be on\b/i;
  function hubNorm(sum, o) {
    const s = sum && typeof sum === "object" ? sum : {};
    const items = (Array.isArray(s.items) ? s.items : [])
      .filter((x) => x && x.key != null && Number(x.count) > 0 && !(o && o.noBox && BOX_ROW.test(String(x.label || ""))))
      .map((x) => {
        const a = x.action && typeof x.action === "object" ? x.action : null;
        const action = a && a.kind === "run" ? { kind: "run", label: String(a.label || tc("执行", "Do it")), confirm: String(a.confirm || "") }
          : a && a.kind === "open" && a.url ? { kind: "open", url: String(a.url) } : null;
        return { key: String(x.key), label: String(x.label || ""), count: Math.floor(Number(x.count)), tone: HUB_TONES.includes(x.tone) ? x.tone : "info",
                 action, url: x.url ? String(x.url) : action && action.kind === "open" ? action.url : "" };
      })
      .sort((a, b) => HUB_TONES.indexOf(a.tone) - HUB_TONES.indexOf(b.tone)
        || (b.action && b.action.kind === "run" ? 1 : 0) - (a.action && a.action.kind === "run" ? 1 : 0) || b.count - a.count);
    const fix = items.filter((x) => x.tone !== "info").reduce((n, x) => n + x.count, 0);
    const oneClick = items.filter((x) => x.action && x.action.kind === "run").reduce((n, x) => n + x.count, 0);
    const job = s.job && typeof s.job === "object" ? s.job : null;
    return { scannedAt: Number(s.scannedAt) || null, scanning: !!s.scanning, job, items, fix, oneClick };
  }
  function hubTotals(cards) {
    let fix = 0, oneClick = 0;
    for (const c of cards || []) if (c && c.sum) { fix += c.sum.fix; oneClick += c.sum.oneClick; }
    return { fix, oneClick };
  }
  // Cards with the most to do in one click first, then the most to do;
  // ties keep the suite's order. Cards that could not be read go last.
  function hubOrder(cards) {
    const rank = (id) => { const i = HUB_KNOWN.findIndex((k) => k[0] === id); return i < 0 ? HUB_KNOWN.length : i; };
    return (cards || []).slice().sort((a, b) => (a.sum ? 0 : 1) - (b.sum ? 0 : 1)
      || (b.sum ? b.sum.oneClick : 0) - (a.sum ? a.sum.oneClick : 0) || (b.sum ? b.sum.fix : 0) - (a.sum ? a.sum.fix : 0)
      || rank(a.id) - rank(b.id) || String(a.id).localeCompare(String(b.id)));
  }
  // "Scan all": the toolkits picked (the picker remembers the ones left
  // out, so a toolkit installed later is in), in the order shown.
  const hubKeepLost = (was, now) => (was && was.lost && now && !now.finished && now.kind === was.kind && now.label === was.label && now.total === was.total ? was : now);
  // A toolkit busy with a job of its own is skipped (it would refuse).
  const hubQueue = (ids, skip, busy) => (ids || []).filter((id) => !(skip || []).includes(id) && !(busy || []).includes(id));
  // The chips under Scan all (2.8.1; was a "Choose" popover the user found
  // finicky): each on unless left out, busy ones shown and skipped, and the
  // button's words follow what a click would scan.
  function hubPick(ids, skip, busy) {
    const all = ids || [], scan = hubQueue(all, skip, busy);
    const rows = all.map((id) => ({ id, on: !(skip || []).includes(id), busy: (busy || []).includes(id) }));
    const label = !scan.length ? tc("选择要扫描的工具箱", "Pick a toolkit to scan") : scan.length === all.length ? tc("全部扫描", "Scan all")
      : tc(`扫描 ${fmtN(scan.length)} 个工具箱`, `Scan ${scan.length} toolkit${scan.length === 1 ? "" : "s"}`);
    return { rows, scan, label };
  }
  // Where each scan in a "Scan all" is. Entries: {id, state} with state
  // waiting (not asked yet), starting, started (its job is `job`),
  // nothing (no job: nothing to scan, or a toolkit without background
  // scans) or error. Stash runs its tasks one after another in the order
  // they were queued, so the first started scan not finished is running
  // and the rest wait in Stash's queue.
  function hubQueueView(queue) {
    let running = false, done = 0;
    const rows = (queue || []).map((e) => {
      let st = e.state;
      if (st === "started") {
        if (e.job && e.job.finished) st = e.job.lost ? "lost" : "done";
        else if (!running) { st = "running"; running = true; }
        else st = "queued";
      }
      if (["done", "lost", "nothing", "error"].includes(st)) done += 1;
      return { id: e.id, state: st, job: e.job || null, msg: e.msg || "" };
    });
    const current = rows.find((r) => r.state === "running" || r.state === "starting") || null;
    return { rows, done, total: rows.length, active: done < rows.length, current: current ? current.id : null };
  }

  // ── 2.15.3 (audit 2026-11-10): pure helpers for the keyboard, the address and the checks ──
  // The calendar's next cell: cells run down a week (7) then to the next
  // week; `ok(k)`: a day that can be shown (not a future blank).
  const CAL_KEYS = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"];
  function calStep(i, key, n, ok) {
    if (!(i >= 0)) return i;
    if (key === "Home" || key === "End") {
      const order = key === "Home" ? [...Array(n).keys()] : [...Array(n).keys()].reverse();
      const j = order.find((k) => ok(k));
      return j === undefined ? i : j;
    }
    const d = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }[key];
    if (!d) return i;
    const j = i + d;
    return j >= 0 && j < n && ok(j) ? j : i;
  }
  // What finds a control again after a redraw: its data- attributes (and
  // tag), as a selector; null for one with none (a text box, a link).
  const FOCUS_ATTRS = ["data-tab", "data-set", "data-nav", "data-daynav", "data-day", "data-act", "data-hub", "data-id", "data-key", "data-n", "data-bar", "data-jump", "data-go"];
  function focusKey(el) {
    if (!el || !el.getAttribute) return null;
    const q = (v) => String(v).replace(/["\\]/g, "\\$&");
    const parts = FOCUS_ATTRS.filter((a) => el.getAttribute(a) !== null).map((a) => `[${a}="${q(el.getAttribute(a))}"]`);
    if (el.id) parts.unshift(`#${String(el.id).replace(/[^\w-]/g, "")}`);
    return parts.length ? String(el.tagName || "").toLowerCase() + parts.join("") : null;
  }
  // ?tab= written into a query string, every other parameter kept
  function withTab(search, key) {
    const p = new URLSearchParams(search || "");
    p.set("tab", key);
    return `?${p.toString()}`;
  }
  function tabOf(search, ids) {
    let v = null;
    try { v = new URLSearchParams(search || "").get("tab"); } catch (_) {}
    return v && (ids || []).includes(v) ? v : null;
  }
  // An older Stash without the filters the check uses: that one reads everything
  const CHECK_UNKNOWN = /unknown type|cannot query field|unknown argument|not defined|unknown field/i;
  // The movies are read only while their tab is the one shown
  const moviesDue = (shown) => shown === "movies";
  function checkFailedText(at, now) {
    return tc(`无法检查改动：显示上次读到的内容（${agoZh(at, now)}）`, `Could not check for changes: showing what was read ${RT.ago(at, now)}`);
  }

  if (window.__INSIGHTS_I18N_TEST__) {
    window.__InsightsI18nTest = { fixSceneTags, suiteData, DATA_KEYS, oddDur, durOf, ODD_DUR, ODD_DUR_PS, uiLangOf, uiLang, regionName, prefsMerge, slideshowInstalled, parseSlideshow, picturesModel, moviesInstalled, parseMovieSetting, moviesShown, chapterCount, isFullMovieFile, numberedScene, indexGaps,
      compactGroup, movieModel, MOVIE_CHOICES, rankMovies, movieYears, FULL_MOVIE_SEC,
      parseSettings, CHOICES, choices, choice, performerReach, collectPlays, activity,
      dayKey, parseDay, daysBetween, weekStart, toMs, fmtDur, fmtBytes, collectOs, countByDay,
      streaks, recordDay, periodBars, calendar, weekdayHour, dayEvents, cupOf, heightGroup, weightGroup, ageAt,
      ageGroup, careerGroup, naturalGroup, flagOf, lengthGroup, resolutionGroup, eraGroup, castGroup, releaseOf, isEpoch, pictureOs, ldKind, partRead, loadLibrary, nearestBar,
      PERFORMER_TRAITS, SCENE_TRAITS, traitRows, liftTone, performerTable, topScenes, library, ratingBands,
      backlog, BACKLOG, encodeCriterion, listUrl, watchPerO, mergeOStats, addWatch, addWatchScenes, fmtWatched, dayRows, yesNo,
      countryCode, codecName, containerName, resBucket, fpsBucket, shapeOf, percentile, fileStats, upgrades, spaceHogs,
      healthScore, gradeOf, rawAge, dateConflicts, sameNames, futureDates, emptyStudios, shotOn, growth, goneOf, tagCounts, coTags, networks,
      pairs, newFaces, ageCounts, notable, nonstop,
      isEfficient, dupChoose, dupPick, fileStem, sharedStems, mergePlan, boxName, parseDupLog, withDupLog, DUP_LOG_MAX, removeCopies, CODEC_EFF, picQuality, stars, mergeValues, notEfficient, isOrdinal, ordinalKey, strength, rankTraits, liftPos, LIFT_ROW_MIN, LIFT_TOT_MIN, liftSure, pullsOf, tabInView,
      sceneTotals, totalsMatch, activityDiff, mergeScenes, parseLockdown, lockdownModel,
      codecTier, isPoor, tierColor, TIER_COLOR, audioColor, RES_COLOR, CODEC_RANK, nextConfig, withWatch, moviesRenamed,
      mvUrl, toolkitTab, refreshStash, deleteTagFrom, deleteTagName, tagId, tagArmStep, scenesWithTag, tagScenes, untagScenes, tagForDelete, watchKeeper,
      HUB_KNOWN, hubPresent, hubNorm, hubTotals, hubOrder, hubQueue, hubQueueView, hubKeepLost, HUB_LOOK, hubLook, hubPick,
      hubCounts, clockOf, dupNoArg, statsPlace,
      focusables, keyActs, ago, ACT_SEL, RT, calStep, CAL_KEYS, focusKey, withTab, tabOf, moviesDue, checkFailedText, statsOrLast, CHECK_UNKNOWN,
      // 2.21.0: pictures from any viewer
      picEvent, notePic, picBatch, parsePics, addPics, prunePics, picsModel, pictureHere, galleryHere, imageQuery, compactImage, imageRows, imageGalleries, imagePeople,
      IMAGE_TRAITS, IMAGE_WANT, PIC_IMG_MAX, PIC_IMG_SLACK, PIC_DAYS, PIC_VIEW_GAP, PIC_EVENT_MAX_MS, PIC_STASH_MIN_MS,
      // the live part's (only callable in the second, live test load)
      recordPic, stashViewTick, stashViewEnd, savePics, flushPics, imageTraitLink };
    // 2.18.0 (audit 2026-12-10, G5-3): a second test load sets
    // __INSIGHTS_TEST_LIVE__ and runs on, so the writes below (removeCopies)
    // can be run against a fake Stash; the first load stops here as before
    if (!window.__INSIGHTS_TEST_LIVE__) return;
  }

  // ═══ Stash ═════════════════════════════════════════════════════════════════

  // RT.gql: the same request with a timeout (60 s; plugin operations 180 s).
  // The pagehide flush of watch time keeps its own keepalive request: it has
  // to outlive the page, which RT.gql's fetch is not asked to do.
  async function gql(query, variables, keepalive) {
    if (!keepalive) return RT.gql(query, variables);
    const res = await fetch("/graphql", {
      method: "POST", credentials: "same-origin", keepalive: !!keepalive,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables }),
    });
    let json;
    try { json = await res.json(); }
    catch { throw new Error(`Stash returned ${res.status}${res.status === 401 ? ": logged out?" : ""}`); }
    if (json?.errors?.length) throw new Error(json.errors[0].message);
    return json?.data ?? null;
  }

  // Ask Stash which fields it has and request only those, so an older or
  // newer Stash without, say, career_start still loads.
  const typeFields = new Map();
  async function fieldsOf(type) {
    if (typeFields.has(type)) return typeFields.get(type);
    let names = new Set();
    try {
      const d = await gql(`query ($t: String!) { __type(name: $t) { fields { name } } }`, { t: type });
      names = new Set((d?.__type?.fields || []).map((f) => f.name));
    } catch (e) { log(`Schema read failed for ${type}: ${e.message}`); }
    typeFields.set(type, names);
    return names;
  }
  const pick = (have, list) => list.filter((f) => have.has(f.split(/[\s{]/)[0])).join(" ");

  const SCENE_WANT = ["id", "title", "date", "created_at", "rating100", "organized", "o_counter", "o_history",
    "play_count", "play_duration", "play_history", "last_played_at", "resume_time", "interactive",
    "paths { screenshot }", "studio { id name }", "tags { id name }", "performers { id }", "production_date"];
  // Files are asked for field by field too: frame_rate, bit_rate and
  // fingerprints are not in every Stash.
  const FILE_WANT = ["duration", "size", "width", "height", "video_codec", "audio_codec", "frame_rate", "bit_rate", "format",
    "basename", "fingerprints { type }"];
  const PERF_WANT = ["id", "name", "disambiguation", "gender", "birthdate", "country", "ethnicity", "hair_color", "eye_color",
    "height_cm", "weight", "measurements", "fake_tits", "tattoos", "piercings", "career_start", "career_length",
    "favorite", "rating100", "image_path", "scene_count", "image_count", "gallery_count", "tags { id name }"];
  // Bumped when a performer gains a field (2: image and gallery counts), so
  // the next check reads the performers again rather than waiting for one
  // of them to be edited.
  const PERF_V = 2;

  function compactScene(s) {
    const files = s.files || [];
    const f = files[0] || {};
    return {
      id: String(s.id), title: s.title || f.basename || tc(`场景 ${s.id}`, `Scene ${s.id}`), date: s.date || null, pdate: s.production_date || null,
      created: toMs(s.created_at), rating: s.rating100 ?? null, organized: !!s.organized, o: s.o_counter || 0,
      oh: s.o_history || [], plays: s.play_count || 0, playDur: s.play_duration || 0, ph: s.play_history || [],
      last: toMs(s.last_played_at), resume: s.resume_time || 0, interactive: !!s.interactive,
      dur: f.duration || 0, shot: s.paths?.screenshot || null,
      // size is every file (what the scene takes on disk); fsize and the
      // rest describe the first file, the one Stash plays.
      size: files.reduce((a, x) => a + (x.size || 0), 0), fsize: f.size || 0, nfiles: files.length,
      w: f.width || 0, h: f.height || 0, vc: f.video_codec || "", ac: f.audio_codec || "", fps: f.frame_rate || 0,
      br: f.bit_rate || 0, fmt: files.length ? containerName(f.format, f.basename) : "",
      phash: f.fingerprints ? f.fingerprints.some((x) => x.type === "phash") : null,
      studio: s.studio ? { id: String(s.studio.id), name: s.studio.name } : null,
      tags: (s.tags || []).map((t) => [String(t.id), t.name]), perf: (s.performers || []).map((p) => String(p.id)),
    };
  }
  function compactPerformer(p) {
    return {
      id: String(p.id), name: p.name, disamb: p.disambiguation || "", gender: p.gender || null, birth: p.birthdate || null,
      country: p.country || null, ethnicity: p.ethnicity || null, hair: p.hair_color || null, eyes: p.eye_color || null,
      height: p.height_cm || null, weight: p.weight || null, measurements: p.measurements || null,
      fake: p.fake_tits || null, tattoos: p.tattoos ?? null, piercings: p.piercings ?? null,
      careerStart: p.career_start || (p.career_length ? String(p.career_length).slice(0, 4) : null),
      fav: !!p.favorite, rating: p.rating100 ?? null, image: p.image_path || null, sceneCount: p.scene_count || 0,
      images: p.image_count ?? null, galleries: p.gallery_count ?? null,
      tags: (p.tags || []).map((t) => [String(t.id), t.name]),
    };
  }

  // The scene fields this Stash has: everything Insights uses, and the few
  // that say a scene was played or O'd since the last read.
  let sceneSel = null;
  async function sceneFields() {
    if (sceneSel) return sceneSel;
    const have = await fieldsOf("Scene");
    const ff = pick(await fieldsOf("VideoFile"), FILE_WANT);
    sceneSel = { full: pick(have, SCENE_WANT) + (have.has("files") && ff ? ` files { ${ff} }` : ""),
                 light: pick(have, ["id", "o_counter", "play_count", "play_duration", "resume_time"]) };
    return sceneSel;
  }
  // Scenes in full: all of them, the ones a scene filter picks, or a list of
  // ids. Pages of 500 keep each response modest even with long histories.
  // `keep` (2.22.0, N9): { from: pages read before, scenes: theirs, page(n, list) }
  async function readScenes(where, progress, keep) {
    const { full } = await sceneFields();
    const out = keep ? keep.scenes.slice() : [];
    if (where && where.ids) {
      for (let i = 0; i < where.ids.length; i += 500) {
        const d = await gql(`query ($ids: [ID!], $f: FindFilterType) { findScenes(ids: $ids, filter: $f) { scenes { ${full} } } }`,
                            { ids: where.ids.slice(i, i + 500), f: { per_page: -1 } });
        for (const x of d?.findScenes?.scenes || []) out.push(compactScene(x));
        if (progress) progress(tc(`正在读取改动的场景… ${fmtN(out.length)} / ${fmtN(where.ids.length)}`, `reading changed scenes… ${fmtN(out.length)} of ${fmtN(where.ids.length)}`));
      }
      return out;
    }
    for (let page = keep ? keep.from + 1 : 1; ; page++) {
      const d = await gql(`query ($f: FindFilterType, $sf: SceneFilterType) { findScenes(filter: $f, scene_filter: $sf) { count scenes { ${full} } } }`,
                          { f: { page, per_page: 500, sort: "id", direction: "ASC" }, sf: where || null });
      const r = d?.findScenes;
      const got = (r?.scenes || []).map(compactScene);
      for (const x of got) out.push(x);
      if (keep && got.length) await keep.page(page, got);
      if (progress) progress(tc(`${where ? "正在读取改动的场景" : "正在读取你的场景"}… ${fmtN(out.length)} / ${fmtN(r?.count || 0)}`, `${where ? "reading changed scenes" : "Reading your scenes"}… ${fmtN(out.length)} of ${fmtN(r?.count || 0)}`));
      if (!r || !r.scenes.length || out.length >= r.count) break;
    }
    return out;
  }
  // Every scene, but only what moves when it is played or O'd: about a tenth
  // of a full read.
  async function readLight(progress) {
    const { light } = await sceneFields();
    const out = [];
    for (let page = 1; ; page++) {
      const d = await gql(`query ($f: FindFilterType) { findScenes(filter: $f) { count scenes { ${light} } } }`,
                          { f: { page, per_page: 5000, sort: "id", direction: "ASC" } });
      const r = d?.findScenes;
      for (const x of r?.scenes || []) out.push({ id: String(x.id), o: x.o_counter || 0, plays: x.play_count || 0, playDur: x.play_duration || 0, resume: x.resume_time || 0 });
      if (progress) progress(tc(`正在核对播放与 O… ${fmtN(out.length)} / ${fmtN(r?.count || 0)}`, `checking plays and O's… ${fmtN(out.length)} of ${fmtN(r?.count || 0)}`));
      if (!r || !r.scenes.length || out.length >= r.count) break;
    }
    return out;
  }
  async function readPerformers(progress) {
    const pf = pick(await fieldsOf("Performer"), PERF_WANT);
    const out = [];
    for (let page = 1; ; page++) {
      const d = await gql(`query ($f: FindFilterType) { findPerformers(filter: $f) { count performers { ${pf} } } }`,
                          { f: { page, per_page: 1000, sort: "id", direction: "ASC" } });
      const r = d?.findPerformers;
      for (const x of r?.performers || []) out.push(compactPerformer(x));
      if (progress) progress(tc(`正在读取演员… ${fmtN(out.length)} / ${fmtN(r?.count || 0)}`, `Reading performers… ${fmtN(out.length)} of ${fmtN(r?.count || 0)}`));
      if (!r || !r.performers.length || out.length >= r.count) break;
    }
    return out;
  }
  async function readStudios() {
    const stf = pick(await fieldsOf("Studio"), ["id", "name", "parent_studio { id }"]);
    const out = [];
    for (let page = 1; ; page++) {
      const d = await gql(`query ($f: FindFilterType) { findStudios(filter: $f) { count studios { ${stf} } } }`,
                          { f: { page, per_page: 1000, sort: "id", direction: "ASC" } });
      const r = d?.findStudios;
      for (const x of r?.studios || []) out.push({ id: String(x.id), name: x.name, parent: x.parent_studio ? String(x.parent_studio.id) : null });
      if (!r || !r.studios.length || out.length >= r.count) break;
    }
    return out;
  }

  // Movies (2.5): every group in one read, with each scene's id, its place
  // in the movie and its chapters field; plays, O's and lengths come from
  // the scenes Insights already has. About 500 groups read in under a second
  // on the user's Stash, so this is read again on every check rather than
  // worked into the scene sync (whose updated_at test cannot see a scene
  // being added to a group from the group's side). null: no groups here.
  const GROUP_WANT = ["id", "name", "date", "duration", "director", "synopsis", "created_at", "front_image_path", "studio { id name }"];
  async function readMovies() {
    const gf = await fieldsOf("Group");
    if (!gf.has("scenes")) return null;
    const sf = await fieldsOf("Scene");
    const inner = pick(sf, ["id", "title", "files { basename }", "custom_fields", "groups { group { id } scene_index }"]);
    const d = await gql(`query { findGroups(filter: {per_page: -1, sort: "name", direction: ASC}) { groups { ${pick(gf, GROUP_WANT)} scenes { ${inner} } } } }`);
    return { at: Date.now(), groups: (d?.findGroups?.groups || []).map(compactGroup), legacy: await readChapterMarkers() };
  }
  // Movies Toolkit 1.0 kept chapters as scene markers tagged "[Chapter]";
  // 1.1 moves them into the field. Until that move is made they still count:
  // two small reads, nothing when the tag is not there.
  async function readChapterMarkers() {
    try {
      const t = await gql(`query { findTags(tag_filter: {name: {value: "[Chapter]", modifier: EQUALS}}, filter: {per_page: 5}) { tags { id name } } }`);
      const tag = (t?.findTags?.tags || []).find((x) => String(x.name).toLowerCase() === "[chapter]");
      if (!tag) return {};
      const d = await gql(`query ($t: [ID!]) { findSceneMarkers(scene_marker_filter: {tags: {value: $t, modifier: INCLUDES}}, filter: {per_page: -1}) { scene_markers { scene { id } } } }`,
                          { t: [String(tag.id)] });
      const out = {};
      for (const x of d?.findSceneMarkers?.scene_markers || []) { const id = String(x.scene.id); out[id] = (out[id] || 0) + 1; }
      return out;
    } catch (_) { return {}; }
  }
  // Which plugins Stash has, to know whether Movies Toolkit is there. null
  // on failure, so a hiccup never hides the tab. An older Stash without
  // `enabled` is asked for ids alone.
  async function readInstalled() {
    for (const q of ["query { plugins { id enabled } }", "query { plugins { id } }"]) {
      try { const d = await gql(q); if (Array.isArray(d?.plugins)) return d.plugins; } catch (_) {}
    }
    return null;
  }

  // Everything, once: the first visit, or Refresh. `at` is when it finished
  // (what the header shows); `since` when it began, so the next check asks
  // for anything changed after that.
  // `prev`: what was read before (2.15.3), whose totals stand in when
  // Stash's could not be read this time.
  // 2.22.0 (review 2026-12-22, N9): a first read (`resume`) keeps every page
  // of scenes as it comes, under keys of its own, never the library's, so one
  // that was stopped (tab closed, a failed request) goes on where it was. The
  // pages may be hours old by then: `since` is when that read began and
  // `resumed` tells load() to finish with the quick check.
  const PART_KEY = "part", PART_DAYS = 7;
  async function partRead(store) {
    const m = await store.get(PART_KEY);
    if (!m || m.v !== PLUGIN_VERSION || !(m.pages > 0) || !(Date.now() - m.started < PART_DAYS * DAY)) return { started: Date.now(), from: 0, scenes: [] };
    const scenes = [];
    let from = 0;
    for (let n = 1; n <= m.pages; n++) {
      const p = await store.get(`${PART_KEY}:${n}`);
      if (!Array.isArray(p) || !p.length) break;
      for (const x of p) scenes.push(x);
      from = n;
    }
    return from ? { started: m.started, from, scenes } : { started: Date.now(), from: 0, scenes: [] };
  }
  const PART_STORE = { get: (k) => cacheGet(k), put: (v, k) => cachePut(v, k), del: (ks) => cacheDel(ks) };
  async function loadLibrary(progress, prev, resume, store = PART_STORE) {
    const part = resume ? await partRead(store) : null;
    const started = part ? part.started : Date.now();
    let pages = part ? part.from : 0;
    if (part && part.from) progress(tc(`继续上次读取的位置… 保留 ${fmtN(part.scenes.length)} 个场景`, `Going on where the last read stopped… ${fmtN(part.scenes.length)} scenes kept`));
    const scenes = await readScenes(null, progress, part && { from: part.from, scenes: part.scenes, page: async (n, list) => {
      await store.put(list, `${PART_KEY}:${n}`);
      await store.put({ v: PLUGIN_VERSION, started, pages: n }, PART_KEY);
      pages = n;
    } });
    const performers = await readPerformers(progress);
    const studios = await readStudios();
    progress(tc("正在统计已填写的项目…", "Counting what is filled in…"));
    const [counts, read] = await Promise.all([loadCounts(), loadStats()]);
    if (part) await store.del([PART_KEY, ...Array.from({ length: pages }, (_, i) => `${PART_KEY}:${i + 1}`)]);
    // (2.20.1: the scenes deleted, recorded before, survive a full read again)
    return { ...(part && part.from ? { resumed: true } : {}), at: Date.now(), since: started, pv: PERF_V, scenes, performers, studios, counts, stats: statsOrLast(read, prev && prev.stats), ...(prev && prev.gone ? { gone: prev.gone } : {}) };
  }
  // 2.15.3 (audit 2026-11-10): a failed totals read was stored as {} over
  // good ones. Now the last good totals stay, and the toast says so.
  function statsOrLast(read, last) {
    if (read) return read;
    try { RT.toast(tc("无法读取 Stash 的总计：沿用上次读到的数值", "Stash's totals could not be read: showing the last ones read"), "warn", { id: "ins-stats" }); } catch (_) {}
    return last || {};
  }

  // Brings a cached read up to date by reading only what changed (2.3). Plays
  // and O's do not move a scene's updated_at (checked on a real Stash: a scene
  // with an O on Oct 11 still said May), so: Stash's totals and what was
  // edited since are asked first, and when nothing moved that is the whole
  // check. Otherwise the scenes edited or played since are read in full; if
  // the totals still disagree (an O without a play, time watched without a
  // new play, a deleted scene) a light pass over every scene finds the rest.
  // Performers, studios and the health counts are small and read again.
  // Clocks: `since` is the browser's, updated_at the server's; the margin
  // covers a few minutes between them (reading a scene twice costs nothing).
  const SINCE_MARGIN = 10 * 60000;
  // 2.19.1 (forum, Insights #35: "After deleting a tag, it remains in
  // Insights"): deleting or renaming a tag does not move its scenes'
  // updated_at, so the cached scenes kept the old tag for good. Every check
  // reads the tag list (ids and names only, small) and puts the cached scenes'
  // tags right: a tag Stash no longer has goes, a renamed one takes its name.
  // No list read (an error): the cache is left as it was.
  function fixSceneTags(scenes, names) {
    if (!names) return { scenes, n: 0 };
    let n = 0;
    const out = scenes.map((s) => {
      const t = s.tags || [];
      let moved = false;
      const k = [];
      for (const [id, name] of t) {
        if (!names.has(id)) { moved = true; continue; }
        const now = names.get(id);
        if (now !== name) moved = true;
        k.push([id, now]);
      }
      if (!moved) return s;
      n++;
      return { ...s, tags: k };
    });
    return { scenes: n ? out : scenes, n };
  }
  async function readTagNames() {
    try {
      const d = await gql(`query { findTags(filter: {per_page: -1}) { tags { id name } } }`);
      const list = d?.findTags?.tags;
      return Array.isArray(list) ? new Map(list.map((t) => [String(t.id), t.name])) : null;
    } catch (e) { log(`Tag list read failed: ${e.message}`); return null; }
  }
  // 2.20.1: what is kept of a scene deleted, for the growth chart: when it came, its size, when it went
  const GONE_MAX = 50000;
  function goneOf(scenes, ids, now) {
    const want = new Set((ids || []).map(String));
    return scenes.filter((x) => want.has(String(x.id)) && x.created).map((x) => ({ c: x.created, s: x.size || 0, d: now }));
  }
  async function syncLibrary(data, progress) {
    const started = Date.now();
    const since = new Date((data.since || data.at || 0) - SINCE_MARGIN).toISOString();
    const after = { value: since, modifier: "GREATER_THAN" };
    const [stats, probe] = await Promise.all([loadStats(), gql(`query ($t: TimestampCriterionInput) {
      s: findScenes(scene_filter: {updated_at: $t}, filter: {per_page: 0}) { count }
      p: findPerformers(performer_filter: {updated_at: $t}, filter: {per_page: 0}) { count }
      st: findStudios(studio_filter: {updated_at: $t}, filter: {per_page: 0}) { count } }`, { t: after })]);
    // 2.15.3: without Stash's totals the check cannot tell what moved
    if (!stats) throw new Error(tc("无法读取 Stash 的总计", "Stash's totals could not be read"));
    const tagFix = fixSceneTags(data.scenes, await readTagNames());
    if (tagFix.n) data = { ...data, scenes: tagFix.scenes };
    const people = (probe?.p?.count || 0) + (probe?.st?.count || 0) || stats.performer_count !== data.performers.length ||
      stats.studio_count !== (data.studios || []).length || data.pv !== PERF_V;
    if (!probe?.s?.count && !people && totalsMatch(sceneTotals(data.scenes), stats)) {
      return { data: { ...data, at: Date.now(), since: started, stats }, changed: tagFix.n };
    }
    let scenes = data.scenes, goneRecs = [];
    const changed = new Set();
    if (probe?.s?.count || !totalsMatch(sceneTotals(scenes), stats)) {
      const fresh = (await readScenes({ updated_at: after }, progress)).concat(await readScenes({ last_played_at: after }, progress));
      fresh.forEach((x) => changed.add(x.id));
      scenes = mergeScenes(scenes, fresh, []);
      if (!totalsMatch(sceneTotals(scenes), stats)) {
        const { changed: more, gone } = activityDiff(scenes, await readLight(progress));
        more.forEach((id) => changed.add(id));
        gone.forEach((id) => changed.add(id));
        goneRecs = goneOf(scenes, gone, Date.now());   // 2.20.1
        scenes = mergeScenes(scenes, more.length ? await readScenes({ ids: more }, progress) : [], gone);
      }
    }
    progress(tc("正在读取演员和工作室…", "reading performers and studios…"));
    const [performers, studios, counts] = await Promise.all([readPerformers(), readStudios(), loadCounts()]);
    const allGone = (data.gone || []).concat(goneRecs).slice(-GONE_MAX);
    return { data: { at: Date.now(), since: started, pv: PERF_V, scenes, performers, studios, counts, stats, ...(allGone.length ? { gone: allGone } : {}) }, changed: changed.size + tagFix.n };
  }

  // Metadata health is counted by Stash itself, with the same "is missing"
  // filters the rows link to, so a number and the list it opens always
  // agree, and nothing like scene details has to be downloaded to count it.
  // A filter an older Stash does not know just leaves its row out.
  const COUNTS = [
    ["s.title", "Scene", '{is_missing: "title"}'], ["s.date", "Scene", '{is_missing: "date"}'],
    ["s.studio", "Scene", '{is_missing: "studio"}'], ["s.performers", "Scene", '{is_missing: "performers"}'],
    ["s.tags", "Scene", '{is_missing: "tags"}'], ["s.details", "Scene", '{is_missing: "details"}'],
    ["s.url", "Scene", '{is_missing: "url"}'], ["s.stash_id", "Scene", '{is_missing: "stash_id"}'],
    ["s.cover", "Scene", '{is_missing: "cover"}'], ["s.organized", "Scene", "{organized: false}"],
    ["s.markers", "Scene", '{has_markers: "true"}'], ["s.group", "Scene", '{is_missing: "group"}'],
    ["p.image", "Performer", '{is_missing: "image"}'], ["p.gender", "Performer", '{is_missing: "gender"}'],
    ["p.birthdate", "Performer", '{is_missing: "birthdate"}'], ["p.country", "Performer", '{is_missing: "country"}'],
    ["p.height", "Performer", '{is_missing: "height"}'], ["p.measurements", "Performer", '{is_missing: "measurements"}'],
    ["p.stash_id", "Performer", '{is_missing: "stash_id"}'], ["p.url", "Performer", '{is_missing: "url"}'],
    ["p.noscenes", "Performer", "{scene_count: {value: 0, modifier: EQUALS}}"],
    ["st.image", "Studio", '{is_missing: "image"}'], ["st.stash_id", "Studio", '{is_missing: "stash_id"}'],
    ["st.url", "Studio", '{is_missing: "url"}'], ["st.noscenes", "Studio", "{scene_count: {value: 0, modifier: EQUALS}}"],
  ];
  // Tags used on one scene are counted from the scenes instead (`buildModel`):
  // Stash took 17 s for that one filter on 21,000 scenes, the rest under 1 s.
  const FIND = { Scene: ["findScenes", "scene_filter"], Performer: ["findPerformers", "performer_filter"],
                 Studio: ["findStudios", "studio_filter"], Tag: ["findTags", "tag_filter"] };
  async function loadCounts() {
    const field = ([, type, f], i) => `c${i}: ${FIND[type][0]}(${FIND[type][1]}: ${f}, filter: {per_page: 1}) { count }`;
    const out = {};
    try {
      const d = await gql(`query { ${COUNTS.map(field).join(" ")} }`);
      COUNTS.forEach(([k], i) => { out[k] = d?.[`c${i}`]?.count ?? null; });
      return out;
    } catch (e) {
      log(`Counts in one go failed (${e.message}); one at a time`);
    }
    await Promise.all(COUNTS.map(async (c, i) => {
      try { out[c[0]] = (await gql(`query { ${field(c, i)} }`))?.[`c${i}`]?.count ?? null; }
      catch (_) { out[c[0]] = null; }
    }));
    return out;
  }
  // null when the read failed (2.15.3; it was {}, stored over good totals);
  // {} only when this Stash reports none of them.
  async function loadStats() {
    try {
      const f = pick(await fieldsOf("StatsResultType"), ["scene_count", "scenes_size", "scenes_duration", "image_count", "images_size",
        "gallery_count", "performer_count", "studio_count", "group_count", "movie_count", "tag_count",
        "total_o_count", "total_play_count", "total_play_duration"]);
      if (!f) return {};
      const st = (await gql(`query { stats { ${f} } }`))?.stats;
      return st && typeof st === "object" ? st : null;
    } catch (_) { return null; }
  }

  // Stash's own phash match, exact, run only when asked: it is the one
  // heavy query here. duration_diff is newer than findDuplicateScenes.
  // 2.13: also what the keep rules and the merge preview need (frame rate,
  // organized, stash-box links, created_at, the lists and markers), ids only.
  const DUP_WANT = ["id", "title", "o_counter", "play_count", "paths { screenshot }", "rating100", "organized", "created_at",
    "code", "details", "director", "date", "urls", "resume_time", "play_duration", "studio { id }", "tags { id }", "performers { id }",
    "galleries { id }", "groups { group { id } scene_index }", "stash_ids { endpoint stash_id }", "scene_markers { id }", "interactive"];
  // 2.17.0 (user: the duplicate finder "needs to be more robust"): Stash
  // compares every scene's phash in one request, minutes on a big library;
  // the suite's 60 s limit cut it off and the second form ran the whole
  // match again. Now 15 minutes, and the form without duration_diff only
  // when Stash says it does not know that argument (an older Stash).
  const DUP_TIMEOUT_MS = 15 * 60000;
  function dupNoArg(e) { return /duration_diff|Unknown argument|unknown field/i.test(String((e && e.message) || "")); }
  async function loadDuplicates() {
    const ff = pick(await fieldsOf("VideoFile"), ["id", "size", "width", "height", "video_codec", "bit_rate", "duration", "frame_rate", "basename"]);
    const sf = pick(await fieldsOf("Scene"), DUP_WANT) || "id title o_counter play_count paths { screenshot }";
    const q = (diff) => `query { findDuplicateScenes(distance: 0${diff ? ", duration_diff: 1" : ""}) { ${sf} files { ${ff} } } }`;
    let d;
    try { d = await RT.gql(q(true), {}, { timeout: DUP_TIMEOUT_MS }); }
    catch (e) { if (!dupNoArg(e)) throw e; d = await RT.gql(q(false), {}, { timeout: DUP_TIMEOUT_MS }); }
    return (d?.findDuplicateScenes || []).map((g) => g.map((s) => {
      const f = (s.files || [])[0] || {};
      return { id: String(s.id), title: s.title || f.basename || tc(`场景 ${s.id}`, `Scene ${s.id}`), o: s.o_counter || 0, plays: s.play_count || 0,
               shot: s.paths?.screenshot || null, fsize: (s.files || []).reduce((a, x) => a + (x.size || 0), 0),
               w: f.width || 0, h: f.height || 0, vc: f.video_codec || "", br: f.bit_rate || 0, dur: f.duration || 0,
               fps: f.frame_rate || 0, organized: !!s.organized, linked: (s.stash_ids || []).length > 0, created: s.created_at || null, script: !!s.interactive,
               fid: f.id ? String(f.id) : null, nfiles: (s.files || []).length, raw: s };
    }));
  }

  // ═══ Writes (Actions tab only, each one on a click) ═══════════════════════

  // Input types list inputFields, not fields.
  const inputFields = new Map();
  async function inputFieldsOf(type) {
    if (inputFields.has(type)) return inputFields.get(type);
    let names = new Set();
    try {
      const d = await gql(`query ($t: String!) { __type(name: $t) { inputFields { name } } }`, { t: type });
      names = new Set((d?.__type?.inputFields || []).map((f) => f.name));
    } catch (e) { log(`Schema read failed for ${type}: ${e.message}`); }
    inputFields.set(type, names);
    return names;
  }

  const MERGE_WANT = ["id", "title", "code", "details", "director", "date", "production_date", "rating100", "organized", "urls", "studio { id }",
    "tags { id }", "performers { id }", "galleries { id }", "groups { group { id } scene_index }", "stash_ids { endpoint stash_id }",
    "files { id basename path width height video_codec }", "interactive", "o_counter", "play_count", "resume_time", "play_duration", "custom_fields",
    "o_history", "play_history", "scene_markers { id title seconds end_seconds primary_tag { id } tags { id } }"];
  // Everything a merge carries over, read fresh at the moment of the merge
  // (not from the scan, which may be minutes old).
  async function loadForMerge(ids) {
    const sf = pick(await fieldsOf("Scene"), MERGE_WANT);
    const d = await gql(`query { ${ids.map((id, i) => `s${i}: findScene(id: ${JSON.stringify(String(id))}) { ${sf} }`).join(" ")} }`);
    return ids.map((_, i) => d?.[`s${i}`] || null);
  }

  // One duplicate group. With `merge`, the copies are merged into the kept
  // scene first (Stash's sceneMerge: their files, markers, O and play
  // history move over, the copy scenes go; tags, performers and the rest are
  // carried in `values`), then exactly the files that came from the copies
  // are deleted from disk. Without it, the copy scenes and their files are
  // deleted outright. Refuses if anything changed since the scan.
  const ARM_MIN_MS = 400;              // click-again: a confirmation sooner than this is a double-click
  // `stay` (2.22.0): the group's other copies, not ticked, which stay too.
  async function removeCopies(keep, drops, merge, stay = []) {
    const fresh = await loadForMerge([keep.id].concat(drops.map((s) => s.id), stay.map((s) => s.id)));
    const k = fresh[0], ds = fresh.slice(1, drops.length + 1), others = fresh.slice(drops.length + 1).filter(Boolean);
    if (!k) throw new Error(tc("要保留的场景已经不在了", "the scene to keep is gone"));
    if (ds.some((x) => !x)) throw new Error(tc("有一份副本已经不在了", "a copy is already gone"));
    if (keep.fid && String((k.files || [])[0]?.id) !== keep.fid) throw new Error(tc("要保留的场景，其文件在扫描之后变过了", "the kept scene's file changed since the scan"));
    // 2.22.0 (N1): a script Stash found since the scan: the list never said so, so the choice was made without it
    if (!k.interactive && ds.some((x, i) => x.interactive && !drops[i].script)) throw new Error(tc("要删除的副本现在有了 Funscript 脚本，而保留的这份没有；请重新读取后再看", "a copy to remove has a funscript now and the kept one has none; read again to see it"));
    const fileIds = ds.flatMap((x) => (x.files || []).map((f) => String(f.id)));
    if (!merge) {
      // Stash's own delete removes <video name>.funscript without asking whether
      // another video uses it (pkg/scene/delete.go), so a re-encode beside its
      // original would take the script of the one that stays
      if (sharedStems([k].concat(others), ds).length) {
        throw new Error(tc("要删除的副本与保留的视频文件名相同，会共用同一个 Funscript 脚本，Stash 也会把它一起删掉；请开启把内容转移到保留场景，或给其中一个改名", "a copy to remove and a video that stays have the same file name, so they share one funscript and Stash would delete it too; switch on moving things to the kept scene, or rename one"));
      }
      await gql(`mutation ($i: ScenesDestroyInput!) { scenesDestroy(input: $i) }`,
                { i: { ids: ds.map((x) => String(x.id)), delete_file: true, delete_generated: true } });
      return fileIds.length;
    }
    const have = await inputFieldsOf("SceneUpdateInput");
    const plan = mergePlan(k, ds, have.size ? have : null, { noO: !!(app.model && app.model.noO) });
    await gql(`mutation ($i: SceneMergeInput!) { sceneMerge(input: $i) { id } }`,
              { i: { source: ds.map((x) => String(x.id)), destination: String(k.id), values: plan.values, play_history: true, o_history: true } });
    // 2.13: check what arrived before any file is deleted. Stash's merge
    // moves markers and both histories itself (pkg/scene/merge.go); if one
    // fell short, the missing markers are made again from what was read
    // before the merge and the missing O's and plays added, so nothing the
    // copies had is lost even on a Stash that merges differently.
    // 2.15.2 (audit 2026-11-10, D1): from here the copies are merged away in
    // Stash. A failure in the check or the file delete used to skip the
    // record: the merge was in no history, the copies' files stayed on the
    // kept scene, and a retry refused ("a copy is already gone"). The record
    // is written whatever happens, with what failed; the error says the
    // merge itself went through (`merged`), so the group still leaves the list.
    let fixed = null, deleted = 0, after = null;
    try {
      fixed = await settleMerge(k, ds);
      if (fileIds.length) { await gql(`mutation ($ids: [ID!]!) { deleteFiles(ids: $ids) }`, { ids: fileIds }); deleted = fileIds.length; }
    } catch (e) { after = e; }
    await logMerge(k, ds, plan, fixed, deleted, after ? String(after.message || after) : "");
    if (after) {
      const e = new Error(tc(`已合并，但 ${after.message || after}${deleted ? "" : "；副本的文件仍在保留的场景上（可在它的「文件」页删除）"}`, `merged, but ${after.message || after}; ${deleted ? "" : "the copies' files are still on the kept scene (delete them from its Files tab)"}`).replace(/；$/, ""));
      e.merged = true;
      throw e;
    }
    return fileIds.length;
  }

  async function settleMerge(k, ds) {
    const sf = pick(await fieldsOf("Scene"), ["id", "o_counter", "play_count", "scene_markers { id title seconds end_seconds primary_tag { id } }"]);
    const after = (await gql(`query ($id: ID!) { findScene(id: $id) { ${sf} } }`, { id: String(k.id) }))?.findScene;
    if (!after) throw new Error(tc("合并后无法读取保留的场景，未删除任何文件", "the kept scene could not be read after the merge; no file was deleted"));
    const fixed = { markers: 0, o: 0, plays: 0 };
    const key = (m) => `${Math.round((m.seconds || 0) * 10)}|${(m.title || "").trim().toLowerCase()}|${m.primary_tag ? m.primary_tag.id : ""}`;
    if (Array.isArray(after.scene_markers)) {
      const there = new Map();
      for (const m of after.scene_markers) there.set(key(m), (there.get(key(m)) || 0) + 1);
      for (const m of k.scene_markers || []) { const c = there.get(key(m)); if (c) there.set(key(m), c - 1); }
      for (const d of ds) for (const m of d.scene_markers || []) {
        const c = there.get(key(m));
        if (c) { there.set(key(m), c - 1); continue; }
        if (!m.primary_tag) continue;   // Stash needs one; never seen without
        const i = { scene_id: String(k.id), title: m.title || "", seconds: m.seconds || 0, primary_tag_id: String(m.primary_tag.id),
                    tag_ids: (m.tags || []).map((t) => String(t.id)) };
        if (m.end_seconds !== null && m.end_seconds !== undefined) i.end_seconds = m.end_seconds;
        await gql(`mutation ($i: SceneMarkerCreateInput!) { sceneMarkerCreate(input: $i) { id } }`, { i });
        fixed.markers += 1;
      }
    }
    const want = (f) => [k].concat(ds).reduce((n, s) => n + (Number(s[f]) || 0), 0);
    const short = (f) => (typeof after[f] === "number" ? Math.max(0, want(f) - after[f]) : 0);
    const dates = (f, n) => ds.flatMap((s) => s[f] || []).sort().slice(-n);
    const oShort = short("o_counter"), pShort = short("play_count");
    if (oShort) {
      const t = dates("o_history", oShort);
      await gql(`mutation ($id: ID!, $t: [Timestamp!]) { sceneAddO(id: $id, times: $t) { count } }`, { id: String(k.id), t: t.length === oShort ? t : null });
      fixed.o = oShort;
    }
    if (pShort) {
      const t = dates("play_history", pShort);
      await gql(`mutation ($id: ID!, $t: [Timestamp!]) { sceneAddPlay(id: $id, times: $t) { count } }`, { id: String(k.id), t: t.length === pShort ? t : null });
      fixed.plays = pShort;
    }
    if (fixed.markers || fixed.o || fixed.plays) log(`Merge into ${k.id} topped up: ${JSON.stringify(fixed)}`);
    return fixed;
  }

  // One entry per group in the merge history (Suite Data key dupLog), so
  // the user can see later what moved where. Never fatal: the merge is done.
  async function logMerge(k, ds, plan, fixed, files, err) {
    const entry = { at: new Date().toISOString(), keep: { id: String(k.id), title: k.title || ((k.files || [])[0] || {}).basename || "" },
      gone: ds.map((s) => ({ id: String(s.id), title: s.title || ((s.files || [])[0] || {}).basename || "", file: ((s.files || [])[0] || {}).basename || "" })),
      text: plan.text, moves: plan.moves, fixed, files, ...(err ? { err } : {}) };
    try {
      const saved = await updateConfig((mine) => withDupLog(mine, [entry]));
      if (saved) app.config = saved;
    } catch (e) { log(`Merge history not saved: ${e.message}`, "error"); }
  }

  // After a write that changes what Stash shows, Stash's own pages refetch
  // what they have on screen (Apollo's active queries, QuickTools'
  // refetch()), and scenes merged or deleted away leave its cache, or its
  // lists kept showing them until a reload (MAINTENANCE §3.2, audit A9).
  // Never fatal: without a client Stash shows the change on the next load.
  function apolloClient() {
    try {
      const api = window.PluginApi;
      const svc = api?.utils?.StashService;
      if (typeof svc?.getClient === "function") return svc.getClient();
      if (typeof api?.utils?.getClient === "function") return api.utils.getClient();
      if (svc?.client) return svc.client;
    } catch (e) { log(`Apollo lookup failed: ${e.message}`); }
    return null;
  }
  function refreshStash(goneSceneIds = []) {
    const client = apolloClient();
    if (!client) { log("No Apollo client exposed; Stash's pages update on reload"); return false; }
    try {
      if (goneSceneIds.length && client.cache) {
        for (const id of goneSceneIds) client.cache.evict({ id: client.cache.identify({ __typename: "Scene", id: String(id) }) });
        client.cache.gc();
      }
    } catch (e) { log(`Cache evict failed: ${e.message}`); }
    try {
      const r = client.refetchQueries({ include: "active" });
      if (r && typeof r.catch === "function") r.catch((e) => log(`refetchQueries failed: ${e.message}`));
    } catch (e) { log(`refetchQueries failed: ${e.message}`); }
    return true;
  }

  // QuickTools' D tag, so "Marked for Delete" here is the same tag there.
  // 2.17.3 (plan 2026-12-05, 1.1): the name as Quick Tools itself works it
  // out (loadSettings there: a text setting, trimmed, blank means its
  // default, "Marked for Delete"). `null` when the settings were not read:
  // up to 2.17.2 a failed read gave the default name, and the tag was then
  // made unasked when the user's own delete tag had another name, a second
  // delete tag nobody wanted.
  function deleteTagFrom(plugins) {
    if (!plugins || typeof plugins !== "object" || Array.isArray(plugins)) return null;
    const qt = plugins.QuickTools;
    const set = qt && typeof qt.deleteTagName === "string" ? qt.deleteTagName.trim() : "";
    return set || "Marked for Delete";
  }
  // Throws when the read failed: the caller tags nothing and creates nothing.
  async function deleteTagName(ask = gql) {
    let plugins;
    try { plugins = (await ask(`query { configuration { plugins(include: ["QuickTools"]) } }`))?.configuration?.plugins; }
    catch (e) { throw new Error(`Quick Tools' settings could not be read (${e.message})`); }
    const name = deleteTagFrom(plugins);
    if (name === null) throw new Error("Quick Tools' settings could not be read");
    return name;
  }
  // `create` false: null when no tag has that name (nothing is made).
  async function tagId(name, create = true, ask = gql) {
    const d = await ask(`query ($f: TagFilterType) { findTags(tag_filter: $f, filter: {per_page: 5}) { tags { id name } } }`,
                        { f: { name: { value: name, modifier: "EQUALS" } } });
    const hit = (d?.findTags?.tags || []).find((t) => t.name.toLowerCase() === name.toLowerCase());
    if (hit) return String(hit.id);
    if (!create) return null;
    const c = await ask(`mutation ($i: TagCreateInput!) { tagCreate(input: $i) { id } }`, { i: { name } });
    return String(c.tagCreate.id);
  }
  // 2.17.3: no tag of that name yet is asked about first, as Quick Tools' D
  // does since its 1.22.3: the first click says so and makes nothing, a
  // second within 6 s (not within 400 ms: a double-click) makes the tag.
  // Pure: "ask", "wait" or "act".
  function tagArmStep(arm, name, now) {
    if (!arm || arm.name !== name || now - arm.at > 6000) return "ask";
    return now - arm.at < 400 ? "wait" : "act";
  }
  // Every scene that carries the tag now (2.17.3, for Undo: what this run
  // adds is told from what was there before). One read, on the click only.
  async function scenesWithTag(id, ask = gql) {
    const d = await ask(`query ($f: SceneFilterType) { findScenes(scene_filter: $f, filter: {per_page: -1}) { scenes { id } } }`,
                        { f: { tags: { value: [String(id)], modifier: "INCLUDES", depth: 0 } } });
    const list = d?.findScenes?.scenes;
    if (!Array.isArray(list)) throw new Error("the scenes that already carry the tag could not be read; nothing was tagged");
    return new Set(list.map((s) => String(s.id)));
  }
  // ADD mode: every other tag on these scenes rides through (rule 5).
  // 2.17.3: `o.tagId` an id already looked up; `o.track` records which of
  // the scenes did not have the tag before (`added`, only from the parts
  // that went through; always read, also for a tag made just now: it can
  // have been made elsewhere meanwhile). A failure carries what was added
  // until then as `e.added`.
  async function tagScenes(ids, name, o = {}) {
    const ask = o.ask || gql;
    const id = o.tagId || await tagId(name, true, ask);
    const had = o.track ? await scenesWithTag(id, ask) : new Set();
    const added = [];
    try {
      for (let i = 0; i < ids.length; i += 500) {
        const part = ids.slice(i, i + 500).map(String);
        await ask(`mutation ($i: BulkSceneUpdateInput!) { bulkSceneUpdate(input: $i) { id } }`,
                  { i: { ids: part, tag_ids: { mode: "ADD", ids: [id] } } });
        for (const x of part) if (!had.has(x)) added.push(x);
      }
    } catch (e) { e.added = added; e.tagId = id; e.tagName = name; throw e; }
    finally { refreshStash(); }   // also after a part went through (and the tag may be new)
    return { tagId: id, added };
  }
  // 2.17.3 (plan 2026-12-05, 1.12): Undo of a run's tagging. REMOVE mode,
  // from exactly the scenes that run added it to; a scene that had the tag
  // before keeps it, and every other tag rides through.
  async function untagScenes(ids, id, ask = gql) {
    try {
      for (let i = 0; i < ids.length; i += 500) {
        await ask(`mutation ($i: BulkSceneUpdateInput!) { bulkSceneUpdate(input: $i) { id } }`,
                  { i: { ids: ids.slice(i, i + 500).map(String), tag_ids: { mode: "REMOVE", ids: [String(id)] } } });
      }
    } finally { refreshStash(); }
  }
  // The whole "Tag ... for delete" run without the page: the name (refused
  // when Quick Tools' settings were not read), the tag (asked about before
  // it is made), the tagging with its record for Undo.
  // { state: "ask" | "wait", name } or { state: "done", name, tagId, added }.
  async function tagForDelete(ids, arm, now, ask = gql) {
    const name = await deleteTagName(ask);
    let tid = await tagId(name, false, ask);
    if (!tid) {
      const step = tagArmStep(arm, name, now);
      if (step !== "act") return { state: step, name };
      tid = await tagId(name, true, ask);
    }
    const r = await tagScenes(ids, name, { tagId: tid, track: true, ask });
    return { state: "done", name, tagId: tid, added: r.added };
  }
  async function generatePhashes(ids) {
    const d = await gql(`mutation ($i: GenerateMetadataInput!) { metadataGenerate(input: $i) }`,
                        { i: { phashes: true, sceneIDs: ids.map(String) } });
    return d?.metadataGenerate || null;
  }

  // ── Cache: IndexedDB, shown at once and then brought up to date ──────────
  // localStorage is too small for a library with its histories (O Stats hit
  // the quota); IndexedDB is not. Any failure just means no cache. Up to 2.2
  // an entry older than 30 minutes was thrown away and the whole library read
  // again before anything showed; since 2.3 any entry is shown and synced.
  // v2 added files, studios and counts; a v1 entry would load without them.
  const CACHE_KEY = "v2";
  function idb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open("insightsI18n", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("lib");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  // The movies (2.5) are kept beside it under their own key, so the Movies
  // tab opens at once too.
  const MOVIES_KEY = "movies1";
  async function cacheGet(key = CACHE_KEY) {
    try {
      const db = await idb();
      return await new Promise((resolve) => {
        const r = db.transaction("lib").objectStore("lib").get(key);
        r.onsuccess = () => resolve(r.result || null);
        r.onerror = () => resolve(null);
      });
    } catch (_) { return null; }
  }
  async function cachePut(v, key = CACHE_KEY) {
    try {
      const db = await idb();
      db.transaction("lib", "readwrite").objectStore("lib").put(v, key);
    } catch (e) { log(`Cache write failed: ${e.message}`); }
  }
  async function cacheDel(keys) {
    try {
      const st = (await idb()).transaction("lib", "readwrite").objectStore("lib");
      for (const k of keys) st.delete(k);
    } catch (e) { log(`Cache clean-up failed: ${e.message}`); }
  }

  // ── Suite Data client: the same in every plugin that keeps data (source:
  // scripts/shared/suiteData.js, checked by scripts/check_shared.py;
  // MAINTENANCE §4.24) ────────────────────────────────────────────────────
  // Stash's Settings page re-saves every plugin's config from the copy it
  // loaded when it opened, so data written since can be rolled back (§6
  // "All"). With the Suite Data plugin installed and enabled the data keys
  // (o.keys) live in its store instead: files outside every plugin folder, a
  // revision per key, a write based on an old revision refused so the change
  // is run again on what is there now. Settings stay in the plugin config.
  // Without Suite Data everything stays in the config, as before.
  //   o: { id, keys, gql, readConfig(), writeConfig(map, opt), notify(text), label }
  //   read(map?)           the plugin's map: its config (or the one given, read
  //                        with other things), the stored keys over it
  //   update(fn, opt)      one at a time; fn(copy) returns the whole new map
  //                        (null: nothing to write; throw: refuse), as before;
  //                        opt.mirror: rewrite the copy now; opt reaches writeConfig
  //                        (the copy itself is written with {copy: true})
  //   overlay(id, map)     another plugin's map with its stored keys over it
  //   mode()               "store", "config", or "mirror" (Suite Data off or
  //                        not answering after it held this plugin's data)
  //   unread(key)          why what read() gave for this key is not Suite
  //                        Data's own ("" when it is, or without Suite Data)
  // The first time a plugin sees Suite Data its data keys are copied in
  // (base revision 0: never over something already there; the config keeps
  // its copy, rule 5). From then on the store is the original and the config
  // a copy (the mirror), rewritten when the store is ahead of it, at most
  // every MIRROR_MS or at once with {mirror: true}: uninstalling Suite Data
  // still leaves a recent copy. A change made in the config while Suite Data
  // was off or silent is marked, by key, and taken back into the store when it
  // answers again; if the store moved on too, the store's version stays and
  // the other becomes one of its backups (Your data restores it). History
  // (o.joinLogs) is joined instead: nobody's Undo is given up.
  // What Suite Data refuses (too big, damaged) is said and written nowhere:
  // that is an answer, not silence (review 2026-12-22, S1).
  function suiteData(o) {
    const MARK = "suiteDataMirror", MIRROR_MS = o.mirrorMs || 5 * 60 * 1000, TRIES = 6;
    // o.unmirrored: data keys (logs) left out of the copy in the config. Every
    // plugin reads the config, and the logs made it 4 MB (review 2026-11-09).
    // Their revision stays out of the copy's mark too, so a value written in
    // the config while Suite Data was off is never taken for a continuation
    // of the store's.
    const OUT = o.unmirrored || [];
    // the keys that are a History: a list of { id, at, ... }, joined when two versions meet
    const LOGS = (o.joinLogs || ["log", "dupLog"]).filter((k) => o.keys.indexOf(k) >= 0);
    const LOG_ROOM = o.logRoom || 15 * 1024 * 1024;     // Suite Data takes 16 MB a key
    const name = o.label || o.id;
    const S = { inst: null, err: false, syncing: null, revs: {}, vals: {}, unread: {}, loaded: false, at: 0, mrevs: {}, timer: 0, told: "", chain: Promise.resolve(),
                taken: 0, left: null, gen: 0, flight: null };
    const own = (k) => o.keys.indexOf(k) >= 0;
    const same = (a, b) => JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);
    const mark = (m) => { try { const v = JSON.parse((m && m[MARK]) || "null"); return v && typeof v === "object" ? v : null; } catch (_) { return null; } };
    const tell = (text) => { if (S.told !== text) { S.told = text; try { if (o.notify) o.notify(text); } catch (_) {} } };
    const wait = o.wait || ((ms) => new Promise((r) => setTimeout(r, ms)));
    // the keys a mark not yet taken back names ([]: none, or one without names)
    const marked = (mk) => (mk && mk.dirty && mk.dirty !== S.taken && Array.isArray(mk.keys) ? mk.keys : []);
    async function op(args) {
      const d = await o.gql(`mutation ($a: Map) { runPluginOperation(plugin_id: "SuiteData", args: $a) }`, { a: args });
      const r = d && d.runPluginOperation;
      if (!r || typeof r !== "object") throw new Error(tc("Suite Data 没有响应", "Suite Data did not answer"));
      return r;
    }
    // Installed and enabled? Asked once per page for every plugin; a failed
    // ask counts as "not installed" and is asked again after a minute.
    function installed() {
      const w = typeof window !== "undefined" ? window : {};
      const p = w.__suiteDataProbe;
      if (p && (p.ok || Date.now() - p.at < 60000)) return p.promise;
      const rec = { at: Date.now(), ok: false, promise: null };
      rec.promise = Promise.resolve().then(() => o.gql(`query { plugins { id enabled } }`)).then((d) => {
        rec.ok = true;
        const me = ((d && d.plugins) || []).find((x) => x && x.id === "SuiteData");
        return !!(me && me.enabled !== false);
      }).catch(() => false);
      w.__suiteDataProbe = rec;
      return rec.promise;
    }
    // The first question of every plugin on a page, in one call (review S4:
    // each is a process on the server, and a page load started a dozen). The
    // one that comes first waits a moment for the others and asks for all.
    // One that fails, or a Suite Data that does not know the question: each
    // asks for itself. Only while the page loads; later there is nobody to
    // wait for.
    const ASK = { mode: "get", plugin: o.id, keys: JSON.stringify(o.keys) };
    function askTogether() {
      const w = typeof window !== "undefined" ? window : {};
      const early = o.wait || (typeof performance !== "undefined" && performance.now && performance.now() < 20000);
      if (!early || w.__suiteDataAlone) return op(ASK);
      let q = w.__suiteDataAsk;
      if (!q) {
        q = w.__suiteDataAsk = { list: [], done: null };
        q.done = wait(40).then(async () => {
          w.__suiteDataAsk = null;
          if (q.list.length < 2) return null;
          const wants = {};
          q.list.forEach((x) => { wants[x.id] = x.keys; });
          try { return (await op({ mode: "getmany", wants: JSON.stringify(wants) })).plugins || null; }
          catch (e) { if (/unknown mode/i.test((e && e.message) || "")) w.__suiteDataAlone = true; return null; }
        });
      }
      q.list.push({ id: o.id, keys: o.keys });
      return q.done.then((all) => {
        const r = all && all[o.id];
        return r && r.items && !r.error ? r : op(ASK);
      });
    }
    // Several reads at once share one question, unless a write came between.
    function get() {
      if (S.flight && S.flight.gen === S.gen) return S.flight.p;
      const f = { gen: S.gen, p: null };
      f.p = (S.loaded ? op(ASK) : askTogether()).then((r) => { if (S.flight === f) S.flight = null; if (f.gen === S.gen) absorb(r); return f.gen === S.gen; },
        (e) => { if (S.flight === f) S.flight = null; throw e; });
      S.flight = f;
      return f.p;
    }
    async function fetchAll() {
      for (let i = 0; i < 3; i++) if (await get()) return;     // a write went by while this was read: read again
      absorb(await op(ASK));
    }
    function take(items) {
      Object.keys(items || {}).forEach((k) => {
        if (!own(k)) return;
        const it = items[k];
        if (it && typeof it.rev === "number") { S.revs[k] = it.rev; S.vals[k] = it.value; }
        else { delete S.revs[k]; delete S.vals[k]; }
      });
    }
    // a whole answer: what it has, and what Suite Data could not read
    function absorb(r) {
      const bad = r.errors || {};
      // one that did not read and does now: first contact again, for what was left aside
      if (S.loaded && Object.keys(S.unread).some((k) => !bad[k] && r.items && r.items[k])) S.loaded = false;
      S.unread = {};
      Object.keys(bad).forEach((k) => { if (own(k)) { S.unread[k] = String(bad[k] || tc("读不出来", "it does not read")); delete S.revs[k]; delete S.vals[k]; } });
      const un = Object.keys(S.unread);
      if (un.length) tell(`${name}: ${tc(`Suite Data 无法使用 ${un.join(", ")}（${S.unread[un[0]]}）。这里显示的是插件设置里的副本；在「Your data」里恢复较早版本之前，对它的更改不会保存。`, `Suite Data cannot use ${un.join(", ")} (${S.unread[un[0]]}). Its copy in the plugin settings is shown, and changes to it are not saved until an earlier version is restored under Your data.`)}`);
      take(r.items);
    }
    function over(mine) {
      const m = { ...mine }, mk = S.loaded ? [] : marked(mark(mine));
      o.keys.forEach((k) => {
        // while Suite Data is silent, what was changed since is in the config
        if (!S.revs[k] || mk.indexOf(k) >= 0) return;
        if (S.vals[k] === null || S.vals[k] === undefined) delete m[k]; else m[k] = S.vals[k];
      });
      return m;
    }
    // true: written. false: someone else wrote first, theirs is read.
    // Throws with `refused` when Suite Data answered that it will not take it.
    async function put(items, by) {
      S.gen++;
      let r;
      try { r = await op({ mode: "put", plugin: o.id, items: JSON.stringify(items), by: by || name, refusals: 1 }); }
      catch (e) {
        // Suite Data before 1.3.0 raises for this
        const m = /\/(\w+) is \d+ KB, over the \d+ KB a key may hold/.exec((e && e.message) || "");
        if (!m || !items[m[1]]) throw e;
        r = { ok: false, refused: { [m[1]]: m[0].slice(1) } };
      } finally { S.gen++; }
      const no = Object.keys(r.refused || {});
      if (no.length) { const e = new Error(tc(`Suite Data 未接收它（${r.refused[no[0]]}）；什么也没保存`, `Suite Data did not take it (${r.refused[no[0]]}); nothing was saved`)); e.refused = r.refused; throw e; }
      if (r.ok) Object.keys(items).forEach((k) => { S.revs[k] = r.revs[k]; S.vals[k] = items[k].value; delete S.unread[k]; });
      else take(r.conflict);
      return !!r.ok;
    }
    // ── two versions of a History ──
    const list = (v) => { try { const l = typeof v === "string" ? JSON.parse(v) : v; return Array.isArray(l) ? l : null; } catch (_) { return null; } };
    // what changes on an entry after it is made does not make it another entry
    const LATER = ["undone", "undoneAt", "undoing", "undoWhy", "sha", "open", "gone", "let"];
    const canon = (x) => (Array.isArray(x) ? x.map(canon) : x && typeof x === "object" ? Object.keys(x).sort().map((k) => [k, canon(x[k])]) : x);
    const bare = (x) => { if (!x || typeof x !== "object" || Array.isArray(x)) return JSON.stringify(x); const c = { ...x }; LATER.forEach((k) => { delete c[k]; }); return JSON.stringify(canon(c)); };
    function joinBatch(a, b) {
      const m = { ...a };
      if (b.undone && !a.undone) m.undone = b.undone;
      Object.keys(b).forEach((k) => {
        if (!Array.isArray(b[k])) { if (m[k] === undefined) m[k] = b[k]; return; }
        if (!Array.isArray(m[k])) { if (m[k] === undefined) m[k] = b[k]; return; }
        const at = new Map(m[k].map((x, i) => [bare(x), i]));
        const l = m[k].slice();
        b[k].forEach((x) => {
          const i = at.get(bare(x));
          if (i === undefined) l.push(x);
          else if (x && x.undone && l[i] && !l[i].undone) l[i] = { ...l[i], undone: x.undone };
        });
        m[k] = l;
      });
      return m;
    }
    // the store's list with what only the other has: batches by id, entries
    // inside a shared one; taken back on either side counts. null: not two lists.
    function joinLogs(theirs, mine) {
      const a = list(theirs), b = list(mine);
      if (!a || !b) return null;
      const out = a.slice(), has = new Set(a.map(bare));
      let added = false;
      b.forEach((x) => {
        const i = x && x.id !== undefined ? out.findIndex((y) => y && y.id === x.id) : -1;
        if (i >= 0) out[i] = joinBatch(out[i], x);
        else if (!has.has(bare(x))) { out.push(x); added = true; }
      });
      if (added && out.every((x) => x && typeof x.at === "number")) {
        const l = a.length > 1 ? a : b, down = l.length > 1 && l[0].at > l[l.length - 1].at;
        out.sort((x, y) => (down ? y.at - x.at : x.at - y.at));
      }
      return out;
    }
    // A History too big for Suite Data: the oldest batches go (taken back ones
    // first), never one this write changed, which says how many went (`let`).
    function fit(k, was, value) {
      if (typeof value !== "string" || value.length < LOG_ROOM / 3) return { value, gone: 0 };
      const size = (x) => JSON.stringify(JSON.stringify(x)).replace(/[^\x00-\x7f]/g, "xxx").length + 2;
      const l = list(value);
      if (!l) return { value, gone: 0 };
      const old = new Set((list(was) || []).map((x) => JSON.stringify(x)));
      const rows = l.map((x) => ({ x, n: size(x), mine: !old.has(JSON.stringify(x)) }));
      let sum = rows.reduce((n, r) => n + r.n, 100), gone = 0;
      while (sum > LOG_ROOM) {
        const free = rows.filter((r) => !r.mine);
        if (!free.length) throw new Error(tc("历史记录已满：仅这一条就占满了，因此未保存", "History is full: this alone fills it, so it was not saved"));
        const back = free.filter((r) => r.x && r.x.undone);
        const go = (back.length ? back : free).reduce((a, b) => (((b.x && b.x.at) || 0) < ((a.x && a.x.at) || 0) ? b : a));
        rows.splice(rows.indexOf(go), 1);
        sum -= go.n; gone++;
      }
      if (gone) { const r = rows.find((x) => x.mine && x.x && typeof x.x === "object"); if (r) r.x = { ...r.x, let: (r.x.let || 0) + gone }; }
      return { value: gone ? JSON.stringify(rows.map((r) => r.x)) : value, gone };
    }
    const fullNote = (n) => tell(`${name}: ${tc(`历史记录已满。腾出空间移除了${n === 1 ? "最早的一条记录" : `最早的 ${fmtN(n)} 条记录`}；${n === 1 ? "它" : "它们"}已无法撤销。`, `History was full. The ${n === 1 ? "oldest entry" : `${n} oldest entries`} went to make room; ${n === 1 ? "it" : "they"} can no longer be undone.`)}`);
    // Data keys only the config has go in: all at once, and when that does
    // not go, one by one, so one bad key does not keep the others out.
    async function copyIn(mine) {
      const todo = () => o.keys.filter((k) => mine[k] !== undefined && !S.revs[k] && !S.unread[k]);
      const send = (ks) => { const items = {}; ks.forEach((k) => { items[k] = { value: mine[k], base: 0 }; }); return put(items, "copied from the plugin settings"); };
      if (!todo().length) return;
      try { if (await send(todo())) return; } catch (_) {}
      for (const k of todo()) {
        if (S.revs[k]) continue;
        try { await send([k]); }
        catch (e) {
          if (!e.refused) { absorb(await op(ASK)); if (S.revs[k] || S.unread[k]) continue; }   // it went in all the same, or it is named; no answer at all throws
          S.unread[k] = (e.refused && e.refused[k]) || e.message;
        }
      }
    }
    // First contact: read the store, copy in what it lacks, take back what
    // was changed in the config while Suite Data was off.
    async function sync(mine) {
      await fetchAll();
      const mk = mark(mine), dirty = !!(mk && mk.dirty && mk.dirty !== S.taken);
      // A mark without names is from before 2026-12-22. The server part wrote
      // such a mark on the whole copy when one answer was missed, and lists
      // nobody had touched came back over newer ones: not trusted, the store
      // stays and what differs becomes a backup.
      const named = dirty && Array.isArray(mk.keys);
      const loose = dirty && (!named || !!mk.loose), sure = (k) => named && mk.keys.indexOf(k) >= 0;
      const back = !dirty ? [] : o.keys.filter((k) => mine[k] !== undefined && S.revs[k] && (loose || sure(k)) && !same(mine[k], S.vals[k]));
      await copyIn(mine);
      const kept = [], no = [];
      for (const k of back) try {
        if (S.unread[k] || same(mine[k], S.vals[k])) continue;
        const theirs = S.vals[k], base = S.revs[k];
        const joined = LOGS.indexOf(k) >= 0 ? joinLogs(theirs, mine[k]) : null;
        if (joined) {
          for (let l = joined, i = 0; l && i < TRIES; i++, l = joinLogs(S.vals[k], mine[k])) {
            const all = JSON.stringify(l), f = fit(k, all, all);
            if (same(f.value, S.vals[k]) || (await put({ [k]: { value: f.value, base: S.revs[k] } }, "joined after Suite Data was off"))) { if (f.gone) fullNote(f.gone); break; }
          }
        } else if (sure(k) && mk.revs && mk.revs[k] === base) {
          await put({ [k]: { value: mine[k], base } }, "changed while Suite Data was off");
        } else {
          // both moved on: the store's version stays, the other is a backup
          if (await put({ [k]: { value: mine[k], base } }, "kept from the plugin settings"))
            await put({ [k]: { value: theirs, base: S.revs[k] } }, "store version kept");
          kept.push(k);
        }
      } catch (e) {
        if (!e.refused) throw e;
        no.push(k);
        tell(`${name}: ${tc(`Suite Data 关闭期间所做的一项更改仍停留在插件设置中：${e.message}`, `a change made while Suite Data was off stays in the plugin settings: ${e.message}`)}`);
      }
      if (kept.length) tell(`${name}: ${tc(`Suite Data 关闭期间所做的更改已作为 ${kept.join(", ")} 的备份保留（Suite Data，Your data）。`, `changes made while Suite Data was off were kept as a backup of ${kept.join(", ")} (Suite Data, Your data).`)}`);
      // a marked key Suite Data cannot use now keeps its mark, for when it can
      const left = named ? mk.keys.filter((k) => S.unread[k] || no.indexOf(k) >= 0) : [];
      S.left = left.length ? { dirty: mk.dirty, keys: left, revs: mk.revs || {} } : null;
      if (dirty && !left.length) S.taken = mk.dirty;
      S.at = (mk && !mk.dirty && mk.at) || 0;
      S.mrevs = (mk && !mk.dirty && mk.revs) || {};
      S.loaded = true;
    }
    // one first contact at a time (a page reads several things at once)
    function ensure(mine) {
      if (!S.syncing) S.syncing = sync(mine).then(() => { S.syncing = null; }, (e) => { S.syncing = null; throw e; });
      return S.syncing;
    }
    // Rewrite the copy in the config when the store is ahead of it.
    // `mine`: the config as read; one still holding a key left out of the copy
    // (written before 2026-11-09) is rewritten once without it
    function plan(now, mine) {
      const stale = !!mine && OUT.some((k) => mine[k] !== undefined && S.revs[k]);
      if (!stale && !o.keys.some((k) => OUT.indexOf(k) < 0 && S.revs[k] && S.revs[k] !== S.mrevs[k])) return;
      const due = S.at + MIRROR_MS - Date.now();
      if (now || due <= 0) { if (S.timer) clearTimeout(S.timer); S.timer = 0; Promise.resolve().then(mirror); }
      else if (!S.timer) S.timer = setTimeout(() => { S.timer = 0; mirror(); }, due);
    }
    function mirror() {
      const run = S.chain.then(async () => {
        if (!S.loaded || S.err) return;
        const cfg = await o.readConfig(), mk = mark(cfg);
        // another tab marked a change since: it is taken back first, not written over
        if (mk && mk.dirty && mk.dirty !== S.taken && !(S.left && S.left.dirty === mk.dirty)) { S.loaded = false; return; }
        const next = over(cfg), wait4 = (k) => !!S.left && S.left.keys.indexOf(k) >= 0;
        const revs = { ...S.revs };
        if (S.left) S.left.keys.forEach((k) => { if (cfg[k] !== undefined) next[k] = cfg[k]; });
        // only what the store has leaves the config: the rest is the one copy there is
        OUT.forEach((k) => { if (S.revs[k] && !wait4(k)) delete next[k]; delete revs[k]; });
        next[MARK] = JSON.stringify({ at: Date.now(), revs: S.left ? { ...revs, ...S.left.revs } : revs, ...(OUT.length ? { out: OUT } : {}),
                                      ...(S.left ? { dirty: S.left.dirty, keys: S.left.keys } : {}) });
        await o.writeConfig(next, { copy: true });   // the mirror itself: a plugin may skip its refetch
        S.at = Date.now();
        S.mrevs = revs;
      });
      S.chain = run.catch(() => {});
      return S.chain;
    }
    function failed(mine, e) {
      S.err = true;
      S.loaded = false;          // the next answer syncs again, taking back changes made meanwhile
      tell(`${name}: ${tc("Suite Data 没有响应", "Suite Data did not answer")} (${(e && e.message) || e}); ${tc("暂时使用插件设置里的副本。", "using the copy in the plugin settings for now.")}`);
    }
    // Said once per page, and "off" at most every 12 hours per plugin
    // (localStorage SuiteDataPrefs): it is true on every page until the user
    // acts, and a dozen plugins would say it at once.
    function off(mine) {
      const mk = mark(mine);
      if (!mk) return;
      let seen = {};
      try { seen = JSON.parse(localStorage.getItem("SuiteDataPrefs") || "{}").off || {}; } catch (_) {}
      if (Date.now() - (seen[o.id] || 0) < 12 * 3600 * 1000) { S.told = S.told || "off"; return; }
      try { seen[o.id] = Date.now(); localStorage.setItem("SuiteDataPrefs", JSON.stringify({ off: seen })); } catch (_) {}
      tell(`${name}: ${tc("Suite Data 已关闭", "Suite Data is off")}; ${tc("使用插件设置里的副本", "using the copy in the plugin settings")}${mk.at ? " from " + new Date(mk.at).toLocaleString() : ""}.`);
    }
    // The config alone, as before Suite Data. Once Suite Data held this
    // plugin's data, a changed data key is marked for taking back: by name,
    // with the revision the first change since was based on.
    async function configUpdate(mine, fn, cur, opt) {
      const base = cur || mine;
      const next = fn({ ...base });
      if (next === null || next === undefined) return next;
      const mk = mark(mine), changed = o.keys.filter((k) => !same(base[k], next[k]));
      if ((mk || cur) && changed.length) {
        const old = marked(mk), revs = { ...((mk && mk.revs) || {}) };
        if (cur) o.keys.forEach((k) => { if (old.indexOf(k) < 0 && S.revs[k]) revs[k] = S.revs[k]; });
        const loose = mk && mk.dirty && mk.dirty !== S.taken && (mk.loose || !Array.isArray(mk.keys)) ? { loose: 1 } : {};
        next[MARK] = JSON.stringify({ ...(mk || {}), ...loose, dirty: Date.now(), revs, keys: old.concat(changed.filter((k) => old.indexOf(k) < 0)) });
      }
      await o.writeConfig(next, opt || {});
      return next;
    }
    // A "no" is kept only when Stash answered it. 2026-12-05: one failed ask
    // (Stash busy at load) made Suite Data count as off until a reload, and
    // every write of that page went to the plugin settings. 2026-12-22: with a
    // mark in the config Suite Data was here before, so a failed ask is asked
    // once more at once.
    async function useStore(mine) {
      const w = typeof window !== "undefined" ? window : {};
      const sure = () => !!(w.__suiteDataProbe && w.__suiteDataProbe.ok);
      if (S.inst === null || (S.inst === false && !sure())) {
        S.inst = await installed();
        if (!S.inst && !sure() && mark(mine)) {
          if (w.__suiteDataProbe && !w.__suiteDataProbe.second) { w.__suiteDataProbe = null; S.inst = await installed(); if (w.__suiteDataProbe) w.__suiteDataProbe.second = true; }
        }
      }
      return S.inst;
    }
    async function read(given) {
      const mine = given || await o.readConfig();
      if (!(await useStore(mine))) { off(mine); return mine; }
      try {
        if (S.loaded) await fetchAll();
        if (!S.loaded) await ensure(mine);
        S.err = false;
        plan(false, mine);
        return over(mine);
      } catch (e) {
        const had = Object.keys(S.revs).length > 0;
        failed(mine, e);
        return had ? over(mine) : mine;
      }
    }
    function update(fn, opt) {
      const run = S.chain.then(async () => {
        const mine = await o.readConfig();
        if (!(await useStore(mine))) { off(mine); return configUpdate(mine, fn, null, opt); }
        const fallBack = (e) => { failed(mine, e); return configUpdate(mine, fn, Object.keys(S.revs).length ? over(mine) : null, opt); };
        try {
          if (!S.loaded) await ensure(mine);
        } catch (e) { return fallBack(e); }
        let lost = 0;
        for (let i = 0; i < TRIES; i++) {
          const cur = over(mine);
          const next = fn({ ...cur });
          if (next === null || next === undefined) return next;
          const items = {};
          let gone = 0;
          o.keys.forEach((k) => {
            if (S.unread[k]) {
              if (!same(cur[k], next[k])) throw new Error(tc(`Suite Data 无法使用它的 ${k}（${S.unread[k]}）；什么也没保存`, `Suite Data cannot use its ${k} (${S.unread[k]}); nothing was saved`));
              return;
            }
            if (S.revs[k] ? !same(S.vals[k], next[k]) : next[k] !== undefined) {
              let value = next[k] === undefined ? null : next[k];
              if (LOGS.indexOf(k) >= 0) { const f = fit(k, cur[k], value); value = f.value; gone += f.gone; if (f.gone) next[k] = value; }
              items[k] = { value, base: S.revs[k] || 0 };
            }
          });
          if (Object.keys(items).length) {
            let ok = false;
            try { ok = await put(items); }
            catch (e) {
              if (e.refused) throw e;
              // no answer, but it may have gone in: look before it is made again
              try { absorb(await op(ASK)); } catch (_) { return fallBack(e); }
              ok = Object.keys(items).every((k) => S.revs[k] && same(S.vals[k], items[k].value));
              if (!ok && lost++) return fallBack(e);
            }
            if (!ok) continue;      // someone else wrote first: run fn again on theirs
          }
          if (gone) fullNote(gone);
          S.err = false;
          // a setting the plugin's own UI changed goes to the config as before
          const changed = Object.keys({ ...mine, ...next }).filter((k) => !own(k) && k !== MARK && !same(mine[k], next[k]));
          if (changed.length) {
            const fresh = { ...(await o.readConfig()) };
            changed.forEach((k) => { if (next[k] === undefined) delete fresh[k]; else fresh[k] = next[k]; });
            await o.writeConfig(fresh, opt || {});
          }
          plan(!!(opt && opt.mirror), mine);
          return { ...next };
        }
        throw new Error(tc("Suite Data：其他写入总是抢先；什么也没保存，请重试", "Suite Data: other writes kept getting in first; nothing was saved, try again"));
      });
      S.chain = run.catch(() => {});
      return run;
    }
    // `keys`: only those (a History can be megabytes)
    async function overlay(id, map, keys) {
      try {
        if (!(await useStore(map))) return map;
        const r = await op({ mode: "get", plugin: id, ...(keys ? { keys: JSON.stringify(keys) } : {}) });
        const m = { ...(map || {}) };
        Object.keys(r.items || {}).forEach((k) => {
          const v = r.items[k] && r.items[k].value;
          if (v === null || v === undefined) delete m[k]; else m[k] = v;
        });
        return m;
      } catch (_) { return map; }
    }
    return {
      read, update, overlay, joinLogs,
      mirror: () => (S.inst && S.loaded ? mirror() : Promise.resolve()),
      mode: () => (S.inst ? (S.err ? "mirror" : "store") : S.told ? "mirror" : "config"),
      unread: (k) => S.unread[k] || (S.inst && S.err && !S.revs[k] ? tc("Suite Data 没有响应", "Suite Data did not answer") : !S.inst && S.told && OUT.indexOf(k) >= 0 ? tc("Suite Data 已关闭，且插件设置里的副本不包含它", "Suite Data is off, and its copy in the plugin settings does not hold this") : ""),
    };
  }

  // ── Plugin config: watch time and flags ───────────────────────────────────
  // configurePlugin replaces the plugin's whole map: read, change, write back
  // with every other key (rule 5). A stored watch map that does not parse
  // stops the write.
  function parseWatch(raw) {
    if (raw === undefined || raw === null || raw === "") return {};
    try { const v = JSON.parse(raw); return v && typeof v === "object" && !Array.isArray(v) ? v : null; } catch (_) { return null; }
  }
  // The suite's contract (THEME "Saving", audit C3; up to 2.5 Insights
  // merged what `fn` returned): `fn` gets a copy of the stored map and
  // returns the whole new one, every key it does not mean to change kept
  // as it was. It throws to refuse (a stored value that does not parse)
  // and returns null to write nothing; anything that is not a map is
  // refused rather than written.
  function nextConfig(mine, fn) {
    const next = fn({ ...(mine || {}) });
    if (next === null || next === undefined) return null;
    if (typeof next !== "object" || Array.isArray(next)) throw new Error(tc("新的设置不是一份映射；没有写入任何内容", "the new settings are not a map; nothing was written"));
    return next;
  }
  // Seconds watched added onto the stored map, every other key kept.
  // 2.16.0: with the same seconds per scene in one write, so the day's
  // total and its rows never drift apart; either map not parsing stops both.
  function withWatch(mine, batch, perScene) {
    const stored = parseWatch(mine.watch);
    if (stored === null) throw new Error(tc("已保存的观看时间无法读取，保持原样", "stored watch time could not be read; left as it was"));
    const next = { ...mine, watch: JSON.stringify(addWatch(stored, batch)) };
    if (perScene && Object.keys(perScene).length) {
      const ss = parseWatch(mine.watchScenes);
      if (ss === null) throw new Error(tc("已保存的按场景观看时间无法读取，保持原样", "stored watch time per scene could not be read; left as it was"));
      next.watchScenes = JSON.stringify(addWatchScenes(ss, perScene));
    }
    return next;
  }
  // 2.9.0: with the Suite Data plugin installed DATA_KEYS live in its store,
  // where Stash's Settings page cannot roll them back (MAINTENANCE §4.24);
  // the client (SD) runs the chain and keeps a copy in the config.
  async function readOwnConfig() {
    const d = await gql(`query { configuration { plugins(include: ["${PLUGIN_ID}"]) } }`);
    const plugins = d?.configuration?.plugins;
    if (!plugins || typeof plugins !== "object") throw new Error("could not read the plugin config");
    return plugins[PLUGIN_ID] || {};
  }
  async function writeOwnConfig(next) {
    await gql(`mutation ($id: ID!, $input: Map!) { configurePlugin(plugin_id: $id, input: $input) }`,
              { id: PLUGIN_ID, input: next });
  }
  let sdNote = "";                     // Suite Data's notice, on the Actions tab
  // watchScenes grows by a few scenes a day: kept out of the config's copy
  // like the merge log (the day totals in `watch` are still copied)
  const SD = suiteData({ id: PLUGIN_ID, keys: DATA_KEYS, unmirrored: ["dupLog", "watchScenes", "pics"], gql, label: "Insights", readConfig: readOwnConfig, writeConfig: writeOwnConfig,
                         notify: (t) => { sdNote = t; } });
  function updateConfig(fn) {
    let seen = null;
    const run = SD.update((mine) => { seen = mine; return nextConfig(mine, fn); }).then((next) => next || seen);
    run.catch((e) => log(`Config write failed: ${e.message}`, "error"));
    return run;
  }
  // `null` when the read failed, so a network hiccup is never taken for
  // "every setting off" (and cached as that). Data kept in Suite Data's
  // store (this plugin's, and Lockdown's and Slideshow's that the
  // dashboard reads) comes over the config's copies.
  // 2.19.0: Lockdown's data under the id of the Lockdown that runs on this page: a plugin of the
  // suite's Lockdown family names its id in window.LockdownData; none: the published Lockdown's
  const lockdownId = () => { const x = typeof window !== "undefined" && window.LockdownData; return x && typeof x.id === "string" && /^[A-Za-z0-9_.-]{1,64}$/.test(x.id) ? x.id : "Lockdown"; };
  async function readPlugins() {
    let p;
    const LD = lockdownId();
    try {
      const d = (await gql(`query { configuration { plugins(include: ["${PLUGIN_ID}", "${LD}", "Slideshow", "Movies"]) interface { language } } }`))?.configuration;
      p = d?.plugins || {};
      uiLang.v = uiLangOf(d?.interface?.language) || uiLang.v;
    }
    catch (_) { return null; }
    const [mine, ld, ss] = await Promise.all([SD.read(p[PLUGIN_ID] || {}),
      p[LD] ? SD.overlay(LD, p[LD]) : null, p.Slideshow ? SD.overlay("Slideshow", p.Slideshow) : null]);
    const out = { ...p, [PLUGIN_ID]: mine };
    if (LD !== "Lockdown") delete out.Lockdown;
    if (ld) out.Lockdown = ld;   // read as Lockdown's whichever id held it
    if (ss) out.Slideshow = ss;
    return out;
  }

  // ═══ Watch-time tracker ════════════════════════════════════════════════════
  // Counts a second for each second the scene page's own player is playing:
  // not card hover previews, not a wall (O Stats counted every <video> on
  // the page, multiplied by how many played). Seconds wait in localStorage,
  // per tab, so a closed tab loses nothing, and go to Stash once a minute
  // added onto what is stored (never a whole-map overwrite).

  const TAB = Math.random().toString(36).slice(2, 10);
  const PENDING = `insightsI18nWatch:${TAB}`;
  // 2.16.0: the same seconds per scene, `{day: {id: [seconds, first ms]}}`,
  // under their own key so a tab still on 2.15 never reads this shape
  const PENDING_S = `insightsI18nWatchS:${TAB}`;

  // 2.17.3 (plan 2026-12-05, 3.6): the seconds wait in memory. Up to 2.17.2
  // both maps were written to localStorage on every second of playback (two
  // JSON writes a second for as long as a video played). Now they are
  // written when it can matter: when playback stops (the next tick), when
  // the scene changes, when the tab is hidden or the page goes away, and
  // with the once-a-minute flush, which takes them from memory. A closed or
  // navigated-away tab loses nothing, as before; only a browser that dies
  // outright can lose what was played since the last of those (under a
  // minute; it was a second).
  // Testable without a page: `store` is localStorage's setItem / removeItem.
  function watchKeeper(store, key, keyS) {
    let pending = {}, pendingS = {}, dirty = false, last = null;
    const save = () => {
      if (!dirty) return false;
      try { store.setItem(key, JSON.stringify(pending)); store.setItem(keyS, JSON.stringify(pendingS)); dirty = false; return true; }
      catch (_) { return false; }                      // kept in memory; the next save tries again
    };
    return {
      // one second of playback, on scene `id` ("" off a scene page)
      tick(id, now) {
        const sid = id ? String(id) : "";
        if (last !== null && sid !== last) save();     // the scene changed: the one before is on disk
        last = sid;
        const k = dayKey(now);
        pending[k] = (pending[k] || 0) + 1;
        if (id) {
          const d = pendingS[k] || (pendingS[k] = {});
          const was = d[id] || [0, now];
          d[id] = [was[0] + 1, was[1]];
        }
        dirty = true;
      },
      save,
      // for the flush: this tab's seconds, out of memory; its stored copy
      // goes (the same seconds, never added a second time)
      take() {
        const out = { batch: pending, batchS: pendingS };
        pending = {}; pendingS = {}; dirty = false;
        try { store.removeItem(key); store.removeItem(keyS); } catch (_) {}
        return out;
      },
      // a flush that failed: back for the next try, and on disk at once
      putBack(batch, batchS) {
        for (const [k, n] of Object.entries(batch || {})) pending[k] = (pending[k] || 0) + n;
        pendingS = addWatchScenes(pendingS, batchS);
        dirty = true;
        save();
      },
      peek: () => ({ pending, pendingS, dirty }),
    };
  }
  const WK = watchKeeper({ setItem: (k, v) => localStorage.setItem(k, v), removeItem: (k) => localStorage.removeItem(k) }, PENDING, PENDING_S);

  function mainVideo() {
    if (!/^\/scenes\/\d+/.test(location.pathname)) return null;
    return document.querySelector("#VideoJsPlayer video, .video-js video.vjs-tech");
  }

  function trackTick() {
    const v = mainVideo();
    // 2.17.3: not playing (paused, ended, another page): what waits is written, once
    if (!v || v.paused || v.ended || v.readyState < 3 || v.playbackRate === 0) { WK.save(); return; }
    const id = (/^\/scenes\/(\d+)/.exec(location.pathname) || [])[1];
    WK.tick(id, Date.now());
  }

  // Sends this tab's seconds, and any left by tabs that closed before they
  // could (their keys are claimed by deleting them first).
  async function flushWatch() {
    const batch = {};
    let batchS = {};
    const take = (key) => {
      try {
        const v = JSON.parse(localStorage.getItem(key) || "{}");
        for (const [k, n] of Object.entries(v)) batch[k] = (batch[k] || 0) + n;
        localStorage.removeItem(key);
      } catch (_) {}
    };
    const takeS = (key) => {
      try {
        const v = JSON.parse(localStorage.getItem(key) || "{}");
        if (v && typeof v === "object") batchS = addWatchScenes(batchS, v);
        localStorage.removeItem(key);
      } catch (_) {}
    };
    // 2.17.3: this tab's own from memory (its stored copy is the same seconds)
    const mine = WK.take();
    for (const [k, n] of Object.entries(mine.batch)) batch[k] = (batch[k] || 0) + n;
    batchS = addWatchScenes(batchS, mine.batchS);
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && key.startsWith("insightsI18nWatch:") && key !== PENDING && orphan(key)) take(key);
        else if (key && key.startsWith("insightsI18nWatchS:") && key !== PENDING_S && orphan(key)) takeS(key);
      }
    } catch (_) {}
    if (!Object.keys(batch).length && !Object.keys(batchS).length) return;
    try {
      await updateConfig((mine) => withWatch(mine, batch, batchS));
    } catch (e) {
      // Put it back for the next try rather than lose it.
      WK.putBack(batch, batchS);
    }
  }

  // Another tab's key is an orphan once that tab stops refreshing it.
  const ALIVE = `insightsI18nAlive:${TAB}`;
  function orphan(key) {
    const tab = key.split(":")[1];
    try { return Date.now() - (parseInt(localStorage.getItem(`insightsI18nAlive:${tab}`) || "0", 10)) > 3 * 60000; }
    catch (_) { return false; }
  }

  // ═══ Pictures (2.21.0): Stash's viewer, Slideshow and any viewer that reports ═══
  // Reports wait in memory (a batch in the stored shape), go into
  // localStorage when the tab is hidden or left (another tab sends what a
  // closed one left, as with watch time), and to Stash every 30 s, added
  // onto what is stored. One recorder for the event, window.Insights and
  // Stash's viewer.
  const PICS_PENDING = `insightsPics:${TAB}`;
  let picWait = picBatch(), picDirty = false;
  const picLast = {};
  function recordPic(detail, source) {
    const ev = picEvent(detail, source);
    if (!ev) return false;
    notePic(picWait, ev, Date.now(), picLast);
    picDirty = true;
    return true;
  }
  const saysSlideshow = (d) => !!d && typeof d === "object" && String(d.source || "").trim().toLowerCase() === "slideshow";
  // the neutral event, for any plugin's viewer; one that says Slideshow is
  // Slideshow's own event a second time
  window.addEventListener("stash:imageviewed", (e) => { const d = e && e.detail; if (!saysSlideshow(d)) recordPic(d); });
  window.addEventListener("slideshow:viewed", (e) => { const d = e && e.detail; if (d) recordPic({ imageId: d.imageId, ms: d.ms }, "slideshow"); });
  // the same as a call; whatever another plugin put on window.Insights stays
  try {
    const was = window.Insights && typeof window.Insights === "object" ? window.Insights : {};
    window.Insights = Object.freeze({ ...was, version: PLUGIN_VERSION, imageViewed: (d) => (saysSlideshow(d) ? false : recordPic(d)) });
  } catch (_) {}

  // Stash's own image page and image viewer, from the 1 s timer: while the
  // tab is shown and has focus (Slideshow's rule) and Slideshow is not open
  // over it (it reports its own). A picture is reported when another one
  // shows, when it stops being looked at, and with each 30 s send; under a
  // second is not a view.
  const SV = { id: "", gid: "", ms: 0, at: 0 };
  function stashViewTick(now) {
    const dt = SV.at ? Math.min(1000, Math.max(0, now - SV.at)) : 0;
    SV.at = now;
    let id = null, gid = "";
    const ss = window.Slideshow;
    const focused = document.hasFocus() || !!(window.IntifaceSync && window.IntifaceSync.padFocused && window.IntifaceSync.padFocused());
    if (document.visibilityState === "visible" && focused && !(ss && typeof ss.isOpen === "function" && ss.isOpen())) {
      const lb = document.querySelector(".Lightbox");
      const a = lb && lb.querySelector(".Lightbox-footer a.image-link");
      id = pictureHere(location.pathname, a ? a.getAttribute("href") : "", !!lb);
      if (id) { const g = lb && lb.querySelector(".Lightbox-footer a.image-gallery-link"); gid = galleryHere(location.pathname, g ? g.getAttribute("href") : ""); }
    }
    if ((id || "") !== SV.id) { stashViewEnd(); SV.id = id || ""; SV.gid = gid; SV.ms = 0; return; }
    if (id) SV.ms += dt;
  }
  function stashViewEnd() {
    if (SV.id && SV.ms >= PIC_STASH_MIN_MS) recordPic({ imageId: SV.id, ms: SV.ms, galleryId: SV.gid }, "stash");
    // under a second: kept for the next report of the same picture (another picture starts at 0)
    if (SV.ms >= PIC_STASH_MIN_MS || !SV.id) SV.ms = 0;
  }
  function savePics() {
    if (!picDirty) return;
    try { localStorage.setItem(PICS_PENDING, JSON.stringify(picWait)); picDirty = false; } catch (_) {}
  }
  let picsBusy = false;
  async function flushPics() {
    if (picsBusy) return;
    stashViewEnd();
    let batch = picWait;
    picWait = picBatch(); picDirty = false;
    try { localStorage.removeItem(PICS_PENDING); } catch (_) {}
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (!key || !key.startsWith("insightsPics:") || key === PICS_PENDING || !orphan(key)) continue;
        const left = parsePics(localStorage.getItem(key));
        localStorage.removeItem(key);
        if (left) batch = addPics(batch, left, Date.now(), true);
      }
    } catch (_) {}
    if (!Object.keys(batch.days || {}).length && !Object.keys(batch.img || {}).length) return;
    picsBusy = true;
    try {
      const next = await updateConfig((mine) => {
        const stored = parsePics(mine.pics);
        if (stored === null) throw new Error(tc("已保存的图片观看记录读不出来；保持原样未动", "stored picture views could not be read; left as they were"));
        return { ...mine, pics: JSON.stringify(addPics(stored, batch, Date.now())) };
      });
      const p = next && parsePics(next.pics);
      if (p) { app.pics = p; if (app.model && onStats()) render(); }
    } catch (_) {
      // back for the next try, and on disk at once, rather than lost
      picWait = addPics(picWait, batch, Date.now(), true);
      picDirty = true;
      savePics();
    } finally { picsBusy = false; }
  }

  // ═══ UI ════════════════════════════════════════════════════════════════════

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function navigate(url) {
    // React Router listens for popstate; a full reload would lose the SPA.
    history.pushState({}, "", url);
    window.dispatchEvent(new PopStateEvent("popstate", { state: {} }));
  }

  // 16px line icons. Filled shapes say so; everything else is a stroke.
  const F = 'fill="currentColor" stroke="none"';
  const ICON = {
    drop: `<path ${F} d="M8 1.5C8 1.5 3.3 6.8 3.3 10.2a4.7 4.7 0 0 0 9.4 0C12.7 6.8 8 1.5 8 1.5z"/>`,
    flame: `<path ${F} d="M8 1.5c.5 2.5 3.8 4 3.8 7.6A3.8 3.8 0 0 1 4.2 9.1c0-1.8 1-2.8 1.8-3.6.1 1.3.7 2.1 1.4 2.4C7.2 5.6 7.6 3.5 8 1.5z"/>`,
    play: `<path ${F} d="M5.5 3.8v8.4l6.5-4.2z"/>`,
    trophy: '<path d="M4.5 2.5h7v3a3.5 3.5 0 0 1-7 0zM4.5 3.5H2.5a2 2 0 0 0 2 2.5M11.5 3.5h2a2 2 0 0 1-2 2.5M8 9v2.5M5.5 13.5h5M6.5 11.5h3v2h-3z"/>',
    clock: '<circle cx="8" cy="8" r="5.8"/><path d="M8 4.8V8l2.2 1.4"/>',
    lock: '<rect x="3.5" y="7" width="9" height="6.5" rx="1.3"/><path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7"/>',
    eyeoff: '<path d="M2 8s2.2-4 6-4 6 4 6 4-2.2 4-6 4-6-4-6-4zM2.5 2.5l11 11"/><circle cx="8" cy="8" r="1.8"/>',
    star: '<path d="M8 2l1.8 3.8 4.1.5-3 2.8.8 4.1L8 11.2l-3.7 2 .8-4.1-3-2.8 4.1-.5z"/>',
    pause: '<path d="M5.5 3.5v9M10.5 3.5v9"/>',
    dropoff: '<path d="M8 1.5C8 1.5 3.3 6.8 3.3 10.2a4.7 4.7 0 0 0 9.4 0C12.7 6.8 8 1.5 8 1.5zM2.5 2.5l11 11"/>',
    heart: '<path d="M8 13.5S2.5 10.2 2.5 6.3A2.8 2.8 0 0 1 8 5a2.8 2.8 0 0 1 5.5 1.3c0 3.9-5.5 7.2-5.5 7.2z"/>',
    folder: '<path d="M2 4.5h4l1.2 1.5H14v6.5H2z"/>',
    refresh: '<path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5v2.8h-2.8"/>',
    calendar: '<rect x="2.5" y="3.5" width="11" height="10" rx="1.5"/><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3"/>',
    user: '<circle cx="8" cy="5.5" r="2.8"/><path d="M2.8 14c.6-2.8 2.7-4.3 5.2-4.3s4.6 1.5 5.2 4.3"/>',
    users: '<circle cx="6" cy="6" r="2.4"/><path d="M1.8 13.5c.5-2.3 2.2-3.6 4.2-3.6s3.7 1.3 4.2 3.6M10.5 3.8a2.4 2.4 0 0 1 0 4.5M12 9.9c1.2.5 2 1.6 2.3 3.1"/>',
    film: '<rect x="2" y="2.5" width="12" height="11" rx="1.5"/><path d="M5 2.5v11M11 2.5v11M2 6h3M2 10h3M11 6h3M11 10h3"/>',
    chip: '<rect x="4" y="4" width="8" height="8" rx="1"/><path d="M6 1.5v2.5M10 1.5v2.5M6 12v2.5M10 12v2.5M1.5 6H4M1.5 10H4M12 6h2.5M12 10h2.5"/>',
    pulse: '<path d="M1.5 8.5h3l1.5-4 3 8 1.5-4h4"/>',
    layers: '<path d="M8 2 1.8 5.2 8 8.4l6.2-3.2zM1.8 8 8 11.2 14.2 8M1.8 10.8 8 14l6.2-3.2"/>',
    disk: '<rect x="1.8" y="4" width="12.4" height="8" rx="1.5"/><path d="M4.5 9.5h4"/><circle cx="11.5" cy="9.5" r=".6"/>',
    tag: '<path d="M2 2.5h5.3l6.7 6.7-5 4.8-7-6.7z"/><circle cx="5.2" cy="5.6" r=".9"/>',
    studio: '<path d="M2.5 14V3.5l6-1.5V14M8.5 6h5v8M1.5 14h13M4.5 6h1.5M4.5 9h1.5M10.5 9h1M10.5 11.5h1"/>',
    image: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><circle cx="5.8" cy="6.5" r="1.2"/><path d="m2.5 12 3.8-3.6 2.7 2.4 2-1.8 2.5 2.4"/>',
    alert: '<path d="M8 2.2 14.3 13.3H1.7zM8 6.5v3.2M8 11.6v.1"/>',
    check: '<path d="m3 8.5 3.2 3 6.8-7"/>',
    plus: '<path d="M8 3.5v9M3.5 8h9"/>',
    copy: '<rect x="5" y="5" width="8.5" height="8.5" rx="1.5"/><path d="M3 10.5V3.8c0-.5.3-.8.8-.8h6.7"/>',
    up: '<path d="M8 13.5V3M3.5 7.5 8 3l4.5 4.5"/>',
    box: '<path d="M2 5 8 2l6 3v6.5L8 14.5 2 11.5zM2 5l6 3 6-3M8 8v6.5"/>',
    globe: '<circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2c1.8 1.7 2.7 3.7 2.7 6S9.8 12.3 8 14C6.2 12.3 5.3 10.3 5.3 8S6.2 3.7 8 2z"/>',
    link: '<path d="M6.8 9.2a2.8 2.8 0 0 0 4 0l2-2a2.8 2.8 0 0 0-4-4l-.8.8M9.2 6.8a2.8 2.8 0 0 0-4 0l-2 2a2.8 2.8 0 0 0 4 4l.8-.8"/>',
    spark: '<path d="M8 1.8 9.4 6.6 14.2 8 9.4 9.4 8 14.2 6.6 9.4 1.8 8l4.8-1.4z"/>',
    trend: '<path d="M1.5 12 6 7.5l3 3 5.5-6M10.5 4.5h4v4"/>',
    list: '<path d="M5.5 4h8M5.5 8h8M5.5 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01"/>',
    gauge: '<path d="M2.5 11.5a5.5 5.5 0 1 1 11 0M8 11.5l3-4"/>',
    audio: '<path d="M2.5 6v4h2.5l3.5 3V3L5 6zM11 5.5a3.5 3.5 0 0 1 0 5M12.8 3.8a6 6 0 0 1 0 8.4"/>',
    frame: '<path d="M2 5.5V3h2.5M11.5 3H14v2.5M14 10.5V13h-2.5M4.5 13H2v-2.5"/>',
    expand: '<path d="M3 6.5V3h3.5M13 6.5V3H9.5M3 9.5V13h3.5M13 9.5V13H9.5"/>',
    ruler: '<path d="M2 10.5 10.5 2 14 5.5 5.5 14zM5 7.5l1.5 1.5M7 5.5l1 1M9 3.5l1.5 1.5M3 9.5l1 1"/>',
    arrow: '<path d="M3 8h10M9 4l4 4-4 4"/>',
    // 2.15.3: the earlier / later and back glyphs as line icons
    back: '<path d="M13 8H3M7 4 3 8l4 4"/>',
    left: '<path d="M10 3.5 5.5 8l4.5 4.5"/>',
    right: '<path d="M6 3.5l4.5 4.5L6 12.5"/>',
    search: '<circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3.5 3.5"/>',
    // 2.17.4 (plan 2026-12-05): the Settings tab's cog, Performers Toolkit's
    cog: '<circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.7M8 12.5v1.7M1.8 8h1.7M12.5 8h1.7M3.6 3.6l1.2 1.2M11.2 11.2l1.2 1.2M3.6 12.4l1.2-1.2M11.2 4.8l1.2-1.2"/>',
    movie: '<rect x="2" y="6.5" width="12" height="7" rx="1.2"/><path d="m2.2 6.3 11-3 .6 2.1-11 3zM5.6 4.4l1.5 2.3M9.2 3.4l1.5 2.3"/>',
    flag: '<path d="M3.5 14.5V2M3.5 2.5h8.5l-2 3 2 3H3.5"/>',
    gap: '<rect x="2" y="4.5" width="3" height="7" rx=".8"/><rect x="11" y="4.5" width="3" height="7" rx=".8"/><path d="M6.8 8h.4M8.8 8h.4"/>',
  };
  const ic = (name, cls = "") => `<svg class="ins-ic ${cls}" viewBox="0 0 16 16" aria-hidden="true">${ICON[name] || ""}</svg>`;

  // Flexoki (Steph Ango's ink-and-paper palette), dark. Each tab has its
  // own accent; cards are raised (lit top edge, shadow below), data wells
  // are sunk (dark top edge, inner shadow), so the page reads in layers.
  // ═══ Theme tokens (suiteTheme) ═════════════════════════════════════════════
  // The suite's colours, taken from whatever theme Stash shows (docs/THEME.md
  // "Theme tokens", MAINTENANCE §4.25). With the Flexoki theme plugin on, the
  // tokens are Flexoki's exact values, so nothing changes for its users.
  // Without it they are worked out from the page: its background, a card,
  // the text, muted text and the primary button, so panels sit in Stash's
  // own dark look, a light theme or custom CSS. Colours that mean something
  // (green done, red delete, yellow warning, blue O's and links, the codec
  // and resolution tints) keep their Flexoki hue and are made lighter or
  // darker until they read there: 3:1 for shapes, 4.5:1 for text.
  // Copied identically into every plugin (scripts/check_shared.py); its
  // state is all in the closure.
  //   T = suiteTheme({ id, scope, extra })  scope: the plugin's root selectors
  //   T.start()   writes `scope { --sx-*: ... }` once and again when the theme changes
  //   T.t         the tokens now, as "#RRGGBB" (k and the shadows are not colours)
  //   T.mode      "flexoki", "dark" or "light"
  //   T.on(fn)    fn(T) after a change, for a canvas or a colour set from JS
  //   extra(T)    more CSS the plugin works out from the tokens, rewritten with them
  //   T.parse / hex / lum / contrast / mix / fit / derive / tokensCss: the pure parts
  function suiteTheme(o) {
    o = o || {};
    // Flexoki dark as the plugins have always used it (docs/THEME.md); the
    // plugins' muted text is #878580, not the theme plugin's #9F9D96 (grey)
    const FLEX = {
      bg: "#100F0F", bg2: "#1C1B1A", ui: "#282726", ui2: "#343331", ui3: "#403E3C", raise: "#2D2C2A", edge: "#48463F",
      line: "#0D0C0C", line2: "#0B0A0A", deep: "#000000", slab: "#232120",
      tx3: "#575653", tx2b: "#6F6E69", tx2: "#878580", tx1b: "#B7B5AC", tx: "#CECDC3", hi: "#E6E4D9", grey: "#9F9D96",
      paper: "#FFFCF0", on: "#100F0F", acc: "#DA702C", "acc-tx": "#100F0F",
    };
    // each hue: [base 400, pressed 600, text 300, tint 200, deep 700]
    const HUES = {
      re: ["#D14D41", "#AF3029", "#E8705F", "#F89A8A", "#942822"], or: ["#DA702C", "#BC5215", "#EC8B49", "#F9AE77", "#9D4310"],
      ye: ["#D0A215", "#AD8301", "#DFB431", "#ECCB60", "#8E6B01"], gr: ["#879A39", "#66800B", "#A9BA5A", "#BEC97E", "#536907"],
      cy: ["#3AA99F", "#24837B", "#5ABDAC", "#87D3C3", "#1C6C66"], bl: ["#4385BE", "#205EA6", "#66A0C8", "#92BFDB", "#1A4F8C"],
      pu: ["#8B7EC8", "#5E409D", "#A699D0", "#C4B9E0", "#4F3685"], ma: ["#CE5D97", "#A02F6F", "#E47DA8", "#F4A4C2", "#87285E"],
    };
    Object.keys(HUES).forEach((h) => { const v = HUES[h]; FLEX[h] = v[0]; FLEX[h + "-d"] = v[1]; FLEX[h + "-tx"] = v[2]; FLEX[h + "-l"] = v[3]; });
    // Stash's own dark look, for when nothing can be read
    const STASH = { bg: "#202B33", surface: "#30404D", text: "#F5F8FA", muted: "#BFCCD6", primary: "#137CBD" };
    const SHADOW = (k) => {
      const a = (x) => "rgba(0,0,0," + +(x * k).toFixed(3) + ")";
      return { sh: "0 1px 0 " + a(0.7) + ", 0 12px 24px -10px " + a(0.65), float: "0 1px 0 " + a(0.7) + ", 0 20px 50px -12px " + a(0.75),
               well: "inset 0 2px 5px " + a(0.5) };
    };

    // "#abc", "#aabbcc(dd)", rgb()/rgba() in either syntax, color(srgb ...),
    // "transparent": [r, g, b, a] with r g b 0..255, or null
    function parse(s) {
      if (Array.isArray(s)) return s;
      s = String(s || "").trim().toLowerCase();
      if (s === "transparent") return [0, 0, 0, 0];
      let m = /^#([0-9a-f]{3,8})$/.exec(s);
      if (m) {
        let h = m[1];
        if (h.length === 3 || h.length === 4) h = h.split("").map((c) => c + c).join("");
        if (h.length !== 6 && h.length !== 8) return null;
        const n = (i) => parseInt(h.slice(i, i + 2), 16);
        return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
      }
      m = /^rgba?\(([^)]*)\)$/.exec(s);
      if (m) {
        const p = m[1].split(/[\s,/]+/).filter(Boolean);
        if (p.length < 3) return null;
        const ch = (v) => (/%$/.test(v) ? parseFloat(v) * 2.55 : parseFloat(v));
        const al = p[3] === undefined ? 1 : /%$/.test(p[3]) ? parseFloat(p[3]) / 100 : parseFloat(p[3]);
        const out = [ch(p[0]), ch(p[1]), ch(p[2]), al];
        return out.some((x) => isNaN(x)) ? null : out;
      }
      m = /^color\(srgb\s+([^)]*)\)$/.exec(s);
      if (m) {
        const p = m[1].split(/[\s/]+/).filter(Boolean).map(parseFloat);
        return p.length >= 3 && !p.some(isNaN) ? [p[0] * 255, p[1] * 255, p[2] * 255, p[3] === undefined ? 1 : p[3]] : null;
      }
      return null;
    }
    const clamp = (x) => Math.max(0, Math.min(255, Math.round(x)));
    const hex = (c) => { c = parse(c); return c ? "#" + c.slice(0, 3).map((x) => clamp(x).toString(16).padStart(2, "0")).join("").toUpperCase() : null; };
    // c with alpha laid over an opaque base
    const over = (c, base) => { c = parse(c); base = parse(base); const a = c[3]; return [0, 1, 2].map((i) => c[i] * a + base[i] * (1 - a)).concat(1); };
    // a weight w of b mixed into a (w 0 is a), as color-mix in srgb
    const mix = (a, b, w) => { a = parse(a); b = parse(b); return hex([0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * w)); };
    function lum(c) {
      c = parse(c);
      const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    }
    const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    // c moved toward white (on a dark page) or black (on a light one) in 4%
    // steps until it reaches `ratio` against every colour in `against`
    function fit(c, against, ratio, dark) {
      const to = dark ? "#FFFFFF" : "#000000", worst = (x) => Math.min.apply(null, against.map((b) => contrast(x, b)));
      let out = hex(c);
      for (let i = 1; i <= 25 && worst(out) < ratio; i++) out = mix(c, to, i * 0.04);
      return out;
    }

    // tokens from samples of the page ({ bg, surface, text, muted, border,
    // primary }, any CSS colour; missing ones fall back to Stash's dark look)
    function derive(s) {
      s = s || {};
      const pick = (v, d) => { const c = parse(v); return c && c[3] > 0 ? c : parse(d); };
      const bg = hex(over(pick(s.bg, STASH.bg), "#000000"));
      let tx = hex(over(pick(s.text, STASH.text), bg));
      const dark = lum(bg) < lum(tx) || (lum(bg) < 0.18 && contrast(bg, tx) < 3);
      if (contrast(tx, bg) < 4.5) tx = dark ? "#F5F8FA" : "#1C2127";
      let ui = hex(over(pick(s.surface, parse(s.bg) ? bg : STASH.surface), bg));
      // a card no different from the page (or wildly different) still needs a raised step
      if (contrast(ui, bg) < 1.04 || contrast(ui, bg) > 3 || (dark ? lum(ui) < lum(bg) : false)) ui = mix(bg, tx, dark ? 0.07 : 0.035);
      if (!dark && contrast(ui, bg) < 1.04) ui = bg;
      const t = { bg, ui, tx };
      t.bg2 = dark ? mix(bg, ui, 0.5) : mix(ui, tx, 0.04);
      t.ui2 = mix(ui, tx, dark ? 0.075 : 0.06);
      t.ui3 = mix(ui, tx, dark ? 0.145 : 0.13);
      const bd = parse(s.border);
      if (bd && bd[3] > 0) { const b = hex(over(bd, ui)), r = contrast(b, ui); if (r > 1.1 && r < 3) t.ui3 = b; }
      t.raise = dark ? mix(ui, tx, 0.03) : mix(ui, "#FFFFFF", 0.5);
      t.edge = dark ? mix(ui, tx, 0.19) : mix(ui, "#FFFFFF", 0.7);
      t.line = dark ? mix(bg, "#000000", 0.19) : mix(ui, tx, 0.2);
      t.line2 = dark ? mix(bg, "#000000", 0.31) : mix(ui, tx, 0.22);
      t.deep = dark ? "#000000" : mix(ui, tx, 0.25);
      t.slab = dark ? mix(bg, tx, 0.07) : mix(bg, tx, 0.1);
      t.hi = mix(tx, dark ? "#FFFFFF" : "#000000", 0.45);
      t.tx1b = mix(tx, ui, 0.14);
      const mu = parse(s.muted);
      let tx2 = mix(tx, ui, 0.43);
      if (mu && mu[3] > 0) { const m = hex(over(mu, ui)); if (contrast(m, ui) < contrast(tx, ui) * 0.92) tx2 = m; }
      t.tx2 = fit(tx2, [ui, bg], 4.5, dark);
      t.tx2b = mix(tx, ui, 0.57);
      t.tx3 = mix(tx, ui, 0.66);
      t.grey = fit(mix(tx, ui, 0.3), [ui, bg], 4.5, dark);
      t.paper = FLEX.paper;
      // text on a filled meaning colour: dark ink on Flexoki's 400s, white on the darker light-theme ones
      t.on = dark ? mix(bg, "#000000", 0.4) : "#FFFFFF";
      Object.keys(HUES).forEach((h) => {
        const v = HUES[h];
        t[h] = fit(dark ? v[0] : v[1], [ui, bg], 3, dark);
        t[h + "-d"] = dark ? v[1] : mix(t[h], "#000000", 0.2);
        t[h + "-tx"] = fit(dark ? v[2] : v[1], [ui, bg], 4.5, dark);
        t[h + "-l"] = fit(dark ? v[3] : v[4], [ui, bg], 4.5, dark);
      });
      const pr = parse(s.primary);
      t.acc = pr && pr[3] > 0 ? fit(hex(over(pr, ui)), [ui], 3, dark) : t.or;
      t["acc-tx"] = contrast(t.acc, "#FFFFFF") >= contrast(t.acc, t.on) ? "#FFFFFF" : t.on;
      return t;
    }

    // the CSS for a token set: scope { --sx-name: value; ... }
    function tokensCss(t, mode, scope) {
      const k = mode === "light" ? 0.3 : 1, sh = SHADOW(k);
      const lines = Object.keys(t).map((n) => "--sx-" + n + ": " + t[n] + ";");
      lines.push("--sx-k: " + k + ";", "--sx-sh: " + sh.sh + ";", "--sx-float: " + sh.float + ";", "--sx-well: " + sh.well + ";",
                 "--sx-scheme: " + (mode === "light" ? "light" : "dark") + ";");
      return (scope || ":root") + " {\n  " + lines.join("\n  ") + "\n}";
    }

    // See-through panels (2026-10-25, a forum request: a theme with a slideshow
    // of background pictures, covered by the plugins' solid panels). One
    // switch for the whole suite, read from the page: <html data-sx-glass>
    // (Suite Data's setting "See-through panels" sets it) or, without it, the
    // CSS property --sx-glass on <html> (a theme or Stash's Custom CSS:
    // `:root { --sx-glass: 1; }`). Off, absent or 0: nothing changes. On: the
    // surfaces (bg, bg2, slab, ui, raise) are the same colours at that
    // opacity, so the page shows through every panel without a plugin doing
    // anything; text is lifted until it reads 4.5:1 on a panel laid over a
    // mid-grey picture, with a soft shadow for brighter ones; anything with a
    // floating role (dialog, tooltip, menu, listbox, status, alert) or a
    // navigation role (a bar that sticks over the content as it scrolls) keeps
    // solid surfaces, so a popup never shows the page through it.
    //   value: on / 1 / true (GLASS_A), an opacity (0.6 or 60%), off / 0
    const GLASS_A = 0.65, GLASS_KEYS = ["bg", "bg2", "slab", "ui", "raise"];
    const GLASS_TEXT = ["tx", "tx1b", "tx2", "grey", "hi"].concat(Object.keys(HUES).map((h) => h + "-tx"));
    const GLASS_SOLID = '[role="dialog"], [role="alertdialog"], [role="tooltip"], [role="menu"], [role="listbox"], [role="status"], [role="alert"], [role="navigation"]';
    function glassAlpha(v) {
      const s = String(v == null ? "" : v).trim().toLowerCase().replace(/^["']|["']$/g, "");
      if (!s || /^(0|off|no|none|false)$/.test(s)) return 0;
      if (/^(1|on|yes|true)$/.test(s)) return GLASS_A;
      let n = parseFloat(s);
      if (!isFinite(n) || n <= 0) return 0;
      if (/%$/.test(s) || n > 1) n /= 100;
      return Math.round(Math.min(0.95, Math.max(0.35, n)) * 100) / 100;
    }
    // the tokens see-through at opacity a: surfaces as rgba, text fitted against them over mid-grey
    function glassTokens(t, mode, a) {
      const g = Object.assign({}, t), dark = mode !== "light";
      const behind = (k) => hex(over(parse(t[k]).slice(0, 3).concat(a), "#808080"));
      const against = [behind("bg"), behind("ui")];
      GLASS_TEXT.forEach((k) => { if (t[k]) g[k] = fit(t[k], against, 4.5, dark); });
      GLASS_KEYS.forEach((k) => { const c = parse(t[k]); if (c) g[k] = "rgba(" + c.slice(0, 3).map(clamp).join(", ") + ", " + a + ")"; });
      return g;
    }
    function glassCss(t, mode, scope, a) {
      const sc = scope || ":root", is = ":is(" + sc + ")", fl = ":is(" + GLASS_SOLID + ")";
      const shadow = mode === "light" ? "0 0 2px rgba(255,255,255,0.7)" : "0 1px 2px rgba(0,0,0,0.55)";
      const see = tokensCss(glassTokens(t, mode, a), mode, sc).replace(/\n\}$/, "\n  --sx-glass: " + a + ";\n  text-shadow: " + shadow + ";\n}");
      const solid = tokensCss(t, mode, is + fl + ", " + is + " " + fl + ", " + fl + " " + is).replace(/\n\}$/, "\n  text-shadow: none;\n}");
      return see + "\n" + solid;
    }
    // the switch as the page has it now (0 when off)
    function glassOf() {
      try {
        const h = document.documentElement, at = h.getAttribute ? h.getAttribute("data-sx-glass") : null;
        return glassAlpha(at != null && at !== "" ? at : getComputedStyle(h).getPropertyValue("--sx-glass"));
      } catch (_) { return 0; }
    }

    const T = { t: Object.assign({}, FLEX), mode: "flexoki", glass: 0, FLEX, HUES, STASH, parse, hex, over, mix, lum, contrast, fit, derive, tokensCss, glassAlpha, glassTokens, glassCss, GLASS_A };
    const subs = [];
    let el = null, timer = 0, started = false, css = "";
    T.on = (fn) => { subs.push(fn); return T; };

    // Flexoki's stylesheet defines --fx-bg on <html>; its accent setting is --fx-acc
    function flexokiOn() {
      try { return !!getComputedStyle(document.documentElement).getPropertyValue("--fx-bg").trim(); } catch (_) { return false; }
    }
    // what the page looks like: probes with Stash's (Bootstrap's) classes, so
    // a theme that styles them is read even where no card is on screen
    function sample() {
      const out = {};
      const cs = (e) => getComputedStyle(e);
      const b = document.body, h = document.documentElement;
      const hb = parse(cs(h).backgroundColor), bb = b ? parse(cs(b).backgroundColor) : null;
      let page = hb && hb[3] > 0 ? over(hb, STASH.bg) : null;
      if (bb && bb[3] > 0) page = over(bb, page || STASH.bg);
      if (page) out.bg = page;
      if (b) out.text = cs(b).color;
      if (!b) return out;
      const box = document.createElement("div");
      box.setAttribute("aria-hidden", "true");
      box.style.cssText = "position:absolute;left:-9999px;top:0;width:10px;height:10px;visibility:hidden;pointer-events:none";
      box.innerHTML = '<div class="card"><span class="text-muted">x</span><button type="button" class="btn btn-primary">x</button></div>';
      b.appendChild(box);
      try {
        const card = box.firstChild, c = cs(card);
        out.surface = c.backgroundColor;
        if (parseFloat(c.borderTopWidth) > 0) out.border = c.borderTopColor;
        out.muted = cs(card.firstChild).color;
        out.primary = cs(card.lastChild).backgroundColor;
        if (c.color) out.text = c.color;
      } finally { box.remove(); }
      return out;
    }
    function compute() {
      if (flexokiOn()) {
        const t = Object.assign({}, FLEX);
        // the accent follows the theme plugin's setting (plugins keep their own colours)
        try {
          const a = parse(getComputedStyle(document.documentElement).getPropertyValue("--fx-acc").trim());
          if (a) t.acc = hex(a);
        } catch (_) {}
        return { t, mode: "flexoki" };
      }
      const t = derive(sample());
      return { t, mode: lum(t.bg) < lum(t.tx) ? "dark" : "light" };
    }
    function apply() {
      timer = 0;
      let r;
      try { r = compute(); } catch (e) { return; }
      const g = glassOf();
      const next = (g ? glassCss(r.t, r.mode, o.scope, g) : tokensCss(r.t, r.mode, o.scope)) + (o.extra ? "\n" + o.extra({ t: r.t, mode: r.mode, mix, fit, contrast }) : "");
      T.t = r.t; T.mode = r.mode; T.glass = g;
      if (next === css && el && el.isConnected) return;
      css = next;
      if (!el || !el.isConnected) {
        el = document.getElementById((o.id || "suite") + "-sx") || document.createElement("style");
        el.id = (o.id || "suite") + "-sx";
        document.head.appendChild(el);
      }
      el.textContent = css;
      subs.forEach((fn) => { try { fn(T); } catch (_) {} });
    }
    const soon = () => { if (!timer) timer = setTimeout(apply, 120); };
    T.refresh = apply;
    T.start = () => {
      if (started) return T;
      started = true;
      apply();
      try {
        // a theme arrives as a stylesheet (Stash adds plugin CSS as <link>s,
        // so also wait for each one to load), a class or style on <html> or
        // <body>, or the system's light/dark switch
        const watchLink = (n) => { if (n && n.tagName === "LINK") n.addEventListener("load", soon, { once: true }); };
        const mo = new MutationObserver((list) => {
          for (const m of list) {
            if (m.target === el || (el && el.contains(m.target))) continue;
            if (m.addedNodes) m.addedNodes.forEach(watchLink);
            soon();
          }
        });
        mo.observe(document.head, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled", "media", "href", "rel"] });
        mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme", "data-bs-theme", "data-fx-accent", "data-sx-glass"] });
        if (document.body) mo.observe(document.body, { attributes: true, attributeFilter: ["class", "style", "data-theme", "data-bs-theme"] });
        document.querySelectorAll('link[rel~="stylesheet"]').forEach((n) => { if (!n.sheet) watchLink(n); });
        const mq = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)");
        if (mq && mq.addEventListener) mq.addEventListener("change", soon);
      } catch (_) {}
      return T;
    };
    return T;
  }

  // ── suiteSettings: the Settings tab's settings cards (shared) ─────────────
  // The same function, character for character, in every toolkit page that
  // has a Settings tab (scripts/check_shared.py compares the copies; the
  // master is scripts/suite_settings.js). 2026-12-05, the user: "show the
  // settings tab into each toolkit the way it is now set up as a tab in
  // performer's toolkit ... all should look the same and be the last tab in
  // each toolkit. with a Cog icon". It draws the settings a plugin declares
  // in its .yml (the very values of Stash's Settings > Plugins) as Performers
  // Toolkit's Settings tab draws its own: cards of rows, a switch, a choice or
  // a box each, saved as soon as they change.
  // o: { id, name, groups: [{ title, icon, c, items: [{ k, label, hint,
  //   type: "switch" (default) | "text" | "number" | "choice", inv (the switch
  //   shows the opposite of the stored true, for "hide..." settings), ph,
  //   opts: [[value, label]] (the first is the default), min, max, secret
  //   (a text that is never put back on the page, an API key: the box stays
  //   empty with "Saved" in it; what is typed replaces it, an empty box keeps
  //   it) }] }],
  //   read: () => Promise<map>, update: (fn) => Promise<map>  (the plugin's
  //   own, read-change-write, every other key kept), toast: (text, kind),
  //   changed: (key, value, map) optional }
  // Returns { mount(el), html(), forget(), cog }: html() is put where the cards
  // go, mount(el) on the element that holds it after every draw of the page.
  function suiteSettings(o) {
    const SS_VER = 1;
    const ICONS = {
      cog: '<circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.7M8 12.5v1.7M1.8 8h1.7M12.5 8h1.7M3.6 3.6l1.2 1.2M11.2 11.2l1.2 1.2M3.6 12.4l1.2-1.2M11.2 4.8l1.2-1.2"/>',
      eye: '<path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.8"/>',
      key: '<circle cx="5" cy="10.5" r="2.6"/><path d="M7 8.6l6-6M11 4.6l1.6 1.6M9.4 6.2l1.2 1.2"/>',
      folder: '<path d="M1.8 4.2c0-.7.5-1.2 1.2-1.2h3l1.4 1.6h5.6c.7 0 1.2.5 1.2 1.2v6c0 .7-.5 1.2-1.2 1.2H3c-.7 0-1.2-.5-1.2-1.2z"/>',
      keys: '<rect x="1.5" y="4" width="13" height="8" rx="1.5"/><path d="M4 6.5h.01M6.5 6.5h.01M9 6.5h.01M11.5 6.5h.01M5 9.5h6"/>',
      page: '<rect x="2.5" y="1.8" width="11" height="12.4" rx="1.5"/><path d="M5 5h6M5 7.8h6M5 10.6h3.5"/>',
      clock: '<circle cx="8" cy="8" r="6.2"/><path d="M8 4.6V8l2.3 1.5"/>',
      look: '<circle cx="8" cy="8" r="6.2"/><path d="M8 1.8v12.4"/><path d="M8 4.5a3.5 3.5 0 0 1 0 7" fill="currentColor"/>'
    };
    const S = { map: null, err: "", busy: false, el: null };
    const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const svg = (n) => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ICONS.cog}</svg>`;
    const kind = (it) => it.type || "switch";
    const item = (k) => { for (const g of o.groups) for (const it of g.items) if (it.k === k) return it; return null; };
    // what a stored map means for one row
    function value(it, m) {
      const v = (m || {})[it.k], t = kind(it);
      if (t === "text") return it.secret ? "" : v == null ? "" : String(v);
      if (t === "number") return v == null || v === "" || !isFinite(+v) ? "" : String(+v);
      if (t === "choice") { const s = v == null ? "" : String(v); return it.opts.some((x) => x[0] === s) ? s : it.opts[0][0]; }
      const on = v === true || v === "true";
      return it.inv ? !on : on;
    }
    // what is stored for a value shown (undefined: the key is removed, Stash's "blank")
    function stored(it, val) {
      const t = kind(it);
      if (t === "text") { const s = String(val == null ? "" : val).trim(); return s ? s : undefined; }
      if (t === "number") {
        const s = String(val == null ? "" : val).trim();
        if (!s) return undefined;
        let n = Number(s);
        if (!isFinite(n)) throw new Error(tc(`「${s}」不是数字`, `"${s}" is not a number`));
        if (it.min != null) n = Math.max(it.min, n);
        if (it.max != null) n = Math.min(it.max, n);
        return n;
      }
      if (t === "choice") return val === it.opts[0][0] && it.opts[0][0] === "" ? undefined : String(val);
      return it.inv ? !val : !!val;
    }
    function row(it, m) {
      const t = kind(it), val = value(it, m), lid = `sxs-${esc(o.id)}-${esc(it.k)}`;
      const has = it.secret && m && m[it.k] != null && String(m[it.k]).trim() !== "";
      const lab = `<span class="sxs-l"><b id="${lid}">${esc(it.label)}</b>${it.hint ? `<span>${esc(it.hint)}</span>` : ""}</span>`;
      let c;
      if (t === "text" || t === "number")
        c = `<input class="sxs-in" type="${t === "number" ? "number" : it.secret ? "password" : "text"}"${t === "number" && it.min != null ? ` min="${it.min}"` : ""}${t === "number" && it.max != null ? ` max="${it.max}"` : ""} data-sxs-t="${esc(it.k)}" value="${esc(val)}" placeholder="${esc(has ? tc("已保存：输入新值即可替换", "Saved: type a new one to replace it") : it.ph || "")}" aria-labelledby="${lid}" spellcheck="false" autocomplete="off"${S.busy ? " disabled" : ""}>`;
      else if (t === "choice")
        c = `<span class="sxs-seg" role="group" aria-labelledby="${lid}">${it.opts.map(([v, l]) => `<button type="button" class="${val === v ? "on" : ""}" aria-pressed="${val === v}" data-sxs-c="${esc(it.k)}" data-v="${esc(v)}"${S.busy ? " disabled" : ""}>${esc(l)}</button>`).join("")}</span>`;
      else
        c = `<button type="button" class="sxs-sw${val ? " on" : ""}" role="switch" aria-checked="${!!val}" aria-labelledby="${lid}" data-sxs-s="${esc(it.k)}"${S.busy ? " disabled" : ""}><i></i></button>`;
      return `<div class="sxs-row${t === "text" || it.wide ? " sxs-wide" : ""}">${lab}${c}</div>`;
    }
    function html() {
      if (!o.groups.length) return "";
      if (S.err && !S.map) return `<div class="sxs-grid"><section class="sxs-g" style="--acc:var(--sx-re)"><div class="sxs-h"><span class="sxs-ico">${svg("cog")}</span><b role="heading" aria-level="2">${tc("设置", "Settings")}</b></div>
        <div class="sxs-row"><span class="sxs-l"><b>${tc(`未能读取：${esc(S.err)}`, `Not read: ${esc(S.err)}`)}</b><span>${tc("读取成功之前不显示任何设置，也就不会把它们覆盖掉。", "Nothing is shown until they are read, so nothing can be saved over them.")}</span></span><button type="button" class="sxs-btn" data-sxs-a="read">${tc("重新读取", "Read again")}</button></div></section></div>`;
      if (!S.map) return `<div class="sxs-grid"><section class="sxs-g"><div class="sxs-h"><span class="sxs-ico">${svg("cog")}</span><b role="heading" aria-level="2">${tc("设置", "Settings")}</b></div><div class="sxs-row"><span class="sxs-l"><span>${tc("正在读取设置…", "Reading the settings…")}</span></span></div></section></div>`;
      return `<div class="sxs-grid">${o.groups.map((g) => `<section class="sxs-g" style="--acc:var(--sx-${esc(g.c || "gr")})" aria-label="${esc(g.title)}">
        <div class="sxs-h"><span class="sxs-ico">${svg(g.icon)}</span><b role="heading" aria-level="2">${esc(g.title)}</b></div>
        <div class="sxs-rows">${g.items.map((it) => row(it, S.map)).join("")}</div></section>`).join("")}</div>
        <p class="sxs-note">${tc(`改动即保存。同样的设置也在 Stash 的 设置 &gt; 插件 &gt; ${esc(o.name)} 里。`, `Saved as you change them. The same settings are in Stash's Settings &gt; Plugins &gt; ${esc(o.name)}.`)}</p>`;
    }
    function css() {
      if (typeof document === "undefined" || !document.head) return;
      let st = document.getElementById("sxs-css");
      if (st && st.getAttribute("data-v") === String(SS_VER)) return;
      if (!st) { st = document.createElement("style"); st.id = "sxs-css"; document.head.appendChild(st); }
      st.setAttribute("data-v", String(SS_VER));
      st.textContent = [
        ".sxs-grid { column-width: 360px; column-gap: 10px; margin-bottom: 8px; }",
        ".sxs-g { display: block; break-inside: avoid; margin: 0 0 10px; padding: 12px 14px 6px; color: var(--sx-tx); --acc: var(--sx-gr);",
        "  background: linear-gradient(180deg, var(--sx-raise) 0, var(--sx-ui) 64px); border: 1px solid var(--sx-line); border-top-color: var(--sx-edge); border-radius: 12px;",
        "  box-shadow: 0 1px 0 rgba(0,0,0,calc(.7*var(--sx-k, 1))), 0 12px 24px -10px rgba(0,0,0,calc(.65*var(--sx-k, 1))); }",
        ".sxs-h { display: flex; align-items: center; gap: 10px; margin: 0 0 4px; }",
        ".sxs-h b { font-size: 14px; color: var(--sx-hi); }",
        ".sxs-ico { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border-radius: 8px; color: var(--acc); background: color-mix(in srgb, var(--acc) 16%, var(--sx-ui)); }",
        ".sxs-rows { display: flex; flex-direction: column; min-width: 0; }",
        ".sxs-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 14px; padding: 10px 0; border-top: 1px solid var(--sx-ui); }",
        ".sxs-rows > .sxs-row:first-child { border-top: 0; }",
        ".sxs-row.sxs-wide > .sxs-l { flex: 1 1 100%; }",
        ".sxs-l { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 160px; }",
        ".sxs-l b { font-weight: 500; color: var(--sx-tx1b, var(--sx-tx)); font-size: 13px; }",
        ".sxs-l span { color: var(--sx-tx2); font-size: 12px; }",
        ".sxs-in { flex: 1 1 100%; min-width: 0; box-sizing: border-box; background: var(--sx-bg2); color: var(--sx-hi); border: 1px solid var(--sx-deep); border-bottom-color: var(--sx-ui2); border-radius: 8px;",
        "  padding: 5px 9px; font: inherit; font-size: 13px; box-shadow: inset 0 2px 5px rgba(0,0,0,calc(.5*var(--sx-k, 1))); }",
        ".sxs-in[type=number] { flex: 0 0 120px; }",
        ".sxs-in:focus-visible { outline: 2px solid var(--sx-bl); outline-offset: 1px; }",
        ".sxs-seg { display: inline-flex; flex-wrap: wrap; max-width: 100%; padding: 3px; gap: 2px; background: var(--sx-bg2); border: 1px solid var(--sx-deep); border-bottom-color: var(--sx-ui2); border-radius: 10px; }",
        ".sxs-seg button { background: none; border: 1px solid transparent; color: var(--sx-tx1b, var(--sx-tx)); font: inherit; font-size: 13px; padding: 4px 10px; border-radius: 8px; cursor: pointer; white-space: nowrap; }",
        ".sxs-seg button:hover { color: var(--sx-hi); }",
        ".sxs-seg button.on { color: var(--sx-hi); background: color-mix(in srgb, var(--sx-bl) 22%, var(--sx-ui2)); border-color: color-mix(in srgb, var(--sx-bl) 50%, transparent); }",
        ".sxs-sw { flex: none; width: 40px; height: 24px; padding: 0; border: 0; border-radius: 12px; background: var(--sx-ui3); position: relative; cursor: pointer; }",
        ".sxs-sw i { position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%; background: var(--sx-tx2); transition: left .15s ease, background .15s ease; }",
        ".sxs-sw.on { background: var(--acc); }",
        ".sxs-sw.on i { left: 19px; background: var(--sx-paper); }",
        ".sxs-sw:disabled, .sxs-seg button:disabled { cursor: default; opacity: .6; }",
        ".sxs-sw:focus-visible, .sxs-seg button:focus-visible, .sxs-btn:focus-visible { outline: 2px solid var(--sx-bl); outline-offset: 2px; }",
        ".sxs-btn { flex: none; font: inherit; font-size: 13px; color: var(--sx-tx); background: var(--sx-ui2); border: 1px solid var(--sx-line); border-top-color: var(--sx-edge); border-radius: 8px; padding: 5px 12px; cursor: pointer; }",
        ".sxs-note { margin: 0 0 12px; color: var(--sx-tx2); font-size: 12px; }",
        "@media (prefers-reduced-motion: reduce) { .sxs-sw i { transition: none; } }"
      ].join("\n");
    }
    // redraws only the cards; the control that had the focus gets it back
    function draw() {
      const el = S.el;
      if (!el || !el.isConnected) return;
      const a = typeof document !== "undefined" ? document.activeElement : null;
      const at = a && el.contains(a) && a.dataset ? ["sxsS", "sxsC", "sxsT"].map((k) => [k, a.dataset[k]]).find((x) => x[1] != null) : null;
      const v = at && at[0] === "sxsC" ? a.dataset.v : null;
      el.innerHTML = html();
      if (at) {
        const b = Array.from(el.querySelectorAll("button, input")).find((x) => x.dataset[at[0]] === at[1] && (v == null || x.dataset.v === v));
        if (b && b.focus) b.focus({ preventScroll: true });
      }
    }
    async function load() {
      if (S.busy) return;
      S.busy = true; S.err = ""; draw();
      try { const m = await o.read(); S.map = m && typeof m === "object" ? { ...m } : {}; }
      catch (e) { S.err = (e && e.message) || String(e); }
      S.busy = false; draw();
    }
    async function save(it, val) {
      if (S.busy || !S.map) return;
      let v;
      try { v = stored(it, val); } catch (e) { o.toast(tc(`未保存：${e.message}`, `Not saved: ${e.message}`), "error"); draw(); return; }
      S.busy = true; draw();
      try {
        const m = await o.update((cur) => { const n = { ...(cur || {}) }; if (v === undefined) delete n[it.k]; else n[it.k] = v; return n; });
        if (m && typeof m === "object") S.map = { ...m };
        else { S.map = { ...S.map }; if (v === undefined) delete S.map[it.k]; else S.map[it.k] = v; }
        o.toast(tc("已保存", "Saved"), "done");
        if (o.changed) { try { o.changed(it.k, v, S.map); } catch (_) {} }
      } catch (e) { o.toast(tc(`未保存：${(e && e.message) || e}`, `Not saved: ${(e && e.message) || e}`), "error"); }
      S.busy = false; draw();
    }
    function onClick(ev) {
      const t = ev.target && ev.target.closest ? ev.target.closest("[data-sxs-s], [data-sxs-c], [data-sxs-a]") : null;
      if (!t || !S.el || !S.el.contains(t) || t.disabled) return;
      ev.preventDefault();
      if (t.dataset.sxsA === "read") { S.map = null; load(); return; }
      const it = item(t.dataset.sxsS || t.dataset.sxsC);
      if (!it) return;
      if (t.dataset.sxsS != null) save(it, !value(it, S.map));
      else if (t.dataset.v !== value(it, S.map)) save(it, t.dataset.v);
    }
    function onChange(ev) {
      const t = ev.target;
      if (!t || !t.dataset || t.dataset.sxsT == null) return;
      const it = item(t.dataset.sxsT);
      if (!it) return;
      if (it.secret) { if (String(t.value).trim()) save(it, t.value); return; }      // an empty box keeps the key
      if (String(t.value).trim() !== value(it, S.map)) save(it, t.value);
    }
    function onKey(ev) {
      const t = ev.target;
      if (ev.key === "Enter" && t && t.dataset && t.dataset.sxsT != null && t.blur) { ev.preventDefault(); t.blur(); }
    }
    // after every draw of the page: the cards go into el (a fresh element each time)
    function mount(el) {
      if (!el) return;
      css();
      if (S.el !== el) {
        S.el = el;
        el.addEventListener("click", onClick);
        el.addEventListener("change", onChange);
        el.addEventListener("keydown", onKey);
      }
      draw();
      if (!S.map && !S.busy && !S.err) load();
    }
    // read them again on the next mount (the tab opened again, or Read again)
    function forget() { if (!S.busy) { S.map = null; S.err = ""; } }
    return { mount, html, forget, cog: ICONS.cog, _t: { value, stored, item, S } };
  }
  // Insights draws into #insights and its one tooltip. Its own in-between
  // shades (the error box, row dividers, tinted verdicts, the calendar
  // ramps) are exact Flexoki values with Flexoki on; without it they are
  // mixed from the tokens the same way (a tint of the hue on the surface).
  const THEME = suiteTheme({ id: "insights", scope: "#insights, #ins-tip, #sx-toasts", extra: (X) => {
    const t = X.t, m = X.mix, fx = X.mode === "flexoki", light = X.mode === "light";
    const v = {
      "err-bd": fx ? "#6B2620" : m(t.ui, t.re, 0.45), "err-bg": fx ? "#2A1513" : m(t.ui, t.re, 0.12), "err-tx": fx ? "#F0C9C3" : t["re-l"],
      "div1": fx ? "#262524" : m(t.ui, light ? t.tx : t.bg, light ? 0.1 : 0.12), "div2": fx ? "#222120" : m(t.ui, light ? t.tx : t.bg, light ? 0.14 : 0.33),
      "up-bg": fx ? "#2B3016" : m(t.ui, t.gr, 0.18), "down-bg": fx ? "#3A1C19" : m(t.ui, t.re, 0.18), "warn-bg": fx ? "#3A3014" : m(t.ui, t.ye, 0.18),
    };
    Object.keys(RAMP_STEPS).forEach((k) => {
      const h = RAMP_HUE[k], steps = fx ? RAMP_STEPS[k] : [m(t.ui, t[h + "-d"], 0.3), m(t.ui, t[h + "-d"], 0.65), t[h + "-d"], t[h], t[h + "-l"]];
      steps.forEach((c, i) => { v[k + (i + 1)] = c; });
    });
    // 2.16.1 (design audit): muted text on a raised card read 3.8:1 at tx2 (2.7 at tx2b) on the
    // gradient's top; inside cards it is this one: Flexoki's grey #9F9D96 (5.1:1 on the raise), or tx2
    // fitted to 4.5:1 against the raise, the card and ui2 in another theme. With see-through panels on
    // the suite has lifted tx2 for the picture behind already, so that one is kept. The suite token is unchanged.
    v["tx2r"] = insGlassOn() ? "var(--sx-tx2)" : fx ? "#9F9D96" : X.fit(t.tx2, [t.raise, t.ui, t.ui2], 4.5, X.contrast(t.bg, "#FFFFFF") > X.contrast(t.bg, "#000000"));
    return "#insights, #ins-tip { " + Object.keys(v).map((k) => "--ins-" + k + ": " + v[k] + ";").join(" ") + " }";
  } });
  // see-through panels on (MAINTENANCE 4.25c); the theme writes its CSS again when either changes
  function insGlassOn() {
    try { const h = document.documentElement, a = h.getAttribute("data-sx-glass"), g = a != null && a !== "" ? a : getComputedStyle(h).getPropertyValue("--sx-glass"); return parseFloat(g) > 0; } catch (_) { return false; }
  }

  function injectStyles() {
    if (document.getElementById("insights-styles")) return;
    THEME.start();
    const s = document.createElement("style");
    s.id = "insights-styles";
    s.textContent = `
#insights { --bg: var(--sx-bg); --bg2: var(--sx-bg2); --ui: var(--sx-ui); --ui2: var(--sx-ui2); --ui3: var(--sx-ui3); --tx3: var(--sx-tx3);
  /* 2.16.1 (design audit): tx2b (#6F6E69) is 3.7:1 on the slab and 2.7 on a card, so the small capitals labels take tx2 */
  --tx2b: var(--sx-tx2);
  --tx2: var(--sx-tx2); --tx1b: var(--sx-tx1b); --tx: var(--sx-tx); --hi: var(--sx-hi);
  --re: var(--sx-re); --or: var(--sx-or); --ye: var(--sx-ye); --gr: var(--sx-gr); --cy: var(--sx-cy); --bl: var(--sx-bl); --pu: var(--sx-pu); --ma: var(--sx-ma);
  --up: var(--sx-gr-tx); --down: var(--sx-re-tx); --acc: var(--ma);
  /* O's are blue across the suite (Flexoki's O badge, Lockdown); magenta up to 2.5 */
  --o: var(--sx-bl); --otx: var(--sx-bl-tx);
  max-width: 1400px; margin: 28px auto 40px; padding: 18px 18px 8px; color: var(--tx); font-size: 14px; text-align: left;
  background: var(--bg); border-radius: 16px; border: 1px solid var(--sx-deep); border-top-color: var(--sx-slab);
  box-shadow: 0 20px 50px -20px rgba(0,0,0,calc(.7*var(--sx-k))); }
#insights[data-tab="library"] { --acc: var(--or); } #insights[data-tab="files"] { --acc: var(--cy); }
#insights[data-tab="health"] { --acc: var(--ye); } #insights[data-tab="collection"] { --acc: var(--gr); }
#insights[data-tab="actions"] { --acc: var(--re); } #insights[data-tab="movies"] { --acc: var(--pu); }
#insights[data-tab="settings"] { --acc: var(--gr); }
#insights * { box-sizing: border-box; }
#insights button { font: inherit; }
#insights a { color: inherit; }
/* the suite's page head (Movies Toolkit's .mv-head): icon and title, the
   muted status line beside them, the tab strip on the right */
.ins-head { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 16px; }
.ins-title { font-size: 22px; font-weight: 700; color: var(--hi); display: flex; align-items: center; gap: 8px; letter-spacing: -.01em; }
.ins-title .ins-ic { width: 20px; height: 20px; color: var(--acc); }
.ins-tabs { display: flex; gap: 4px; flex-wrap: wrap; margin-left: auto; padding: 4px; border-radius: 10px; background: var(--bg2);
  border: 1px solid var(--sx-deep); border-bottom-color: var(--ui2); box-shadow: inset 0 2px 4px rgba(0,0,0,calc(.5*var(--sx-k))); }
.ins-tab { display: inline-flex; align-items: center; gap: 7px; background: none; border: 1px solid transparent; color: var(--tx1b);
  border-radius: 8px; padding: 6px 13px; cursor: pointer; transition: background .12s, color .12s; }
.ins-tab .ins-ic { color: var(--tc); opacity: .75; }
.ins-tab:hover { color: var(--hi); background: rgba(255,255,255,.03); }
.ins-tab.on { color: var(--hi); background: var(--ui2); background: color-mix(in srgb, var(--tc) 24%, var(--ui));
  border-color: color-mix(in srgb, var(--tc) 55%, transparent); border-bottom-color: rgba(0,0,0,calc(.6*var(--sx-k)));
  box-shadow: inset 0 1px 0 rgba(255,255,255,.08), 0 2px 6px rgba(0,0,0,calc(.4*var(--sx-k))); }
.ins-tab.on .ins-ic { opacity: 1; }
.ins-meta { color: var(--tx2); font-size: 12px; display: flex; align-items: center; gap: 8px; min-width: 0; }
/* the status line takes a row of its own when it and the buttons do not fit side by side (a phone squeezed it under them) */
.ins-meta { flex-wrap: wrap; }
.ins-meta .ins-chip { flex: none; white-space: nowrap; }
.ins-btn { display: inline-flex; align-items: center; gap: 6px; background: linear-gradient(180deg, var(--ui2), var(--ui)); color: var(--tx);
  border: 1px solid var(--sx-line2); border-top-color: var(--ui3); border-radius: 8px; padding: 5px 11px; cursor: pointer;
  box-shadow: 0 1px 2px rgba(0,0,0,calc(.5*var(--sx-k))); }
.ins-btn:hover { color: var(--hi); border-top-color: var(--tx3); }
.ins-btn:disabled { opacity: .6; cursor: default; }
.ins-btn.big { padding: 8px 16px; font-size: 14px; }
.ins-databtn .ins-ic { color: var(--bl); } .ins-databtn.warn, .ins-databtn.warn .ins-ic { color: var(--ye); }
.ins-ic { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; flex: none; }
.ins-progress { padding: 50px 0; text-align: center; color: var(--tx2); }
.ins-progress .bar { width: 260px; max-width: 80%; height: 6px; margin: 14px auto 0; background: var(--bg2); border-radius: 6px; overflow: hidden;
  box-shadow: inset 0 1px 2px rgba(0,0,0,calc(.6*var(--sx-k))); }
.ins-upd.busy { color: var(--sx-cy-tx); }
.ins-upd.busy::before { content: ""; display: inline-block; width: 7px; height: 7px; margin-right: 6px; border-radius: 50%; background: var(--cy);
  vertical-align: 1px; animation: insPulse 1s ease-in-out infinite alternate; }
@keyframes insPulse { from { opacity: .25; } to { opacity: 1; } }
.ins-progress .bar i { display: block; width: 40%; height: 100%; background: var(--acc); border-radius: 6px; animation: insSlide 1.1s ease-in-out infinite; }
@keyframes insSlide { 0% { transform: translateX(-100%); } 100% { transform: translateX(250%); } }
.ins-error { padding: 14px 16px; border: 1px solid var(--ins-err-bd); background: var(--ins-err-bg); border-radius: 10px; color: var(--ins-err-tx); }

.ins-card { position: relative; background: linear-gradient(180deg, var(--sx-raise) 0, var(--ui) 64px); border: 1px solid var(--sx-line); border-top-color: var(--sx-edge);
  border-radius: 12px; padding: 14px 16px 15px; min-width: 0; margin-bottom: 14px;
  box-shadow: 0 1px 0 rgba(0,0,0,calc(.7*var(--sx-k))), 0 12px 24px -10px rgba(0,0,0,calc(.65*var(--sx-k))); }
/* 2.16.1 (design audit): muted text inside a raised card at 4.5:1 or more (--ins-tx2r, THEME's extra) */
.ins-card { --tx2: var(--ins-tx2r); --tx2b: var(--ins-tx2r); --sx-tx2: var(--ins-tx2r); }
.ins-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(380px, 1fr)); gap: 14px; margin-bottom: 14px; }
.ins-grid3 { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 14px; margin-bottom: 14px; }
.ins-grid > .ins-card, .ins-grid3 > .ins-card, .ins-grid > div > .ins-card:last-child { margin-bottom: 0; }
.ins-ch { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 4px; }
.ins-ch b { font-size: 16px; color: var(--hi); font-weight: 600; }
.ins-ch .r { margin-left: auto; display: flex; align-items: center; gap: 6px; color: var(--tx2); font-size: 12px; flex-wrap: wrap; }
.ins-badge { width: 28px; height: 28px; border-radius: 8px; display: inline-flex; align-items: center; justify-content: center; flex: none;
  color: var(--c, var(--acc)); background: var(--ui2); background: color-mix(in srgb, var(--c, var(--acc)) 17%, var(--ui));
  border: 1px solid color-mix(in srgb, var(--c, var(--acc)) 30%, transparent); box-shadow: inset 0 1px 0 rgba(255,255,255,.07); }
.ins-sub { color: var(--tx2); font-size: 12px; margin: 0 0 12px 38px; line-height: 1.45; }
.ins-note { color: var(--tx2); font-size: 12px; margin-top: 10px; line-height: 1.5; }
.ins-oddnote { display: flex; gap: 6px; align-items: flex-start; margin: 0 0 14px; } .ins-oddnote > .ins-ic { width: 14px; height: 14px; color: var(--ye); margin-top: 2px; }
.ins-empty { color: var(--tx2); padding: 10px 0; }

.ins-hero { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 22px; align-items: center; padding: 20px 22px; }
/* 2.16.1 (design audit): the label in the hue's text step (--ck); blue 400 was 3.6:1 on the card */
.ins-hero .k { display: flex; align-items: center; gap: 7px; font-size: 12px; font-weight: 600; letter-spacing: .08em; color: var(--ck, var(--c, var(--acc))); }
.ins-hero .big { font-size: 40px; font-weight: 700; line-height: 1.05; margin: 6px 0 6px; color: var(--hi); letter-spacing: -.02em; }
.ins-hero .s { color: var(--tx1b); line-height: 1.55; max-width: 720px; }
.ins-hero .s b { color: var(--hi); font-weight: 600; }
.ins-legend2 { display: flex; flex-wrap: wrap; gap: 6px 16px; margin-top: 12px; font-size: 12px; color: var(--tx1b); }
.ins-legend2 i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 6px; vertical-align: -1px; }

.ins-tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 12px; margin-bottom: 14px; }
/* 2.20.0 (mechanical pass): no glowing bar down the left (THEME: no side stripes); the icon carries the colour, the top edge a hint of it */
.ins-tile { position: relative; overflow: hidden; padding: 12px 14px; margin: 0; border-top-color: color-mix(in srgb, var(--c, var(--sx-edge)) 55%, var(--sx-edge)); }
.ins-tile .l { display: flex; align-items: center; gap: 7px; color: var(--tx2); font-size: 12px; }
.ins-tile .l .ins-ic { color: var(--c); }
.ins-tile .v { font-size: 25px; font-weight: 700; line-height: 1.2; margin: 4px 0 2px; color: var(--hi); font-variant-numeric: tabular-nums; }
.ins-tile .s { color: var(--tx1b); font-size: 12px; }
.ins-tile .s .warn { color: var(--sx-ye-tx); }
.ins-tile.click { cursor: pointer; } .ins-tile.click:hover { border-top-color: var(--tx3); }

.ins-well { background: var(--bg2); border: 1px solid var(--sx-deep); border-bottom-color: var(--ui2); border-radius: 10px; padding: 10px 12px;
  box-shadow: inset 0 2px 5px rgba(0,0,0,calc(.5*var(--sx-k))); }
.ins-chip { background: var(--bg2); border: 1px solid var(--sx-deep); border-bottom-color: var(--ui2); color: var(--tx1b); border-radius: 8px;
  padding: 3px 10px; font-size: 12px; cursor: pointer; }
/* 2.16.1 (design audit): chips, pills, links and the tick boxes were 16-22px tall; a 24px hit area, the look unchanged */
.ins-chip, .ins-pill, .ins-go { position: relative; }
.ins-chip::before, .ins-pill::before, .ins-go::before, .ins-bx::before { content: ""; position: absolute; left: 0; right: 0; top: 50%; height: 26px; transform: translateY(-50%); }
.ins-bx::before { left: -5px; right: -5px; }
.ins-chip:hover { color: var(--hi); }
.ins-chip.on { color: var(--hi); background: color-mix(in srgb, var(--c, var(--acc)) 22%, var(--ui2)); border-color: color-mix(in srgb, var(--c, var(--acc)) 50%, transparent);
  box-shadow: inset 0 1px 0 rgba(255,255,255,.08); }
.ins-nav { background: var(--bg2); border: 1px solid var(--sx-deep); border-bottom-color: var(--ui2); color: var(--tx1b); border-radius: 8px; width: 28px; height: 26px; cursor: pointer; line-height: 1;
  display: inline-flex; align-items: center; justify-content: center; padding: 0; vertical-align: middle; }
.ins-nav .ins-ic { width: 14px; height: 14px; }
.ins-chipic { display: inline-flex; align-items: center; gap: 4px; } .ins-chipic .ins-ic { width: 12px; height: 12px; }
.ins-nav:disabled { opacity: .35; cursor: default; }

/* bar charts: every bar carries its value and its label */
.ins-chart { padding: 10px 10px 6px; }
.ins-bars { display: flex; align-items: flex-end; gap: 3px; border-bottom: 1px solid var(--ui3); }
.ins-bar { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; position: relative; }
.ins-bar i { display: block; width: 100%; max-width: 46px; border-radius: 3px 3px 0 0; background: var(--c, var(--acc)); min-height: 2px;
  box-shadow: inset 0 1px 0 rgba(255,255,255,.22), inset 0 -6px 10px -6px rgba(0,0,0,calc(.35*var(--sx-k))); transition: filter .12s; }
.ins-bar.zero i { background: var(--ui3); box-shadow: none; }
.ins-bar.hi i { background: var(--sx-ma-l); background: color-mix(in srgb, var(--c, var(--acc)) 55%, var(--sx-paper)); }
/* 2.16.1 (design audit): a click bar is at least 24px tall (a zero bar was 5px); its fill stays at the bottom */
.ins-bar.click { cursor: pointer; min-height: 24px; } .ins-bar.click:hover i { filter: brightness(1.22); }
.ins-bar em { font-style: normal; font-size: 12px; color: var(--tx1b); margin-bottom: 3px; white-space: nowrap; font-variant-numeric: tabular-nums; line-height: 1; }
.ins-bar.zero em { color: var(--tx2); }
.ins-bar.future i { background: transparent; } .ins-bar.future em { visibility: hidden; }
.ins-xl { display: flex; gap: 3px; margin-top: 5px; }
.ins-xl span { flex: 1; min-width: 0; text-align: center; font-size: 12px; color: var(--tx2); white-space: nowrap; overflow: hidden; text-overflow: clip; }
/* 2.20.0 (mechanical pass): 12px sideways (were 10px); barChart() reserves 40px for them (was 34) */
.ins-chart.dense .ins-bar em { writing-mode: vertical-rl; transform: rotate(180deg); margin-bottom: 4px; font-size: 12px; }
.ins-chart.dense .ins-xl span { writing-mode: vertical-rl; transform: rotate(180deg); height: 40px; text-align: right; font-size: 12px; overflow: visible; }

/* horizontal rows: label, bar, value */
.ins-row { display: grid; grid-template-columns: var(--lw, minmax(90px, 160px)) minmax(0, 1fr) var(--vw, 72px); gap: 10px; align-items: center;
  min-height: 30px; padding: 2px 8px; margin: 0 -8px; border-radius: 8px; font-size: 13px; }
.ins-row.has-ic { grid-template-columns: 26px var(--lw, minmax(90px, 160px)) minmax(0, 1fr) var(--vw, 72px); }
.ins-row.click { cursor: pointer; } .ins-row.click:hover { background: rgba(255,255,255,.04); }
.ins-row .l { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: flex; align-items: center; gap: 7px; min-width: 0; }
.ins-row .l span { overflow: hidden; text-overflow: ellipsis; }
.ins-row .v { text-align: right; color: var(--tx); font-variant-numeric: tabular-nums; white-space: nowrap; }
.ins-row .v small { color: var(--tx2); font-size: 12px; margin-left: 4px; }
.ins-trk { height: 9px; border-radius: 6px; background: var(--bg2); box-shadow: inset 0 1px 2px rgba(0,0,0,calc(.6*var(--sx-k))); overflow: hidden; }
.ins-trk i { display: block; height: 100%; border-radius: 6px; background: var(--c, var(--acc)); box-shadow: inset 0 1px 0 rgba(255,255,255,.2); }
.ins-dual { display: flex; flex-direction: column; gap: 3px; }
.ins-dual .ins-trk:first-child { height: 6px; } .ins-dual .ins-trk:first-child i { background: var(--tx3); box-shadow: none; }

/* the Files tab reads like a console */
.ins-con { font-family: ui-monospace, "Cascadia Mono", "SF Mono", Menlo, Consolas, monospace; font-size: 12px; }
.ins-con .ins-row { font-size: 12px; min-height: 26px; }
.ins-con .hd { display: flex; justify-content: space-between; color: var(--tx2b); letter-spacing: .08em; font-size: 12px; margin-bottom: 4px; text-transform: uppercase; }
.ins-con table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
.ins-con th, .ins-con td { padding: 4px 6px; text-align: right; font-weight: 400; white-space: nowrap; }
.ins-con th { color: var(--tx2b); font-size: 12px; letter-spacing: .06em; text-transform: uppercase; }
.ins-con td:first-child, .ins-con th:first-child { text-align: left; }
.ins-con tr + tr td { border-top: 1px solid var(--ins-div1); }
.ins-con tr.click { cursor: pointer; } .ins-con tr.click:hover td { background: rgba(255,255,255,.03); }
.ins-strip { display: flex; flex-wrap: wrap; gap: 8px 26px; margin-bottom: 14px; padding: 12px 16px; }
/* 2.16.1 (design audit): its clickable items were 19px tall; every item 24px and centred, so the line stays even */
.ins-strip > * { min-height: 24px; display: inline-flex; align-items: center; }
.ins-strip span { color: var(--tx2b); margin-right: 6px; letter-spacing: .06em; font-size: 12px; text-transform: uppercase; }
.ins-strip b { color: var(--hi); font-weight: 500; }
#insights [tabindex="0"]:focus-visible, #insights button:focus-visible { outline: 2px solid var(--sx-bl); outline-offset: 2px; border-radius: 6px; }
.ins-strip .warn b { color: var(--sx-ye-tx); }
.ins-li { display: grid; grid-template-columns: 48px minmax(0, 1fr) auto; gap: 10px; align-items: center; padding: 6px 8px; margin: 0 -8px;
  border-radius: 8px; min-height: 40px; }
.ins-li + .ins-li { border-top: 1px solid var(--ins-div2); }
.ins-li.click { cursor: pointer; } .ins-li.click:hover { background: rgba(255,255,255,.04); }
.ins-li .n { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--tx); }
.ins-li .sub { color: var(--tx2); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ins-li .v { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.ins-li.av { grid-template-columns: 36px minmax(0, 1fr) auto; }
.ins-th { width: 48px; height: 28px; border-radius: 6px; object-fit: cover; background: var(--ui2); display: block; box-shadow: 0 1px 3px rgba(0,0,0,calc(.5*var(--sx-k))); }
.ins-av { width: 32px; height: 32px; border-radius: 50%; object-fit: cover; background: var(--ui3); display: flex; align-items: center; object-position: top;
  justify-content: center; font-size: 12px; font-weight: 700; color: var(--tx); overflow: hidden; box-shadow: 0 0 0 2px var(--ui), 0 0 0 3px var(--c, var(--ui3)); }
.ins-av.sm { width: 24px; height: 24px; font-size: 12px; }
.ins-sq { width: 30px; height: 30px; border-radius: 8px; display: flex; align-items: center; justify-content: center; color: var(--c, var(--tx1b));
  background: color-mix(in srgb, var(--c, var(--tx2)) 15%, var(--bg2)); box-shadow: inset 0 1px 2px rgba(0,0,0,calc(.4*var(--sx-k))); }

.ins-lift { display: inline-block; min-width: 48px; text-align: center; padding: 2px 8px; border-radius: 6px; font-size: 12px; font-weight: 700; font-variant-numeric: tabular-nums; }
.ins-lift.up { background: var(--ins-up-bg); color: var(--up); } .ins-lift.down { background: var(--ins-down-bg); color: var(--down); }
.ins-lift.even { background: var(--ui2); color: var(--tx1b); }
/* 2.16.1: too few to tell, a plain word in the lift column */
.ins-lift.few { background: none; color: var(--tx2); font-weight: 400; }
.ins-pulls { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; margin-bottom: 14px; }
.ins-pull { padding: 10px 12px; cursor: pointer; display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 10px; align-items: center; }
.ins-pull:hover { border-bottom-color: var(--tx3); }
.ins-pull .k { color: var(--tx2b); font-size: 12px; text-transform: uppercase; letter-spacing: .07em; grid-column: 1 / -1; }
.ins-pull .n { font-size: 14px; font-weight: 600; color: var(--hi); display: flex; align-items: center; gap: 7px; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.ins-pull .d { color: var(--tx2); font-size: 12px; grid-column: 1 / -1; }
.ins-dims { display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 8px; align-items: center; }
.ins-gchips { margin: 0 0 10px; }
.ins-dims .g { color: var(--tx2b); font-size: 12px; text-transform: uppercase; letter-spacing: .07em; margin-right: 4px; min-width: 76px; }

/* 2.20.0 (mechanical pass): the calendar and heatmap cells, the legend swatches, the hub's 7px squares, the bars' tops
   and the flags keep their 2-3px: drawn marks and pictures, not surfaces (6px would make a 7-11px square a circle) */
.ins-cal { display: grid; grid-auto-flow: column; grid-template-rows: repeat(7, 1fr); gap: 3px; }
.ins-cal i { display: block; aspect-ratio: 1; border-radius: 3px; background: var(--h0); cursor: pointer; }
.ins-cal i.f { background: transparent; cursor: default; }
.ins-cal i.today { outline: 1.5px solid var(--hi); outline-offset: -1.5px; }
.ins-cal i:hover:not(.f) { outline: 1.5px solid var(--sx-bl-l); outline-offset: -1.5px; }
.ins-calm { display: grid; gap: 3px; font-size: 12px; color: var(--tx2); margin-bottom: 4px; }
.ins-calm span { white-space: nowrap; overflow: visible; }
/* 2.15.3 (IN3, audit 2026-11-10): wide things scroll inside their own box on a phone, never the page */
.ins-scroll { overflow-x: auto; scrollbar-width: thin; }
.ins-well.ins-con { overflow-x: auto; }
.ins-gw { position: relative; }
.ins-gl { position: absolute; font-size: 12px; line-height: 1; color: var(--sx-tx2); white-space: nowrap; pointer-events: none; }
.ins-calm b { color: var(--tx); font-weight: 600; margin-left: 3px; }
.ins-legend { display: flex; align-items: center; gap: 3px; font-size: 12px; color: var(--tx2); }
.ins-legend i { width: 11px; height: 11px; border-radius: 3px; display: inline-block; }
.ins-hm { display: grid; grid-template-columns: 34px repeat(24, minmax(0, 1fr)) 34px; gap: 2px; align-items: center; font-size: 12px; color: var(--tx2); }
.ins-hm i { display: block; height: 16px; border-radius: 3px; background: var(--h0); }
.ins-hm .t { text-align: right; color: var(--tx); font-variant-numeric: tabular-nums; }
.ins-hm .c { text-align: center; color: var(--tx1b); font-variant-numeric: tabular-nums; }
.ins-day { position: relative; height: 36px; margin: 10px 0 4px; }
.ins-day .axis { position: absolute; left: 0; right: 0; top: 16px; height: 4px; border-radius: 6px; background: var(--bg2); box-shadow: inset 0 1px 1px rgba(0,0,0,calc(.6*var(--sx-k))); }
.ins-day .dot { position: absolute; top: 10px; width: 16px; height: 16px; margin-left: -8px; border-radius: 50%; border: 2px solid var(--ui); cursor: pointer; }
/* 2.16.1 (design audit): a 24px hit area round each 12-16px dot */
.ins-day .dot::before { content: ""; position: absolute; left: 50%; top: 50%; width: 24px; height: 24px; transform: translate(-50%, -50%); border-radius: 50%; }
.ins-day .dot.o { background: var(--o); } .ins-day .dot.p { background: var(--cy); width: 12px; height: 12px; top: 12px; margin-left: -6px; }
.ins-hours { display: flex; justify-content: space-between; font-size: 12px; color: var(--tx2); }
.ins-stats { display: flex; gap: 22px; flex-wrap: wrap; margin: 6px 0 0 38px; }
.ins-stats span { color: var(--tx2); font-size: 12px; } .ins-stats b { display: block; color: var(--hi); font-size: 20px; font-weight: 700; }
.ins-week { display: flex; align-items: flex-end; gap: 6px; height: 112px; }
.ins-week div { width: 26px; text-align: center; font-size: 12px; color: var(--tx2); display: flex; flex-direction: column; justify-content: flex-end; height: 100%; }
.ins-week i { display: block; border-radius: 6px; background: var(--c, var(--ma)); box-shadow: inset 0 1px 0 rgba(255,255,255,.2); margin: 3px 0 4px; }
.ins-week i.z { background: var(--ui3); box-shadow: none; }
.ins-week b { color: var(--hi); font-weight: 600; }
.ins-week .today { color: var(--hi); }
.ins-ring { position: relative; flex: none; border-radius: 50%; background: var(--bg2); box-shadow: inset 0 3px 8px rgba(0,0,0,calc(.6*var(--sx-k))), 0 1px 0 rgba(255,255,255,.05); }
.ins-ring svg { position: absolute; inset: 0; }
.ins-ring .mid { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; }
.ins-ring .mid b { font-size: 26px; color: var(--hi); line-height: 1.05; }
.ins-ring .mid span { font-size: 12px; color: var(--tx2); }
.ins-notable { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; margin-bottom: 14px; }
.ins-nb { margin: 0; padding: 11px 13px; display: grid; grid-template-columns: 30px minmax(0, 1fr); gap: 2px 10px; align-items: center; }
.ins-nb .ins-sq { grid-row: span 3; align-self: start; }
.ins-nb .l { font-size: 12px; color: var(--tx2); text-transform: uppercase; letter-spacing: .06em; }
.ins-nb .v { font-size: 18px; font-weight: 700; color: var(--hi); }
.ins-nb .s { font-size: 12px; color: var(--tx1b); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ins-tm { display: flex; flex-wrap: wrap; gap: 4px; height: 168px; align-content: stretch; }
.ins-tm div { border-radius: 8px; padding: 7px 9px; font-size: 12px; color: var(--sx-on); overflow: hidden; cursor: pointer; min-width: 60px;
  box-shadow: inset 0 1px 0 rgba(255,255,255,.25), inset 0 -2px 0 rgba(0,0,0,calc(.2*var(--sx-k))); }
.ins-tm div:hover { filter: brightness(1.12); }
.ins-tm b { display: block; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ins-chk { display: grid; grid-template-columns: 30px minmax(0, 1fr) auto; gap: 12px; align-items: center; padding: 9px 8px; margin: 0 -8px; border-radius: 8px; }
.ins-chk + .ins-chk { border-top: 1px solid var(--ins-div2); }
.ins-chk.click { cursor: pointer; } .ins-chk.click:hover { background: rgba(255,255,255,.04); }
.ins-chk .n { color: var(--tx); } .ins-chk .sub { color: var(--tx2); font-size: 12px; margin-top: 1px; }
.ins-chk .v { font-variant-numeric: tabular-nums; color: var(--hi); font-weight: 600; display: flex; align-items: center; gap: 6px; }
.ins-chk .more { grid-column: 2 / -1; display: flex; flex-wrap: wrap; gap: 5px; }
.ins-pill { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: 6px; font-size: 12px; background: var(--bg2);
  border: 1px solid var(--sx-deep); border-bottom-color: var(--ui2); color: var(--tx1b); cursor: pointer; }
.ins-pill:hover { color: var(--hi); }
.ins-go { color: var(--sx-bl-tx); font-size: 12px; white-space: nowrap; display: inline-flex; align-items: center; gap: 4px; cursor: pointer; }
.ins-go .ins-ic { width: 13px; height: 13px; }
.ins-go:hover { color: var(--sx-bl-tx); }
.ins-cc { display: inline-flex; align-items: center; justify-content: center; min-width: 26px; height: 18px; padding: 0 4px; border-radius: 6px;
  background: var(--ui3); color: var(--tx); font-size: 12px; font-weight: 700; letter-spacing: .05em; flex: none; }
/* Stash positions .fi absolutely inside its own cards; ours sit in the text (!important beats Stash's own .fi rules) */
.ins-flag { position: static !important; display: inline-block !important; width: 22px !important; height: 16px !important; margin: 0 !important;
  line-height: 16px; border-radius: 3px; flex: none; background-size: cover !important; filter: none !important;
  box-shadow: 0 0 0 1px rgba(0,0,0,calc(.4*var(--sx-k))), 0 1px 2px rgba(0,0,0,calc(.4*var(--sx-k))); }
.ins-split { display: flex; height: 14px; border-radius: 8px; overflow: hidden; box-shadow: inset 0 1px 2px rgba(0,0,0,calc(.6*var(--sx-k))); margin: 4px 0 8px; }
.ins-split i { display: block; height: 100%; box-shadow: inset 0 1px 0 rgba(255,255,255,.2); }
.ins-banner { display: flex; align-items: center; gap: 12px; padding: 12px 16px; margin-bottom: 14px; --c: var(--cy); }
.ins-banner .ins-btn { margin-left: auto; }
.ins-scroll { max-height: 420px; overflow-y: auto; overflow-x: hidden; padding: 0 8px; margin: 0 -8px;
  scrollbar-width: thin; scrollbar-color: var(--ui3) transparent; }
.ins-scroll::-webkit-scrollbar { width: 8px; } .ins-scroll::-webkit-scrollbar-thumb { background: var(--ui3); border-radius: 6px; }
/* 2.2 What works: a sidebar of dimensions, rows with a bar centred on 1x */
.ins-ww { display: grid; grid-template-columns: 190px minmax(0, 1fr); gap: 16px; align-items: start; }
.ins-side { display: flex; flex-direction: column; gap: 1px; position: sticky; top: 60px; }
.ins-side .h { font-size: 12px; color: var(--tx2b); letter-spacing: .09em; margin: 8px 8px 4px; }
.ins-side .h:first-child { margin-top: 0; }
.ins-side-b { text-align: left; background: none; border: 0; color: var(--tx1b); padding: 5px 10px; border-radius: 8px; cursor: pointer; font-size: 13px; }
.ins-side-b:hover { color: var(--hi); background: rgba(255,255,255,.03); }
.ins-side-b.on { color: var(--hi); background: color-mix(in srgb, var(--gr) 18%, var(--ui)); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--gr) 45%, transparent); }
.ins-wbody { min-width: 0; max-width: 980px; }
.ins-lr { display: grid; grid-template-columns: 26px minmax(110px, 210px) minmax(140px, 1fr) 170px 52px; gap: 12px; align-items: center;
  min-height: 32px; padding: 2px 8px; border-radius: 8px; font-size: 13px; }
.ins-lr.click { cursor: pointer; } .ins-lr.click:hover { background: rgba(255,255,255,.04); }
.ins-lr .rk { text-align: right; color: var(--tx2); font-size: 12px; font-variant-numeric: tabular-nums; }
.ins-lr .l { display: flex; align-items: center; gap: 7px; min-width: 0; overflow: hidden; white-space: nowrap; }
.ins-lr .l span { overflow: hidden; text-overflow: ellipsis; }
.ins-lr .nums { color: var(--tx2); font-size: 12px; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.ins-lr.top { background: color-mix(in srgb, var(--gr) 12%, transparent); }
.ins-lr.top .rk { color: var(--up); font-weight: 700; }
.ins-lr.top .l { color: var(--hi); font-weight: 600; }
.ins-lr.ins-axis { min-height: 22px; font-size: 12px; color: var(--tx2b); }
.ins-lr.ins-axis .l { color: var(--tx2); font-weight: 600; }
.ins-lr .ax { display: flex; justify-content: space-between; }
.ins-div { position: relative; height: 10px; border-radius: 6px; background: var(--bg2); box-shadow: inset 0 1px 2px rgba(0,0,0,calc(.6*var(--sx-k))); }
.ins-div::before { content: ""; position: absolute; left: 50%; top: -4px; bottom: -4px; width: 1px; background: var(--tx3); }
.ins-div i { position: absolute; top: 1px; bottom: 1px; border-radius: 6px; box-shadow: inset 0 1px 0 rgba(255,255,255,.2); }
/* 2.2 Where the space goes: a ranked list */
.ins-sr { display: grid; grid-template-columns: minmax(120px, 240px) minmax(0, 1fr) 80px 46px 96px; gap: 12px; align-items: center;
  min-height: 30px; padding: 2px 8px; border-radius: 8px; font-size: 13px; }
.ins-sr.click { cursor: pointer; } .ins-sr.click:hover { background: rgba(255,255,255,.04); }
.ins-sr .l { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ins-sr .l small { color: var(--tx2); }
.ins-sr .v { text-align: right; color: var(--hi); font-variant-numeric: tabular-nums; }
.ins-sr .p, .ins-sr .n { text-align: right; color: var(--tx2); font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; }
/* 2.2 Actions */
.ins-data { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: 14px; }
.ins-data svg { width: 14px; height: 14px; flex: none; }
.ins-opts { display: flex; flex-wrap: wrap; gap: 10px 16px; align-items: center; margin: 4px 0 12px; font-size: 12px; color: var(--tx1b); }
.ins-seg { display: inline-flex; gap: 3px; padding: 3px; border-radius: 8px; background: var(--bg2); border: 1px solid var(--sx-deep); border-bottom-color: var(--ui2);
  box-shadow: inset 0 2px 4px rgba(0,0,0,calc(.5*var(--sx-k))); }
.ins-seg button { background: none; border: 0; color: var(--tx1b); padding: 4px 11px; border-radius: 6px; cursor: pointer; font-size: 12px; }
.ins-seg button.on { color: var(--hi); background: color-mix(in srgb, var(--bl) 26%, var(--ui2)); box-shadow: inset 0 1px 0 rgba(255,255,255,.08), 0 1px 2px rgba(0,0,0,calc(.4*var(--sx-k))); }
.ins-tog { display: inline-flex; align-items: center; gap: 8px; background: none; border: 0; color: var(--tx1b); cursor: pointer; font-size: 12px; padding: 0; text-align: left; }
/* the suite's switch (Movies, Scenes Toolkit, Tags Toolkit): 26x15, an 11px knob */
.ins-tog i { position: relative; width: 26px; height: 15px; border-radius: 8px; background: var(--ui3); box-shadow: inset 0 1px 2px rgba(0,0,0,calc(.5*var(--sx-k))); flex: none; transition: background .12s; }
.ins-tog i::after { content: ""; position: absolute; left: 2px; top: 2px; width: 11px; height: 11px; border-radius: 50%; background: var(--tx1b); transition: left .12s; }
.ins-tog.on i { background: var(--gr); } .ins-tog.on i::after { left: 13px; background: var(--hi); }
.ins-tog:disabled, .ins-seg button:disabled { opacity: .5; cursor: default; }
.ins-sum { display: flex; flex-wrap: wrap; gap: 8px 24px; align-items: center; margin-bottom: 10px; font-size: 12px; }
.ins-sum em { font-style: normal; color: var(--tx2b); letter-spacing: .06em; margin-right: 7px; font-size: 12px; text-transform: uppercase; }
.ins-sum b { color: var(--hi); font-weight: 600; }
.ins-dups { max-height: 560px; overflow-y: auto; scrollbar-width: thin; scrollbar-color: var(--ui3) transparent; }
.ins-dg { padding: 6px 0; } .ins-dg + .ins-dg { border-top: 1px solid var(--ins-div1); }
.ins-dg.review { background: color-mix(in srgb, var(--ye) 6%, transparent); border-radius: 8px; padding: 6px 6px; }
.ins-dg .why { color: var(--sx-ye-tx); font-size: 12px; display: flex; align-items: center; gap: 6px; margin: 0 0 4px 30px; }
.ins-cp { display: grid; grid-template-columns: 20px 48px minmax(0, 1fr) auto; gap: 10px; align-items: center; min-height: 34px; font-size: 13px; }
.ins-cp .t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ins-cp .m { color: var(--tx2); }
.ins-cp .v { text-align: right; color: var(--tx2); font-variant-numeric: tabular-nums; white-space: nowrap; }
/* 2.13: why this copy goes, and what the merge moves (aligned under the title) */
.ins-dg .pick, .ins-dg .plan { color: var(--tx2); font-size: 12px; margin: 1px 0 3px 88px; overflow-wrap: anywhere; }
.ins-dg .pick em { color: var(--tx2); font-style: normal; }
.ins-dg .plan { color: var(--tx); margin-top: 4px; }
.ins-dlog { margin-top: 10px; } .ins-dlog > div { font-size: 12px; color: var(--tx2); padding: 4px 0; } .ins-dlog > div + div { border-top: 1px solid var(--ins-div1); }
@media (max-width: 575.98px) { .ins-dg .pick, .ins-dg .plan { margin-left: 30px; } }
/* 2.20.0: the words are in normal case and the capitals come from CSS, so a screen reader says "Remove", not R-E-M-O-V-E */
.ins-k { display: inline-block; min-width: 54px; text-align: center; font-size: 12px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; padding: 1px 6px; border-radius: 6px; margin-right: 8px; }
.ins-k.keep { background: var(--ins-up-bg); color: var(--up); } .ins-k.del { background: var(--ins-down-bg); color: var(--down); } .ins-k.look { background: var(--ins-warn-bg); color: var(--ye); }
.ins-bx { width: 16px; height: 16px; border-radius: 6px; border: 1px solid var(--tx3); background: var(--bg2); cursor: pointer; padding: 0; position: relative;
  box-shadow: inset 0 1px 2px rgba(0,0,0,calc(.6*var(--sx-k))); }
.ins-bx.on { background: var(--re); border-color: var(--sx-re-d); }
.ins-bx.on::after { content: ""; position: absolute; left: 4px; top: 1px; width: 4px; height: 8px; border: solid var(--sx-bg); border-width: 0 2px 2px 0; transform: rotate(45deg); }
.ins-bx:disabled { cursor: default; opacity: .6; }
.ins-btns { display: flex; flex-wrap: wrap; gap: 10px; justify-content: flex-end; align-items: center; margin-top: 12px; }
/* 2.16.1 (design audit): red 300 to 400, 4.9:1 or more under the text; red 600 at the bottom was 3.0:1 */
.ins-btn.danger { background: linear-gradient(180deg, var(--sx-re-tx), var(--sx-re)); color: var(--sx-on); font-weight: 600; border-top-color: var(--sx-re-tx); }
.ins-btn.danger:hover { color: var(--sx-on); filter: brightness(1.08); }
.ins-btn.danger.armed { background: var(--sx-re-tx); box-shadow: 0 0 0 3px color-mix(in srgb, var(--re) 35%, transparent), 0 1px 2px rgba(0,0,0,calc(.5*var(--sx-k))); }
.ins-btn:disabled { opacity: .45; cursor: default; filter: none; }
.ins-run { display: flex; align-items: center; gap: 12px; margin-top: 12px; font-size: 12px; color: var(--tx1b); }
.ins-run .bar { flex: 0 0 220px; height: 8px; border-radius: 6px; background: var(--bg2); box-shadow: inset 0 1px 2px rgba(0,0,0,calc(.6*var(--sx-k))); overflow: hidden; }
.ins-run .bar i { display: block; height: 100%; background: var(--re); border-radius: 6px; transition: width .2s; }
/* 2.5 Movies: posters are portrait, so their rows are narrower on the left */
.ins-li.mv { grid-template-columns: 30px minmax(0, 1fr) auto; }
.ins-poster { width: 30px; height: 44px; border-radius: 6px; object-fit: cover; background: var(--ui2); display: flex; align-items: center;
  justify-content: center; color: var(--tx3); box-shadow: 0 1px 3px rgba(0,0,0,calc(.5*var(--sx-k))); }
.ins-mvh { display: flex; align-items: center; gap: 8px; margin: 12px 0 2px; font-size: 12px; color: var(--tx1b); }
.ins-mvh i { width: 10px; height: 10px; border-radius: 3px; display: inline-block; }
.ins-mvh b { color: var(--hi); font-weight: 600; }
.ins-mvh .ins-go { margin-left: auto; }
.ins-miss { color: var(--sx-ye-tx); }
@media (max-width: 900px) { .ins-ww { grid-template-columns: minmax(0, 1fr); } .ins-side { position: static; flex-direction: row; flex-wrap: wrap; gap: 4px; }
  .ins-side .h { width: 100%; } .ins-lr { grid-template-columns: 22px minmax(90px, 140px) minmax(80px, 1fr) 48px; } .ins-lr .nums { display: none; }
  .ins-sr { grid-template-columns: minmax(90px, 150px) minmax(0, 1fr) 70px; } .ins-sr .p, .ins-sr .n { display: none; } }
.ins-foot { color: var(--tx2); font-size: 12px; text-align: center; padding: 4px 0 8px; }
#ins-tip { position: fixed; z-index: 2000; pointer-events: none; background: var(--sx-bg2); border: 1px solid var(--sx-ui3); color: var(--sx-hi);
  border-radius: 8px; padding: 7px 10px; font-size: 12px; line-height: 1.5; max-width: 320px; box-shadow: 0 10px 28px rgba(0,0,0,calc(.6*var(--sx-k)));
  display: none; white-space: pre-line; }
@media (max-width: 767.98px) { .ins-hero { grid-template-columns: minmax(0, 1fr); } .ins-hero .big { font-size: 32px; }
  .ins-grid, .ins-grid3 { grid-template-columns: minmax(0, 1fr); } .ins-sub, .ins-stats { margin-left: 0; } }
/* phones (THEME): the slab without an outer margin and 12px inside; the
   tabs one row that scrolls sideways (2.15.3, the suite's phone tab bar;
   it was a grid). The calendar, the heatmap and the growth chart keep a
   readable width and scroll inside their box. */
@media (max-width: 575.98px) { #insights { margin: 8px 0 24px; padding: 12px 12px 8px; }
  .ins-meta { width: 100%; } .ins-meta .ins-upd { flex: 1; min-width: 0; }
  .ins-tabs { display: flex; flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; width: 100%; margin-left: 0; box-sizing: border-box; }
  .ins-tabs::-webkit-scrollbar { display: none; }
  /* 2.20.0: the side with more tabs fades, so none is hidden without a cue (tabInView sets data-fade) */
  .ins-tabs[data-fade="r"] { -webkit-mask-image: linear-gradient(90deg, black calc(100% - 28px), transparent); mask-image: linear-gradient(90deg, black calc(100% - 28px), transparent); }
  .ins-tabs[data-fade="l"] { -webkit-mask-image: linear-gradient(90deg, transparent, black 28px); mask-image: linear-gradient(90deg, transparent, black 28px); }
  .ins-tabs[data-fade="lr"] { -webkit-mask-image: linear-gradient(90deg, transparent, black 28px, black calc(100% - 28px), transparent);
    mask-image: linear-gradient(90deg, transparent, black 28px, black calc(100% - 28px), transparent); }
  .ins-tab { flex: 0 0 auto; padding: 6px 10px; white-space: nowrap; }
  .ins-calin { min-width: 600px; } .ins-scroll > .ins-hm { min-width: 520px; } .ins-gw { min-width: 520px; }
  /* 2.22.0 (review 2026-12-22, N2): .ins-scroll's own rule above hides what is wider: half the year and the hours
     after noon could not be reached on a phone */
  .ins-scroll { overflow-x: auto; }
  .ins-tiles { grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px; }
  .ins-chart.many .ins-xl span { overflow: visible; display: flex; justify-content: center; }
  .ins-chart.many .ins-xl span:not(.k) { visibility: hidden; } }
/* 2.8: Library to-do, the toolkits' hub at the top of Actions */
/* 2.16.1 (design audit): the flat accent, 6.1:1 under dark text; the gradient's 600 bottom was 4.2 */
.ins-pri { background: var(--sx-gr); color: var(--sx-on); font-weight: 600; border-top-color: var(--sx-gr-tx); }
.ins-pri:hover { color: var(--sx-on); filter: brightness(1.08); }
.ins-hub { margin-bottom: 14px; }
.ins-hub0 { margin: -4px 0 12px; } .ins-hub0 .ins-note { margin-top: 0; }
.ins-hubtop { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin: 8px 0 12px; }
.ins-hubt { font-size: 18px; color: var(--tx1b); flex: 1 1 260px; }
.ins-hubt b { font-size: 26px; color: var(--hi); font-weight: 700; font-variant-numeric: tabular-nums; letter-spacing: -.01em; }
.ins-hubt b.one { color: var(--up); }
.ins-hubt0 { color: var(--tx2); font-size: 14px; display: inline-flex; align-items: center; gap: 6px; }
.ins-hubs { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ins-hubqueue { margin-bottom: 12px; padding: 10px 12px; border-radius: 10px; background: var(--bg2); border: 1px solid var(--sx-deep); border-bottom-color: var(--ui2);
  box-shadow: inset 0 2px 5px rgba(0,0,0,calc(.5*var(--sx-k))); }
.ins-hqh { color: var(--hi); font-weight: 600; margin-bottom: 6px; display: flex; align-items: center; gap: 8px; }
.ins-hqr { display: grid; grid-template-columns: 150px minmax(0, 1fr) 160px; gap: 10px; align-items: center; font-size: 12px; color: var(--tx2); padding: 3px 0; }
.ins-hqr b { color: var(--tx); font-weight: 500; }
.ins-hqr.running span:first-of-type { color: var(--sx-cy-tx); } .ins-hqr.done span { color: var(--up); } .ins-hqr.error span, .ins-hqr.lost span { color: var(--down); }
.ins-hubgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 12px; }
/* 2.17.0: Insights keeps its own scroll (render, drawHub); the browser's anchoring would add to it */
#insights { overflow-anchor: none; }
.ins-hublist { padding: 2px 12px; }
.ins-hublist .ins-hk { padding: 6px 0; }
.ins-hublist .ins-hk + .ins-hk { border-top: 1px solid var(--ins-div1); }
.ins-hublist .ins-hkh { margin-bottom: 0; }
.ins-hrow { display: flex; align-items: center; gap: 10px; flex: 0 1 auto; min-width: 0; background: none; border: 0; padding: 4px 6px 4px 0; color: inherit;
  font: inherit; cursor: pointer; border-radius: 6px; text-align: left; }
.ins-hrow:hover b { color: var(--hi); text-decoration: underline; text-underline-offset: 3px; }
.ins-hchev { display: inline-flex; color: var(--tx3); transition: transform .15s; }
.ins-hrow[aria-expanded="true"] .ins-hchev { transform: rotate(90deg); color: var(--tx2); }
.ins-hrcs { display: inline-flex; align-items: center; gap: 12px; margin-left: 6px; }
.ins-hrc { display: inline-flex; align-items: center; gap: 5px; color: var(--c); font-weight: 700; font-variant-numeric: tabular-nums; }
.ins-hrc i { width: 7px; height: 7px; border-radius: 2px; background: var(--c); }
.ins-hrc.info { color: var(--tx1b); } .ins-hrc.info i { background: var(--tx3); }
.ins-hrs { color: var(--tx2); font-size: 12px; font-weight: 400; display: inline-flex; align-items: center; gap: 5px; }
.ins-hrs.ok { color: var(--up); } .ins-hrs.err { color: var(--down); }
.ins-hublist .ins-hkw { text-align: right; }
.ins-hkb { padding: 4px 0 4px 30px; }
.ins-dupscan { color: var(--sx-cy-tx); }
.ins-dupskip { max-height: 220px; overflow: auto; }
.ins-dg .why.skip { color: var(--down); }
.ins-hk { padding: 10px 12px 8px; display: flex; flex-direction: column; min-width: 0; }
.ins-hk.loading { opacity: .75; }
.ins-hkh { display: flex; align-items: baseline; gap: 10px; margin-bottom: 6px; }
.ins-hkh b { color: var(--hi); font-size: 14px; font-weight: 600; }
.ins-hkw { color: var(--tx2); font-size: 12px; flex: 1; min-width: 0; } .ins-hkw.busy { color: var(--sx-cy-tx); }
.ins-hkbar { display: block; height: 6px; border-radius: 6px; background: var(--ui); box-shadow: inset 0 1px 2px rgba(0,0,0,calc(.6*var(--sx-k))); overflow: hidden; margin: 0 0 8px; }
.ins-hqr .ins-hkbar { margin: 0; }
.ins-hkbar i { display: block; height: 100%; background: var(--cy); border-radius: 6px; box-shadow: inset 0 1px 0 rgba(255,255,255,.2); transition: width .3s; }
.ins-hki { display: grid; grid-template-columns: 76px minmax(0, 1fr) auto; gap: 10px; align-items: center; padding: 6px 0; }
.ins-hki + .ins-hki, .ins-hkc + .ins-hki { border-top: 1px solid var(--ins-div1); }
.ins-hkn { font-size: 18px; font-weight: 700; color: var(--c); display: flex; align-items: center; justify-content: flex-end; font-variant-numeric: tabular-nums; }
.ins-hki.info .ins-hkn { color: var(--tx1b); }
.ins-hkn i { width: 7px; height: 7px; border-radius: 2px; background: var(--c); margin-right: auto; flex: none; opacity: .9; }
.ins-hki.info .ins-hkn i { background: var(--tx3); }
.ins-hubk { color: var(--tx2); font-size: 12px; display: flex; gap: 14px; flex-wrap: wrap; margin: -4px 0 12px; }
.ins-hubk span { display: inline-flex; align-items: center; gap: 6px; } .ins-hubk i { width: 7px; height: 7px; border-radius: 2px; background: var(--c); }
.ins-hkl { color: var(--tx); min-width: 0; }
.ins-hka { display: flex; justify-content: flex-end; }
.ins-hkrun { white-space: nowrap; }
.ins-hkc { margin: 2px 0 8px 86px; padding: 10px 12px; border-radius: 8px; background: var(--ui); border: 1px solid var(--sx-line); border-top-color: var(--ui3);
  color: var(--tx); font-size: 13px; line-height: 1.5; }
.ins-hkc .ins-btns { margin-top: 8px; }
.ins-hkmsg { color: var(--tx2); font-size: 12px; padding: 6px 0 2px; display: flex; align-items: center; gap: 6px; line-height: 1.45; }
.ins-hkmsg.ok { color: var(--up); } .ins-hkmsg.err { color: var(--down); }
.ins-hubq { margin-top: 12px; }
/* 2.8.1: each toolkit's own icon and colour; the Scan all chips */
.ins-hbadge svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
.ins-hbadge.sm { width: 20px; height: 20px; border-radius: 6px; vertical-align: middle; } .ins-hbadge.sm svg { width: 13px; height: 13px; }
.ins-hkh { align-items: center; } .ins-hkh .ins-hbadge { margin-right: -2px; }
.ins-hqr b { display: inline-flex; align-items: center; gap: 7px; }
.ins-hmiss { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.ins-hubpick { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 0 0 4px; }
.ins-hchip { display: inline-flex; align-items: center; gap: 8px; min-height: 36px; padding: 4px 10px 4px 5px; border-radius: 8px; cursor: pointer; font-size: 13px;
  background: var(--bg2); border: 1px solid var(--sx-deep); border-bottom-color: var(--ui2); color: var(--tx2); box-shadow: inset 0 2px 4px rgba(0,0,0,calc(.4*var(--sx-k))); transition: background .12s, color .12s; }
.ins-hchip .ins-hbadge { opacity: .5; filter: grayscale(.6); }
.ins-hchip:hover:not(:disabled) { color: var(--tx); }
.ins-hchip.on { color: var(--hi); background: var(--ui2); background: color-mix(in srgb, var(--c) 22%, var(--ui2));
  border-color: color-mix(in srgb, var(--c) 50%, transparent); box-shadow: inset 0 1px 0 rgba(255,255,255,.08); }
.ins-hchip.on .ins-hbadge { opacity: 1; filter: none; }
.ins-hchip:focus-visible, .ins-hlink:focus-visible { outline: 2px solid var(--sx-bl); outline-offset: 2px; }
.ins-hchk { display: inline-flex; font-style: normal; } .ins-hchk .ins-ic { width: 13px; height: 13px; }
.ins-hchip.on .ins-hchk { color: var(--c); }
.ins-hchip.busy { cursor: default; border-style: dashed; border-color: var(--ui3); }
.ins-hchip em { font-style: normal; font-size: 12px; color: var(--sx-cy-tx); }
.ins-hchip:disabled:not(.busy) { opacity: .6; cursor: default; }
.ins-hpq { display: inline-flex; gap: 4px; margin-left: 4px; }
.ins-hlink { background: none; border: 0; color: var(--sx-bl-tx); font-size: 12px; padding: 8px 6px; cursor: pointer; border-radius: 6px; }
.ins-hlink:hover:not(:disabled) { color: var(--sx-bl-tx); } .ins-hlink:disabled { opacity: .5; cursor: default; }
.ins-hpn { margin: 2px 0 12px; }
@media (max-width: 575.98px) {
  .ins-hubgrid { grid-template-columns: minmax(0, 1fr); }
  .ins-hublist { padding: 2px 8px; } .ins-hkb { padding-left: 0; } .ins-hrcs { gap: 8px; }
  .ins-hubs { width: 100%; } .ins-hubs .ins-btn { flex: 1; justify-content: center; }
  .ins-hki { grid-template-columns: 58px minmax(0, 1fr) auto; gap: 8px; } .ins-hki.run .ins-hka { grid-column: 2 / -1; justify-content: flex-start; }
  .ins-hkn { font-size: 16px; } .ins-hkh { flex-wrap: wrap; row-gap: 0; }
  .ins-hkh .ins-go { margin-left: auto; } .ins-hkw { order: 3; flex: 1 1 100%; padding-left: 36px; margin-top: -4px; }
  .ins-hkc { margin-left: 0; }
  .ins-hqr { grid-template-columns: minmax(0, 1fr) auto; } .ins-hqr .ins-hkbar { grid-column: 1 / -1; } }
`;
    document.head.appendChild(s);
  }

  // One tooltip for everything: any element with data-tip.
  function wireTips(root) {
    let tip = document.getElementById("ins-tip");
    if (!tip) { tip = document.createElement("div"); tip.id = "ins-tip"; tip.setAttribute("role", "tooltip"); document.body.appendChild(tip); }   // 2.14.2: a role, solid under see-through
    const place = (ev) => {
      const w = tip.offsetWidth, h = tip.offsetHeight;
      let x = ev.clientX + 14, y = ev.clientY + 14;
      if (x + w > innerWidth - 8) x = ev.clientX - w - 14;
      if (y + h > innerHeight - 8) y = ev.clientY - h - 14;
      tip.style.left = x + "px"; tip.style.top = y + "px";
    };
    root.addEventListener("mouseover", (ev) => {
      const el = ev.target.closest && ev.target.closest("[data-tip]");
      if (!el || !root.contains(el)) { tip.style.display = "none"; return; }
      tip.textContent = el.dataset.tip;
      tip.style.display = "block";
      place(ev);
    });
    root.addEventListener("mousemove", (ev) => { if (tip.style.display === "block") place(ev); });
    root.addEventListener("mouseleave", () => { tip.style.display = "none"; });
    // The tip lives on <body>: a click that opens a list in Stash takes the
    // dashboard away before any mouseleave, and the tip stayed on every page
    // after (user report, 2.3.2). A click hides it; so does leaving /stats.
    root.addEventListener("pointerdown", () => { tip.style.display = "none"; }, true);
  }
  function hideTip() {
    const tip = document.getElementById("ins-tip");
    if (tip && tip.style.display !== "none") tip.style.display = "none";
  }

  const initials = (n) => String(n || "?").trim().split(/\s+/).slice(0, 2).map((w) => (w[0] || "").toUpperCase()).join("");
  // Stash serves a placeholder for performers without an image, marked default=true.
  const hasImage = (p) => p && p.image && !/default=true/.test(p.image);
  const avatar = (p, cls = "") => (hasImage(p) ? `<img class="ins-av ${cls}" src="${esc(p.image)}" alt="" loading="lazy">` : `<span class="ins-av ${cls}">${esc(initials(p && p.name))}</span>`);
  const thumb = (s) => (s && s.shot ? `<img class="ins-th" src="${esc(s.shot)}" alt="" loading="lazy">` : `<span class="ins-th"></span>`);
  const fmtDate = (ms, o = { month: "short", day: "numeric", year: "numeric" }) => new Date(ms).toLocaleDateString(undefined, o);
  const fmtTime = (ms) => new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const fmtN = (n) => (n ?? 0).toLocaleString();
  const fmtMbps = (bps) => (bps ? `${(bps / 1e6).toFixed(bps >= 1e8 ? 0 : 1)}` : "–");
  // Chinese unit for each English noun plural() is called with (by singular
  // or by plural form). The numbers keep their grouping.
  const UNIT_ZH = {
    scene: "个场景", day: "天", hour: "小时", month: "个月", year: "年", run: "次", play: "次播放",
    picture: "张图片", file: "个文件", group: "组", network: "个网络", performer: "位演员", tag: "个标签",
    site: "个站点", copy: "份副本", copies: "份副本", "small group": "个小分组", "quick win": "项快速修复",
    kind: "类问题", "independent studio": "个独立工作室", country: "个国家", countries: "个国家",
    thing: "处", movie: "部影片", appearance: "次出镜", "more studio": "个工作室", lockdown: "次对局", view: "次查看", fight: "场对决",
  };
  const plural = (n, w, ws = `${w}s`) => (isZh()
    ? `${fmtN(n)} ${UNIT_ZH[w] || UNIT_ZH[ws] || w}`
    : `${fmtN(n)} ${n === 1 ? w : ws}`);

  // 2.13.1 (a forum report: country names in German, the browser's language, on a Stash set to English):
  // in the language Stash's own interface is set to (uiLang, read with the plugin settings), the
  // browser's until that is in or when Stash has none
  function regionName(code) {
    try { return /^[A-Z]{2}$/.test(code) ? new Intl.DisplayNames(uiLang.v ? [uiLang.v, "en"] : undefined, { type: "region" }).of(code) || code : code; }
    catch (_) { return code; }
  }
  // Stash ships the flag-icons stylesheet (it shows flags on performer
  // cards), so a real flag is one class away; Windows has no flag emoji.
  // If a Stash without it turns up, a code badge stands in.
  let flagOk = null;
  function flagsAvailable() {
    if (flagOk !== null) return flagOk;
    try {
      const t = document.createElement("span");
      t.className = "fi fi-us";
      t.style.cssText = "position:absolute;visibility:hidden";
      document.body.appendChild(t);
      flagOk = /url\(/.test(getComputedStyle(t).backgroundImage || "");
      t.remove();
    } catch (_) { flagOk = false; }
    return flagOk;
  }
  const flag = (code) => (/^[A-Z]{2}$/.test(code || "") && flagsAvailable()
    ? `<span class="fi fi-${code.toLowerCase()} ins-flag" title="${esc(code)}"></span>`
    : `<span class="ins-cc">${esc(code || "?")}</span>`);

  // A card: icon badge in the card's colour, title, controls on the right.
  function card(o, body) {
    return `<section class="ins-card ${o.cls || ""}" ${o.id ? `id="${o.id}"` : ""} style="--c:var(--${o.c || "acc"})">
      <div class="ins-ch"><span class="ins-badge">${ic(o.icon || "list")}</span><b role="heading" aria-level="3">${o.title}</b>${o.right ? `<span class="r">${o.right}</span>` : ""}</div>
      ${o.sub ? `<div class="ins-sub">${o.sub}</div>` : ""}${body}</section>`;
  }
  // `more`: further attributes, already escaped (the Movies tab's data-mvtab).
  function tile(icon, c, label, value, sub, go, tip, more = "") {
    return `<div class="ins-card ins-tile${go ? " click" : ""}" style="--c:var(--${c})" ${go ? `data-go="${esc(go)}"` : ""} ${tip ? `data-tip="${esc(tip)}"` : ""} ${more}>
      <div class="l">${ic(icon)}${esc(label)}</div><div class="v">${value}</div><div class="s">${sub || ""}</div></div>`;
  }

  // Vertical bars, each with its value above and its label below. Past 16
  // bars both turn sideways so every one still fits and can be read.
  const CLICKS = [];
  function barChart(bars, o = {}) {
    const fmt = o.fmt || fmtN, h = o.height || 130;
    const max = Math.max(1, ...bars.map((b) => b.value));
    // Day numbers fit side by side even in a month; years, dates and
    // durations need turning once there are more than 16.
    const longest = Math.max(0, ...bars.map((b) => Math.max(String(b.label).length, String(fmt(b.value)).length)));
    const dense = (bars.length > 16 && longest > 2) || bars.length > 48;
    const cols = bars.map((b) => {
      const px = b.value ? Math.max(3, Math.round((b.value / max) * h)) : 2;
      const id = b.click ? CLICKS.push(b.click) - 1 : -1;
      return `<div class="ins-bar${b.value ? "" : " zero"}${b.hi ? " hi" : ""}${b.click && !b.future ? " click" : ""}${b.future ? " future" : ""}" ${id >= 0 && !b.future ? `data-bar="${id}"` : ""}
        data-tip="${esc(b.tip || `${b.label}: ${fmt(b.value)}`)}"><em>${b.value || o.zeros ? esc(fmt(b.value)) : ""}</em><i style="height:${px}px${b.color ? `;background:${b.color}` : ""}"></i></div>`;
    }).join("");
    // 2.22.0 (N2): on a phone a month's day numbers were cut to one digit; there every fifth is shown (`k`)
    const many = bars.length > 16 && !dense;
    const labels = bars.map((b, i) => `<span${many && (i === 0 || (i + 1) % 5 === 0) ? ' class="k"' : ""}${b.future ? ' style="opacity:.4"' : ""}>${esc(b.label)}</span>`).join("");
    return `<div class="ins-well ins-chart${dense ? " dense" : many ? " many" : ""}" ${o.c ? `style="--c:var(--${o.c})"` : ""}><div class="ins-bars" style="height:${h + (dense ? 40 : 18)}px">${cols}</div><div class="ins-xl">${labels}</div></div>`;
  }

  // Horizontal rows: [icon] label | bar | value. rows: {label or
  // labelHtml, value, text, icon, color, go (a link) or set (a control), tip}.
  function rows(list, o = {}) {
    const max = o.max || Math.max(1, ...list.map((r) => r.value));
    const anyIc = list.some((r) => r.icon);
    const style = `${o.lw ? `--lw:${o.lw};` : ""}${o.vw ? `--vw:${o.vw};` : ""}`;
    return list.map((r) => `<div class="ins-row${anyIc ? " has-ic" : ""}${r.go || r.set ? " click" : ""}" style="${style}${r.color ? `--c:${r.color}` : ""}"
      ${r.go ? `data-go="${esc(r.go)}"` : ""} ${r.set ? `data-set="${esc(r.set)}"` : ""} ${r.tip ? `data-tip="${esc(r.tip)}"` : ""}>${anyIc ? `<span>${r.icon || ""}</span>` : ""}
      <span class="l">${r.labelHtml || `<span>${esc(r.label)}</span>`}</span>
      <div class="ins-trk"><i style="width:${r.value ? Math.max(1.5, (r.value / max) * 100).toFixed(1) : 0}%"></i></div>
      <span class="v">${r.text !== undefined ? r.text : fmtN(r.value)}</span></div>`).join("");
  }

  // A ring of segments [{f (0..1), color}] around a centre value.
  function ring(segs, big, small, size = 140) {
    const r = size / 2 - 12, c = 2 * Math.PI * r;
    let off = 0;
    const arcs = segs.filter((sg) => sg.f > 0).map((sg) => {
      const len = sg.f * c, gap = segs.length > 1 ? Math.min(3, len / 3) : 0;
      const a = `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${sg.color}" stroke-width="13"
        stroke-dasharray="${Math.max(0, len - gap).toFixed(2)} ${c.toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>`;
      off += len;
      return a;
    }).join("");
    return `<div class="ins-ring" style="width:${size}px;height:${size}px"><svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--sx-ui)" stroke-width="13"/>${arcs}</svg>
      <div class="mid"><b>${big}</b><span>${small}</span></div></div>`;
  }

  // ═══ App ═══════════════════════════════════════════════════════════════════

  const PREF_KEY = "insightsI18nPrefs";
  // 2.13.1 (sashi: "show them" still collapsed after a reload): the choices were kept only in this
  // browser's storage, inside a catch that swallowed a refused write (the site's storage full, e.g.
  // by the O Stats caches Insights replaced, or storage turned off), so a reload drew the old state;
  // in the page, `app.you` held it, which is why it looked fixed. Now: this page's choices in memory
  // (PREF_MEM, over what the browser has), the browser's storage as before, and the ones worth keeping
  // (PREF_SERVER) also in Insights' own data (`prefs`, Suite Data's store or the plugin config),
  // read back on load (prefsFromServer) where the browser kept nothing.
  const PREF_SERVER = ["small", "wgender", "dim", "gender", "mrank", "pairs", "wsrc"];
  const PREF_MEM = {};
  const prefsLocal = () => { try { const v = JSON.parse(localStorage.getItem(PREF_KEY) || "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch (_) { return {}; } };
  const prefs = () => ({ ...prefsLocal(), ...PREF_MEM });
  function prefsMerge(local, server, keys) {
    const out = { ...(local || {}) };
    if (server && typeof server === "object" && !Array.isArray(server)) for (const k of keys || PREF_SERVER) if (!(k in out) && k in server) out[k] = server[k];
    return out;
  }
  let prefT = 0;
  const setPref = (k, v) => {
    PREF_MEM[k] = v;
    try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs())); } catch (_) {}
    if (!PREF_SERVER.includes(k)) return;
    // one write for a burst of clicks
    clearTimeout(prefT);
    prefT = setTimeout(() => {
      const keep = {};
      for (const x of PREF_SERVER) if (x in PREF_MEM) keep[x] = PREF_MEM[x];
      updateConfig((mine) => { let cur = {}; try { cur = JSON.parse(mine.prefs || "{}") || {}; } catch (_) { cur = {}; } return { ...mine, prefs: JSON.stringify({ ...cur, ...keep }) }; }).catch(() => {});
    }, 1500);
  };
  // the kept choices from Insights' data where this browser has none (first load of the page)
  function prefsFromServer(raw) {
    let sv = null;
    try { sv = raw ? JSON.parse(raw) : null; } catch (_) { sv = null; }
    if (!sv) return;
    const local = prefsLocal(), merged = prefsMerge({ ...local, ...PREF_MEM }, sv);
    for (const k of PREF_SERVER) if (!(k in local) && !(k in PREF_MEM) && k in merged) PREF_MEM[k] = merged[k];
    const p = prefs();
    app.you.small = !!p.small; app.you.wgender = p.wgender || "ALL"; app.you.dim = p.dim || app.you.dim; app.you.wsrc = p.wsrc === "images" ? "images" : "scenes";
    app.col.gender = p.gender || app.col.gender; app.mv.rank = p.mrank || app.mv.rank; app.col.pairs = p.pairs === "mf" ? "mf" : app.col.pairs;
  }

  const TABS = [["you", "You", "user", "ma", "你"], ["actions", "Actions", "check", "re", "操作"], ["library", "Library", "film", "or", "库"], ["files", "Files and quality", "chip", "cy", "文件与画质"],
                ["health", "Metadata health", "pulse", "ye", "元数据健康"], ["collection", "Collection", "layers", "gr", "收藏"], ["movies", "Movies", "movie", "pu", "影片"],
                // 2.17.4 (plan 2026-12-05): the suite's last tab, after Movies (which may be hidden), so always last
                ["settings", "Settings", "cog", "gr", "设置"]];
  const tabLabel = (t) => (isZh() && t[4]) || t[1];
  // A remembered Movies tab is kept even while Movies Toolkit is not known to
  // be there yet; `shownTab` draws You meanwhile.
  const firstTab = TABS.some((t) => t[0] === prefs().tab) ? prefs().tab : "you";
  const tabsShown = () => TABS.filter(([id]) => id !== "movies" || moviesShown(app.set));
  const shownTab = () => (tabsShown().some((t) => t[0] === app.tab) ? app.tab : "you");

  // The plugin settings as last read, kept in localStorage so they are right
  // from the first paint: Stash waits for plugin scripts before it draws a
  // page, but reading the config takes a round trip. Display only; nothing
  // here matters if it is lost. Since 2.5 it also remembers whether Movies
  // Toolkit was there (`moviesToolkit`), so the Movies tab does not pop in
  // a moment after the rest.
  const SET_KEY = "insightsI18nSettings";
  function cachedSettings() {
    let j = {};
    try { j = JSON.parse(localStorage.getItem(SET_KEY) || "{}") || {}; } catch (_) {}
    return { ...parseSettings(j), ...parseMovieSetting(j), movies: isOn(j.moviesToolkit), moviesName: isOn(j.moviesName),
             slideshow: isOn(j.slideshow) };
  }

  const app = {
    set: cachedSettings(),
    root: null, data: null, model: null, watch: {}, watchScenes: {}, config: {}, loading: false, error: "", progress: "",
    syncing: "", syncNote: "", lockdown: null, slideshow: null, ostats: null, tab: firstTab,
    // 2.21.0: pictures: Insights' own record (`pics`), and the images in it read from Stash
    pics: {}, pimg: { meta: new Map(), gone: new Set(), oImages: null, oAt: 0, busy: false, err: "", rows: null, rowsFor: null, rowsMeta: -1, metaVer: 0, traits: new Map() },
    // the Movies tab: its last read (cached like the library), and choices
    mv: { data: null, busy: false, err: "", sig: "", rank: prefs().mrank || "plays", more: false, gapsAll: false },
    you: { metric: "o", kind: "month", offset: 0, day: null, top: "byO", mode: "byO", dim: prefs().dim || "country",
           wmetric: "o", wsrc: prefs().wsrc === "images" ? "images" : "scenes", sort: "auto", small: !!prefs().small, wgender: prefs().wgender || "ALL", pmore: false, dmore: false },
    lib: { timeline: "released", year: null },
    files: { space: "studio", spaceN: 15 },
    acts: freshActs(),
    // Library to-do (2.8): the toolkits' cards, by id, and a running "Scan all"
    hub: { at: 0, loading: false, cards: new Map(), present: null, queue: null, armed: "" },
    // 2.14.0: pairs "all" or "mf" (one female and one male), kept as the other choices are
    col: { tag: null, gender: prefs().gender || "FEMALE", studios: "networks", pairs: prefs().pairs === "mf" ? "mf" : "all" },
  };

  // Actions state: the last duplicate scan and what the user ticked. A
  // refresh starts it over (the scan would describe the old library).
  function freshActs() {
    return { dups: null, state: "idle", err: "", mode: "best", merge: true, showLog: false, sharp: true, ticks: new Map(), armed: false,
             run: null, showAll: false, scanned: 0, msg: "", tagMsg: "", phashMsg: "", msgErr: false, tagErr: false, phashErr: false,
             skipped: new Map(), started: 0, elTimer: 0, fromCache: false, cacheTried: false };
  }

  // `set.hideO`: the You tab's activity (`act`) is plays instead of O's,
  // and the Lockdown layer is left out (its runs are built around O's).
  function buildModel(data, watch, lockdown, set = {}, watchScenes = {}, picOs = []) {
    const now = Date.now();
    const scenes = data.scenes;
    const perfById = new Map(data.performers.map((p) => [p.id, p]));
    const { events, undated } = collectOs(scenes);
    const byDay = countByDay(events);
    const st = streaks(byDay, now), record = recordDay(byDay);
    const tagIds = new Map(), ptagIds = new Map();
    for (const s of scenes) for (const [id, name] of s.tags) tagIds.set(name, id);
    for (const p of data.performers) for (const [id, name] of p.tags) ptagIds.set(name, id);
    const memo = new Map();
    return {
      now, scenes, perfById, performers: data.performers, studios: data.studios || [], stats: data.stats || {}, gone: data.gone || [],   // (2.20.1)
      counts: { ...(data.counts || {}), "t.once": tagCounts(scenes).filter((t) => t.n === 1).length },
      events, undated, byDay, tagIds, ptagIds, st, record, noO: !!set.hideO,
      // 2.22.0 (N6): the day, the streak and the calendar count O's on pictures too (`picDays`: how many a day)
      picOs: set.hideO ? [] : picOs, picDays: set.hideO ? new Map() : countByDay(picOs),
      act: set.hideO ? activity(collectPlays(scenes), now)
        : picOs.length ? activity({ events: events.concat(picOs).sort((a, b) => a.t - b.t), undated }, now)
        : { events, undated, byDay, st, record, cal: calendar(byDay, now), wh: weekdayHour(events) },
      people: performerTable(scenes, perfById, now), top: topScenes(scenes, now), lib: library(scenes),
      ratings: ratingBands(scenes), backlog: backlog(scenes, now, set.hideO), traits: new Map(),
      watchByDay: new Map(Object.entries(watch || {})), watch: watch || {}, watchScenes: watchScenes || {}, lockdown: set.hideO ? null : lockdownModel(lockdown, now),
      // The rest is worked out the first time a tab needs it.
      get: (k, fn) => { if (!memo.has(k)) memo.set(k, fn()); return memo.get(k); },
    };
  }

  const ALL_DIMS = PERFORMER_TRAITS.concat(SCENE_TRAITS);
  const traitKey = (dimId, g) => `${dimId}|${g === null ? "*" : g}`;
  function traits(dimId) {
    const m = app.model, g = worksGender(m);
    const key = traitKey(dimId, g);
    if (!m.traits.has(key)) m.traits.set(key, traitRows(m.scenes, m.perfById, ALL_DIMS.find((d) => d.id === dimId), { gender: g }));
    return m.traits.get(key);
  }
  // The genders in the library, most performers first, for the chips; the
  // chosen one, or null for everyone (a remembered gender that is no longer
  // in the library falls back to everyone).
  function libGenders(m) {
    return m.get("genders", () => {
      const n = new Map();
      for (const p of m.perfById.values()) { const k = p.gender || ""; n.set(k, (n.get(k) || 0) + 1); }
      return GENDERS.filter(([k]) => n.get(k)).map(([k, label, c]) => ({ k, label, c, n: n.get(k) }));
    });
  }
  function worksGender(m) {
    const g = app.you.wgender;
    return g === "ALL" || g === undefined || g === null || !libGenders(m).some((x) => x.k === g) ? null : g;
  }

  const S = (criteria, sort = "date", dir = "desc") => listUrl("/scenes", criteria, sort, dir);
  const P = (criteria, sort = "scenes_count") => listUrl("/performers", criteria, sort);
  const items = (id, label) => ({ items: [{ id, label }], excluded: [], depth: 0 });

  // Where a trait row leads: a filtered performer or scene list, or nowhere.
  function traitLink(dimId, value) {
    const m = app.model;
    const range = (txt) => (String(txt).match(/\d+/g) || []).map(Number);
    switch (dimId) {
      case "country": return P([{ type: "country", modifier: "EQUALS", value }]);
      case "ethnicity": return P([{ type: "ethnicity", modifier: "EQUALS", value }]);
      case "hair": return P([{ type: "hair_color", modifier: "EQUALS", value }]);
      case "eyes": return P([{ type: "eye_color", modifier: "EQUALS", value }]);
      case "tattoos": return P([{ type: "tattoos", modifier: value === "tattoos" ? "NOT_NULL" : "IS_NULL" }]);
      case "piercings": return P([{ type: "piercings", modifier: value === "piercings" ? "NOT_NULL" : "IS_NULL" }]);
      case "favourite": return P([{ type: "filter_favorites", value: value === "favourites" ? "true" : "false" }]);
      case "height": { const n = range(value); return P([n.length === 2 ? { type: "height_cm", modifier: "BETWEEN", value: { value: n[0], value2: n[1] } }
                                                      : /under/.test(value) ? { type: "height_cm", modifier: "LESS_THAN", value: { value: n[0] } }
                                                      : { type: "height_cm", modifier: "GREATER_THAN", value: { value: n[0] - 1 } }]); }
      case "ptags": { const id = m.ptagIds.get(value); return id ? P([{ type: "tags", modifier: "INCLUDES", value: items(id, value) }]) : null; }
      case "age": { const n = range(value); return S([n.length === 2 ? { type: "performer_age", modifier: "BETWEEN", value: { value: n[0], value2: n[1] } }
                                                   : { type: "performer_age", modifier: "GREATER_THAN", value: { value: n[0] - 1 } }], topSort()); }
      case "tags": { const id = m.tagIds.get(value); return id ? S([{ type: "tags", modifier: "INCLUDES", value: items(id, value) }], topSort()) : null; }
      case "studio": { const st = m.scenes.find((s) => s.studio && s.studio.name === value); return st ? S([{ type: "studios", modifier: "INCLUDES", value: items(st.studio.id, value) }], topSort()) : null; }
      case "cast": return S([value === "solo" ? { type: "performer_count", modifier: "EQUALS", value: { value: 1 } }
                          : value === "two performers" ? { type: "performer_count", modifier: "EQUALS", value: { value: 2 } }
                          : { type: "performer_count", modifier: "GREATER_THAN", value: { value: 2 } }], topSort());
      case "era": { const n = range(value); return S([n.length === 2 ? { type: "date", modifier: "BETWEEN", value: { value: `${n[0]}-01-01`, value2: `${n[1]}-12-31` } }
                                                   : { type: "date", modifier: "LESS_THAN", value: { value: "2005-01-01" } }], topSort()); }
      case "interactive": return S([{ type: "interactive", value: value === "interactive" ? "true" : "false" }], topSort());
      default: return null;
    }
  }
  // 2.21.0: the same for pictures: the performer groups lead to the same
  // performer lists, the picture ones to Stash's image list; age and career
  // in the picture have no image filter, so they lead nowhere
  function imageTraitLink(dimId, value) {
    const I = (criteria) => listUrl("/images", criteria, app.set.hideO ? "date" : "o_counter");
    const range = (txt) => (String(txt).match(/\d+/g) || []).map(Number);
    const list = picRows();
    switch (dimId) {
      case "age": case "career": return null;
      case "tags": { for (const r of list) { const t = r.tags.find((x) => x[1] === value); if (t) return I([{ type: "tags", modifier: "INCLUDES", value: items(t[0], value) }]); } return null; }
      case "studio": { const r = list.find((x) => x.studio && x.studio.name === value); return r ? I([{ type: "studios", modifier: "INCLUDES", value: items(r.studio.id, value) }]) : null; }
      case "cast": return I([value === "solo" ? { type: "performer_count", modifier: "EQUALS", value: { value: 1 } }
                          : value === "two performers" ? { type: "performer_count", modifier: "EQUALS", value: { value: 2 } }
                          : { type: "performer_count", modifier: "GREATER_THAN", value: { value: 2 } }]);
      case "era": { const n = range(value); return I([n.length === 2 ? { type: "date", modifier: "BETWEEN", value: { value: `${n[0]}-01-01`, value2: `${n[1]}-12-31` } }
                                                   : { type: "date", modifier: "LESS_THAN", value: { value: "2005-01-01" } }]); }
      case "resolution": return null;
      default: return traitLink(dimId, value);
    }
  }
  // Display-only Chinese for the built-in group values. The values themselves
  // stay English: they are what the Stash filters and ORDER are matched on.
  const TRAIT_VALUE_ZH = {
    height: { "under 155 cm": "155 cm 以下", "175 cm and up": "175 cm 及以上" },
    weight: { "under 50 kg": "50 kg 以下", "70 kg and up": "70 kg 及以上" },
    age: { "51 and up": "51 岁及以上" },
    career: { "first 2 years": "前 2 年", "years 3–5": "第 3–5 年", "years 6–10": "第 6–10 年", "over 10 years in": "入行超过 10 年" },
    length: { "under 10 min": "10 分钟以下", "10–30 min": "10–30 分钟", "30–60 min": "30–60 分钟", "over an hour": "超过 1 小时" },
    resolution: { "4K and up": "4K 及以上" },
    cast: { solo: "单人", "two performers": "两人", "three or more": "三人及以上" },
    era: { "before 2005": "2005 年以前" },
    natural: { natural: "天然", enhanced: "隆胸" },
    tattoos: { tattoos: "有纹身", "no tattoos": "无纹身" },
    piercings: { piercings: "有穿孔", "no piercings": "无穿孔" },
    favourite: { favourites: "最爱", "not favourites": "非最爱" },
    interactive: { interactive: "可交互", "not interactive": "不可交互" },
  };
  const traitLabel = (dimId, value) => (dimId === "country" ? regionName(value)
    : (isZh() && TRAIT_VALUE_ZH[dimId] && TRAIT_VALUE_ZH[dimId][value]) || value);
  // A trait dimension's own name, for the sidebar and the axis.
  const dimLabel = (d) => (isZh() && d.labelZh) || d.label;
  const traitIcon = (dimId, value) => (dimId === "country" ? flag(value) : "");

  // ── Render ─────────────────────────────────────────────────────────────────

  // 2.15.3 (audit 2026-11-10): every redraw rebuilt the page and the
  // keyboard focus fell to the body. The control in use is found again by
  // its data- attributes (focusKey) and focused.
  function render() {
    const mark = app.root ? focusMark(app.root) : null;
    const y = window.scrollY, tab = app.root ? app.root.dataset.tab : "";
    // 2.22.0 (N2): the year starts at today, its right end, where it is wider than the screen; a redraw keeps its place
    const cal = app.root ? app.root.querySelector("[data-cal]") : null, calAt = cal ? cal.scrollLeft : null;
    renderAll();
    const cal2 = app.root ? app.root.querySelector("[data-cal]") : null;
    if (cal2) cal2.scrollLeft = calAt === null ? cal2.scrollWidth : calAt;
    focusBack(app.root, mark);
    // 2.17.0 (user: removing duplicates "keeps making the page stick up"):
    // a redraw of the same tab leaves the page where it was
    if (app.root && app.root.dataset.tab === tab && Math.abs(window.scrollY - y) > 1) window.scrollTo(window.scrollX, y);
  }
  function focusMark(root) {
    const a = document.activeElement;
    if (!a || a === root || !root.contains || !root.contains(a)) return null;
    const sel = focusKey(a);
    return sel ? { sel, n: [...root.querySelectorAll(sel)].indexOf(a) } : null;
  }
  function focusBack(root, mark) {
    if (!root || !mark) return;
    const all = [...root.querySelectorAll(mark.sel)];
    const el = all[mark.n] || all[0];
    if (el && el !== document.activeElement) { try { el.focus({ preventScroll: true }); } catch (_) { el.focus(); } }
  }

  // 2.17.4 (plan 2026-12-05): the Settings tab, the .yml's five settings as
  // Performers Toolkit draws its own, saved through Suite Data's client (the
  // settings stay in the plugin config). A change goes through applySettings
  // as the Stats page's own read does: the dashboard takes it at once.
  const SETTINGS = suiteSettings({
    id: PLUGIN_ID, name: "Insights",
    // 语言可能晚于本行到达，故用 getter，每次 suiteSettings 取用时都重新判定
    get groups() { return isZh() ? [
      { title: "统计页", icon: "page", c: "bl", items: [
        { k: "showStashNumbers", label: "Stash 自带的数字", hint: "关闭后隐藏 Stash 自己那几行数字，全部由 Insights 显示" },
        { k: "hideMovies", inv: true, label: "影片标签页", hint: "安装并启用 Movies Toolkit 插件后才显示" }] },
      { title: "统计范围", icon: "eye", c: "ma", items: [
        { k: "hideO", inv: true, label: "O 计数", hint: "关闭后 Insights 里不再出现任何 O 相关内容，「你」页改为统计播放次数" },
        { k: "imagePerformers", label: "只出现在图片里的演员", hint: "把只出现在图片或图集里的演员也算进来" },
        { k: "hideStashBox", inv: true, label: "Stash-box 信息", hint: "元数据健康里的 StashDB 链接行，以及各工具包的 stash-box 待办" }] }] : [
      { title: "Stats page", icon: "page", c: "bl", items: [
        { k: "showStashNumbers", label: "Stash's own numbers", hint: "Off: Stash's rows of numbers are hidden; Insights shows all of them" },
        { k: "hideMovies", inv: true, label: "Movies tab", hint: "Shown when the Movies Toolkit plugin is installed and enabled" }] },
      { title: "What is counted", icon: "eye", c: "ma", items: [
        { k: "hideO", inv: true, label: "O's", hint: "Off: nothing about O's anywhere in Insights; the You tab counts plays" },
        { k: "imagePerformers", label: "Performers with images only", hint: "Count performers who are only in images or galleries too" },
        { k: "hideStashBox", inv: true, label: "Stash-box information", hint: "StashDB link rows in Metadata health and the toolkits' stash-box to-dos" }] }]; },
    read: () => SD.read(),
    update: (fn) => SD.update(fn),
    toast: (t, k) => RT.toast(t, k),
    changed: (k, v, map) => { if (map && typeof map === "object") app.config = map; applySettings(app.config, false, null, null); },
  });

  function renderAll() {
    const root = app.root;
    if (!root) return;
    CLICKS.length = 0;
    const tab = shownTab();
    root.dataset.tab = tab;
    root.innerHTML = `
      <div class="ins-head"><span class="ins-title" role="heading" aria-level="2">${ic("spark")}Insights</span>
        <div class="ins-meta"><span class="ins-upd${app.syncing ? " busy" : ""}">${esc(metaText())}</span>
          ${dataButton()}<button class="ins-btn" data-act="refresh" data-tip="${tc("读取自上次以来变化的内容", "Reads what changed since the last read")}">${ic("refresh")} ${tc("重新读取", "Read again")}</button>${app.data
            ? `<button class="ins-chip" data-act="refreshall" data-tip="${tc("较慢：重新读取所有场景、演员和工作室。用于发现快速读取看不到的新 phash 和磁盘上改过的文件", "Slower: every scene, performer and studio again. For new phashes and files changed on disk, which the quick check cannot see")}">${tc("全部重新读取", "Read everything again")}</button>` : ""}</div>
        <div class="ins-tabs" role="tablist" aria-label="Insights">${tabsShown().map((t) => `<button class="ins-tab${tab === t[0] ? " on" : ""}" role="tab" aria-selected="${tab === t[0] ? "true" : "false"}" style="--tc:var(--${t[3]})" data-tab="${t[0]}">${ic(t[2])}${tabLabel(t)}</button>`).join("")}</div></div>
      <div class="ins-body"></div>
      <div class="ins-foot">${tc("每根条形、每一行和每个磁贴都会在 Stash 中打开对应的列表。全部在你的浏览器中算出来；数据不会外传。", "Every bar, row and tile opens the matching list in Stash. Worked out in your browser; nothing leaves it.")}</div>`;
    const body = root.querySelector(".ins-body");
    // 2.17.4: Settings needs only the config, not the library
    if (tab === "settings") { body.innerHTML = `<div data-sxs-host>${SETTINGS.html()}</div>`; SETTINGS.mount(body.querySelector("[data-sxs-host]")); }
    else if (app.error) body.innerHTML = `<div class="ins-error">${tc(`Insights 无法载入你的媒体库：${esc(app.error)}。`, `Insights could not load your library: ${esc(app.error)}.`)} <button class="ins-btn" data-act="refresh">${tc("重试", "Try again")}</button></div>`;
    else if (!app.model) body.innerHTML = `<div class="ins-progress">${esc(app.progress || tc("正在读取你的媒体库…", "Reading your library…"))}<div class="bar"><i></i></div></div>`;
    else ({ you: renderYou, actions: renderActions, library: renderLibrary, files: renderFiles, health: renderHealth, collection: renderCollection,
       movies: renderMovies }[tab] || renderYou)(body);
    // 2.17.0: measured after the body is in. Before it, this read the layout
    // of a page with an empty body, so the browser clamped the scroll to the
    // top: every redraw (a tick, each duplicate group removed, the background
    // read catching up) threw the page up.
    tabInView(root);
  }

  function metaText() {
    if (!app.data) return "";
    const when = isZh() ? `${agoZh(app.data.at)}更新` : `updated ${RT.ago(app.data.at)}`;
    return when + (app.syncing ? ` · ${app.syncing}` : app.syncNote ? ` · ${app.syncNote}` : "");
  }
  // Only the line in the header, so a check never redraws what is being read.
  function renderMeta() {
    const el = app.root && app.root.querySelector(".ins-upd");
    if (!el) return;
    el.textContent = metaText();
    el.classList.toggle("busy", !!app.syncing);
  }

  const chipFor = (grp, key, v, label, c) => `<button class="ins-chip${app[grp][key] === v ? " on" : ""}" aria-pressed="${app[grp][key] === v}" ${c ? `style="--c:var(--${c})"` : ""} data-set="${grp}.${key}=${v}">${label}</button>`;
  const go = (url, label = "Open") => `<span class="ins-go" data-go="${esc(url)}">${esc(label)}${ic("arrow")}</span>`;

  function importBanner() {
    if (!app.ostats || app.config.ostatsImported === "true") return "";
    return `<div class="ins-card ins-banner"><span class="ins-badge">${ic("clock")}</span><span>${tc(`发现来自 O Stats 插件的 <b>${app.ostats.days}</b> 天观看时长。导进来，你的观看历史就能接着算。`, `Found <b>${app.ostats.days}</b> days of watch time from the O Stats plugin.
      Bring them in so your watch history starts where it left off.`)}</span><button class="ins-btn" data-act="import">${tc("导入", "Import")}</button></div>`;
  }

  // ── You ───────────────────────────────────────────────────────────────────

  // O's in Flexoki blue like everywhere in the suite (magenta up to 2.5).
  // Plays share the ramp; the calendar shows one or the other, never both.
  // The steps are theme tokens (--ins-<ramp><n>, worked out in THEME's
  // extra): Flexoki's own steps with Flexoki on, the theme's surface into
  // the hue without it.
  const RAMP_STEPS = { o: ["#133051", "#1A4F8C", "#205EA6", "#4385BE", "#92BFDB"],
                       watch: ["#14302D", "#1C5A54", "#24837B", "#3AA99F", "#87D3C3"],
                       hour: ["#2A2640", "#3F3765", "#5E409D", "#8B7EC8", "#C4B9F0"] };
  const RAMP_HUE = { o: "bl", watch: "cy", hour: "pu" };
  const rampOf = (k) => ["var(--sx-ui)"].concat([1, 2, 3, 4, 5].map((n) => `var(--ins-${k}${n})`));
  const RAMP = { o: rampOf("o"), watch: rampOf("watch"), hour: rampOf("hour"), play: rampOf("o") };
  function heat(v, max, ramp) {
    if (v <= 0) return ramp[0];
    const r = v / max;
    return ramp[r < 0.2 ? 1 : r < 0.4 ? 2 : r < 0.6 ? 3 : r < 0.85 ? 4 : 5];
  }
  const os = (n) => tc(`${fmtN(n)} 次 O`, `${fmtN(n)} O${n === 1 ? "" : "'s"}`);
  // What the You tab counts (`m.act`): O's, or with "Hide O's" (2.4) plays,
  // for a library of home videos where an O counter means nothing. The same
  // cards and sentences, worded for each.
  const WORDS = {
    o: { n: os, word: "O", one: "an O", many: "O's", Many: "O's", unit: "O's", icon: "drop", c: "o", ramp: "o" },
    plays: { n: (n) => plural(n, "play"), word: "play", one: "a play", many: "plays", Many: "Plays", unit: "plays", icon: "play", c: "bl", ramp: "play" },
  };
  const WORDS_ZH = {
    o: { n: os, word: "O", one: "一次 O", many: "O", Many: "O", unit: " 次 O", icon: "drop", c: "o", ramp: "o" },
    plays: { n: (n) => plural(n, "play"), word: "播放", one: "一次播放", many: "播放", Many: "播放", unit: " 次播放", icon: "play", c: "bl", ramp: "play" },
  };
  const wordsOf = (m) => (isZh() ? WORDS_ZH : WORDS)[m.noO ? "plays" : "o"];
  // Scene lists opened from a ranking: most O's first, or most played.
  const topSort = () => (app.set.hideO ? "play_count" : "o_counter");

  function weekSum(m, off) {
    let v = 0;
    const ws = addDays(weekStart(m.now), off * 7);
    for (let i = 0; i < 7; i++) v += m.act.byDay.get(dayKey(addDays(ws, i))) || 0;
    return v;
  }
  function monthSum(m, off) {
    const d = new Date(m.now), from = new Date(d.getFullYear(), d.getMonth() + off, 1).getTime(), to = new Date(d.getFullYear(), d.getMonth() + off + 1, 1).getTime();
    let v = 0;
    for (let x = from; x < to; x = addDays(x, 1)) v += m.act.byDay.get(dayKey(x)) || 0;
    return v;
  }

  function weekMini(m) {
    const ws = weekStart(m.now), today = dayKey(m.now), W = wordsOf(m);
    const vals = Array.from({ length: 7 }, (_, i) => { const d = addDays(ws, i); return { d, k: dayKey(d), v: m.act.byDay.get(dayKey(d)) || 0 }; });
    const max = Math.max(1, ...vals.map((x) => x.v));
    return `<div class="ins-week">${vals.map((x) => `<div class="${x.k === today ? "today" : ""}" data-day="${x.k}" style="cursor:pointer"
      data-tip="${esc(tc(`${fmtDate(x.d, { weekday: "long", month: "short", day: "numeric" })}：${W.n(x.v)}`, `${fmtDate(x.d, { weekday: "long", month: "short", day: "numeric" })}: ${W.n(x.v)}`))}"><b>${x.d > m.now ? "" : x.v}</b>
      <i class="${x.v ? "" : "z"}" style="height:${x.v ? Math.max(8, Math.round((x.v / max) * 74)) : 4}px"></i>${esc(new Date(x.d).toLocaleDateString(undefined, { weekday: "narrow" }))}</div>`).join("")}</div>`;
  }

  function calendarHtml(m) {
    const cal = m.act.cal, today = dayKey(m.now), W = wordsOf(m);
    const weeks = cal.cells.length / 7;
    // month labels with that month's total, over the column its first week starts in
    const monthTotals = new Map();
    for (const c of cal.cells) if (!c.future) { const k = c.key.slice(0, 7); monthTotals.set(k, (monthTotals.get(k) || 0) + c.value); }
    let months = "";
    for (let w = 0; w < weeks; w++) {
      const d = new Date(cal.cells[w * 7].from);
      const first = w === 0 ? d.getDate() <= 7 : new Date(cal.cells[(w - 1) * 7].from).getMonth() !== d.getMonth();
      const k = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
      months += `<span>${first ? `${esc(d.toLocaleDateString(undefined, { month: "short" }))}<b>${monthTotals.get(k) || 0}</b>` : ""}</span>`;
    }
    // 2.15.3 (audit 2026-11-10): about 365 unnamed tab stops. Now one: the
    // day shown below (or today), the arrow keys move along the weeks (calKey),
    // and each day is named ("3 Nov: 4 plays").
    const nOf = (c) => W.n(c.value) + (m.picDays.get(c.key) ? tc(`（图片 ${fmtN(m.picDays.get(c.key))} 次）`, ` (${fmtN(m.picDays.get(c.key))} on pictures)`) : "");
    const pick = cal.cells.some((c) => !c.future && c.key === app.you.day) ? app.you.day : today;
    const cells = cal.cells.map((c) => c.future ? `<i class="f" aria-hidden="true"></i>`
      : `<i class="${c.key === today ? "today" : ""}" style="background:${heat(c.value, cal.max, RAMP[W.ramp])}" data-day="${c.key}" role="button" tabindex="${c.key === pick ? "0" : "-1"}"
          aria-label="${esc(fmtDate(c.from, { day: "numeric", month: "short" }))}: ${esc(nOf(c))}" data-tip="${esc(fmtDate(c.from, { weekday: "short", month: "short", day: "numeric", year: "numeric" }))}: ${nOf(c)}"></i>`).join("");
    const total = cal.cells.reduce((a, c) => a + c.value, 0);
    const pics = cal.cells.reduce((a, c) => a + (m.picDays.get(c.key) || 0), 0);
    const legend = RAMP[W.ramp].map((col) => `<i style="background:${col}"></i>`).join("");
    return `<div class="ins-scroll" data-cal><div class="ins-calin"><div class="ins-calm" style="grid-template-columns:repeat(${weeks},1fr)" aria-hidden="true">${months}</div>
      <div class="ins-cal" role="group" aria-label="${esc(tc(`一年的 ${W.many}，一天一格；方向键移动，Enter 打开当天`, `A year of ${W.many}, one square a day; arrow keys move, Enter opens the day`))}" style="grid-template-columns:repeat(${weeks},1fr)">${cells}</div></div></div>
      <div class="ins-legend" style="margin-top:10px"><span style="margin-right:auto">${tc(`${W.n(total)}，最近 12 个月${pics ? `，图片占 ${fmtN(pics)} 次` : ""}${m.act.undated ? ` · 另有 ${fmtN(m.act.undated)} 次没有日期` : ""}`, `${W.n(total)} in the last 12 months${pics ? `, ${fmtN(pics)} on pictures` : ""}${m.act.undated ? ` · ${fmtN(m.act.undated)} more without a date` : ""}`)}</span>
        ${tc(`少 ${legend} 多`, `less ${legend} more`)}</div>`;
  }

  function heatmapHtml(m) {
    const wh = m.act.wh, W = wordsOf(m);
    const max = Math.max(1, ...wh.flat());
    const days = isZh() ? ["周一", "周二", "周三", "周四", "周五", "周六", "周日"] : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const hl = (i) => (i === 0 ? "12a" : i < 12 ? `${i}a` : i === 12 ? "12p" : `${i - 12}p`);
    let h = `<span></span>${Array.from({ length: 24 }, (_, i) => `<span class="c">${i % 3 === 0 ? hl(i) : ""}</span>`).join("")}<span class="t">${tc("合计", "all")}</span>`;
    wh.forEach((row, d) => {
      h += `<span>${days[d]}</span>` + row.map((v, hr) => `<i style="background:${heat(v, max, RAMP.hour)}" data-tip="${tc(`${days[d]} ${hl(hr)} 至 ${hl((hr + 1) % 24)}：${W.n(v)}`, `${days[d]} ${hl(hr)} to ${hl((hr + 1) % 24)}: ${W.n(v)}`)}"></i>`).join("") +
        `<span class="t">${row.reduce((a, b) => a + b, 0)}</span>`;
    });
    const cols = Array.from({ length: 24 }, (_, hr) => wh.reduce((a, row) => a + row[hr], 0));
    h += `<span>${tc("合计", "all")}</span>${cols.map((v, hr) => `<span class="c" data-tip="${tc(`${hl(hr)} 至 ${hl((hr + 1) % 24)}，任意一天：${W.n(v)}`, `${hl(hr)} to ${hl((hr + 1) % 24)}, any day: ${W.n(v)}`)}">${v || ""}</span>`).join("")}<span class="t">${cols.reduce((a, b) => a + b, 0)}</span>`;
    return `<div class="ins-hm">${h}</div>`;
  }

  function statRow(icon, c, label, value, sub) {
    return `<div class="ins-chk"><span class="ins-sq" style="--c:var(--${c})">${ic(icon)}</span>
      <div><div class="n">${esc(label)}</div><div class="sub">${esc(sub || "")}</div></div><div class="v">${esc(value)}</div></div>`;
  }

  function perfRow(r, value, text, sub, max) {
    const p = r.p || { name: tc(`演员 ${r.id}`, `Performer ${r.id}`) };
    const counts = app.set.hideO ? plural(r.scenes, "scene") : tc(`${os(r.o)}，共 ${plural(r.scenes, "scene")}`, `${os(r.o)} in ${plural(r.scenes, "scene")}`);
    return `<div class="ins-li av click" data-go="/performers/${esc(r.id)}" data-tip="${esc(tc(`${p.name}\n${counts}\n播放 ${r.plays}× · 观看 ${fmtDur(r.watch)}`, `${p.name}\n${counts}\nplayed ${r.plays}× · watched ${fmtDur(r.watch)}`))}">
      ${avatar(p)}<div style="min-width:0"><div class="n">${esc(p.name)}</div><div class="sub">${sub}</div>
      <div class="ins-trk" style="height:5px;margin-top:4px"><i style="width:${Math.max(2, Math.round((value / Math.max(max, 1e-9)) * 100))}%"></i></div></div>
      <div class="v" style="color:var(--hi);font-weight:700">${text}</div></div>`;
  }

  // Ranked by the O lift, or with "Hide O's" the play lift.
  // 2.16.1 (design audit): through rankTraits, so a pull needs enough O's (or plays) to tell, the same
  // small-group size as the list below it, and the list's strength (log lift; `(lift - 1) x sqrt` put a
  // few scenes at 12x over hundreds at 1.7x, the 2.0 note's very case)
  // 2.22.0 (review 2026-12-22, N9): every trait over every scene in one go
  // held the page (0.8 s on a PC at 25,000 scenes). Now one trait at a time
  // with the page free in between; until then the last ones stay, or null.
  let pullsJob = null, pullsLast = { key: "", list: null };
  function strongestPulls(metric) {
    const dims = PERFORMER_TRAITS.concat(SCENE_TRAITS.filter((x) => x.id === "tags" || x.id === "studio"));
    const m = app.model, g = worksGender(m), key = `${metric}|${g === null ? "*" : g}`;
    const todo = dims.filter((d) => !m.traits.has(traitKey(d.id, g)));
    if (!todo.length) { pullsLast = { key, list: pullsOf(dims.map((d) => ({ d, T: traits(d.id) })), metric) }; return pullsLast.list; }
    if (!pullsJob || pullsJob.m !== m || pullsJob.g !== g) {
      const job = pullsJob = { m, g };
      const step = () => {
        if (pullsJob !== job) return;
        if (app.model !== m || worksGender(m) !== g) { pullsJob = null; return; }
        const d = todo.shift();
        if (d) { traits(d.id); setTimeout(step, 0); return; }
        pullsJob = null;
        if (onStats() && shownTab() === "you") render();
      };
      setTimeout(step, 0);
    }
    return pullsLast.key === key ? pullsLast.list : null;
  }
  function pullsOf(list, metric) {
    const out = [];
    for (const { d, T } of list) {
      for (const r of rankTraits(T, d.id, metric).rows) {
        if (!r.sure || r.mLift < 1.25 || r.scenes < 8) continue;
        out.push({ d, r, lift: r.mLift, share: r.mShare, score: r.score });
      }
    }
    return out.sort((a, b) => b.score - a.score).slice(0, 6);
  }

  function renderYou(el) {
    const m = app.model, y = app.you, A = m.act, W = wordsOf(m), st = A.st, noO = m.noO;
    // a remembered choice that is about O's is not drawn while they are hidden
    const metric = choice("metric", y.metric, noO), ptop = choice("top", y.top, noO);
    const today = A.byDay.get(dayKey(m.now)) || 0;
    const wk = weekSum(m, 0), lastWk = weekSum(m, -1);
    const wpo = noO ? null : watchPerO(m.watch, m.byDay, m.now);
    let watchWk = 0;
    for (let i = 0; i < 7; i++) watchWk += m.watch[dayKey(addDays(weekStart(m.now), i))] || 0;
    const lastToday = A.events.filter((e) => dayKey(e.t) === dayKey(m.now)).pop();
    const mo = monthSum(m, 0), lastMo = monthSum(m, -1);
    const L = m.lockdown;

    // over time
    const source = metric === "watch" ? m.watchByDay : A.byDay;
    const per = periodBars(source, y.kind, y.offset, m.now);
    const fmtV = metric === "watch" ? (v) => (v ? fmtDur(v) : "0") : fmtN;
    const pBars = per.bars.map((b) => ({ ...b, label: y.kind === "month" ? b.label : b.label,
      tip: `${y.kind === "year" ? fmtDate(b.from, { month: "long", year: "numeric" }) : fmtDate(b.from, { weekday: "short", month: "short", day: "numeric" })}: ${metric === "watch" ? fmtDur(b.value) : W.n(b.value)}`,
      hi: y.kind !== "year" && b.key === dayKey(m.now), future: b.from > m.now,
      click: y.kind === "year" ? () => { y.kind = "month"; y.offset = (new Date(b.from).getFullYear() - new Date(m.now).getFullYear()) * 12 + new Date(b.from).getMonth() - new Date(m.now).getMonth(); render(); }
                               : () => { y.day = b.key; render(); document.getElementById("ins-otd")?.scrollIntoView({ behavior: "smooth", block: "center" }); } }));
    const pTotal = per.bars.reduce((a, b) => a + b.value, 0);

    // a day
    const day = y.day || dayKey(m.now);
    const ev = dayEvents(m.scenes, day, noO);
    // 2.16.0: one row per scene with its time watched that day (the tracker's, as the total above it)
    const drows = dayRows(ev, m.watchScenes[day], m.get("sceneById", () => new Map(m.scenes.map((s) => [s.id, s]))));
    const dayPics = m.picOs.filter((e) => dayKey(e.t) === day);
    const dayN = noO ? ev.length : ev.filter((e) => e.o).length + dayPics.length, dayScenes = drows.length;
    const isToday = day === dayKey(m.now);

    // Lockdown: performers by time watched in their runs (older ones did not record it), then time locked
    const ldPeople = L ? [...L.perf.entries()].map(([id, x]) => ({ ...(m.people.byId.get(id) || { id, o: 0, scenes: 0, plays: 0, watch: 0 }),
      p: m.perfById.get(id) || null, ld: x })).sort((a, b) => b.ld.watched - a.ld.watched || b.ld.ms - a.ld.ms) : [];
    const pmode = choice("mode", y.mode === "lockdown" && !ldPeople.length ? "byO" : y.mode, noO);
    const pall = pmode === "lockdown" ? ldPeople : { byO: m.people.byO, byRate: m.people.byRate, byPlays: m.people.byPlays, byWatch: m.people.byWatch, neglected: m.people.neglected }[pmode];
    const plist = pall.slice(0, y.pmore ? 50 : 10);
    const pmax = plist.length ? (pmode === "byRate" ? plist[0].perScene : pmode === "byWatch" ? plist[0].watch : pmode === "byPlays" ? plist[0].plays
      : pmode === "lockdown" ? Math.max(...plist.map((r) => r.ld.watched)) || Math.max(...plist.map((r) => r.ld.ms)) : Math.max(1, ...plist.map((r) => r.o))) : 1;
    const ldMark = (r) => { const x = L && L.perf.get(r.id); return x ? ` · <span style="color:var(--re)">${ic("lock")}</span> ${plural(x.runs, "run")}` : ""; };
    const ldDay = (L && L.byDay.get(day)) || [];
    const tops = { byO: m.top.byO, byPlays: m.top.byPlays, unvisited: m.top.unvisited }[ptop] || [];
    const bl = m.backlog, blMax = Math.max(1, ...bl.map((b) => b.n)), blHalf = Math.ceil(bl.length / 2);
    const blIcon = { "eye-off": "eyeoff", star: "star", "player-pause": "pause", "drop-off": "dropoff", heart: "heart", folder: "folder" };
    const blColor = { unwatched: "bl", unrated: "ye", started: "cy", teasers: "or", loved: "ma", unorganized: "tx2" };
    // only the choices that can be in effect; Lockdown only with its runs
    const chips = (key, c) => choices(key, noO).filter(([v]) => v !== "lockdown" || ldPeople.length)
      .map(([v, label]) => `<button class="ins-chip${(key === "mode" ? pmode : key === "top" ? ptop : metric) === v ? " on" : ""}" aria-pressed="${(key === "mode" ? pmode : key === "top" ? ptop : metric) === v}" style="--c:var(--${v === "watch" && key === "metric" ? "cy" : c})" data-set="you.${key}=${v}">${label}</button>`).join("");
    const perfSub = (r) => (noO ? plural(r.scenes, "scene") : `${os(r.o)} · ${plural(r.scenes, "scene")}`);

    el.innerHTML = importBanner() + `
      <section class="ins-card ins-hero" style="--c:var(--${W.c});--ck:var(--otx)">
        <div><div class="k">${ic(W.icon)}${tc("本周", "THIS WEEK")}</div><div class="big">${W.n(wk)}</div>
          <div class="s">${st.current ? tc(`连续 <b>${st.current} 天</b>${st.atRisk ? `，今天再来一次就能续上` : ""}。 `, `A <b>${st.current}-day streak</b>${st.atRisk ? `, and ${W.one} today keeps it going` : ""}. `) : st.daysSinceLast !== null ? tc(`距上次 ${W.word} 已经 ${plural(st.daysSinceLast, "day")}。 `, `${plural(st.daysSinceLast, "day")} since the last ${W.word}. `) : ""}
            ${st.best.len ? tc(`你的最好成绩是 <b>${plural(st.best.len, "day")}</b>。 `, `Your best is <b>${plural(st.best.len, "day")}</b>. `) : ""}${lastWk || wk ? tc(`上周：${W.n(lastWk)}。 `, `Last week: ${W.n(lastWk)}. `) : ""}
            ${watchWk ? tc(`这周你看了 <b>${fmtDur(watchWk)}</b>${wpo ? `，按最近 30 天算每次 O 约 ${fmtDur(wpo)}` : ""}。`, `You watched <b>${fmtDur(watchWk)}</b> this week${wpo ? `, about ${fmtDur(wpo)} per O over the last 30 days` : ""}.`) : wpo ? tc(`最近 30 天每次 O 大约看 <b>${fmtDur(wpo)}</b>。`, `About <b>${fmtDur(wpo)}</b> of watching per O over the last 30 days.`) : ""}
            ${L && L.week.runs ? tc(` 本周 <b>${plural(L.week.runs, "lockdown")}</b>${L.week.done ? `，${fmtN(L.week.done)} 次脱出` : ""}。`, ` <b>${plural(L.week.runs, "lockdown")}</b> this week${L.week.done ? `, ${fmtN(L.week.done)} got out` : ""}.`) : ""}</div></div>
        ${weekMini(m)}
      </section>
      <div class="ins-tiles">
        ${tile(W.icon, W.c, tc("今天", "Today"), today, lastToday ? tc(`最后一次 ${fmtTime(lastToday.t)}`, `last at ${fmtTime(lastToday.t)}`) : tc("今天还没有", "none yet today"))}
        ${tile("calendar", "or", tc("本月", "This month"), mo, tc(`上月 ${W.n(lastMo)}`, `${W.n(lastMo)} last month`))}
        ${tile("flame", "ye", tc("最长连续", "Best streak"), st.best.len ? plural(st.best.len, "day") : "–", st.best.len ? tc(`${fmtDate(st.best.from, { month: "short", day: "numeric" })} 至 ${fmtDate(st.best.to)}`, `${fmtDate(st.best.from, { month: "short", day: "numeric" })} to ${fmtDate(st.best.to)}`) : tc(`还没有带日期的 ${W.many}`, `no dated ${W.many} yet`))}
        ${tile("trophy", "cy", tc("记录日", "Record day"), A.record ? W.n(A.record.n) : "–", A.record ? fmtDate(parseDay(A.record.day), { weekday: "short", month: "short", day: "numeric", year: "numeric" }) : "")}
      </div>
      ${card({ title: tc(`一年的 ${W.many}`, `A year of ${W.many}`), icon: "calendar", c: W.c, right: tc("点击某天可打开它", "click a day to open it") }, calendarHtml(m))}
      <div class="ins-grid">
        ${card({ title: metric === "watch" ? tc("观看时长", "Watch time") : tc(`${W.Many} 随时间变化`, `${W.Many} over time`), icon: "trend", c: metric === "watch" ? "cy" : W.c,
          right: `${chips("metric", W.c)}
            ${chipFor("you", "kind", "week", tc("周", "Week"))}${chipFor("you", "kind", "month", tc("月", "Month"))}${chipFor("you", "kind", "year", tc("年", "Year"))}`,
          sub: `<button class="ins-nav" data-nav="-1" aria-label="${tc("更早", "Earlier")}">${ic("left")}</button> <b style="color:var(--hi);margin:0 8px">${esc(per.title)}</b>
            <button class="ins-nav" data-nav="1" aria-label="${tc("更晚", "Later")}" ${y.offset >= 0 ? "disabled" : ""}>${ic("right")}</button>
            <span style="margin-left:10px">${tc(`${metric === "watch" ? `看了 ${fmtDur(pTotal)}` : W.n(pTotal)} · ${y.kind === "year" ? "点击某个月可打开它" : "点击某天查看"}`, `${metric === "watch" ? `${fmtDur(pTotal)} watched` : W.n(pTotal)} · ${y.kind === "year" ? "click a month to open it" : "click a day to see it"}`)}</span>` },
          barChart(pBars, { fmt: fmtV, c: metric === "watch" ? "cy" : W.c }) +
          (metric === "watch" && !Object.keys(m.watch).length ? `<div class="ins-note">${tc("观看时长在场景播放器播放时累计；目前还没有记录。", "Watch time counts while a scene's player plays; nothing is counted yet.")}</div>` : ""))}
        ${card({ title: tc("时间分布", "When"), icon: "clock", c: "pu", sub: tc(`按星期与小时的 ${W.Many}，并给出各项合计`, `${W.Many} by weekday and hour, with totals for each`) }, `<div class="ins-scroll">${heatmapHtml(m)}</div>`)}
      </div>
      <div class="ins-grid">
        ${card({ title: isToday ? tc("今天", "Today") : esc(fmtDate(parseDay(day), { weekday: "long", month: "long", day: "numeric", year: "numeric" })), icon: "calendar", c: "cy", id: "ins-otd",
          right: `<button class="ins-nav" data-daynav="-1" aria-label="${tc("前一天", "Day before")}">${ic("left")}</button><button class="ins-nav" data-daynav="1" aria-label="${tc("后一天", "Day after")}" ${isToday ? "disabled" : ""}>${ic("right")}</button>` },
          `<div class="ins-stats"><span><b style="color:var(--${W.c})">${dayN}</b>${W.unit}</span><span><b style="color:var(--cy)">${fmtDur(m.watch[day] || 0)}</b>${tc("观看", "watched")}</span><span><b>${dayScenes}</b>${tc(" 个场景", "scenes")}</span></div>
          <div class="ins-day"><div class="axis"></div>${ev.map((e) => {
            const d = new Date(e.t), x = ((d.getHours() * 60 + d.getMinutes()) / 1440) * 100;
            return `<span class="dot ${e.o ? "o" : "p"}" style="left:${x.toFixed(2)}%" data-go="/scenes/${esc(e.scene.id)}" data-tip="${esc(fmtTime(e.t))} · ${esc(e.scene.title)}${e.o ? " · O" : tc(" · 已播放", " · played")}"></span>`; }).join("")}${dayPics.map((e) => {
            const d = new Date(e.t), x = ((d.getHours() * 60 + d.getMinutes()) / 1440) * 100;
            return `<span class="dot o" style="left:${x.toFixed(2)}%" data-go="/images/${esc(e.image)}" data-tip="${esc(fmtTime(e.t))} · ${tc("图片上的 O", "O on a picture")}"></span>`; }).join("")}</div>
          <div class="ins-hours"><span>12a</span><span>6a</span><span>12p</span><span>6p</span><span>12a</span></div>
          ${ldDay.map((e) => `<div class="ins-li click" data-go="/lockdown"><span class="ins-sq" style="--c:var(--re);width:28px;height:28px">${ic("lock")}</span>
            <div style="min-width:0"><div class="n">${e.fight ? tc("对决", "Fight") : "Lockdown"} · ${esc(e.name || "?")}</div><div class="sub">${tc(`${esc(fmtTime(e.at))} 至 ${esc(fmtTime(e.at + (e.ms || 0)))} · ${e.fight ? (e.result === "done" && e.fight.won ? "获胜" : e.fight.ko ? "被击倒" : "落败") + (typeof e.fight.fv === "number" ? ` · 专注 ${Math.round(e.fight.fv)}` : "") : e.result === "done" ? "成功脱出" : "放弃"}${typeof e.heat === "number" ? ` · 热度 ${Math.round(e.heat * 10) / 10}` : ""}${ldHasWatch(e) && e.watchedMs ? ` · 观看 ${fmtDur(e.watchedMs / 1000)}` : ""}`, `${esc(fmtTime(e.at))} to ${esc(fmtTime(e.at + (e.ms || 0)))} · ${e.fight ? (e.result === "done" && e.fight.won ? "won" : e.fight.ko ? "knocked out" : "lost") + (typeof e.fight.fv === "number" ? ` · Focus ${Math.round(e.fight.fv)}` : "") : e.result === "done" ? "got out" : "gave up"}${typeof e.heat === "number" ? ` · heat ${Math.round(e.heat * 10) / 10}` : ""}${ldHasWatch(e) && e.watchedMs ? ` · watched ${fmtDur(e.watchedMs / 1000)}` : ""}`)}</div></div></div>`).join("")}
          ${dayPics.map((e) => `<div class="ins-li click" data-go="/images/${esc(e.image)}"><span class="ins-sq" style="--c:var(--o);width:28px;height:28px">${ic("image")}</span>
            <div style="min-width:0"><div class="n">${tc("图片上的 O", "O on a picture")}</div><div class="sub">${esc(fmtTime(e.t))}</div></div><div class="v"><span style="color:var(--otx)">${ic("drop")}</span></div></div>`).join("")}
          <div ${y.dmore && drows.length > 10 ? 'class="ins-scroll" style="max-height:520px;margin-top:8px"' : 'style="margin-top:8px"'}>${drows.length ? drows.slice(0, y.dmore ? drows.length : 10).map((r) => `<div class="ins-li click" data-go="/scenes/${esc(r.scene.id)}">${thumb(r.scene)}
            <div style="min-width:0"><div class="n">${esc(r.scene.title)}</div><div class="sub">${[r.t !== null ? esc(fmtTime(r.t)) : "", r.o > 1 ? os(r.o) : "",
              r.secs ? tc(`观看 ${fmtWatched(r.secs)}`, `${fmtWatched(r.secs)} watched`) : r.o ? "" : tc("已播放", "played")].filter(Boolean).join(" · ")}</div></div>
            <div class="v">${r.o ? `<span style="color:var(--otx)">${ic("drop")}</span>` : `<span style="color:var(--cy)">${ic("play")}</span>`}</div></div>`).join("") +
            // 2.20.1 (forum, Insights #37: "It says 'and x more scenes' but isn't clickable"): a button that lists them all
            (drows.length > 10 ? `<div class="ins-note"><button class="ins-chip" data-set="you.dmore=${y.dmore ? "false" : "true"}">${y.dmore ? tc("收起", "show fewer") : tc(`再显示 ${plural(drows.length - 10, "scene")}`, `show ${plural(drows.length - 10, "more scene")}`)}</button></div>` : "") : dayPics.length ? "" : `<div class="ins-empty">${tc("这一天没有任何记录。", "Nothing recorded on this day.")}</div>`}</div>`)}
        ${card({ title: tc("节奏", "Rhythm"), icon: "flame", c: "ye" },
          statRow("flame", "or", tc("当前连续", "Current streak"), plural(st.current, "day"), st.atRisk ? `${tc(`今天再来${W.one}就能续上`, `${W.one} today keeps it going`)}` : st.current ? tc("仍在继续", "still going") : st.daysSinceLast !== null ? tc(`距上次 ${W.word} 已经 ${plural(st.daysSinceLast, "day")}`, `${plural(st.daysSinceLast, "day")} since the last ${W.word}`) : "") +
          statRow("trophy", "ye", tc("最长连续", "Best streak"), plural(st.best.len, "day"), st.best.len ? tc(`${fmtDate(st.best.from)} 至 ${fmtDate(st.best.to)}`, `${fmtDate(st.best.from)} to ${fmtDate(st.best.to)}`) : "") +
          statRow("calendar", "bl", tc("最长间隔", "Longest break"), plural(st.longestBreak, "day"), tc(`两次有 ${W.word} 的日子之间`, `between two days with ${W.one}`)) +
          statRow("clock", "cy", tc("通常间隔", "Usually"), st.avgGapDays ? tc(`每 ${st.avgGapDays.toFixed(1)} 天一次`, `every ${st.avgGapDays.toFixed(1)} days`) : "–", tc(`平均来看，从一个有 ${W.word} 的日子到下一个`, `on average, from one ${W.word} day to the next`)) +
          statRow(W.icon, W.c, tc("记录日", "Record day"), A.record ? W.n(A.record.n) : "–", A.record ? fmtDate(parseDay(A.record.day)) : "") +
          statRow(W.icon, "pu", tc("累计", "All time"), W.n(A.events.length + A.undated), tc(`${fmtN(noO ? m.lib.totals.played : m.lib.totals.withO)} 个场景有${m.picOs.length ? `，图片占 ${fmtN(m.picOs.length)} 次` : ""}`, `${fmtN(noO ? m.lib.totals.played : m.lib.totals.withO)} scenes have one${m.picOs.length ? `, ${fmtN(m.picOs.length)} on pictures` : ""}`)))}
      </div>
      ${lockdownCard(m)}
      ${picturesCard(m)}
      ${worksCard(m, y)}
      <div class="ins-grid">
        ${card({ title: tc("你的演员", "Your performers"), icon: "users", c: "ma", right: chips("mode", "ma"),
          sub: pmode === "lockdown" ? tc("每个演员在 Lockdown 对局中被观看的时长（较早的对局没有记录），再按锁定时间排。", "Time watched during Lockdown runs on each performer (older runs did not record it), then time locked.") : pmode === "byWatch" ? tc("在 Stash 中的播放时长，全部场景。", "Time played in Stash, all scenes.") : pmode === "byPlays" ? tc("在 Stash 中的播放次数，全部场景。", "Plays in Stash, all scenes.") : "" },
          (plist.length ? plist.map((r) => pmode === "byRate" ? perfRow(r, r.perScene, r.perScene.toFixed(2), tc(`${os(r.o)}，共 ${plural(r.scenes, "scene")}${ldMark(r)}`, `${os(r.o)} in ${plural(r.scenes, "scene")}${ldMark(r)}`), pmax)
            : pmode === "byWatch" ? perfRow(r, r.watch, fmtDur(r.watch), `${perfSub(r)}${ldMark(r)}`, pmax)
            : pmode === "byPlays" ? perfRow(r, r.plays, `${fmtN(r.plays)}×`, tc(`${perfSub(r)} · 观看 ${fmtDur(r.watch)}${ldMark(r)}`, `${perfSub(r)} · watched ${fmtDur(r.watch)}${ldMark(r)}`), pmax)
            : pmode === "lockdown" ? perfRow(r, r.ld.watched || r.ld.ms, r.ld.watched ? fmtDur(r.ld.watched / 1000) : "–",
                tc(`${plural(r.ld.runs, "run")} · 锁定 ${fmtDur(r.ld.ms / 1000)}`, `${plural(r.ld.runs, "run")} · locked ${fmtDur(r.ld.ms / 1000)}`), pmax)
            : pmode === "neglected" ? perfRow(r, r.o, r.o, r.lastO ? tc(`最爱 · 最后一次 O ${fmtDate(r.lastO)}`, `favourite · last O ${fmtDate(r.lastO)}`) : tc("最爱 · 还没有 O", "favourite · no O yet"), pmax)
            : perfRow(r, r.o, r.o, tc(`${plural(r.scenes, "scene")} · 播放 ${r.plays}×${ldMark(r)}`, `${plural(r.scenes, "scene")} · played ${r.plays}×${ldMark(r)}`), pmax)).join("")
            : `<div class="ins-empty">${pmode === "neglected" ? tc("每个最爱最近半年都有过 O。", "Every favourite has had an O in the last six months.") : tc("这里还没有内容。", "Nothing here yet.")}</div>`) +
          (pall.length > 10 ? `<div class="ins-note"><button class="ins-chip" data-set="you.pmore=${y.pmore ? "false" : "true"}">${y.pmore ? tc("少显示一些", "show fewer") : tc(`再显示 ${fmtN(Math.min(50, pall.length) - 10)} 条`, `show ${fmtN(Math.min(50, pall.length) - 10)} more`)}</button></div>` : ""))}
        ${card({ title: noO ? tc("播放最多的场景", "Your most played scenes") : tc("你的场景", "Your scenes"), icon: "play", c: "or", right: choices("top", noO).length > 1 ? chips("top", "or") : "" },
          tops.length ? tops.map((s) => `<div class="ins-li click" data-go="/scenes/${esc(s.id)}">${thumb(s)}
            <div style="min-width:0"><div class="n">${esc(s.title)}</div><div class="sub">${noO ? tc(`播放 ${s.plays}×${s.playDur ? ` · ${fmtDur(s.playDur)}` : ""}`, `played ${s.plays}×${s.playDur ? ` · ${fmtDur(s.playDur)}` : ""}`) : tc(`${os(s.o)} · 播放 ${s.plays}×${s.lastO ? ` · 最后一次 O ${fmtDate(s.lastO)}` : ""}`, `${os(s.o)} · played ${s.plays}×${s.lastO ? ` · last O ${fmtDate(s.lastO)}` : ""}`)}</div></div>
            <div class="v" style="color:var(--hi);font-weight:700">${ptop === "byPlays" ? `${s.plays}×` : s.o}</div></div>`).join("")
            : `<div class="ins-empty">${ptop === "unvisited" ? tc("没有哪个有两次以上 O 的场景已经三个月没再有过 O。", "No scene with two or more O's has gone three months without another.") : tc("这里还没有内容。", "Nothing here yet.")}</div>`)}
      </div>
      ${card({ title: tc("你的队列", "Your queue"), icon: "list", c: "bl", sub: tc("每一项都会在 Stash 中打开恰好那些场景", "Each opens exactly those scenes in Stash") },
        `<div class="ins-grid" style="margin:0;gap:4px 28px">${[bl.slice(0, blHalf), bl.slice(blHalf)].map((half) => `<div>${rows(half.map((b) => ({
          label: b.label, value: b.n, icon: `<span class="ins-sq" style="--c:var(--${blColor[b.id]});width:26px;height:26px">${ic(blIcon[b.icon] || "folder")}</span>`,
          color: `var(--${blColor[b.id]})`, go: listUrl("/scenes", b.criteria, b.sort),
          tip: tc(`${b.label}：${plural(b.n, "scene")}${b.oldestDays !== null && b.n ? `\n最早添加于 ${b.oldestDays > 365 ? `${(b.oldestDays / 365).toFixed(1)} 年前` : `${b.oldestDays} 天前`}` : ""}`, `${b.label}: ${plural(b.n, "scene")}${b.oldestDays !== null && b.n ? `\noldest added ${b.oldestDays > 365 ? `${(b.oldestDays / 365).toFixed(1)} years` : `${b.oldestDays} days`} ago` : ""}`) })),
          { max: blMax, lw: "minmax(140px,200px)", vw: "64px" })}</div>`).join("")}</div>`)}`;
  }

  // Lockdown's runs (2.3), only when that plugin has any. Watched time comes
  // from the first Lockdown's 2.1 on (2.0 Edge runs too), so its share is of the time
  // locked in those runs only.
  function lockdownCard(m) {
    const L = m.lockdown;
    if (!L) return "";
    const ws = weekStart(m.now);
    const bars = Array.from({ length: 12 }, (_, i) => {
      const from = addDays(ws, (i - 11) * 7), b = L.weeks.get(dayKey(from)) || { done: 0, gaveUp: 0 };
      return { label: fmtDate(from, { month: "short", day: "numeric" }), value: b.done + b.gaveUp, hi: i === 11,
               tip: tc(`${fmtDate(from, { month: "short", day: "numeric" })} 那一周：${fmtN(b.done)} 次脱出，${fmtN(b.gaveUp)} 次放弃`, `Week of ${fmtDate(from, { month: "short", day: "numeric" })}: ${fmtN(b.done)} got out, ${fmtN(b.gaveUp)} gave up`) };
    });
    const where = (t) => (t.id ? `/${t.kind === "studio" ? "studios" : t.kind === "tag" ? "tags" : "performers"}/${t.id}` : null);
    const F = L.fights, bests = LD_KINDS.filter((k) => L.bestBy[k]);
    const kindZh = { fight: "对决", edge: "边缘", timer: "计时", finish: "完成", run: "对局" };
    return card({ title: "Lockdown", icon: "lock", c: "re", right: go("/lockdown", tc("打开 Lockdown", "Open Lockdown")),
        sub: tc("你在 Lockdown 插件里的对局与对决。较早的对局没有记录观看时长。", "Your runs and fights in the Lockdown plugin. Older runs did not record time watched.") },
      `<div class="ins-tiles" style="margin:0 0 12px">
        ${tile("lock", "re", tc("对局", "Runs"), fmtN(L.runs), tc(`${fmtN(L.done)} 次脱出 · ${fmtN(L.gaveUp)} 次放弃`, `${fmtN(L.done)} got out · ${fmtN(L.gaveUp)} gave up`))}
        ${tile("play", "bl", tc("对局中观看", "Watched in runs"), L.watchedMs ? fmtDur(L.watchedMs / 1000) : "–",
               L.watchedMs ? tc(`${pct(L.watchedMs / Math.max(1, L.watchLockedMs))} 占锁定的 ${fmtDur(L.watchLockedMs / 1000)}`, `${pct(L.watchedMs / Math.max(1, L.watchLockedMs))} of ${fmtDur(L.watchLockedMs / 1000)} locked`) : tc("较早的对局没有记录", "older runs did not record it"))}
        ${tile("flame", "or", tc("最高热度", "Highest heat"), L.bestHeat ? String(Math.round(L.bestHeat * 10) / 10) : "–", tc("脱出时", "got out of"))}
        ${F.n ? tile("trophy", "ye", tc("对决获胜", "Fights won"), fmtN(F.won), tc(`${fmtN(F.lost)} 次落败${L.runs > L.kept ? `（仅统计最近 ${fmtN(L.kept)} 次对局）` : ""}`, `${fmtN(F.lost)} lost${L.runs > L.kept ? `, in the last ${fmtN(L.kept)} runs` : ""}`)) : ""}
        ${F.fvN ? tile("pulse", "cy", tc("平均专注", "Average Focus"), fmtN(Math.round(F.fv)), tc(`共 ${fmtN(F.fvN)} 场对决`, `over ${plural(F.fvN, "fight")}`)) : ""}
        ${bests.map((k) => tile("trophy", "ye", tc(`最佳${kindZh[k]}`, `Best ${k}`), fmtN(L.bestBy[k].score), `${esc(L.bestBy[k].name || "?")} · ${fmtDate(L.bestBy[k].at)}`)).join("")
          || tile("trophy", "ye", tc("最高分", "Best score"), "–", tc("还没有", "none yet"))}
      </div>
      <div class="ins-grid" style="margin:0">
        <div><div class="ins-sub" style="margin:0 0 6px">${tc("最常锁定", "Locked to most")}</div>${rows(L.targets.slice(0, 6).map((t) => ({
          label: t.name, value: t.runs, text: plural(t.runs, "run"), go: where(t),
          tip: tc(`${t.name}：${plural(t.runs, "run")}，${fmtN(t.done)} 次脱出\n锁定 ${fmtDur(t.ms / 1000)}${t.watched ? `，观看 ${fmtDur(t.watched / 1000)}` : ""}`, `${t.name}: ${plural(t.runs, "run")}, ${fmtN(t.done)} got out\nlocked ${fmtDur(t.ms / 1000)}${t.watched ? `, watched ${fmtDur(t.watched / 1000)}` : ""}`) })),
          { lw: "minmax(110px,180px)", vw: "64px" })}</div>
        <div><div class="ins-sub" style="margin:0 0 6px">${tc("按周的对局", "Runs by week")}</div>${barChart(bars, { c: "re", height: 70 })}</div>
      </div>`);
  }

  // Pictures (2.7, the Slideshow plugin; 2.21.0 every viewer): shown while
  // Slideshow is installed, Insights has heard of a picture, or the library
  // has images. Slideshow's own record is read only, as before.
  const picSourceName = (k) => (k === "stash" ? tc("Stash 图片查看器", "Stash's image viewer") : k === "other" ? tc("其他查看器", "Other viewers") : k === "slideshow" ? tc("Slideshow", "Slideshow") : k);
  const picsHeard = () => Object.keys(picObj(app.pics.days)).length > 0 || Object.keys(picObj(app.pics.img)).length > 0;
  function picturesShown(m) {
    return !!app.set.slideshow || picsHeard() || +(m.stats && m.stats.image_count) > 0;
  }

  // ── The pictures joined to Stash (2.21.0) ─────────────────────────────────
  // Read when the You tab draws and Insights has pictures: each image not
  // read yet, IMAGE_BATCH to a request (a deleted one comes back null and is
  // not asked again), and once per load the images with an O (an O given in
  // Stash's viewer counts for a picture never timed). A failed read waits a
  // minute before the next try, so a redraw never asks again at once.
  async function picsEnsure() {
    const P = app.pimg;
    if (P.busy || Date.now() - (P.failAt || 0) < 60000) return;
    const ids = Object.keys(picObj(app.pics.img)).filter((id) => !P.meta.has(id) && !P.gone.has(id));
    const needO = !P.oAt && !app.set.hideO;
    if (!ids.length && !needO) return;
    P.busy = true; P.err = "";
    try {
      const fields = pick(await fieldsOf("Image"), IMAGE_WANT);
      for (let i = 0; i < ids.length; i += IMAGE_BATCH) {
        const part = ids.slice(i, i + IMAGE_BATCH);
        const d = await gql(imageQuery(part, fields));
        part.forEach((id, k) => { const x = d && d[`i${k}`]; if (x) P.meta.set(id, compactImage(x)); else P.gone.add(id); });
      }
      if (needO) {
        const d = await gql(`query { findImages(image_filter: { o_counter: { value: 0, modifier: GREATER_THAN } }, filter: { per_page: -1 }) { images { ${fields} } } }`);
        P.oImages = (d?.findImages?.images || []).map(compactImage);
        P.oAt = Date.now();
      }
    } catch (e) {
      P.err = e.message; P.failAt = Date.now();
      log(`Pictures could not be read: ${e.message}`, "error");
    } finally {
      P.busy = false; P.metaVer += 1;
      if (app.model && onStats()) render();
    }
  }
  // Insights' pictures shaped as scenes, built again when either side changed
  function picRows() {
    const P = app.pimg;
    if (P.rows && P.rowsFor === app.pics && P.rowsMeta === P.metaVer) return P.rows;
    P.rows = imageRows(app.pics, P.meta, app.set.hideO ? [] : P.oImages || []);
    P.rowsFor = app.pics; P.rowsMeta = P.metaVer; P.traits = new Map();
    return P.rows;
  }
  const IMG_DIMS = PERFORMER_TRAITS.concat(IMAGE_TRAITS);
  function imgTraits(dimId) {
    const list = picRows(), g = worksGender(app.model), key = `${dimId}|${g === null ? "*" : g}`;
    if (!app.pimg.traits.has(key)) app.pimg.traits.set(key, traitRows(list, app.model.perfById, IMG_DIMS.find((d) => d.id === dimId), { gender: g }));
    return app.pimg.traits.get(key);
  }

  function picturesCard(m) {
    if (!picturesShown(m)) return "";
    const ss = app.set.slideshow ? app.slideshow || parseSlideshow(null) : null;
    const M = picsModel(app.pics, ss, m.now);
    const S = ss ? m.get("pictures", () => picturesModel(ss, m.now, m.perfById)) : null;
    const head = { title: tc("图片", "Pictures"), icon: "image", c: "cy",
      sub: tc(`在图片页面、Stash 图片查看器${app.set.slideshow ? "、Slideshow 插件" : ""}以及任何会上报给 Insights 的查看器里看图片的时间（标签页在前台时）。`, `Time with pictures on an image's page, in Stash's image viewer${app.set.slideshow ? ", in the Slideshow plugin" : ""} and in any viewer that reports to Insights, while the tab is in front.`) };
    const bad = S && S.bad ? `<div class="ins-note">${tc("Slideshow 存储的部分数字读不出来；能读出来的已经显示。", "Some of Slideshow's stored numbers could not be read; what could is shown.")}</div>` : "";
    // before the empty card too: pictures with an O alone bring the Pictures switch in What works for you
    picsEnsure();
    if (!M.any) {
      return card(head, `<div class="ins-empty">${tc(`<b style="color:var(--hi)">还没有看过图片</b><br>打开一张图片或某个图库里的图片，你在上面花的时间就会显示在这里${app.set.slideshow ? "，Slideshow 的「Play pictures」也一样" : ""}。`, `<b style="color:var(--hi)">No pictures viewed yet</b><br>Open an image or a gallery's pictures and your time on them shows here${app.set.slideshow ? ", and so does Slideshow's Play pictures" : ""}.`)}</div>${bad}`);
    }
    const P = app.pimg, list = picRows(), today = dayKey(m.now);
    const bars = M.bars.map((b) => ({ label: String(new Date(b.from).getDate()), value: b.value, hi: b.key === today,
      tip: tc(`${fmtDate(b.from, { weekday: "short", month: "short", day: "numeric" })}：${b.value ? fmtDur(b.value) : "无"}${b.n ? ` · ${plural(b.n, "view")}` : ""}`, `${fmtDate(b.from, { weekday: "short", month: "short", day: "numeric" })}: ${b.value ? fmtDur(b.value) : "nothing"}${b.n ? ` · ${plural(b.n, "view")}` : ""}`) }));
    const srcHtml = rows(M.src.map((x) => ({ label: picSourceName(x.source), value: x.s, text: fmtDur(x.s),
      tip: tc(`${picSourceName(x.source)}：${fmtDur(x.s)}${x.n ? ` · ${plural(x.n, "view")}` : ""}`, `${picSourceName(x.source)}: ${fmtDur(x.s)}${x.n ? ` · ${plural(x.n, "view")}` : ""}`) })), { lw: "minmax(110px,180px)", vw: "64px" });
    // performers: Slideshow's own list where it has one (its history goes back
    // before 2.21.0), else from the pictures joined to Stash
    let people = "";
    if (S && S.top.length) {
      people = S.top.slice(0, 8).map((r) => {
        const p = r.p || { name: tc(`演员 ${r.id}`, `Performer ${r.id}`) };
        // a performer with no images now (moved or untagged since) keeps the count seen
        const n = r.total ? Math.min(r.n, r.total) : r.n;
        const sub = r.total ? tc(`已看 ${fmtN(n)} / ${fmtN(r.total)}`, `${fmtN(n)} of ${fmtN(r.total)} seen`) : tc(`已看 ${plural(n, "picture")}`, `${plural(n, "picture")} seen`);
        const f = r.total ? n / r.total : 0;
        return `<div class="ins-li av click" data-go="/performers/${esc(r.id)}" data-tip="${esc(tc(`${p.name}\n在其图片上花了 ${fmtDur(r.s)}（Slideshow）\n${sub}`, `${p.name}\n${fmtDur(r.s)} on their pictures in Slideshow\n${sub}`))}">
          ${avatar(p)}<div style="min-width:0"><div class="n">${esc(p.name)}</div><div class="sub">${sub}</div>
          <div class="ins-trk" style="height:5px;margin-top:4px;--c:var(--cy)"><i style="width:${r.total ? Math.max(2, Math.round(f * 100)) : 0}%"></i></div></div>
          <div class="v" style="color:var(--hi);font-weight:700">${fmtDur(r.s)}</div></div>`;
      }).join("");
    } else {
      const ppl = imagePeople(list).slice(0, 8), max = ppl.length ? ppl[0].s : 1;
      people = ppl.map((x) => {
        const p = m.perfById.get(x.id) || { name: tc(`演员 ${x.id}`, `Performer ${x.id}`) };
        const sub = `${plural(x.images, "picture")} · ${plural(x.n, "view")}`;
        return `<div class="ins-li av click" data-go="/performers/${esc(x.id)}" data-tip="${esc(tc(`${p.name}\n在其图片上花了 ${fmtDur(x.s)}\n${sub}`, `${p.name}\n${fmtDur(x.s)} on their pictures\n${sub}`))}">
          ${avatar(p)}<div style="min-width:0"><div class="n">${esc(p.name)}</div><div class="sub">${sub}</div>
          <div class="ins-trk" style="height:5px;margin-top:4px;--c:var(--cy)"><i style="width:${Math.max(2, Math.round((x.s / Math.max(max, 1e-9)) * 100))}%"></i></div></div>
          <div class="v" style="color:var(--hi);font-weight:700">${fmtDur(x.s)}</div></div>`;
      }).join("");
    }
    const imgs = M.top.filter((r) => !P.gone.has(r.id)).slice(0, 8).map((r) => {
      const x = P.meta.get(r.id) || null;
      const sub = [plural(r.n, "view"), x && x.o && !m.noO ? os(x.o) : ""].filter(Boolean).join(" · ");
      return `<div class="ins-li click" data-go="/images/${esc(r.id)}">${thumb(x)}
        <div style="min-width:0"><div class="n">${esc(x ? x.title : tc(`图片 ${r.id}`, `Image ${r.id}`))}</div><div class="sub">${sub}</div></div>
        <div class="v" style="color:var(--hi);font-weight:700">${fmtDur(r.s)}</div></div>`;
    }).join("");
    const gals = imageGalleries(list).slice(0, 8);
    const galHtml = rows(gals.map((g) => ({ label: g.name, value: g.s, text: fmtDur(g.s), go: `/galleries/${g.id}`,
      tip: tc(`${g.name}\n${fmtDur(g.s)} · ${plural(g.n, "view")} · ${plural(g.images, "picture")} 已看`, `${g.name}\n${fmtDur(g.s)} · ${plural(g.n, "view")} · ${plural(g.images, "picture")} viewed`) })), { lw: "minmax(110px,200px)", vw: "64px" });
    const reading = P.busy && !P.meta.size ? `<div class="ins-note">${tc("正在从 Stash 读取图片…", "Reading the pictures from Stash…")}</div>` : "";
    const failed = P.err ? `<div class="ins-note">${tc(`无法从 Stash 读取图片（${esc(P.err)}）；一分钟后重试。`, `Could not read the pictures from Stash (${esc(P.err)}); trying again in a minute.`)}</div>` : "";
    return card(head,
      `<div class="ins-tiles" style="margin:0 0 12px">
        ${tile("clock", "cy", tc("图片时长", "Time with pictures"), fmtDur(M.secs), M.week ? tc(`本周 ${fmtDur(M.week)}`, `${fmtDur(M.week)} this week`) : tc("本周没有", "none this week"))}
        ${tile("image", "bl", M.since ? tc(`自 ${fmtDate(parseDay(M.since), { month: "short", day: "numeric" })} 起查看`, `Views since ${fmtDate(parseDay(M.since), { month: "short", day: "numeric" })}`) : tc("查看次数", "Views"), fmtN(M.views), M.images ? `${plural(M.images, "picture")}${M.weekN ? tc(` · 本周 ${fmtN(M.weekN)}`, ` · ${fmtN(M.weekN)} this week`) : ""}` : M.ssSeen ? tc(`Slideshow 里已看 ${fmtN(M.ssSeen)} 张`, `${fmtN(M.ssSeen)} seen in Slideshow`) : tc("从 2.21.0 起统计", "counted from 2.21.0 on"))}
        ${tile("calendar", "or", tc("今天", "Today"), M.today ? fmtDur(M.today) : "–", tc("停留在屏幕上", "on screen"))}
        ${tile("flame", "ye", tc("天数", "Days"), fmtN(M.daysViewed), tc("有图片的日子", "with pictures"))}
      </div>
      <div class="ins-grid" style="margin:0">
        <div><div class="ins-sub" style="margin:0 0 6px">${tc("最近 30 天", "The last 30 days")}</div>${barChart(bars, { fmt: (v) => (v ? fmtDur(v) : "0"), c: "cy", height: 90 })}
          <div class="ins-sub" style="margin:12px 0 6px">${tc("按查看器", "By viewer")}</div>${srcHtml}
          ${M.ssSeen ? `<div class="ins-note">${tc(`Slideshow：首次看到 ${plural(M.ssSeen, "picture")}。`, `Slideshow: ${plural(M.ssSeen, "picture")} seen for the first time.`)}</div>` : ""}</div>
        <div><div class="ins-sub" style="margin:0 0 6px">${tc(`演员在图片上花的时间${S && S.top.length ? "（Slideshow）" : ""}`, `Performers by time on their pictures${S && S.top.length ? " (Slideshow)" : ""}`)}</div>${people || `<div class="ins-empty">${tc("到目前为止看过的图片里没有演员。", "No performers in the pictures seen so far.")}</div>`}</div>
      </div>
      <div class="ins-grid" style="margin:12px 0 0">
        <div><div class="ins-sub" style="margin:0 0 6px">${tc("图片用时", "Pictures by time")}</div>${imgs || `<div class="ins-empty">${tc("每张图片从 2.21.0 起显示在这里。", "Each picture shows here from 2.21.0 on.")}</div>`}</div>
        <div><div class="ins-sub" style="margin:0 0 6px">${tc("图库用时", "Galleries by time")}</div>${galHtml || `<div class="ins-empty">${P.busy ? tc("正在读取…", "Reading…") : tc("看过的图片不属于任何图库。", "No gallery among the pictures viewed.")}</div>`}</div>
      </div>${reading}${failed}${bad}`);
  }

  // ── Library ───────────────────────────────────────────────────────────────

  const CYCLE = ["var(--sx-cy)", "var(--sx-or)", "var(--sx-pu)", "var(--sx-bl)", "var(--sx-ye)", "var(--sx-gr)", "var(--sx-ma)", "var(--sx-re)"];
  // 2.15.0: the suite's words in English (RT.ago: "3 h ago", "yesterday",
  // "3 days ago"; was "48 hours ago"); past 60 days the date, as before.
  // Chinese keeps its own wording (agoZh).
  function ago(ms, now = Date.now()) {
    if (!(now - ms < 60 * DAY)) return fmtDate(ms);
    return isZh() ? agoZh(ms, now) : RT.ago(ms, now);
  }
  const resOf = (s) => resBucket(s.w, s.h) || "?";

  const LENGTHS = [[0, 300, "under 5 min"], [300, 600, "5 to 10 min"], [600, 1200, "10 to 20 min"], [1200, 1800, "20 to 30 min"],
                   [1800, 2700, "30 to 45 min"], [2700, 3600, "45 to 60 min"], [3600, 5400, "1 to 1.5 hours"], [5400, Infinity, "over 1.5 hours"]];
  const LENGTHS_ZH = ["5 分钟以下", "5–10 分钟", "10–20 分钟", "20–30 分钟", "30–45 分钟", "45–60 分钟", "1–1.5 小时", "1.5 小时以上"];

  function renderLibrary(el) {
    const m = app.model, L = m.lib.totals, l = app.lib, st = m.stats, c = m.counts;
    const fs = m.get("files", () => fileStats(m.scenes));
    const nb = m.get("notable", () => notable(m.scenes, m.perfById));
    const net = m.get("networks", () => networks(m.studios, m.scenes));
    const share = (n) => (L.scenes ? n / L.scenes : 0);
    const imgSize = st.images_size || 0, total = L.size + imgSize;

    // where the space goes: by resolution, other copies, images
    const resSegs = RES_ORDER.filter((r) => fs.res.has(r)).map((r) => ({ label: r, size: fs.res.get(r).size, color: RES_COLOR[r] }));
    const firstFiles = resSegs.reduce((a, x) => a + x.size, 0);
    if (L.size - firstFiles > total * 0.002) resSegs.push({ label: isZh() ? "额外副本" : "extra copies", size: L.size - firstFiles, color: "var(--sx-tx2b)" });
    if (imgSize) resSegs.push({ label: isZh() ? "图片" : "images", size: imgSize, color: "var(--sx-gr)" });

    // release or added timeline
    let yearOnly = 0;
    const source = l.timeline === "added" ? m.lib.added : m.lib.released;
    let bars;
    if (l.year === null) {
      // fill the gaps, so a year with nothing is a visible zero, not missing
      const yrs = source.map((y) => y.year), byYear = new Map(source.map((y) => [y.year, y.n]));
      const from = yrs.length ? Math.max(Math.min(...yrs), Math.max(...yrs) - 59) : 0;
      bars = [];
      for (let yr = from; yrs.length && yr <= Math.max(...yrs); yr++) {
        const n = byYear.get(yr) || 0;
        bars.push({ value: n, label: String(yr), tip: tc(`${yr}：${plural(n, "scene")}${l.timeline === "added" ? "已添加" : "已发行"}`, `${yr}: ${plural(n, "scene")} ${l.timeline === "added" ? "added" : "released"}`), click: n ? () => { l.year = yr; render(); } : null });
      }
    } else {
      const counts = new Array(12).fill(0);
      for (const s of m.scenes) {
        const when = l.timeline === "added" ? (s.created ? new Date(s.created) : null) : null;
        const rel = l.timeline === "added" ? null : releaseOf(s.date);
        if (when && when.getFullYear() === l.year) counts[when.getMonth()] += 1;
        // a year alone belongs to no month: counted in the year chart, said here
        if (rel && rel.y === l.year) { if (rel.mo) counts[rel.mo - 1] += 1; else yearOnly += 1; }
      }
      bars = counts.map((n, i) => {
        const from = `${l.year}-${pad2(i + 1)}-01`, to = dayKey(new Date(l.year, i + 1, 0).getTime());
        return { value: n, label: new Date(l.year, i, 1).toLocaleDateString(undefined, { month: "short" }), tip: tc(`${new Date(l.year, i, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" })}：${plural(n, "scene")}`, `${new Date(l.year, i, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" })}: ${plural(n, "scene")}`),
                 click: n ? () => navigate(S([l.timeline === "added"
                   ? { type: "created_at", modifier: "BETWEEN", value: { value: `${from} 00:00`, value2: `${to} 23:59` } }
                   : { type: "date", modifier: "BETWEEN", value: { value: from, value2: to } }], "date", "asc")) : null };
      });
    }
    const undatedN = l.timeline === "added" ? 0 : m.scenes.filter((s) => releaseOf(s.date) === null && !isEpoch(s.date)).length;

    const nbCard = (icon, cc, label, value, sub, url, tip) => value === null ? "" :
      `<div class="ins-card ins-nb${url ? " click" : ""}" style="--c:var(--${cc});${url ? "cursor:pointer" : ""}" ${url ? `data-go="${esc(url)}"` : ""} ${tip ? `data-tip="${esc(tip)}"` : ""}>
        <span class="ins-sq">${ic(icon)}</span><div class="l">${esc(label)}</div><div class="v">${esc(value)}</div><div class="s">${esc(sub)}</div></div>`;
    const sc = (s) => `/scenes/${s.id}`;
    const lens = LENGTHS.map(([a, b, label], i) => ({ label: isZh() ? LENGTHS_ZH[i] : label, value: m.scenes.filter((s) => s.dur >= a && s.dur < b && s.dur > 0).length,
      go: S([b === Infinity ? { type: "duration", modifier: "GREATER_THAN", value: { value: a } } : { type: "duration", modifier: "BETWEEN", value: { value: a, value2: b - 1 } }], "duration") }));
    const lenMax = Math.max(1, ...lens.map((x) => x.value));
    const withMarkers = c["s.markers"], inGroup = c["s.group"] === null || c["s.group"] === undefined ? null : L.scenes - c["s.group"];
    const stateRows = [
      { label: tc("已播放", "Played"), value: L.played, go: S([{ type: "play_count", modifier: "GREATER_THAN", value: { value: 0 } }], "last_played_at"), color: "var(--cy)", icon: ic("play") },
      { label: tc("已整理", "Organized"), value: L.organized, go: S([{ type: "organized", value: "true" }]), color: "var(--gr)", icon: ic("check") },
      { label: tc("已评分", "Rated"), value: L.rated, go: S([{ type: "rating100", modifier: "NOT_NULL", value: { value: 0 } }], "rating"), color: "var(--ye)", icon: ic("star") },
      m.noO ? null : { label: tc("有 O", "With an O"), value: L.withO, go: S([{ type: "o_counter", modifier: "GREATER_THAN", value: { value: 0 } }], "o_counter"), color: "var(--o)", icon: ic("drop") },
      withMarkers === null || withMarkers === undefined ? null : { label: tc("有标记", "With markers"), value: withMarkers, go: S([{ type: "has_markers", value: "true" }]), color: "var(--pu)", icon: ic("tag") },
      inGroup === null ? null : { label: app.set.moviesName ? tc("在影片中", "In a group") : tc("在合集中", "In a group"), value: inGroup, color: "var(--bl)", icon: ic("film") },
      { label: tc("可交互", "Interactive"), value: m.scenes.filter((s) => s.interactive).length, go: S([{ type: "interactive", value: "true" }]), color: "var(--or)", icon: ic("pulse") },
    ].filter(Boolean).map((r) => ({ ...r, text: `${pct(share(r.value))} <small>${fmtN(r.value)}</small>`, icon: `<span style="color:${r.color}">${r.icon}</span>` }));
    const rbands = [[90, 101, tc("4.5 星及以上", "4.5 and up")], [70, 90, tc("3.5 至 4.5 星", "3.5 to 4.5")], [50, 70, tc("2.5 至 3.5 星", "2.5 to 3.5")], [30, 50, tc("1.5 至 2.5 星", "1.5 to 2.5")], [0, 30, tc("1.5 星以下", "under 1.5")]].map(([a, b, label]) => {
      const ss = m.scenes.filter((s) => s.rating !== null && s.rating !== undefined && s.rating >= a && s.rating < b);
      const o = ss.reduce((x, s) => x + (s.o || 0), 0);
      return { label, value: ss.length, text: m.noO ? fmtN(ss.length) : `${fmtN(ss.length)} <small>${ss.length ? (o / ss.length).toFixed(2) : "0"}${tc(" 每次 O 的场景数", " O/scene")}</small>`,
               go: S([{ type: "rating100", modifier: "BETWEEN", value: { value: a, value2: Math.min(100, b - 1) } }], "rating"), color: "var(--ye)" };
    });
    const unrated = m.scenes.filter((s) => s.rating === null || s.rating === undefined).length;
    rbands.push({ label: tc("未评分", "not rated"), value: unrated, text: `${fmtN(unrated)}`, go: S([{ type: "rating100", modifier: "IS_NULL", value: { value: 0 } }]), color: "var(--tx3)" });
    const castRows = [[1, 1, tc("单人", "solo")], [2, 2, tc("两人", "two")], [3, 3, tc("三人", "three")], [4, 5, tc("四到五人", "four or five")], [6, 999, tc("六人及以上", "six or more")]].map(([a, b, label]) => {
      const n = m.scenes.filter((s) => s.perf.length >= a && s.perf.length <= b).length;
      return { label, value: n, go: S([a === b ? { type: "performer_count", modifier: "EQUALS", value: { value: a } }
                                          : b === 999 ? { type: "performer_count", modifier: "GREATER_THAN", value: { value: a - 1 } }
                                          : { type: "performer_count", modifier: "BETWEEN", value: { value: a, value2: b } }]), color: "var(--ma)" };
    });
    const noCast = m.scenes.filter((s) => !s.perf.length).length;
    castRows.push({ label: tc("还没有人", "nobody yet"), value: noCast, go: S([{ type: "performer_count", modifier: "EQUALS", value: { value: 0 } }]), color: "var(--tx3)" });
    const perf2 = m.performers.filter((p) => p.sceneCount >= 2).length;
    const imageOnly = app.set.imagePerformers ? m.get("reach:true", () => performerReach(m.scenes, m.performers, true)).imageOnly : null;
    const tagN = st.tag_count ?? new Set(m.scenes.flatMap((s) => s.tags.map((t) => t[0]))).size;
    const tagPer = L.scenes ? m.scenes.reduce((a, s) => a + s.tags.length, 0) / L.scenes : 0;
    const groups = st.group_count ?? st.movie_count;

    el.innerHTML = `
      <section class="ins-card ins-hero" style="--c:var(--or);--ck:var(--sx-or-tx)">
        <div><div class="k">${ic("film")}${tc("你的媒体库", "YOUR LIBRARY")}</div><div class="big">${plural(L.scenes, "scene")}</div>
          <div class="s">${tc(`<b>${fmtDur(L.secs)}</b> 的视频：连续不停播放的话是 <b>${nonstop(L.secs)}</b>。<b>${fmtBytes(L.size)}</b> 在磁盘上${imgSize ? `，另有 ${fmtBytes(imgSize)} 的图片` : ""}：够装满 <b>${(total / 4e12).toFixed(1)}</b> 块四 TB 硬盘。${L.scenes ? `平均每个场景时长 ${fmtDur(L.secs / Math.max(1, L.scenes - (L.odd || 0)))}，占用 ${fmtBytes(L.size / L.scenes)}。` : ""}`, `<b>${fmtDur(L.secs)}</b> of video: <b>${nonstop(L.secs)}</b> if you watched it nonstop. <b>${fmtBytes(L.size)}</b> on disk${imgSize ? `, plus ${fmtBytes(imgSize)} of images` : ""}: enough to fill <b>${(total / 4e12).toFixed(1)}</b> four-terabyte drives. ${L.scenes ? `The average scene runs ${fmtDur(L.secs / Math.max(1, L.scenes - (L.odd || 0)))} and takes ${fmtBytes(L.size / L.scenes)}.` : ""}`)}</div>
          <div class="ins-legend2">${resSegs.map((x) => `<span data-tip="${esc(x.label)}: ${fmtBytes(x.size)} (${pct(x.size / Math.max(1, total))})"><i style="background:${x.color}"></i>${esc(x.label)} <b style="color:var(--hi);font-weight:600">${fmtBytes(x.size)}</b></span>`).join("")}</div></div>
        ${ring(resSegs.map((x) => ({ f: x.size / Math.max(1, total), color: x.color })), fmtBytes(total).split(" ")[0], tc(`${fmtBytes(total).split(" ")[1]} 合计`, `${fmtBytes(total).split(" ")[1]} in all`), 150)}
      </section>
      <div class="ins-tiles">
        ${tile("users", "ma", tc("演员", "Performers"), fmtN(m.performers.length), tc(`${fmtN(perf2)} 参演两个及以上场景${imageOnly ? ` · ${fmtN(imageOnly)} 仅出现在图片中` : ""}`, `${fmtN(perf2)} in two or more scenes${imageOnly ? ` · ${fmtN(imageOnly)} only in images` : ""}`), "/performers")}
        ${tile("studio", "or", tc("工作室", "Studios"), fmtN(m.studios.length || net.studios.length), `${plural(net.networks.length, "network")}`, "/studios")}
        ${tile("tag", "gr", tc("标签", "Tags"), fmtN(tagN), tc(`${tagPer.toFixed(1)} 每个场景`, `${tagPer.toFixed(1)} per scene`), "/tags")}
        ${st.gallery_count !== undefined ? tile("image", "bl", tc("图库", "Galleries"), fmtN(st.gallery_count), tc(`${fmtN(st.image_count || 0)} 张图片`, `${fmtN(st.image_count || 0)} images`), "/galleries") : ""}
        ${groups !== undefined ? tile("film", "pu", app.set.moviesName ? tc("影片", "Movies") : tc("合集", "Groups"), fmtN(groups), inGroup !== null ? (app.set.moviesName ? tc(`${fmtN(inGroup)} 个场景在同一影片中`, `${fmtN(inGroup)} scenes in one`) : tc(`${fmtN(inGroup)} 个场景在同一合集中`, `${fmtN(inGroup)} scenes in one`)) : "", "/groups") : ""}
      </div>
      <div class="ins-notable">
        ${nb.longest ? nbCard("ruler", "pu", tc("最长", "Longest"), fmtDur(nb.longest.dur), nb.longest.title, sc(nb.longest)) : ""}
        ${nb.shortest ? nbCard("ruler", "bl", tc("最短", "Shortest"), fmtDur(nb.shortest.dur), nb.shortest.title, sc(nb.shortest)) : ""}
        ${nb.biggest ? nbCard("disk", "or", tc("最大文件", "Biggest file"), fmtBytes(nb.biggest.fsize), `${nb.biggest.title} · ${resOf(nb.biggest)} ${codecName(nb.biggest.vc)}`, sc(nb.biggest)) : ""}
        ${nb.oldest ? nbCard("calendar", "ye", tc("最早发行", "Oldest release"), releaseText(nb.oldest.date), nb.oldest.title, sc(nb.oldest)) : ""}
        ${nb.newest ? nbCard("spark", "gr", tc("最新添加", "Newest addition"), ago(nb.newest.created), nb.newest.title, sc(nb.newest)) : ""}
        ${nb.cast ? nbCard("users", "ma", tc("参演最多", "Biggest cast"), plural(nb.cast.perf.length, "performer"), nb.cast.title, sc(nb.cast)) : ""}
        ${nb.played ? nbCard("play", "cy", tc("播放最多", "Most played"), plural(nb.played.plays, "play"), nb.played.title, sc(nb.played)) : ""}
        ${nb.tagged ? nbCard("tag", "gr", tc("标签最多", "Most tagged"), plural(nb.tagged.tags.length, "tag"), nb.tagged.title, sc(nb.tagged)) : ""}
        ${nb.performer ? nbCard("user", "ma", tc("场景最多", "Most scenes"), plural(nb.performer.n, "scene"), nb.performer.p.name, `/performers/${nb.performer.p.id}`) : ""}
        ${nb.studio ? nbCard("studio", "or", tc("最忙的工作室", "Busiest studio"), plural(nb.studio.n, "scene"), nb.studio.name, `/studios/${nb.studio.id}`) : ""}
      </div>
      ${L.odd ? `<div class="ins-note ins-oddnote">${ic("alert")}<span>${tc(`${plural(L.odd, "scene")}的时长异常（超过 6 小时，或 DVD 的 VOB 超过 4 小时：ffprobe 会误读部分文件），已从「最长」、总计与平均值中排除。`, `${plural(L.odd, "scene")} with an odd length (over 6 hours, or a DVD's VOB over 4 hours: ffprobe misreads some) left out of
        Longest, the totals and the averages.`)} <span class="ins-go" data-go="${esc(S([{ type: "duration", modifier: "GREATER_THAN", value: { value: ODD_DUR_PS } }], "duration"))}">${tc("列出最长的", "List the longest")}${ic("arrow")}</span></span></div>` : ""}
      ${card({ title: l.year === null ? (l.timeline === "added" ? tc("按年份看加入 Stash", "Added to Stash, by year") : tc("按年份看发行", "Released, by year")) : tc(`${l.year} 年，按月`, `${l.year}, by month`), icon: "calendar", c: "or",
        right: `${chipFor("lib", "timeline", "released", tc("发行", "Released"), "or")}${chipFor("lib", "timeline", "added", tc("加入 Stash", "Added to Stash"), "or")}${l.year !== null ? ` <button class="ins-chip ins-chipic" data-set="lib.year=null">${ic("back")}${tc("全部年份", "all years")}</button>` : ""}`,
        sub: tc(`${l.year === null ? "点击某年查看它的各月。" : "点击某月列出那些场景。"}${undatedN ? ` ${plural(undatedN, "scene")}因为没有发行日期而没有显示。` : ""}${yearOnly ? ` ${plural(yearOnly, "scene")}只标了 ${l.year} 年、没有月份，不计入柱状图。` : ""}`, `${l.year === null ? "Click a year to see its months." : "Click a month to list those scenes."}${undatedN ? ` ${plural(undatedN, "scene")} without a release date are not shown.` : ""}${yearOnly ? ` ${plural(yearOnly, "scene")} dated ${l.year} with no month ${yearOnly === 1 ? "is" : "are"} not in the bars.` : ""}`) },
        bars.length ? barChart(bars, { c: l.timeline === "added" ? "cy" : "or" }) : `<div class="ins-empty">${tc("还没有日期。", "No dates yet.")}</div>`)}
      <div class="ins-grid">
        ${card({ title: tc("时长", "Lengths"), icon: "clock", c: "pu", sub: tc(`中位数 ${fmtDur(percentile(m.scenes.map(durOf).filter(Boolean).sort((a, b) => a - b), 0.5))} · 点击可列出`, `Median ${fmtDur(percentile(m.scenes.map(durOf).filter(Boolean).sort((a, b) => a - b), 0.5))} · click to list`) },
          rows(lens.map((x) => ({ ...x, text: `${fmtN(x.value)} <small>${pct(share(x.value))}</small>`, color: "var(--pu)" })), { max: lenMax, lw: "minmax(110px,130px)", vw: "96px" }))}
        ${card({ title: tc("状态", "State"), icon: "check", c: "gr", sub: tc("占场景的比例 · 点击可列出", "Share of scenes · click to list") }, rows(stateRows, { max: L.scenes, lw: "minmax(110px,130px)", vw: "110px" }))}
      </div>
      <div class="ins-grid">
        ${card({ title: tc("评分", "Ratings"), icon: "star", c: "ye", sub: m.noO ? tc("每个评分档（按星级）的场景数", "Scenes per rating, in stars") : tc("每个评分档（按星级）的场景数，以及每档每次 O 的场景数", "Scenes per rating, in stars, and O's per scene at each") }, rows(rbands, { lw: "minmax(80px,100px)", vw: "140px" }))}
        ${card({ title: tc("参演人数", "Cast size"), icon: "users", c: "ma", sub: tc("每个场景的演员数", "Performers per scene") }, rows(castRows.map((r) => ({ ...r, text: `${fmtN(r.value)} <small>${pct(share(r.value))}</small>` })), { lw: "minmax(90px,110px)", vw: "96px" }))}
      </div>`;
  }

  // ── Files and quality ─────────────────────────────────────────────────────

  const VC_MATCH = { H264: "h264", HEVC: "hevc", AV1: "av1", VP9: "vp9", VP8: "vp8", "MPEG-4": "mpeg4", WMV: "wmv", "VC-1": "vc1", "MPEG-2": "mpeg2", "MPEG-1": "mpeg1" };
  const RES_LINK = { "8K": ["EQUALS", "8k"], "5K+": ["GREATER_THAN", "4k"], "4K": ["EQUALS", "4k"], "1440p": ["EQUALS", "1440p"], "1080p": ["EQUALS", "1080p"],
                     "720p": ["EQUALS", "720p"], "480p": ["EQUALS", "480p"], "below 480p": ["LESS_THAN", "480p"] };
  const FPS_LINK = Object.fromEntries(FPS_BUCKETS.map((b) => [b[0], [b[1], b[2]]]));

  // Display-only Chinese for the logical keys above. The keys themselves stay
  // English: RES_LINK / FPS_LINK and the `order` arrays match on them, and the
  // Chinese is picked at render time (these tables must not freeze at load).
  const RES_LABEL_ZH = { "below 480p": "480p 以下" };
  const FPS_LABEL_ZH = { "over 60": "60 以上" };
  const SHAPE_LABEL_ZH = { landscape: "横屏", portrait: "竖屏", square: "方形" };
  const CODEC_LABEL_ZH = { unknown: "未知", none: "无" };
  const CONTAINER_LABEL_ZH = { unknown: "未知" };
  const valZh = (t, k) => (isZh() && t[k]) || k;

  // One distribution as console rows: count, share, and a link where Stash
  // has a filter for it.
  function dist(map, order, o = {}) {
    let list = [...map.values()];
    if (order) list.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key)); else list.sort((a, b) => b.n - a.n);
    const tot = list.reduce((a, r) => a + r.n, 0);
    const max = Math.max(1, ...list.map((r) => r.n));
    return `<div class="hd"><span>${o.head}</span><span>${plural(tot, "scene")}</span></div>` + rows(list.slice(0, o.limit || 9).map((r, i) => {
      const key = o.disp ? o.disp(r.key) : r.key;
      const tm = o.tipMore ? o.tipMore(r) : "";
      return { label: key, value: r.n, text: `${fmtN(r.n)} <small>${pct(r.n / Math.max(1, tot))}</small>`,
        color: o.color ? o.color(r, i) : CYCLE[i % CYCLE.length], go: o.link ? o.link(r) : null,
        tip: tc(`${key}：${plural(r.n, "scene")}，${fmtBytes(r.size)}，${fmtDur(r.secs)}${r.secs ? `\n每小时 ${fmtBytes((r.size / r.secs) * 3600)}` : ""}${tm}`,
               `${r.key}: ${plural(r.n, "scene")}, ${fmtBytes(r.size)}, ${fmtDur(r.secs)}${r.secs ? `\n${fmtBytes((r.size / r.secs) * 3600)} per hour` : ""}${tm}`) };
    }), { max, lw: "minmax(64px,92px)", vw: "88px" });
  }

  function renderFiles(el) {
    const m = app.model;
    const fs = m.get("files", () => fileStats(m.scenes));
    const net = m.get("networks", () => networks(m.studios, m.scenes));
    const first = [...fs.vcodec.values()].reduce((a, r) => a + r.size, 0);
    const avgBr = fs.brN ? fs.brSum / fs.brN : 0;
    const con = (html) => `<div class="ins-well ins-con">${html}</div>`;

    const brRows = RES_ORDER.filter((r) => fs.bitrate[r]).map((r) => {
      const b = fs.bitrate[r];
      return `<tr><td style="color:${RES_COLOR[r]}">${esc(valZh(RES_LABEL_ZH, r))}</td><td>${fmtN(b.n)}</td><td>${fmtMbps(b.p10)}</td><td style="color:var(--hi)">${fmtMbps(b.p50)}</td><td>${fmtMbps(b.p90)}</td><td style="color:var(--ye)">${b.n >= 10 ? fmtMbps(b.p50 * 2.5) : "–"}</td></tr>`;
    }).join("");
    const costRows = [...fs.vcodec.values()].filter((r) => r.secs > 0).sort((a, b) => b.size - a.size).map((r, i) => {
      const avgShort = r.n ? r.short / r.n : 0;
      return `<tr class="click" data-go="${esc(S([{ type: "video_codec", modifier: "INCLUDES", value: VC_MATCH[r.key] || r.raw }], "filesize"))}">
        <td style="color:${tierColor(r.key)}">${esc(r.key)}</td><td>${fmtN(r.n)}</td>
        <td style="color:var(--hi)">${fmtBytes((r.size / r.secs) * 3600)}</td><td>${avgShort ? `${Math.round(avgShort)}p` : "–"}</td><td>${pct(r.size / Math.max(1, first))}</td></tr>`;
    }).join("");

    el.innerHTML = `
      <div class="ins-card ins-well ins-con ins-strip" style="--c:var(--cy)">
        <div><span>${tc("文件", "Files")}</span><b>${fmtN(fs.files)}</b></div><div><span>${tc("大小", "Size")}</span><b>${fmtBytes(fs.size)}</b></div>
        <div><span>${tc("总时长", "Runtime")}</span><b>${fmtDur(fs.secs)}</b></div><div><span>${tc("平均码率", "Avg bitrate")}</span><b>${fmtMbps(avgBr)} Mbps</b></div>
        <div><span>${tc("每小时", "Per hour")}</span><b>${fs.secs ? fmtBytes((first / fs.secs) * 3600) : "–"}</b></div>
        <div class="click" data-go="${esc(S([{ type: "file_count", modifier: "GREATER_THAN", value: { value: 1 } }]))}" style="cursor:pointer" data-tip="${tc("文件数超过一个的场景：打开它们", "Scenes with more than one file: open them")}"><span>${tc("多文件", "Multi-file")}</span><b>${fmtN(fs.multi)}</b></div>
        ${fs.noFile ? `<div class="warn" data-go="${esc(S([{ type: "file_count", modifier: "EQUALS", value: { value: 0 } }]))}" style="cursor:pointer" data-tip="${tc("文件已不在的场景：打开它们", "Scenes whose file is gone: open them")}"><span>${tc("无文件", "No file")}</span><b>${fmtN(fs.noFile)}</b></div>` : ""}
        ${fs.noPhash ? `<div class="warn" data-tab="actions" style="cursor:pointer" data-tip="${tc("没有 phash 的文件无法作为重复项匹配。请到「操作」标签页生成。", "Files without a phash cannot be matched as duplicates. Generate them on the Actions tab.")}"><span>${tc("无 PHASH", "No phash")}</span><b>${fmtN(fs.noPhash)}</b></div>` : ""}
      </div>
      <div class="ins-grid3">
        ${card({ title: tc("视频编码", "Video codec"), icon: "film", c: "cy" }, con(dist(fs.vcodec, null, { head: tc("编码", "Codec"), disp: (k) => valZh(CODEC_LABEL_ZH, k), color: (r) => tierColor(r.key),
          link: (r) => S([{ type: "video_codec", modifier: "INCLUDES", value: VC_MATCH[r.key] || r.raw }], "filesize") })))}
        ${card({ title: tc("音频编码", "Audio codec"), icon: "audio", c: "cy" }, con(dist(fs.acodec, null, { head: tc("编码", "Codec"), disp: (k) => valZh(CODEC_LABEL_ZH, k), color: (r) => audioColor(r.key),
          link: (r) => (r.raw ? S([{ type: "audio_codec", modifier: "EQUALS", value: r.raw }]) : null) })))}
        ${card({ title: tc("容器", "Container"), icon: "box", c: "cy" }, con(dist(fs.container, null, { head: tc("格式", "Format"), disp: (k) => valZh(CONTAINER_LABEL_ZH, k) })))}
        ${card({ title: tc("分辨率", "Resolution"), icon: "expand", c: "cy" }, con(dist(fs.res, RES_ORDER, { head: tc("分辨率", "Resolution"), disp: (k) => valZh(RES_LABEL_ZH, k), color: (r) => RES_COLOR[r.key],
          link: (r) => S([{ type: "resolution", modifier: RES_LINK[r.key][0], value: RES_LINK[r.key][1] }], "filesize"),
          tipMore: () => tc("\n会打开 Stash 的分辨率筛选；它的档位略有不同", "\nOpens Stash's resolution filter; its steps differ a little") })))}
        ${card({ title: tc("帧率", "Frame rate"), icon: "frame", c: "cy" }, con(dist(fs.fps, FPS_ORDER, { head: tc("帧率", "fps"), disp: (k) => valZh(FPS_LABEL_ZH, k),
          link: (r) => { const x = FPS_LINK[r.key]; return x ? S([x[1] === null ? { type: "framerate", modifier: "GREATER_THAN", value: { value: x[0] - 1 } } : { type: "framerate", modifier: "BETWEEN", value: { value: x[0], value2: x[1] } }]) : null; } })))}
        ${card({ title: tc("画面比例", "Shape"), icon: "frame", c: "cy" }, con(dist(fs.shape, ["landscape", "portrait", "square", "VR"], { head: tc("画面比例", "Shape"), disp: (k) => valZh(SHAPE_LABEL_ZH, k),
          tipMore: (r) => (r.key === "VR" ? tc("\n按比例与尺寸判定：宽 4K 以上的 2:1，或 2.8K 以上的 1:1", "\nTold by shape: 2:1 at 4K wide or more, or 1:1 at 2.8K or more") : "") })))}
      </div>
      <div class="ins-grid">
        ${card({ title: tc("各分辨率的码率", "Bitrate by resolution"), icon: "gauge", c: "cy", sub: tc("Mbps。十份文件里有八份落在低与高之间；超过中位数 2.5 倍的算作空间大户。", "Mbps. Eight in ten files sit between low and high; over 2.5× the median counts as a space hog.") },
          con(`<table><tr><th>${tc("分辨率", "Res")}</th><th>${tc("场景", "Scenes")}</th><th>${tc("低 10%", "Low 10%")}</th><th>${tc("中位数", "Median")}</th><th>${tc("高 10%", "High 10%")}</th><th>${tc("大户阈值", "Hog above")}</th></tr>${brRows}</table>`))}
        ${card({ title: tc("每小时占用", "Cost per hour"), icon: "disk", c: "cy", sub: tc("视频每小时占用的存储，按编码分类。点一个编码可按文件大小从大到小列出它的文件。", "Storage an hour of video takes, by codec. Click a codec to list its files, largest first.") },
          con(`<table><tr><th>${tc("编码", "Codec")}</th><th>${tc("场景", "Scenes")}</th><th>${tc("每小时", "Per hour")}</th><th>${tc("平均分辨率", "Avg res")}</th><th>${tc("占空间", "Of space")}</th></tr>${costRows}</table>`))}
      </div>
      ${spaceCard(m, fs, net)}
      <div class="ins-note" style="text-align:center">${tc(`重复项、需要重编码或升级的文件、空间大户都在 ${go("#", "操作")} 标签页。`, `Duplicates, files to re-encode or upgrade, and space hogs are on the ${go("#", "Actions")} tab.`)}</div>`;
    const lnk = el.querySelector('.ins-note .ins-go[data-go="#"]');
    if (lnk) { lnk.removeAttribute("data-go"); lnk.dataset.tab = "actions"; }
  }



  // ── What works for you (2.2) ──────────────────────────────────────────────
  // A sidebar of dimensions, and for the chosen one a row per value: rank,
  // name, a bar centred on 1x (right and green: more than its share, left
  // and coral: less), the two shares, the lift. Strongest first, except
  // dimensions with a natural order (height, age, length...), which keep it;
  // either way the three strongest are highlighted.

  // Everyone, then each gender the library has (2.11). For What works for
  // you and the Collection tab; null or "ALL" is everyone.
  function genderChips(m, grp, key, cur, c, lead) {
    const gs = libGenders(m);
    if (gs.length < 2) return "";
    const on = cur === null || cur === undefined ? "ALL" : cur;
    const chip = (v, label, tip) => `<button class="ins-chip${on === v ? " on" : ""}" aria-pressed="${on === v}" style="--c:var(--${c})" data-set="${grp}.${key}=${esc(v)}"${tip ? ` data-tip="${esc(tip)}"` : ""}>${esc(label)}</button>`;
    return `<div class="ins-dims ins-gchips">${lead ? `<span class="g">${esc(lead)}</span>` : ""}${chip("ALL", tc("全部", "Everyone"))}${gs.map((x) => chip(x.k, isZh() ? GENDERS_ZH[x.k] : x.label, plural(x.n, "performer"))).join("")}</div>`;
  }
  // 2.21.0 (forum: "expand 'what works for you' to use images too"): Scenes
  // or Pictures. Pictures are the ones Insights has heard of (and those with
  // an O), each counted as a scene would be: its views as plays, its time on
  // screen as time watched, its O count; the shares are of those pictures,
  // not of every image in the library (Insights never reads them all).
  const imgChoices = () => ({ wmetric: isZh() ? [["o", "O 次数", "o"], ["plays", "查看次数", "noO"], ["watch", "图片时长"]] : [["o", "O's", "o"], ["plays", tc("查看次数", "Viewed"), "noO"], ["watch", tc("图片时长", "Time")]] });
  const worksImagesOn = () => picsHeard() || !!(app.pimg.oImages && app.pimg.oImages.length);
  const worksWords = (img) => (img
    ? { one: "picture", many: tc("图片", "pictures"), lib: tc("看过的图片", "the pictures you looked at"), libShort: tc("图片", "pictures"), with: tc("图片里的演员性别", "Pictures with"), side: tc("图片", "PICTURE"), play: "view", plays: tc("查看次数", "views"), played: tc("查看", "viewed"), watched: tc("屏幕时间", "on screen"), watching: tc("图片时长", "time") }
    : { one: "scene", many: tc("场景", "scenes"), lib: tc("媒体库", "the library"), libShort: tc("媒体库", "library"), with: tc("演员性别", "Scenes with"), side: tc("场景", "SCENE"), play: "play", plays: tc("播放", "plays"), played: tc("播放", "played"), watched: tc("观看", "watched"), watching: tc("观看", "watching") });
  function worksCard(m, y) {
    // 2.21.1 (the owner: "what works for you doesnt seem to have pictures switch"): the switch was there only once a
    // picture had been heard of or had an O, so on a fresh install it never showed. Now with any picture in the
    // library (picturesShown); Pictures with nothing heard yet says how it fills up instead of a blank card.
    if (y.wsrc === "images" && !worksImagesOn() && picturesShown(m))
      return card({ title: tc("什么对你有效", "What works for you"), icon: "spark", c: "gr", id: "ins-works",
        right: `${chipFor("you", "wsrc", "scenes", tc("场景", "Scenes"), "gr")}${chipFor("you", "wsrc", "images", tc("图片", "Pictures"), "gr")}` },
        `<div class="ins-empty">${tc("还没有计入图片。从现在起，你在 Stash 图片页面或查看器、Slideshow 或其他插件的查看器里打开的图片都会计入，并带上图片上的 O；看得越多，这里越完整。", "No pictures counted yet. Pictures you open in Stash (the image page or its viewer), in Slideshow or in another plugin's viewer count from now on, with the O's on your pictures; this fills up as you look.")}</div>`);
    const img = y.wsrc === "images" && worksImagesOn(), U = worksWords(img), table = img ? imgChoices() : null;
    const noO = m.noO, wm = choice("wmetric", y.wmetric, noO, table);
    const dims = img ? IMG_DIMS : ALL_DIMS, T = (id) => (img ? imgTraits(id) : traits(id));
    const pulls = img ? pullsOf(PERFORMER_TRAITS.concat(IMAGE_TRAITS.filter((x) => x.id === "tags" || x.id === "studio")).map((d) => ({ d, T: T(d.id) })), noO ? "plays" : "o")
      : strongestPulls(noO ? "plays" : "o");
    const dim = dims.find((d) => d.id === y.dim) || dims[0];
    const ordinal = isOrdinal(dim.id);
    // "auto" is the dimension's natural reading: in order where it has one,
    // strongest first where it does not
    const sort = y.sort === "size" ? "size" : ordinal && y.sort !== "pull" ? "order" : "pull";
    const R = rankTraits(T(dim.id), dim.id, wm, { small: y.small, sort: sort === "order" ? undefined : sort });
    const color = wm === "watch" ? "cy" : wm === "plays" ? "bl" : "o";
    const side = (title, list) => `<div class="h">${title}</div>` + list.map((d) =>
      `<button class="ins-side-b${dim.id === d.id ? " on" : ""}" aria-pressed="${dim.id === d.id}" data-set="you.dim=${d.id}">${esc(dimLabel(d))}</button>`).join("");
    const what = wm === "watch" ? tc(img ? "图片时长" : "观看", U.watching) : wm === "plays" ? tc(img ? "查看次数" : "播放", U.plays) : tc("O", "O's");
    // 2.16.1: a row without enough to tell says "few" where the lift goes (its count in the tooltip), no bar, no tone
    const few = (r) => (wm === "o" ? os(r.o) : plural(r.plays, U.play));
    const cw = wm === "o" ? tc("O", "O's") : tc(img ? "查看次数" : "播放", U.plays);
    const known = R.unknown ? tc(`已知的${img ? "图片" : "场景"}`, `the ${U.many} where it is known`) : tc(img ? "看过的图片" : "媒体库", U.lib);
    const link = (v) => (img ? imageTraitLink(dim.id, v) : traitLink(dim.id, v));
    const rowsHtml = R.rows.slice(0, 60).map((r) => {
      const x = liftPos(r.mLift), w = Math.abs(x) * 50, tone = liftTone(r.mLift), go = link(r.value);
      return `<div class="ins-lr${r.top ? " top" : ""}${r.sure ? "" : " few"}${go ? " click" : ""}" ${go ? `data-go="${esc(go)}"` : ""}
        data-tip="${esc(tc(`${traitLabel(dim.id, r.value)}\n${plural(r.scenes, U.one)} · 占${known} ${pct(r.libShare)}\n${noO ? `${img ? "查看" : "播放"} ${fmtN(r.plays)} 次 · 占你的 ${pct(r.playShare)}` : `${os(r.o)} · 占你的 ${pct(r.oShare)}\n${img ? "查看" : "播放"} ${fmtN(r.plays)} 次`} · ${img ? "屏幕时间" : "观看"} ${fmtDur(r.watch)}（${pct(r.watchShare)}）\n${r.sure ? `强度排名第 ${r.rank}` : "次数太少，无法判断"}`, `${traitLabel(dim.id, r.value)}\n${plural(r.scenes, U.one)} · ${pct(r.libShare)} of ${known}\n${noO ? `${U.played} ${r.plays}× · ${pct(r.playShare)} of yours` : `${os(r.o)} · ${pct(r.oShare)} of yours\n${U.played} ${r.plays}×`} · ${U.watched} ${fmtDur(r.watch)} (${pct(r.watchShare)})\n${r.sure ? `rank ${r.rank} by strength` : "too few to tell"}`))}">
        <span class="rk">${r.sure ? r.rank : ""}</span>
        <span class="l">${traitIcon(dim.id, r.value)}<span>${esc(traitLabel(dim.id, r.value))}</span></span>
        <div class="ins-div">${r.sure ? `<i style="left:${x >= 0 ? 50 : 50 - w}%;width:${Math.max(0.8, w).toFixed(1)}%;background:var(--${tone === "up" ? "gr" : tone === "down" ? "re" : "tx3"})"></i>` : ""}</div>
        <span class="nums">${tc(`${pct(r.mShare)} 的${what} · 占${img ? "图片" : "场景"} ${pct(r.libShare)}`, `${pct(r.mShare)} of ${what} · ${pct(r.libShare)} of ${U.many}`)}</span>
        ${r.sure ? `<span class="ins-lift ${tone}">${r.mLift.toFixed(1)}×</span>` : `<span class="ins-lift few" aria-label="${esc(tc(`${few(r)}，次数太少，无法判断`, `${few(r)}, too few to tell`))}">${tc("太少", "few")}</span>`}</div>`;
    }).join("");
    // the switch, only once there are pictures to compare
    const srcChips = worksImagesOn() || picturesShown(m) ? `${chipFor("you", "wsrc", "scenes", tc("场景", "Scenes"), "gr")}${chipFor("you", "wsrc", "images", tc("图片", "Pictures"), "gr")} &nbsp;` : "";
    const reading = img && app.pimg.busy && !app.pimg.meta.size;
    return card({ title: tc("什么对你有效", "What works for you"), icon: "spark", c: "gr", id: "ins-works",
      right: `${srcChips}${choices("wmetric", noO, table).map(([v, label]) => `<button class="ins-chip${wm === v ? " on" : ""}" aria-pressed="${wm === v}" style="--c:var(--gr)" data-set="you.wmetric=${v}">${label}</button>`).join("")} &nbsp;
        ${ordinal ? `${chipFor("you", "sort", "auto", tc("按顺序", "In order"), "gr")}${chipFor("you", "sort", "pull", tc("最强", "Strongest"), "gr")}` : chipFor("you", "sort", "auto", tc("最强", "Strongest"), "gr")}${chipFor("you", "sort", "size", tc("最大", "Biggest"), "gr")}`,
      sub: img ? tc(`每组图片相对你在所看图片（以及带 O 的图片）中的占比对你的表现。线右侧表示${noO ? "你看它比它的份额更多" : "它更容易让你达到高潮"}。最强的三个会高亮。`, `How each group of pictures does for you against its share of the pictures you looked at (and those with an O). Right of the line ${noO ? "you look at it more than its share" : "gets you there more often"}. The three strongest are highlighted.`)
        : tc(`每个分组相对它在已知该细节的场景中所占份额对你的表现。线右侧表示${noO ? "你播放得比它的份额更多" : "更容易让你达到高潮"}。最强的三个会高亮。`, `How each group does for you against its share of the scenes where that detail is known. Right of the line ${noO ? "you play more than its share" : "gets you there more often"}. The three strongest are highlighted.`) },
      `${genderChips(m, "you", "wgender", worksGender(m), "gr", tc(img ? "图片里的演员性别" : "演员性别", U.with))}` +
      `${!pulls ? `<div class="ins-note">${tc("正在计算你最强的偏好…", "Working out your strongest pulls…")}</div>` : pulls.length ? `<div class="ins-pulls">${pulls.map(({ d, r, lift, share }) => `<div class="ins-well ins-pull" data-set="you.dim=${d.id}"
        data-tip="${esc(tc(`${plural(r.scenes, U.one)}（占${known} ${pct(r.libShare)}）\n${noO ? `${img ? "查看" : "播放"} ${fmtN(r.plays)} 次` : os(r.o)}（占你的 ${pct(share)}）`, `${plural(r.scenes, U.one)} (${pct(r.libShare)} of the ${U.many} where it is known)\n${noO ? plural(r.plays, U.play) : os(r.o)} (${pct(share)} of yours)`))}">
        <div class="k">${esc(dimLabel(d))}</div><div class="n">${traitIcon(d.id, r.value)}<span>${esc(traitLabel(d.id, r.value))}</span></div><span class="ins-lift up">${lift.toFixed(1)}×</span>
        <div class="d">${tc(`${pct(share)} 的${img ? "查看" : "播放"}来自 ${pct(r.libShare)} 的${img ? "图片" : "场景"}`, `${pct(share)} of ${noO ? U.plays : "O's"} from ${pct(r.libShare)} of ${U.many}`)}</div></div>`).join("")}</div>` : ""}
      <div class="ins-ww">
        <nav class="ins-side">${side(tc("演员", "PERFORMER"), PERFORMER_TRAITS)}${side(img ? tc("图片", "PICTURE") : tc("场景", "SCENE"), img ? IMAGE_TRAITS : SCENE_TRAITS)}</nav>
        <div class="ins-wbody">
          ${!dim.scene ? genderChips(m, "you", "wgender", worksGender(m), "gr", tc("演员", "Performers")) : ""}
          <div class="ins-lr ins-axis"><span></span><span class="l">${esc(dimLabel(dim))}${sort === "order" ? tc(" · 按顺序", " · in order") : sort === "size" ? tc(" · 最大在前", " · biggest first") : tc(" · 最强在前", " · strongest first")}</span>
            <div class="ax"><span>¼×</span><span>1×</span><span>4×</span></div><span class="nums">${tc(`你的 ${what} · 库`, `your ${what} · ${U.libShort}`)}</span><span>lift</span></div>
          <div class="ins-well" style="--c:var(--${color})">${rowsHtml || `<div class="ins-empty">${tc(reading ? "正在从 Stash 读取图片…" : `暂时没有可供对比的${esc(dimLabel(dim))}${R.hidden ? "；所有分组都太小" : ""}。`, reading ? "Reading the pictures from Stash…" : `Nothing to compare yet for ${esc(dim.label.toLowerCase())}${R.hidden ? "; the groups are all small" : ""}.`)}</div>`}</div>
          ${!R.enough ? `<div class="ins-note">${tc(`目前的 ${cw} 还不够判断：lift 需要全库至少 ${LIFT_TOT_MIN} 次。`, `Not enough ${cw} to tell yet: a lift needs ${LIFT_TOT_MIN} in all.`)}</div>`
            : R.unsure ? `<div class="ins-note">${tc(`${plural(R.unsure, "group")}的 ${cw} 太少，无法判断（至少 ${LIFT_ROW_MIN} 次），其 lift 显示为「太少」，不参与排名。`, `${plural(R.unsure, "group")} with too few ${cw} to tell (${LIFT_ROW_MIN} at least) ${R.unsure === 1 ? "says" : "say"} "few" and ${R.unsure === 1 ? "has" : "have"} no rank.`)}</div>` : ""}
          ${R.unknown ? `<div class="ins-note">${tc(`${esc(dimLabel(dim))}：有 ${plural(R.unknown, U.one)}未注明，已排除在对比之外。`, `${esc(dim.label)}: unknown on ${plural(R.unknown, U.one)}, left out of the comparison.`)}</div>` : ""}
          <div class="ins-note">${R.hidden ? tc(`已隐藏 ${plural(R.hidden, "small group")}（少于 ${plural(R.minScenes, U.one)}，或${img ? "查看" : "播放"}太少不足以判断）。<button class="ins-chip" data-set="you.small=true">显示</button>`, `${plural(R.hidden, "small group")} hidden (under ${plural(R.minScenes, U.one)}, or too little ${U.played} to say). <button class="ins-chip" data-set="you.small=true">show them</button>`)
            : y.small && R.small ? tc(`已显示 ${plural(R.small, "small group")}（少于 ${plural(R.minScenes, U.one)}，或${img ? "查看" : "播放"}太少不足以判断）。<button class="ins-chip" data-set="you.small=false">隐藏</button>`, `${plural(R.small, "small group")} shown (under ${plural(R.minScenes, U.one)}, or too little ${U.played} to say). <button class="ins-chip" data-set="you.small=false">hide them</button>`) : ""}</div>
        </div>
      </div>`);
  }

  // ── Where the space goes (2.2): a ranked list, by studio, network, codec
  // or resolution ─────────────────────────────────────────────────────────

  function spaceCard(m, fs, net) {
    const f = app.files, mode = f.space;
    let list;
    if (mode === "codec") list = [...fs.vcodec.values()].map((r) => ({ name: r.key, size: r.size, n: r.n, color: tierColor(r.key),
                                go: S([{ type: "video_codec", modifier: "INCLUDES", value: VC_MATCH[r.key] || r.raw }], "filesize") }));
    else if (mode === "resolution") list = [...fs.res.values()].map((r) => ({ name: r.key, size: r.size, n: r.n, color: RES_COLOR[r.key],
                                go: S([{ type: "resolution", modifier: RES_LINK[r.key][0], value: RES_LINK[r.key][1] }], "filesize") }));
    else if (mode === "network") list = net.networks.map((x) => ({ name: `${x.name}`, sub: `${plural(x.sites, "site")}`, size: x.size, n: x.scenes, go: `/studios/${x.id}` }))
      .concat(net.independent.list.map((x) => ({ name: x.name, size: x.size, n: x.scenes, go: `/studios/${x.id}` })));
    else list = net.studios.map((x) => ({ name: x.name, size: x.size, n: x.scenes, go: S([{ type: "studios", modifier: "INCLUDES", value: items(x.id, x.name) }], "filesize") }));
    const noStudio = mode === "studio" || mode === "network" ? m.scenes.filter((s) => !s.studio) : [];
    if (noStudio.length) list.push({ name: tc("无工作室", "no studio"), size: noStudio.reduce((a, s) => a + (s.size || 0), 0), n: noStudio.length, color: "var(--tx3)",
                                     go: S([{ type: "studios", modifier: "IS_NULL", value: { items: [], excluded: [], depth: 0 } }], "filesize") });
    list.sort((a, b) => b.size - a.size);
    const total = Math.max(1, list.reduce((a, x) => a + x.size, 0));
    const shown = list.slice(0, Number(f.spaceN) || 15), rest = list.slice(shown.length);
    const max = Math.max(1, ...shown.map((x) => x.size));
    const rowsHtml = shown.map((x) => `<div class="ins-sr${x.go ? " click" : ""}" ${x.go ? `data-go="${esc(x.go)}"` : ""}
      data-tip="${esc(tc(`${x.name}${x.sub ? ` (${x.sub})` : ""}\n${fmtBytes(x.size)} · ${pct(x.size / total)}\n${plural(x.n, "scene")} · 平均每个 ${fmtBytes(x.size / Math.max(1, x.n))}`,
                          `${x.name}${x.sub ? ` (${x.sub})` : ""}\n${fmtBytes(x.size)} · ${pct(x.size / total)}\n${plural(x.n, "scene")} · ${fmtBytes(x.size / Math.max(1, x.n))} each on average`))}">
      <span class="l">${esc(x.name)}${x.sub ? ` <small>${esc(x.sub)}</small>` : ""}</span>
      <div class="ins-trk"><i style="width:${Math.max(0.8, (x.size / max) * 100).toFixed(1)}%;${x.color ? `background:${x.color}` : ""}"></i></div>
      <span class="v">${fmtBytes(x.size)}</span><span class="p">${pct(x.size / total)}</span><span class="n">${plural(x.n, "scene")}</span></div>`).join("");
    const restSize = rest.reduce((a, x) => a + x.size, 0);
    const spaceLabels = { studio: tc("工作室", "Studio"), network: tc("网络", "Network"), codec: tc("编码", "Codec"), resolution: tc("分辨率", "Resolution") };
    return card({ title: tc("空间的去向", "Where the space goes"), icon: "disk", c: "cy",
      right: ["studio", "network", "codec", "resolution"].map((k) => chipFor("files", "space", k, spaceLabels[k], "cy")).join(""),
      sub: tc(`${fmtBytes(total)} 合计，从大到小。点一个可按文件大小列出它的场景。`, `${fmtBytes(total)} in all, largest first. Click one to list its scenes by file size.`) },
      `<div class="ins-well" style="--c:var(--cy)">${rowsHtml}</div>` +
      (rest.length ? `<div class="ins-note">${tc(`另有 ${fmtN(rest.length)} 个 · ${fmtBytes(restSize)}（${pct(restSize / total)}）`, `+ ${fmtN(rest.length)} more · ${fmtBytes(restSize)} (${pct(restSize / total)})`)} ${moreBtn("files.spaceN", shown.length, list.length)}</div>`
        : list.length > 15 ? `<div class="ins-note"><button class="ins-chip" data-set="files.spaceN=15">${tc("收起", "show fewer")}</button></div>` : ""));
  }

  // ── Probably wrong (shared by Actions and the Health hero) ───────────────

  function problemChecks(m) {
    const fs = m.get("files", () => fileStats(m.scenes));
    const conflicts = m.get("conflicts", () => dateConflicts(m.scenes, m.perfById));
    const twins = m.get("twins", () => sameNames(m.performers));
    const future = m.get("future", () => futureDates(m.scenes, m.now));
    const c = m.counts, today = dayKey(m.now);
    // with images counted, a performer only in images is not an orphan; the
    // count comes from the cached performers (Stash's own is scenes only)
    const idle = app.set.imagePerformers ? m.get("reach:true", () => performerReach(m.scenes, m.performers, true)).idle : null;
    const checks = [
      { n: fs.noFile, icon: "alert", c: "re", title: tc("没有文件的场景", "Scenes with no file"), sub: tc("文件在 Stash 之外被移动或删除了；扫一次或清理一下就能解决。", "The file was moved or deleted outside Stash; a scan or clean sorts it out"),
        go: S([{ type: "file_count", modifier: "EQUALS", value: { value: 0 } }]) },
      { n: new Set(conflicts.map((x) => x.s.id)).size, icon: "alert", c: "re", title: tc("日期早于演员年满 18 岁的场景", "Scenes dated before a performer turned 18"), sub: tc("几乎总是生日或场景日期填错了（笔误；只有没有拍摄日期时才参考重发版日期）。", "Nearly always a wrong birthdate or a wrong scene date (a typo; a re-release's date counts only without a production date)"),
        k: "young", list: conflicts, pill: (x) => ({ label: `${x.s.title} · ${x.p.name}, ${x.age}`, go: `/scenes/${x.s.id}` }) },
      { n: twins.length, icon: "users", c: "re", title: tc("同名的演员", "Performers with the same name"), sub: tc("多半是同一个人被添加了两次；Stash 可以合并。", "Probably one person added twice; Stash can merge them"),
        k: "twins", list: twins, pill: (g) => ({ label: `${g[0].name} ×${g.length}`, go: `/performers?q=${encodeURIComponent(g[0].name)}` }) },
      { n: future.length, icon: "calendar", c: "ye", title: future.some((s) => s.pdate && s.pdate.slice(0, 10) > today) ? tc("发行或拍摄日期在未来", "Release or production date in the future") : tc("发行日期在未来", "Release date in the future"),
        sub: tc("预热发行日期没问题；笔误不是。", "Pre-release dates are fine; typos are not"),
        // the list opened is the release dates; future production dates as pills
        k: "future", list: future.filter((s) => s.pdate && s.pdate.slice(0, 10) > today), pill: (s) => ({ label: tc(`${s.title} · 拍摄于 ${s.pdate.slice(0, 10)}`, `${s.title} · made ${s.pdate.slice(0, 10)}`), go: `/scenes/${s.id}` }),
        go: S([{ type: "date", modifier: "GREATER_THAN", value: { value: today } }], "date", "asc") },
      { n: m.get("epoch", () => m.scenes.filter((s) => isEpoch(s.date)).length), icon: "calendar", c: "ye", title: tc("发行日期是 1970 年 1 月 1 日", "Release date 1 January 1970"),
        sub: tc("这是计算机的空日期，并非发行日期；不计入图表", "A computer's empty date, not a release; left out of the charts"), go: S([{ type: "date", modifier: "EQUALS", value: { value: "1970-01-01" } }]) },
      // 2.15.0 (checked against Stash's source): 0.32's tag scene_count is a
      // HierarchicalCountInput, and with no depth Stash counts the tag's own
      // scenes only (no sub-tags); its list page's criterion is a plain number
      // that sends none. So this link is direct, like the count (tagCounts)
      { n: c["t.once"], icon: "tag", c: "or", title: tc("只在一个场景用到的标签", "Tags used on one scene"), sub: tc("往往是笔误，或是另一个标签的近似重复。", "Often a typo or a near-twin of another tag"),
        go: listUrl("/tags", [{ type: "scene_count", modifier: "EQUALS", value: { value: 1 } }], "name", "asc") },
      idle !== null
        ? { n: idle, icon: "user", c: "tx2", title: tc("没有场景、图片或图库的演员", "Performers with no scenes, images or galleries"), sub: tc("若是特意保留，就没问题。", "Fine if you keep them on purpose"),
            go: P(["scene_count", "image_count", "gallery_count"].map((type) => ({ type, modifier: "EQUALS", value: { value: 0 } })), "name") }
        : { n: c["p.noscenes"], icon: "user", c: "tx2", title: tc("没有场景的演员", "Performers with no scenes"), sub: tc("若是特意保留，就没问题。", "Fine if you keep them on purpose"),
            go: P([{ type: "scene_count", modifier: "EQUALS", value: { value: 0 } }], "name") },
      // 2.15.0: no scenes of their own and none under them (emptyStudios);
      // networks whose sub-studios have scenes are left out. The list opened
      // is Stash's own: no scenes and no sub-studios (a network whose
      // sub-studios are all empty too is only in the pills)
      ...(m.studios && m.studios.length ? [(() => {
        const E = m.get("emptyStudios", () => emptyStudios(m.studios, m.scenes));
        return { n: E.empty.length, icon: "studio", c: "tx2", title: tc("没有场景的工作室", "Studios with no scenes"),
          sub: tc(`自身没有场景，其下子工作室也没有；若是特意保留，就没问题${E.networks ? `。另有 ${plural(E.networks, "network")} 个工作室只在子工作室里有场景，未计入` : ""}`, `None of their own and none in a sub-studio; fine if you keep them on purpose${E.networks ? `. ${plural(E.networks, "network")} with scenes only in their sub-studios left out` : ""}`),
          k: "studios", list: E.empty, pill: (x) => ({ label: x.name || tc(`工作室 ${x.id}`, `Studio ${x.id}`), go: `/studios/${x.id}` }),
          go: listUrl("/studios", [{ type: "scene_count", modifier: "EQUALS", value: { value: 0 } }, { type: "child_count", modifier: "EQUALS", value: { value: 0 } }], "name", "asc") };
      })()] : [{ n: c["st.noscenes"], icon: "studio", c: "tx2", title: tc("自身没有场景的工作室", "Studios with no scenes of their own"), sub: tc("往往是母网络，这没问题。", "Often a parent network, which is fine"),
        go: listUrl("/studios", [{ type: "scene_count", modifier: "EQUALS", value: { value: 0 } }], "name", "asc") }]),
    ].filter((x) => x.n !== null && x.n !== undefined);
    const open = checks.filter((x) => x.n > 0);
    return { open, clear: checks.filter((x) => !x.n), serious: open.filter((x) => x.c === "re" || x.c === "ye").reduce((a, x) => a + x.n, 0) };
  }
  // 2.22.0 (review 2026-12-22, N10): "+217 more" was plain text with no way to them
  const MORE_STEP = 40;
  const moreBtn = (key, shown, all) => (all > shown ? `<button class="ins-chip" data-set="${key}=${shown + MORE_STEP}">${tc(`再显示 ${fmtN(Math.min(MORE_STEP, all - shown))} 个（共 ${fmtN(all - shown)} 个）`, `show ${fmtN(Math.min(MORE_STEP, all - shown))} more of ${fmtN(all - shown)}`)}</button>` : "");
  // a check's pills: `list` and how one is written (`pill`); how many show is kept under its key
  const pillN = (x) => Number(app.acts[`pn_${x.k}`]) || 10;
  const checkRow = (x) => `<div class="ins-chk${x.go ? " click" : ""}" ${x.go ? `data-go="${esc(x.go)}"` : ""}>
    <span class="ins-sq" style="--c:var(--${x.c})">${ic(x.icon)}</span>
    <div><div class="n">${esc(x.title)}</div><div class="sub">${esc(x.sub)}</div></div>
    <div class="v">${fmtN(x.n)}${x.go ? `<span class="ins-go">${ic("arrow")}</span>` : ""}</div>
    ${x.list && x.list.length ? `<div class="more">${x.list.slice(0, pillN(x)).map(x.pill).map((p) => `<span class="ins-pill" data-go="${esc(p.go)}">${esc(p.label)}</span>`).join("")}${moreBtn(`acts.pn_${x.k}`, pillN(x), x.list.length)}</div>` : ""}
  </div>`;

  // ── Actions (2.2) ─────────────────────────────────────────────────────────
  // Everything that asks for something to be done, in one place. Writes only
  // ever happen on a button press; the destructive one asks twice.

  function dupState() {
    const a = app.acts;
    if (!a.dups) return null;
    const plans = a.dups.map((g) => dupChoose(g, a.mode, { sharp: a.sharp }));
    let files = 0, bytes = 0, ready = 0, review = 0;
    for (const p of plans) {
      let any = false;
      for (const it of p.items) {
        const on = a.ticks.has(it.s.id) ? a.ticks.get(it.s.id) : it.remove;
        it.on = on;
        if (on) { files += 1; bytes += it.s.fsize || 0; any = true; }
      }
      if (p.review) review += 1; else if (any) ready += 1;
      // 2.13: what removing the ticked copies will do, in words
      const on = p.items.filter((i) => i.on);
      p.plan = null;
      if (on.length && a.merge && p.keep.raw && on.every((i) => i.s.raw)) {
        try { p.plan = mergePlan(p.keep.raw, on.map((i) => i.s.raw), null, { noO: !!(app.model && app.model.noO) }).text; } catch (e) { log(`Merge preview failed: ${e.message}`); }
      } else if (on.length && !a.merge) {
        const scr = on.some((i) => i.s.script);
        p.plan = tc(`保留 ${p.keep.title}。删除 ${on.length === 1 ? `${on[0].s.title}${scr ? " 及其文件与 Funscript 脚本" : " 及其文件"}` : `${on.length} 份副本${scr ? "及其文件与 Funscript 脚本" : "及其文件"}`}；不转移任何内容。`,
          `Keeps ${p.keep.title}. Deletes ${on.length === 1 ? `${on[0].s.title}${scr ? ", its file and its funscript" : " and its file"}` : `${on.length} copies${scr ? ", their files and their funscripts" : " and their files"}`}; nothing moves over.`);
      }
    }
    plans.sort((x, y) => (x.review ? 1 : 0) - (y.review ? 1 : 0) || y.items.reduce((n, i) => n + (i.on ? i.s.fsize : 0), 0) - x.items.reduce((n, i) => n + (i.on ? i.s.fsize : 0), 0));
    return { plans, files, bytes, ready, review };
  }

  // 2.13: the merge history (Suite Data key dupLog): what each removal
  // moved where. Closed by default; the newest 30 when open.
  function dupLogHtml() {
    const all = parseDupLog(app.config && app.config.dupLog) || [];
    if (!all.length) return "";
    const a = app.acts;
    const when = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? ago(t) : ""; };
    return `<div class="ins-dlog"><button class="ins-chip" data-set="acts.showLog=${a.showLog ? "false" : "true"}">${a.showLog ? tc("隐藏", "hide") : tc("显示", "show")}${tc("合并历史（", " the merge history (")}${fmtN(all.length)}${tc("）", ")")}</button>
      ${a.showLog ? all.slice(0, 30).map((e) => `<div><b style="color:var(--tx)">${esc(when(e.at))}</b> · <span class="ins-go" data-go="/scenes/${esc(e.keep && e.keep.id)}">${tc("场景", "scene")} ${esc(e.keep && e.keep.id)}</span> · ${esc(e.text || "")}${e.fixed && (e.fixed.markers || e.fixed.o || e.fixed.plays) ? ` <em>${tc("（Insights 补上了 Stash 合并时遗漏的 ", "(Insights added ")}${esc([e.fixed.markers ? tc(`${e.fixed.markers} 个标记`, `${e.fixed.markers} markers`) : "", e.fixed.o ? tc(`${e.fixed.o} 次 O`, `${e.fixed.o} O's`) : "", e.fixed.plays ? tc(`${e.fixed.plays} 次播放`, `${e.fixed.plays} plays`) : ""].filter(Boolean).join(tc("、", ", ")))}${tc("）", ")")}</em>` : ""}${e.err ? ` <em style="color:var(--down)">${tc(`（已合并，但 ${esc(e.err)}）`, `(merged, but ${esc(e.err)})`)}</em>` : ""}</div>`).join("") : ""}</div>`;
  }

  function renderActions(el) {
    const m = app.model, a = app.acts;
    const fs = m.get("files", () => fileStats(m.scenes));
    const up = m.get("upgrades", () => upgrades(m.scenes, m.noO));
    const hog = m.get("hogs", () => spaceHogs(m.scenes, fs));
    const ne = m.get("noteff", () => notEfficient(m.scenes, fs));
    const H = m.get(`health:${!!app.set.hideBox}`, () => healthModel(m, !!app.set.hideBox));
    const P2 = problemChecks(m);
    const D = dupState();
    const noPhashIds = m.scenes.filter((s) => s.phash === false).map((s) => s.id);
    const con = (html) => `<div class="ins-well ins-con">${html}</div>`;
    const sceneLine = (s, right, color, extra) => `<div class="ins-li click" data-go="/scenes/${esc(s.id)}">${thumb(s)}
      <div style="min-width:0"><div class="n">${esc(s.title)}</div><div class="sub">${esc(resOf(s))} · ${esc(codecName(s.vc))} · ${fmtBytes(s.fsize)}${extra || ""}</div></div>
      <div class="v" style="color:${color}">${right}</div></div>`;
    const tileA = (icon, c, label, value, sub, target) => `<div class="ins-card ins-tile click" style="--c:var(--${c})" data-jump="${target}">
      <div class="l">${ic(icon)}${esc(label)}</div><div class="v">${value}</div><div class="s">${sub}</div></div>`;

    // the duplicate cleaner
    let dupBody;
    const scanning = a.state === "scanning";
    const elapsed = `<span id="ins-dupel">${clockOf(Date.now() - (a.started || Date.now()))}</span>`;
    // 2.17.0: a scan running again, or one that failed, over the last list
    const scanLine = scanning && a.dups ? `<div class="ins-note ins-dupscan">${ic("search")} ${tc(`正在重新扫描，已用 ${elapsed}。下面的列表来自上次扫描；新扫描完成前它会一直保留。`, `Scanning again, ${elapsed}. The list below is from the last scan; it stays until the new one is done.`)}</div>`
      : a.state === "error" && a.dups ? `<div class="ins-note" style="color:var(--down)">${ic("alert")} ${tc(`新的扫描没有完成：${esc(a.err)}。下面的列表是${a.scanned ? `${ago(a.scanned)}的扫描结果` : "上次扫描的结果"}。`, `The new scan did not finish: ${esc(a.err)}. The list below is from ${a.scanned ? ago(a.scanned) : "the last scan"}.`)} <button class="ins-chip" data-act="dups">${tc("重试", "Try again")}</button></div>`
      : a.fromCache && a.scanned ? `<div class="ins-note">${ic("clock")} ${tc(`来自 ${esc(ago(a.scanned))}的扫描结果。每组在移除任何东西前都会重新核对；之后新出现的重复组请再读取一次。`, `From the scan ${esc(ago(a.scanned))}. Each group is checked again before anything is removed; scan again for groups found since.`)}</div>` : "";
    if (scanning && !a.dups) dupBody = `<div class="ins-progress" style="padding:24px 0">${tc("正在向 Stash 请求精确匹配…", "Asking Stash for exact matches…")} ${elapsed}<div class="bar"><i></i></div>
      <div class="ins-note">${tc("Stash 要逐个比较每个场景的 phash；大媒体库要花上几分钟。这期间其他标签页照常可用。", "Stash compares every scene's phash; on a big library that takes a few minutes. Other tabs work meanwhile.")}</div></div>`;
    else if (a.state === "error" && !a.dups) dupBody = `<div class="ins-error">${tc(`Stash 无法执行匹配：${esc(a.err)}。`, `Stash could not run the match: ${esc(a.err)}.`)} <button class="ins-btn" data-act="dups">${tc("重试", "Try again")}</button></div>`;
    else if (!a.dups) dupBody = `<div style="text-align:center;padding:16px 0 8px"><div style="color:var(--tx2);margin-bottom:12px">${tc("用 Stash 的 phash 匹配找出完全相同的副本，再为每一组挑出要保留的那份。", "Finds exact copies with Stash's phash match, then picks the copy to keep in each group.")}</div>
      <button class="ins-btn big" data-act="dups">${ic("search")} ${tc("查找重复项", "Find duplicates")}</button>
      <div class="ins-note">${tc("在大媒体库上，Stash 要花几分钟才能全部比较完。", "On a big library Stash takes a few minutes to compare them all.")}</div>
      ${fs.noPhash ? `<div class="ins-note">${tc(`有 ${plural(fs.noPhash, "file")} 还没有 phash，无法匹配；请先在下面生成。`, `${plural(fs.noPhash, "file")} have no phash yet and cannot be matched; generate them below first.`)}</div>` : ""}</div>${dupLogHtml()}`;
    else {
      const run = a.run;
      // only a cleanup in progress locks the controls; a finished one does not
      const busy = !!(run && !run.finished) || scanning;
      const seg = (k, l) => `<button class="${a.mode === k ? "on" : ""}" aria-pressed="${a.mode === k}" data-set="acts.mode=${k}" ${busy ? "disabled" : ""}>${l}</button>`;
      const tog = (k, l) => `<button class="ins-tog${a[k] ? " on" : ""}" aria-pressed="${!!a[k]}" data-set="acts.${k}=${a[k] ? "false" : "true"}" ${busy ? "disabled" : ""}><i></i>${l}</button>`;
      const item = (it, keep) => `<div class="ins-cp">${keep ? "<span></span>" : `<button class="ins-bx${it.on ? " on" : ""}" data-act="dtick" data-id="${esc(it.s.id)}" ${busy ? "disabled" : ""} aria-pressed="${!!it.on}" aria-label="${tc("移除这份副本", "Remove this copy")}"></button>`}
        ${thumb(it.s)}<span class="t"><span class="ins-k ${keep ? "keep" : it.on ? "del" : "look"}">${keep ? tc("保留", "KEEP") : it.on ? tc("删除", "REMOVE") : tc("查看", "LOOK")}</span>
        <span class="ins-go" data-go="/scenes/${esc(it.s.id)}" style="color:var(--tx)">${esc(it.s.title)}</span>
        <span class="m"> · ${esc(codecName(it.s.vc))} ${esc(resOf(it.s))} · ${fmtBytes(it.s.fsize)}${it.s.o && !m.noO ? ` · ${os(it.s.o)}` : ""}${it.s.script ? ` · <b>funscript</b>` : ""}</span></span>
        <span class="v">${keep ? tc(`场景 ${esc(it.s.id)}`, `scene ${esc(it.s.id)}`) : it.on ? `<b style="color:var(--down)">${fmtBytes(it.s.fsize)}</b>` : tc("保留", "kept")}</span></div>
        ${!keep && it.why ? `<div class="pick">${esc(it.why)}${it.note ? ` <em>· ${esc(it.note)}</em>` : ""}</div>` : ""}`;
      const shown = D.plans.slice(0, a.showAll ? 400 : 25);
      dupBody = `${scanLine}<div class="ins-opts"><span>${tc("保留", "Keep")}</span><span class="ins-seg">${seg("best", tc("最佳（以 1080p 为目标）", "Best, 1080p target"))}${seg("hevc", tc("HEVC 或 AV1", "HEVC or AV1"))}${seg("smallest", tc("最小", "Smallest"))}</span>
          ${tog("merge", m.noO ? tc("先把标记、播放、评分、标签和演员移到保留的场景", "Move markers, plays, rating, tags and performers to the kept scene first") : tc("先把标记、O、播放、评分、标签和演员移到保留的场景", "Move markers, O's, plays, rating, tags and performers to the kept scene first"))}
          ${a.mode === "hevc" ? tog("sharp", tc("仅当 HEVC/AV1 副本至少一样清晰", "Only if the HEVC/AV1 copy is at least as sharp")) : ""}</div>
        <div class="ins-con ins-sum"><span><em>${tc("分组", "Groups")}</em><b>${fmtN(D.plans.length)}</b></span><span><em>${tc("可清理", "Ready")}</em><b style="color:var(--up)">${fmtN(D.ready)}</b></span>
          <span><em>${tc("待移除", "To remove")}</em><b style="color:var(--down)">${plural(D.files, "file")} · ${fmtBytes(D.bytes)}</b></span><span><em>${tc("需查看", "Needs a look")}</em><b style="color:var(--ye)">${fmtN(D.review)}</b></span>
          <span style="margin-left:auto"><button class="ins-chip" data-act="dups" ${busy ? "disabled" : ""}>${tc("重新读取", "read again")}</button></span></div>
        ${D.plans.length ? `<div class="ins-well ins-dups">${shown.map((p) => `<div class="ins-dg${p.review ? " review" : ""}">${p.review ? `<div class="why">${ic("alert")} ${esc(p.reason)}</div>` : ""}
          ${a.skipped && a.skipped.has(p.keep.id) ? `<div class="why skip">${ic("alert")} ${tc(`已跳过：${esc(a.skipped.get(p.keep.id))}`, `Skipped: ${esc(a.skipped.get(p.keep.id))}`)}</div>` : ""}
          ${item({ s: p.keep }, true)}${p.items.map((it) => item(it, false)).join("")}${p.plan ? `<div class="plan">${esc(p.plan)}</div>` : ""}</div>`).join("")}</div>
          ${D.plans.length > shown.length ? `<div class="ins-note"><button class="ins-chip" data-set="acts.showAll=true">${tc(`显示全部 ${plural(D.plans.length, "group")}`, `show all ${fmtN(D.plans.length)} groups`)}</button></div>` : ""}`
          : `<div class="ins-empty">${ic("check")} ${tc("有 phash 的文件里没有完全重复的。", "No exact duplicates among files that have a phash.")}</div>`}
        ${run ? `<div class="ins-run"><div class="bar"><i style="width:${(run.done / Math.max(1, run.total) * 100).toFixed(1)}%"></i></div>
            <span>${run.finished ? tc(`完成：清理 ${plural(run.ok, "group")}，移除 ${plural(run.files, "file")}，释放 ${fmtBytes(run.bytes)}${run.errors.length ? `，跳过 ${plural(run.errors.length, "group")}` : ""}。`, `Done: ${plural(run.ok, "group")} cleaned, ${plural(run.files, "file")} removed, ${fmtBytes(run.bytes)} freed${run.errors.length ? `, ${plural(run.errors.length, "group")} skipped` : ""}.`) : tc(`第 ${run.done + 1} / ${run.total} 组…`, `Group ${run.done + 1} of ${run.total}…`)}</span></div>
            ${run.errors.length ? `<div class="ins-note ins-dupskip" style="color:var(--down)">${run.finished ? tc(`已跳过，除注明「已合并」的以外都没有改动（每一组都在上面的列表中标出）：<br>`, `Skipped, nothing changed in ${run.errors.length === 1 ? "it" : "them"} unless it says merged (each is marked in the list above):<br>`) : ""}${run.errors.map((e) => esc(e)).join("<br>")}</div>` : ""}` : ""}
        ${a.msg ? `<div class="ins-note" style="color:var(--${a.msgErr ? "down" : "up"})">${esc(a.msg)}</div>` : ""}
        <div class="ins-btns">
          <button class="ins-btn" data-act="dtag" ${!D.files || busy ? "disabled" : ""}>${ic("tag")} ${a.tagArm ? tc(`再点一次创建「${esc(a.tagArm.name)}」`, `Click again to create "${esc(a.tagArm.name)}"`) : tc(`把 ${plural(D.files, "copy", "copies")} 标记为删除`, `Tag ${plural(D.files, "copy", "copies")} for delete`)}</button>
          <button class="ins-btn danger${a.armed ? " armed" : ""}" data-act="dremove" ${!D.files || busy ? "disabled" : ""}>${ic("alert")}
            ${a.armed ? tc(`真的要从磁盘移除 ${plural(D.files, "file")}（${fmtBytes(D.bytes)}）吗？无法撤销。再点一次`, `Really remove ${plural(D.files, "file")} (${fmtBytes(D.bytes)}) from disk? It cannot be undone. Click again`) : tc(`移除 ${plural(D.files, "file")} · ${fmtBytes(D.bytes)}…`, `Remove ${plural(D.files, "file")} · ${fmtBytes(D.bytes)}…`)}</button></div>
        <div class="ins-note" style="text-align:right">${tc(`打标签是安全的，用的是 Quick Tools 的删除标签。移除会把副本文件从磁盘删除${a.merge ? `；它们的标记、${m.noO ? "" : "O、"}播放、评分、标签、演员等会先移到保留的场景上（每组会说明移什么），下方的合并历史会留下记录` : ""}。删掉的文件无法恢复。自扫描后发生过改动的组不会被处理。`, `Tagging is safe and uses Quick Tools' delete tag. Removing deletes the copies' files from disk${a.merge ? `; their markers, ${m.noO ? "" : "O's, "}plays, rating, tags, performers and the rest move to the kept scene first (each group says what), and the merge history below keeps a record` : ""}. A deleted file cannot be brought back. Nothing happens to a group that changed since the scan.`)}</div>${dupLogHtml()}`;
    }

    const wins = H.wins.slice(0, 3);
    // 2.17.0 (user): the duplicate cleaner and the file actions first, the
    // Library to-do under them (it is the part that keeps changing)
    el.innerHTML = `
      <div class="ins-tiles">
        ${tileA("copy", "bl", tc("重复文件", "Duplicates"), a.dups ? plural(a.dups.length, "group") : tc("扫描", "scan"), a.dups && D ? tc(`可释放 ${fmtBytes(D.bytes)}`, `${fmtBytes(D.bytes)} to free`) : tc("phash 完全匹配", "exact phash matches"), "ins-a-dups")}
        ${tileA("disk", "cy", tc("非 HEVC 或 AV1", "Not HEVC or AV1"), fmtN(ne.n), tc(`可省约 ${fmtBytes(ne.gain)}`, `~${fmtBytes(ne.gain)} to gain`), "ins-a-hevc")}
        ${tileA("up", "re", tc("值得升级", "Worth upgrading"), fmtN(up.n), tc("低于 720p 或编码较差", "below 720p or a poor codec"), "ins-a-up")}
        ${tileA("pulse", "ye", tc("元数据", "Metadata"), esc(H.grade), wins.length ? `${plural(wins.length, "quick win")}` : tc("无快速修复", "nothing quick"), "ins-a-fix")}
        ${tileA("alert", "or", tc("可能是错的", "Probably wrong"), fmtN(P2.serious), `${plural(P2.open.length, "kind")}`, "ins-a-fix")}
        ${tileA("search", "pu", tc("无 phash", "No phash"), fmtN(fs.noPhash), tc("暂时无法匹配", "cannot be matched yet"), "ins-a-fix")}
      </div>
      ${card({ title: tc("重复文件清理", "Duplicate cleaner"), icon: "copy", c: "bl", id: "ins-a-dups", right: a.scanned ? tc(`上次扫描 ${ago(a.scanned)}`, `scanned ${ago(a.scanned)}`) : "",
        sub: tc("每组保留一份副本，其余移除。在你按下底部的按钮之前，什么都不会改动。", "Keeps one copy per group and removes the rest. Nothing is changed until you press a button at the bottom.") }, dupBody)}
      <div class="ins-grid">
        ${card({ title: tc("还不是 HEVC 或 AV1", "Not HEVC or AV1 yet"), icon: "disk", c: "cy", id: "ins-a-hevc", right: `<b style="color:var(--hi)">${fmtN(ne.n)}</b>`,
          sub: tc(`${fmtBytes(ne.size)} 的文件；按这个媒体库常见的 HEVC/AV1 码率，它们大约只需 ${fmtBytes(ne.size - ne.gain)}。从收益最大的开始。给它们打标签，好让重编码工具（Tdarr、Unmanic）接手。`, `${fmtBytes(ne.size)} of files; at this library's usual HEVC/AV1 rates they would take about ${fmtBytes(ne.size - ne.gain)}. Biggest gain first. Tag them so a re-encoder (Tdarr, Unmanic) can pick them up.`) },
          con(ne.list.length ? ne.list.slice(0, 8).map((x) => sceneLine(x.s, `−${fmtBytes(x.gain)}`, "var(--cy)", ` · ${fmtMbps(bitrateOf(x.s))} Mbps`)).join("") : `<div class="ins-empty">${ic("check")} ${tc("每个文件都是 HEVC 或 AV1。", "Every file is HEVC or AV1.")}</div>`) +
          (ne.n ? `<div class="ins-btns"><button class="ins-btn" data-act="reencode" data-n="100" ${a.reBusy ? "disabled" : ""}>${ic("tag")} ${tc(`给前 ${fmtN(Math.min(100, ne.n))} 个打「Re-encode」标签`, `Tag the top ${fmtN(Math.min(100, ne.n))} "Re-encode"`)}</button>
            ${ne.n > 100 ? `<button class="ins-btn${a.reArmed ? " armed" : ""}" data-act="reencode" data-n="all" ${a.reBusy ? "disabled" : ""}>${a.reArmed ? tc(`再点一次，给全部 ${fmtN(ne.n)} 个打标签`, `Click again to tag all ${fmtN(ne.n)}`) : tc(`全部 ${fmtN(ne.n)} 个都打标签`, `Tag all ${fmtN(ne.n)}`)}</button>` : ""}
            <span class="ins-go" data-go="${esc(S([{ type: "video_codec", modifier: "NOT_MATCHES_REGEX", value: "hevc|av1" }], "filesize"))}">${tc("在 Stash 中打开全部", "Open all in Stash")}${ic("arrow")}</span></div>` : "") +
          (a.tagMsg ? `<div class="ins-note" style="color:var(--${a.tagErr ? "down" : "up"})">${esc(a.tagMsg)}${a.tagUndo ? ` <button class="ins-chip" data-act="reundo" ${a.reBusy ? "disabled" : ""}>${tc("撤销", "Undo")}</button>` : ""}</div>` : ""))}
        ${card({ title: tc("值得升级", "Worth upgrading"), icon: "up", c: "re", id: "ins-a-up", right: `<b style="color:var(--hi)">${fmtN(up.n)}</b>`,
          sub: tc(`低于 720p，或编码不是 HEVC、AV1、H264（${fmtBytes(up.size)}）。你观看最多的排在最前：这些换个好点的副本最值。`, `Below 720p, or in a codec other than HEVC, AV1 or H264 (${fmtBytes(up.size)}). The ones you watch most come first: a better copy of those is worth the most.`) },
          con(up.list.length ? up.list.slice(0, 8).map((s) => (m.noO ? sceneLine(s, s.plays ? `${s.plays}×` : "", "var(--cy)", "") : sceneLine(s, s.o ? `${s.o}${ic("drop")}` : "", "var(--otx)", s.o || s.plays ? tc(` · 播放 ${s.plays}×`, ` · played ${s.plays}×`) : ""))).join("") : `<div class="ins-empty">${ic("check")} ${tc("没有低于 720p 或编码较差的文件。", "Nothing below 720p or in a poor codec.")}</div>`) +
          (up.n ? `<div class="ins-btns"><span class="ins-go" data-go="${esc(S([{ type: "resolution", modifier: "LESS_THAN", value: "720p" }], topSort()))}">${tc("全部低于 720p", "All below 720p")}${ic("arrow")}</span></div>` : ""))}
      </div>
      <div class="ins-grid">
        ${card({ title: tc("占空间的大户", "Space hogs"), icon: "box", c: "ye", right: `<b style="color:var(--hi)">${fmtN(hog.n)}</b>`,
          sub: tc(`超过其分辨率常见码率的 2.5 倍，任何编码。重编码后大约能释放 ${fmtBytes(hog.saving)}。`, `Over 2.5× the usual bitrate for their resolution, any codec. Re-encoded they would free about ${fmtBytes(hog.saving)}.`) },
          con(hog.list.length ? hog.list.slice(0, 8).map((x) => sceneLine(x.s, `−${fmtBytes(x.saving)}`, "var(--ye)", ` · ${fmtMbps(bitrateOf(x.s))} Mbps, ${x.ratio.toFixed(1)}× usual`)).join("") : `<div class="ins-empty">${ic("check")} ${tc("没有文件因体积而突出。", "No file stands out for its size.")}</div>`))}
        ${card({ title: tc("接下来修", "Fix next"), icon: "pulse", c: "ye", id: "ins-a-fix", sub: tc("最能提升你评分的元数据缺口，以及看起来不对的地方。", "The metadata gaps that would lift your grade most, and things that look wrong.") },
          (wins.length ? wins.map((w) => `<div class="ins-chk click" data-go="${esc(missingLink(w.p.g, w.p.key))}"><span class="ins-sq" style="--c:var(--ye)">${ic("pulse")}</span>
            <div><div class="n">${esc(winText(w.p).replace(/^./, (c) => c.toUpperCase()))}</div><div class="sub">${w.grade !== H.grade ? tc(`升至 ${esc(w.grade)}`, `to ${esc(w.grade)}`) : tc(`+${(w.gain * 100).toFixed(1)} 分`, `+${(w.gain * 100).toFixed(1)} points`)}</div></div>
            <div class="v"><span class="ins-go">${ic("arrow")}</span></div></div>`).join("") : "") +
          (fs.noPhash ? `<div class="ins-chk"><span class="ins-sq" style="--c:var(--pu)">${ic("search")}</span>
            <div><div class="n">${tc(`${plural(fs.noPhash, "file")}没有 phash`, `${plural(fs.noPhash, "file")} without a phash`)}</div><div class="sub">${tc("它们无法作为重复项匹配。生成会只为这些场景跑一个 Stash 任务。", "They cannot be matched as duplicates. Generating runs a Stash task for just these scenes.")}</div></div>
            <div class="v">${a.phashMsg ? `<span style="color:var(--${a.phashErr ? "down" : "up"});font-weight:400;font-size:12px">${esc(a.phashMsg)}</span>` : `<button class="ins-btn" data-act="phash">${tc("生成", "Generate")}</button>`}</div></div>` : "") +
          P2.open.map(checkRow).join("") +
          (!wins.length && !P2.open.length && !fs.noPhash ? `<div class="ins-empty">${ic("check")} ${tc("没有要修的。", "Nothing to fix.")}</div>` : "") +
          (P2.clear.length ? `<div class="ins-note" style="color:var(--up)">${tc(`全部正常：${P2.clear.map((x) => esc(x.title.toLowerCase())).join("、")}。`, `All clear: ${P2.clear.map((x) => esc(x.title.toLowerCase())).join(", ")}.`)}</div>` : ""))}
      </div>
      ${hubHtml()}
      ${dataLine()}${tasksLine()}`;
    dupCacheLoad();
    a._noPhashIds = noPhashIds;
    a._noteff = ne;
    hubEnsure();
  }

  // 2.9.0: where the suite's data lives, one small line at the foot of
  // Actions (MAINTENANCE §4.24): with Suite Data a link to its Your data
  // page; its notice when it is off or not answering; else what it is for.
  // 2.10.0 (user: plugin data was "very discrete way down the actions tab"):
  // a Your data button in the header, on every tab, whenever Suite Data is
  // installed; yellow, with its notice as the tip, when it is not answering.
  function dataButton() {
    const mode = SD.mode();
    if (mode === "config") return "";
    const warn = mode === "mirror";
    const tip = warn ? (sdNote || tc("Suite Data 没有响应；这期间各插件把数据放在自己的设置里。", "Suite Data is not answering; plugins keep their data in their settings meanwhile."))
      : tc("各插件的数据由 Suite Data 保管：备份、导出、导入", "Your plugins' data, kept by Suite Data: backups, export, import");
    return `<button class="ins-btn ins-databtn${warn ? " warn" : ""}" data-go="/suitedata" data-tip="${esc(tip)}">${ic(warn ? "alert" : "box")} ${tc("你的数据", "Your data")}</button>`;
  }
  function dataLine() {
    const mode = SD.mode();
    if (mode === "store") return `<div class="ins-note ins-data">${ic("box")} ${tc(`插件数据由 Suite Data 保管，Stash 的设置页碰不到。<span class="ins-go" data-go="/suitedata">你的数据：备份、导出、导入${ic("arrow")}</span>`, `Plugin data is kept by Suite Data, out of reach of Stash's Settings page. <span class="ins-go" data-go="/suitedata">Your data: backups, export, import${ic("arrow")}</span>`)}</div>`;
    if (mode === "mirror" && sdNote) return `<div class="ins-note ins-data" style="color:var(--ye)">${ic("alert")} ${esc(sdNote)}</div>`;
    return `<div class="ins-note ins-data">${ic("box")} ${tc("插件数据（待办、历史、观看时长）存放在各插件的设置里，Stash 设置页上的改动可能会把它回滚。Suite Data 插件把它保管好并做好备份。", "Plugin data (to-dos, history, watch time) is kept in each plugin's settings, where a change on Stash's Settings page can roll it back. The Suite Data plugin keeps it safe and backs it up.")}</div>`;
  }

  // 2.12.2: one line to Tasks Toolkit when it is installed (it sets
  // window.TasksToolkit): Stash's jobs, routines and their history live there
  function tasksLine() {
    if (!window.TasksToolkit) return "";
    return `<div class="ins-note ins-data">${ic("clock")} ${tc("Stash 自带的任务、定时例程以及每个任务的运行历史都在 Tasks Toolkit 里。", "Stash's own jobs, routines on a timer and the history of every job are in Tasks Toolkit.")} <span class="ins-go" data-go="/taskstoolkit">${tc("任务", "Tasks")}${ic("arrow")}</span></div>`;
  }

  // ── 2.8: Library to-do ────────────────────────────────────────────────────
  // One card per toolkit with what its last scan found, a quick action
  // where the toolkit has one (its own background job, after a confirm),
  // and "Scan all". Insights only calls the toolkits' connectors: the
  // reading, the rules and the writing are theirs. Updates redraw this
  // section alone (`drawHub`), never the whole tab.
  const hubConns = () => (window.StashSuite && window.StashSuite.toolkits) || {};
  const hubConn = (id) => hubConns()[id] || null;
  const hubSkip = () => (Array.isArray(prefs().hubSkip) ? prefs().hubSkip.map(String) : []);
  const hubLive = (c) => !!(c && c.job && !c.job.finished);
  function hubEnsure() {
    const H = app.hub;
    if (!H.loading && (!H.at || Date.now() - H.at > 5 * 60000)) { const force = !!H.force; H.force = false; hubLoad(force); }
    else if ([...H.cards.values()].some(hubLive) || (H.queue && hubQueueView(H.queue).active)) hubWatch();
  }
  function drawHub() {
    const el = app.root && app.root.querySelector("#ins-hub");
    if (!el) return;
    const mark = focusMark(app.root);
    const r0 = el.getBoundingClientRect();
    el.outerHTML = hubHtml();
    focusBack(app.root, mark);
    // 2.17.0 (user: Scan all "keeps messing up the scrolling"): the hub
    // grows and shrinks as the toolkits answer. Read above the screen, what
    // is on screen stays put; the browser's own anchoring is off for
    // Insights (#insights overflow-anchor), so this is the one correction.
    const now = app.root.querySelector("#ins-hub");
    if (now && r0.bottom <= 0) {
      const d = now.getBoundingClientRect().height - r0.height;
      if (Math.abs(d) > 1) window.scrollBy(0, d);
    }
  }
  // `force`: the toolkits read again too (the Refresh chip); otherwise each
  // answers from what it already has.
  async function hubLoad(force) {
    const H = app.hub;
    if (H.loading) return;
    H.loading = true; drawHub();
    const installed = await readInstalled();
    H.present = hubPresent(installed, hubConns());
    for (const id of [...H.cards.keys()]) if (!H.present.ids.includes(id)) H.cards.delete(id);
    for (const id of H.present.ids) {
      const conn = hubConn(id);
      const c = H.cards.get(id) || { id, msg: "", err: false, busy: "" };
      H.cards.set(id, { ...c, name: String(conn.name || id), page: String(conn.page || ""), loading: true });
    }
    drawHub();
    await Promise.all(H.present.ids.map((id) => hubRead(id, force)));
    H.loading = false; H.at = Date.now();
    drawHub();
    hubWatch();
  }
  async function hubRead(id, refresh) {
    const c = app.hub.cards.get(id), conn = hubConn(id);
    if (!c || !conn) return;
    c.loading = true; drawHub();
    try {
      const was = c.job;
      c.sum = hubNorm(await conn.summary({ refresh: !!refresh }), { noBox: !!app.set.hideBox });
      // A job the toolkit found gone (Stash restarted, or it was stopped in
      // Stash's task list) stays in its config unfinished, so a fresh read
      // shows it running again until the toolkit has polled it three times.
      // Kept as stopped here, or the hub would read it again and again.
      c.job = hubKeepLost(was, c.sum.job);
      c.readErr = "";
    } catch (e) { c.readErr = (e && e.message) || tc("读不出来", "could not read"); }
    c.loading = false;
    drawHub();
  }
  // While a job of a toolkit runs (a quick action, a scan), its status is
  // asked every 3 s; when it finishes, the toolkit's summary is read again.
  // Paused off the Stats page; picked up when the tab draws again.
  let hubTimer = 0;
  function hubWatch() {
    clearTimeout(hubTimer);
    const H = app.hub;
    if ([...H.cards.values()].some(hubLive) || (H.queue && hubQueueView(H.queue).active)) hubTimer = setTimeout(hubTick, 3000);
  }
  async function hubTick() {
    if (!onStats() || app.tab !== "actions") return;
    const H = app.hub;
    for (const c of [...H.cards.values()].filter(hubLive)) {
      const conn = hubConn(c.id);
      try {
        const j = conn && typeof conn.status === "function" ? await conn.status() : null;
        if (j) c.job = j;
        if (!j || j.finished) { c.job = j; hubRead(c.id, true); }
      } catch (_) {}
    }
    if (H.queue) for (const e of H.queue) if (e.state === "started") e.job = (H.cards.get(e.id) || {}).job || e.job;
    if (H.queue && !hubQueueView(H.queue).active && !H.queue.over) { H.queue.over = Date.now(); }
    drawHub();
    hubWatch();
  }
  // "Scan all": each picked toolkit's scan() one after another. Each starts
  // a Stash task and Stash runs them in turn, so the browser can be closed
  // once they are all asked; a toolkit refuses while a job of its own runs.
  async function hubScanAll() {
    const H = app.hub;
    if (H.queue && hubQueueView(H.queue).active) return;
    const cards = hubOrder([...H.cards.values()]);
    const ids = hubQueue(cards.map((c) => c.id), hubSkip(), cards.filter(hubLive).map((c) => c.id));
    if (!ids.length) return;
    H.queue = ids.map((id) => ({ id, state: "waiting", msg: "", job: null }));
    drawHub();
    for (const e of H.queue) {
      const conn = hubConn(e.id), c = H.cards.get(e.id);
      e.state = "starting"; drawHub();
      try {
        e.msg = String((await conn.scan()) || "");
        const j = typeof conn.status === "function" ? await conn.status() : null;
        if (j && !j.finished) { e.state = "started"; e.job = j; if (c) c.job = j; }
        else { e.state = "nothing"; if (c) hubRead(e.id, true); }
      } catch (err) {
        e.state = "error"; e.msg = (err && err.message) || tc("它没有启动", "it did not start");
        // 2.17.3 (plan 2026-12-05, 1.7): in the toast too (it was only a word in the queue's row)
        RT.toast(tc(`未启动：${(c && c.name) || e.id}（${e.msg}）`, `Not started: ${(c && c.name) || e.id} (${e.msg})`), "error", { id: `ins-hub-${e.id}` });
      }
      drawHub();
    }
    hubWatch();
  }
  async function hubRun(id, key) {
    const c = app.hub.cards.get(id), conn = hubConn(id);
    if (!c || !conn || c.busy) return;
    c.busy = key; c.msg = ""; c.err = false; drawHub();
    try {
      c.msg = String((await conn.run(key)) || tc("已启动。", "Started."));
      const j = typeof conn.status === "function" ? await conn.status() : null;
      if (j) c.job = j;
      if (!j || j.finished) hubRead(id, true);
    } catch (e) {
      // 2.17.3 (plan 2026-12-05, 1.7): the suite's words, on the card and in the toast (the card can be folded or off screen)
      c.msg = tc(`未启动：${(e && e.message) || "没有给出原因"}`, `Not started: ${(e && e.message) || "no reason given"}`); c.err = true;
      RT.toast(tc(`未启动：${c.name || id}（${(e && e.message) || "没有给出原因"}）`, `Not started: ${c.name || id} (${(e && e.message) || "no reason given"})`), "error", { id: `ins-hub-${id}` });
    }
    c.busy = "";
    drawHub();
    hubWatch();
  }
  const HUB_TONE = { ready: ["gr", "Ready: can be done now"], look: ["ye", "Needs you: a look or a choice"], info: ["tx2", "Worth knowing"] };
  const HUB_TONE_ZH = { ready: "可做：现在就能处理", look: "需要你：看一眼或做个选择", info: "值得知道" };
  function hubJobText(j) {
    if (!j) return "";
    const what = j.kind === "save" ? tc("保存中", "Saving") : j.kind === "scan" ? tc("扫描中", "Scanning") : tc("处理中", "Working");
    if (!j.finished) return j.total ? tc(`${what}：${fmtN(j.done)} / ${fmtN(j.total)}`, `${what}: ${fmtN(j.done)} of ${fmtN(j.total)}`) : `${what}…`;
    return "";
  }
  // The toolkit's own icon in the suite's icon badge, tinted with its colour.
  function hubBadge(id, small) {
    const L = hubLook(id, hubConn(id));
    const svg = /^\s*<svg/i.test(L.svg) ? L.svg : `<svg class="ins-ic" viewBox="0 0 16 16" aria-hidden="true">${L.svg}</svg>`;
    return `<span class="ins-badge ins-hbadge${small ? " sm" : ""}" style="--c:${L.color}">${svg}</span>`;
  }
  // 2.17.0 (user: the Library to-do should be "more manageable"): one row
  // per toolkit, its counts by colour; a click unfolds its items full width
  // (the sentences no longer wrap around the buttons in a narrow card).
  // Which rows are open is remembered in this browser; a row with an armed
  // or starting action, or a message, opens by itself.
  const hubOpen = () => (Array.isArray(prefs().hubOpen) ? prefs().hubOpen.map(String) : []);
  function hubCounts(s) {
    const n = { ready: 0, look: 0, info: 0 };
    if (s && Array.isArray(s.items)) for (const x of s.items) if (x.tone in n) n[x.tone] += Number(x.count) || 0;
    return n;
  }
  function hubCardHtml(c) {
    const s = c.sum, live = hubLive(c);
    const when = live ? hubJobText(c.job) : c.loading ? tc("读取中…", "reading…") : s && s.scannedAt ? tc(`上次扫描 ${ago(s.scannedAt)}`, `scanned ${ago(s.scannedAt)}`) : s ? tc("尚未扫描", "not scanned yet") : "";
    const open = hubOpen().includes(c.id) || !!c.busy || !!c.msg || String(app.hub.armed).startsWith(`${c.id}|`);
    const n = hubCounts(s);
    const cnt = (k) => n[k] ? `<span class="ins-hrc ${k}" style="--c:var(--${HUB_TONE[k][0]})" data-tip="${esc(isZh() ? HUB_TONE_ZH[k] : HUB_TONE[k][1])}"><i></i>${fmtN(n[k])}</span>` : "";
    const sumTxt = !s ? `<span class="ins-hrs${c.readErr ? " err" : ""}">${c.readErr ? tc("读不出来", "could not read it") : tc("读取中…", "reading…")}</span>`
      : !s.items.length ? `<span class="ins-hrs ok">${ic("check")} ${s.scannedAt ? tc("没有要做的", "nothing to do") : tc("尚未扫描", "not scanned yet")}</span>`
      : cnt("ready") + cnt("look") + cnt("info");
    const head = `<div class="ins-hkh"><button type="button" class="ins-hrow" data-hub="fold" data-id="${esc(c.id)}" aria-expanded="${open ? "true" : "false"}">
        <i class="ins-hchev">${ic("right")}</i>${hubBadge(c.id)}<b>${esc(c.name)}</b><span class="ins-hrcs">${sumTxt}</span></button>
      <span class="ins-hkw${live ? " busy" : ""}">${esc(when)}</span>
      ${c.page ? `<span class="ins-go" data-go="${esc(c.page)}">${tc("打开", "Open")}${ic("arrow")}</span>` : ""}</div>`;
    const bar = live && c.job.total ? `<div class="ins-hkbar"><i style="width:${Math.min(100, (c.job.done / Math.max(1, c.job.total)) * 100).toFixed(1)}%"></i></div>` : "";
    let body;
    if (!s && c.readErr) body = `<div class="ins-hkmsg err">${tc(`读不出来：${esc(c.readErr)}`, `Could not read it: ${esc(c.readErr)}`)}</div>`;
    else if (!s) body = `<div class="ins-hkmsg">${tc("正在读取它找到的内容…", "Reading what it found…")}</div>`;
    else if (!s.items.length) body = `<div class="ins-hkmsg ok">${ic("check")} ${s.scannedAt ? tc("没什么要做。", "Nothing to do.") : tc("还没有找到内容。扫描一下，看看能做什么。", "Nothing found yet. Scan it to see what can be done.")}</div>`;
    else body = s.items.map((x) => {
      const [col] = HUB_TONE[x.tone];
      const word = isZh() ? HUB_TONE_ZH[x.tone] : HUB_TONE[x.tone][1];
      const armed = app.hub.armed === `${c.id}|${x.key}`;
      const go = x.action && x.action.kind === "run"
        ? `<button class="ins-btn ins-hkrun" data-hub="arm" data-id="${esc(c.id)}" data-key="${esc(x.key)}" ${live || c.busy ? "disabled" : ""}
            ${live ? `data-tip="${esc(tc(`${c.name} 正忙于一个任务；这个会等到它完成`, `${c.name} is busy with a job; this waits until it is done`))}"` : ""}>${c.busy === x.key ? tc("启动中…", "Starting…") : esc(x.action.label)}</button>`
        : x.url ? `<span class="ins-go" data-go="${esc(x.url)}">${x.tone === "info" ? tc("查看", "See") : tc("打开", "Open")}${ic("arrow")}</span>` : "";
      return `<div class="ins-hki ${x.tone}${x.action && x.action.kind === "run" ? " run" : ""}" style="--c:var(--${col})"><span class="ins-hkn" data-tip="${esc(word)}"><i></i>${fmtN(x.count)}</span>
          <span class="ins-hkl">${esc(x.label)}</span><span class="ins-hka">${go}</span></div>
        ${armed ? `<div class="ins-hkc"><div>${esc(x.action.confirm || `${x.action.label}?`)}</div>
          <div class="ins-btns"><button class="ins-btn" data-hub="disarm">${tc("取消", "Cancel")}</button>
            <button class="ins-btn ins-pri" data-hub="go" data-id="${esc(c.id)}" data-key="${esc(x.key)}">${ic("check")} ${esc(x.action.label)}</button></div></div>` : ""}`;
    }).join("");
    const msg = c.msg ? `<div class="ins-hkmsg ${c.err ? "err" : "ok"}">${esc(c.msg)}</div>` : s && c.readErr ? `<div class="ins-hkmsg err">${tc(`还是读不出来：${esc(c.readErr)}`, `Could not read it again: ${esc(c.readErr)}`)}</div>` : "";
    return `<div class="ins-hk${open ? " open" : ""}${c.loading ? " loading" : ""}">${head}${bar}${open ? `<div class="ins-hkb">${body}</div>` : ""}${msg}</div>`;
  }
  function hubHtml() {
    const H = app.hub, cards = hubOrder([...H.cards.values()]);
    const P = H.present;
    const T = hubTotals(cards);
    const Q = H.queue ? hubQueueView(H.queue) : null;
    const quiet = P && P.missing.length ? `<div class="ins-note ins-hubq">${tc(`未安装：`, `Not installed: `)}${P.missing.map((m) => `<span class="ins-hmiss">${hubBadge(m.id, true)}${esc(m.name)} (${esc(isZh() ? HUB_KNOWN_DOES_ZH[m.id] || m.does : m.does)})</span>`).join(", ")}${tc("。", ".")}</div>` : "";
    const stale = P && P.stale.length ? `<div class="ins-note ins-hubq">${tc(`${P.stale.map((m) => esc(m.name)).join("、")} 比这份列表旧：在 Settings > Plugins 里更新${P.stale.length === 1 ? "它" : "它们"}，才能在这里看到${P.stale.length === 1 ? "它的" : "它们的"}待办。`, `${P.stale.map((m) => esc(m.name)).join(", ")} ${P.stale.length === 1 ? "is" : "are"} older than this list: update ${P.stale.length === 1 ? "it" : "them"} in Settings > Plugins to see ${P.stale.length === 1 ? "its" : "their"} to-dos here.`)}</div>` : "";
    if (P && !cards.length) return `<section id="ins-hub" class="ins-hub0">${stale}${quiet}</section>`;
    if (!P) return `<section id="ins-hub" class="ins-card ins-hub" style="--c:var(--gr)"><div class="ins-ch"><span class="ins-badge">${ic("list")}</span><b>${tc("媒体库待办", "Library to-do")}</b></div>
      <div class="ins-progress" style="padding:14px 0 6px">${tc("正在询问各工具箱找到了什么…", "Asking your toolkits what they found…")}<div class="bar"><i></i></div></div></section>`;
    const skip = hubSkip();
    const pick = hubPick(cards.map((c) => c.id), skip, cards.filter(hubLive).map((c) => c.id));
    const qbusy = !!(Q && Q.active);
    const reading = cards.some((c) => c.loading && !c.sum);
    const total = reading && !T.fix ? `<span class="ins-hubt0">${tc("正在读取各工具箱找到的内容…", "Reading what your toolkits found…")}</span>`
      : T.fix ? tc(`<b>${fmtN(T.fix)}</b> 处可修复${T.oneClick ? `，其中 <b class="one">${fmtN(T.oneClick)}</b> 处一键完成` : ""}${reading ? "，目前" : ""}`, `<b>${fmtN(T.fix)}</b> ${T.fix === 1 ? "thing" : "things"} you can fix${T.oneClick ? `, <b class="one">${fmtN(T.oneClick)}</b> in one click` : ""}${reading ? ", so far" : ""}`)
      : `<span class="ins-hubt0">${ic("check")} ${tc("你的工具箱没发现有需要修复的。", "Nothing to fix that your toolkits know of.")}</span>`;
    const qrow = (r) => {
      const c = H.cards.get(r.id) || { name: r.id };
      const txt = { waiting: tc("等待中", "waiting"), starting: tc("启动中…", "starting…"), running: r.job && r.job.total ? tc(`${fmtN(r.job.done)} / ${fmtN(r.job.total)}`, `${fmtN(r.job.done)} of ${fmtN(r.job.total)}`) : tc("进行中", "running"),
        queued: tc("在 Stash 队列中等待", "waiting in Stash's queue"), done: tc("完成", "done"), lost: tc("中途停止", "stopped before the end"), nothing: r.msg || tc("没有可扫描的", "nothing to scan"), error: r.msg || tc("没有启动", "did not start") }[r.state] || r.state;
      return `<div class="ins-hqr ${r.state}"><b>${hubBadge(r.id, true)}${esc(c.name)}</b><span>${esc(txt)}</span>${r.state === "running" && r.job && r.job.total
        ? `<span class="ins-hkbar"><i style="width:${Math.min(100, (r.job.done / Math.max(1, r.job.total)) * 100).toFixed(1)}%"></i></span>` : ""}</div>`;
    };
    return `<section id="ins-hub" class="ins-card ins-hub" style="--c:var(--gr)">
      <div class="ins-ch"><span class="ins-badge">${ic("list")}</span><b>${tc("媒体库待办", "Library to-do")}</b>
        <span class="r">${H.loading ? tc("读取中…", "reading…") : H.at ? tc(`读取于 ${ago(H.at)}`, `read ${ago(H.at)}`) : ""}<button class="ins-chip" data-hub="reload" ${H.loading ? "disabled" : ""}>${ic("refresh")} ${tc("再读一次", "Read again")}</button></span></div>
      <div class="ins-hubtop"><div class="ins-hubt">${total}</div>
        <div class="ins-hubs"><button class="ins-btn big ins-pri" data-hub="scanall" ${qbusy || !pick.scan.length ? "disabled" : ""}>${ic("search")} ${qbusy ? tc("扫描中…", "Scanning…") : esc(pick.label)}</button></div></div>
      <div class="ins-hubpick" role="group" aria-label="${tc("「全部扫描」会扫描的工具箱", "Toolkits that Scan all scans")}">
        ${pick.rows.map((r) => { const c = H.cards.get(r.id); return `<button class="ins-hchip${r.on && !r.busy ? " on" : ""}${r.busy ? " busy" : ""}" style="--c:${hubLook(r.id, hubConn(r.id)).color}"
          data-hub="skip" data-id="${esc(r.id)}" aria-pressed="${r.on && !r.busy}" ${qbusy || r.busy ? "disabled" : ""}
          data-tip="${esc(r.busy ? tc(`${c.name} 正忙于一个任务；「全部扫描」会跳过它`, `${c.name} is busy with a job; Scan all leaves it out`) : r.on ? tc(`「全部扫描」会扫描 ${c.name}。点击可跳过。`, `Scan all scans ${c.name}. Click to leave it out.`) : tc(`已跳过。点击可把 ${c.name} 也纳入扫描。`, `Left out. Click to scan ${c.name} too.`))}">
          ${hubBadge(r.id, true)}<span>${esc(c.name)}</span>${r.busy ? `<em>${tc("进行中", "running")}</em>` : `<i class="ins-hchk">${ic(r.on ? "check" : "plus")}</i>`}</button>`; }).join("")}
        <span class="ins-hpq"><button class="ins-hlink" data-hub="all" ${qbusy ? "disabled" : ""}>${tc("全选", "All")}</button><button class="ins-hlink" data-hub="none" ${qbusy ? "disabled" : ""}>${tc("全不选", "None")}</button></span></div>
      <div class="ins-note ins-hpn">${tc("每次扫描都是一个 Stash 任务；Stash 会依次运行，所以你可以关掉浏览器。", "Each scan is a Stash task; Stash runs them one after another, so you can close the browser.")}</div>
      ${Q ? `<div class="ins-hubqueue">${Q.active ? tc(`<div class="ins-hqh">正在扫描第 ${fmtN(Math.min(Q.done + 1, Q.total))} / ${fmtN(Q.total)} 个</div>`, `<div class="ins-hqh">Scanning ${fmtN(Math.min(Q.done + 1, Q.total))} of ${fmtN(Q.total)}</div>`) : `<div class="ins-hqh">${tc("全部扫描已完成。", "Scan all is done.")} <button class="ins-chip" data-hub="qclose">${tc("好", "OK")}</button></div>`}${Q.rows.map(qrow).join("")}</div>` : ""}
      <div class="ins-hubk"><span style="--c:var(--gr)"><i></i>${tc("可做，现在就能处理", "ready, can be done now")}</span><span style="--c:var(--ye)"><i></i>${tc("需要你", "needs you")}</span><span style="--c:var(--tx3)"><i></i>${tc("值得知道", "worth knowing")}</span></div>
      <div class="ins-well ins-hublist">${cards.map(hubCardHtml).join("")}</div>
      ${stale}${quiet}</section>`;
  }

  // 2.17.0: the time it has taken shows while it runs (one span, no
  // redraw); a scan that fails keeps the last list; a finished one is kept
  // in the browser (IndexedDB, beside the library) so the list is there the
  // next time Actions opens. Every removal reads its scenes again first, so
  // an old list can only skip a group, never remove the wrong file.
  // dups2 (2.22.0): a list from before does not say which copies have a funscript
  const DUP_KEY = "dups2";
  function clockOf(ms) { const t = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; }
  async function scanDuplicates() {
    const a = app.acts;
    if (a.state === "scanning") return;
    a.state = "scanning"; a.err = ""; a.msg = ""; a.run = null; a.armed = false; a.started = Date.now();
    clearInterval(a.elTimer);
    a.elTimer = setInterval(() => { const e = document.getElementById("ins-dupel"); if (e) e.textContent = clockOf(Date.now() - a.started); }, 1000);
    render();
    try {
      a.dups = await loadDuplicates(); a.ticks = new Map(); a.skipped = new Map(); a.state = "done"; a.scanned = Date.now(); a.fromCache = false;
      dupCacheSave();
    } catch (e) { a.err = e.message; a.state = "error"; }
    clearInterval(a.elTimer);
    if (app.tab === "actions") render();
  }
  function dupCacheSave() {
    const a = app.acts;
    if (a.dups) cachePut({ at: a.scanned || Date.now(), groups: a.dups.map((g) => g.map((x) => ({ ...x, raw: null }))) }, DUP_KEY);
  }
  function dupCacheLoad() {
    const a = app.acts;
    if (a.cacheTried) return;
    a.cacheTried = true;
    cacheGet(DUP_KEY).then((c) => {
      if (!c || !Array.isArray(c.groups) || a.dups || a.state !== "idle") return;
      a.dups = c.groups; a.scanned = c.at || 0; a.fromCache = true; a.ticks = new Map(); a.skipped = new Map(); a.state = "done";
      if (app.tab === "actions") render();
    });
  }

  // Group by group, one at a time, so a failure stops at that group and the
  // rest still get done; each re-reads its scenes before touching them.
  async function removeTicked() {
    const a = app.acts, D = dupState();
    a.skipped = new Map();
    const work = D.plans.map((p) => ({ keep: p.keep, drops: p.items.filter((i) => i.on).map((i) => i.s), stay: p.items.filter((i) => !i.on).map((i) => i.s) })).filter((w) => w.drops.length);
    a.armed = false;
    a.run = { total: work.length, done: 0, ok: 0, files: 0, bytes: 0, errors: [], finished: false };
    render();
    const doneIds = new Set();
    for (const w of work) {
      try {
        a.run.files += await removeCopies(w.keep, w.drops, a.merge, w.stay);
        a.run.bytes += w.drops.reduce((n, s) => n + (s.fsize || 0), 0);
        a.run.ok += 1;
        w.drops.forEach((s) => doneIds.add(s.id));
      } catch (e) {
        a.run.errors.push(`${w.keep.title}: ${e.message}`);
        a.skipped.set(w.keep.id, e.message);          // 2.17.0: said on the group, which stays in the list
        // 2.15.2: merged in Stash though a later step failed: the copies are gone from the list too
        if (e.merged) { w.drops.forEach((s) => doneIds.add(s.id)); a.run.merged = (a.run.merged || 0) + 1; }
      }
      a.run.done += 1;
      if (app.tab === "actions") render();
    }
    a.run.finished = true;
    if (a.run.ok || a.run.merged) refreshStash([...doneIds]);
    // the cleaned groups leave the list; the library cache is stale now
    a.dups = a.dups.map((g) => g.filter((s) => !doneIds.has(s.id))).filter((g) => g.length > 1);
    dupCacheSave();
    a.msg = tc("Insights 的其余部分会在后台跟上这些改动。", "The rest of Insights catches up with these changes in the background."); a.msgErr = false;
    render();
    refresh(false);
  }

  async function tagTicked(btn) {
    const a = app.acts, D = dupState();
    const ids = D.plans.flatMap((p) => p.items.filter((i) => i.on).map((i) => i.s.id));
    btn.disabled = true;
    // 2.17.3 (plan 2026-12-05, 1.12): a done toast with Undo, which takes
    // the tag off exactly the copies this run put it on
    const undoToast = (text, kind, name, tid, added) => RT.toast(text, kind, { id: "ins-tag", action: { label: tc("撤销", "Undo"), fn: async () => {
      try {
        await untagScenes(added, tid);
        a.msg = tc(`已撤销：「${name}」已从打上的 ${plural(added.length, "copy", "copies")} 上取下。`, `Undone: "${name}" is off the ${plural(added.length, "copy", "copies")} it was put on.`); a.msgErr = false;
        RT.toast(a.msg, "done", { id: "ins-tag" });
      } catch (e) {
        a.msg = tc(`未撤销：${e.message}`, `Not undone: ${e.message}`); a.msgErr = true;
        RT.toast(a.msg, "error", { id: "ins-tag" });
      }
      if (app.tab === "actions") render();
    } } });
    try {
      const r = await tagForDelete(ids, a.tagArm, Date.now());
      if (r.state === "wait") { btn.disabled = false; return; }
      if (r.state === "ask") {
        a.tagArm = { name: r.name, at: Date.now() };
        clearTimeout(a.tagArmTimer);
        a.tagArmTimer = setTimeout(() => { a.tagArm = null; if (app.tab === "actions") render(); }, 6000);
        a.msg = tc(`还没有名为「${r.name}」的标签。再点一次会创建它并给这些副本打上；目前什么都没改。`, `No tag is named "${r.name}" yet. Click again to create it and tag the copies; nothing was changed.`); a.msgErr = false;
        RT.toast(tc(`没有名为 ${r.name} 的标签：再点一次即可创建`, `No tag named ${r.name}: click again to create it`), "warn", { id: "ins-tag", ms: 6000 });
        render();
        return;
      }
      a.tagArm = null;
      const had = ids.length - r.added.length;
      a.msg = tc(`已为 ${plural(r.added.length, "copy", "copies")}打上「${r.name}」标签${had ? `（另有 ${fmtN(had)} 个本来就有）` : ""}。用该标签筛选场景列表来复核并删除。`, `Tagged ${plural(r.added.length, "copy", "copies")} "${r.name}"${had ? ` (${fmtN(had)} more had it already)` : ""}. Filter the scene list by that tag to review and delete them.`); a.msgErr = false;
      if (r.added.length) undoToast(tc(`已为 ${plural(r.added.length, "copy", "copies")}打上「${r.name}」`, `Tagged ${plural(r.added.length, "copy", "copies")} "${r.name}"`), "done", r.name, r.tagId, r.added);
    } catch (e) {
      // 2.15.3 (audit 2026-11-10): drawn green before; the suite's words, colour and toast now
      a.tagArm = null;
      const part = e.added && e.added.length ? tc(`（失败前已给 ${plural(e.added.length, "copy", "copies")}打上）`, ` (${plural(e.added.length, "copy", "copies")} tagged before it failed)`) : "";
      a.msg = tc(`未打标签：${e.message}`, `Not tagged: ${e.message}`) + part; a.msgErr = true;
      if (part) undoToast(a.msg, "error", e.tagName || tc("该标签", "the tag"), e.tagId, e.added);
      else RT.toast(a.msg, "error", { id: "ins-tag" });
    }
    render();
  }

  // 2.22.0 (review 2026-12-22, N8): "Tag all" can be most of a library, so it
  // asks for a second click; and Undo takes the tag off exactly the scenes
  // this added it to, also when it failed halfway.
  async function tagReencode(btn) {
    const a = app.acts, ne = a._noteff, all = btn.dataset.n === "all", name = "Re-encode";
    if (a.reBusy) return;
    if (all && !a.reArmed) {
      a.reArmed = Date.now(); render();
      clearTimeout(a.reTimer);
      a.reTimer = setTimeout(() => { if (a.reArmed) { a.reArmed = 0; if (app.tab === "actions") render(); } }, 6000);
      return;
    }
    if (all && Date.now() - a.reArmed < ARM_MIN_MS) return;
    a.reArmed = 0; a.reBusy = true; a.tagUndo = null;
    const list = all ? ne.list : ne.list.slice(0, 100);
    btn.disabled = true;
    try {
      const r = await tagScenes(list.map((x) => x.s.id), name, { track: true });
      const had = list.length - r.added.length;
      a.tagMsg = tc(`已为 ${plural(r.added.length, "scene")}打上「${name}」标签${had ? `（另有 ${fmtN(had)} 个本来就有）` : ""}。`, `Tagged ${plural(r.added.length, "scene")} "${name}"${had ? ` (${fmtN(had)} more had it already)` : ""}.`); a.tagErr = false;
      if (r.added.length) a.tagUndo = { ids: r.added, tid: r.tagId, name };
    } catch (e) {
      const n = (e.added || []).length;
      a.tagMsg = tc(`未打标签：${e.message}${n ? `（失败前已为 ${plural(n, "scene")}打上）` : ""}`, `Not tagged: ${e.message}${n ? ` (${plural(n, "scene")} tagged before it failed)` : ""}`); a.tagErr = true;
      if (n) a.tagUndo = { ids: e.added, tid: e.tagId, name };
      RT.toast(a.tagMsg, "error", { id: "ins-tag" });
    }
    a.reBusy = false;
    render();
  }
  async function undoReencode(btn) {
    const a = app.acts, u = a.tagUndo;
    if (!u || a.reBusy) return;
    a.reBusy = true; btn.disabled = true;
    try {
      await untagScenes(u.ids, u.tid);
      a.tagUndo = null; a.tagErr = false;
      a.tagMsg = tc(`已撤销：已从 ${plural(u.ids.length, "scene")}上移除「${u.name}」标签。`, `Undone: "${u.name}" is off the ${plural(u.ids.length, "scene")} it was put on.`);
    } catch (e) { a.tagMsg = tc(`未能撤销：${e.message}`, `Not undone: ${e.message}`); a.tagErr = true; RT.toast(a.tagMsg, "error", { id: "ins-tag" }); }
    a.reBusy = false;
    render();
  }

  async function runPhash(btn) {
    const a = app.acts;
    btn.disabled = true;
    try { await generatePhashes(a._noPhashIds || []); a.phashMsg = tc("已在 Stash 的任务队列中启动。完成后请点击顶部的「全部重新读取」。", "Started in Stash's task queue. When it is done, press Read everything again (at the top)."); a.phashErr = false; }
    catch (e) { a.phashMsg = tc(`未能启动：${e.message}`, `Not started: ${e.message}`); a.phashErr = true; RT.toast(a.phashMsg, "error", { id: "ins-phash" }); }
    render();
  }

  // ── Metadata health ───────────────────────────────────────────────────────

  // [is_missing value, label, count key, weight]. Weights are how much a
  // gap hurts finding and filtering things: a scene without a studio or
  // performers is lost to most filters, one without details is not.
  const HEALTH = {
    scenes: [["title", "Title", "s.title", 1], ["date", "Date", "s.date", 1], ["studio", "Studio", "s.studio", 2],
             ["performers", "Performers", "s.performers", 2], ["tags", "Tags", "s.tags", 2], ["cover", "Cover", "s.cover", 0.5],
             ["details", "Details", "s.details", 0.5], ["url", "URL", "s.url", 0.5], ["stash_id", "StashDB link", "s.stash_id", 1.5],
             ["organized", "Organized", "s.organized", 1]],
    performers: [["image", "Image", "p.image", 1], ["gender", "Gender", "p.gender", 0.5], ["birthdate", "Birthdate", "p.birthdate", 0.75],
                 ["country", "Country", "p.country", 0.5], ["height", "Height", "p.height", 0.25], ["measurements", "Measurements", "p.measurements", 0.25],
                 ["stash_id", "StashDB link", "p.stash_id", 1], ["url", "URL", "p.url", 0.25]],
    studios: [["image", "Image", "st.image", 1], ["stash_id", "StashDB link", "st.stash_id", 1], ["url", "URL", "st.url", 0.5]],
  };
  const GROUP_WEIGHT = { scenes: 0.7, performers: 0.22, studios: 0.08 };
  const NOUN = { scenes: ["scene", "scenes"], performers: ["performer", "performers"], studios: ["studio", "studios"] };
  // Display-only Chinese for the HEALTH labels above, keyed by the missing key
  // (the labels themselves stay English: they are read at load time).
  const HEALTH_ZH = { title: "标题", date: "日期", studio: "工作室", performers: "演员", tags: "标签", cover: "封面",
    details: "详情", url: "URL", stash_id: "StashDB 链接", organized: "已整理", image: "图片", gender: "性别",
    birthdate: "生日", country: "国家", height: "身高", measurements: "三围" };
  const NOUN_ZH = { scenes: "个场景", performers: "位演员", studios: "个工作室" };
  const COUNT_ZH = { scenes: "个", performers: "位", studios: "个" };
  const healthLabel = (p) => (isZh() && HEALTH_ZH[p.key]) || p.label;

  // `noBox` (2.13.1, the setting "Hide stash-box information"): the StashDB link rows left out, and so out
  // of the grade and the quickest wins
  function healthModel(m, noBox) {
    const totals = { scenes: m.scenes.length, performers: m.performers.length, studios: m.studios.length };
    const parts = {};
    for (const g of Object.keys(HEALTH)) {
      parts[g] = HEALTH[g].filter(([key]) => !(noBox && key === "stash_id")).map(([key, label, ck, weight]) => {
        const missing = m.counts[ck];
        return { g, key, label, weight, missing: missing ?? null, total: totals[g] };
      }).filter((p) => p.missing !== null && p.total);
    }
    const scoreOf = (pp) => {
      let w = 0, have = 0;
      for (const g of Object.keys(pp)) { const s = healthScore(pp[g]); if (s !== null) { w += GROUP_WEIGHT[g]; have += GROUP_WEIGHT[g] * s; } }
      return w ? have / w : null;
    };
    const score = scoreOf(parts);
    // the gaps that would lift the score most if filled
    const wins = [];
    for (const g of Object.keys(parts)) for (const p of parts[g]) {
      if (!p.missing) continue;
      const fixed = { ...parts, [g]: parts[g].map((x) => (x === p ? { ...x, missing: 0 } : x)) };
      wins.push({ p, gain: scoreOf(fixed) - score, grade: gradeOf(Math.floor(scoreOf(fixed) * 100) / 100) });
    }
    wins.sort((a, b) => b.gain - a.gain);
    return { parts, score, grade: gradeOf(score === null ? null : Math.floor(score * 100) / 100), wins: wins.slice(0, 3) };
  }

  function missingLink(g, key) {
    if (g === "scenes") return key === "organized" ? S([{ type: "organized", value: "false" }]) : S([{ type: "is_missing", modifier: "EQUALS", value: key }]);
    return listUrl(`/${g}`, [{ type: "is_missing", modifier: "EQUALS", value: key }], g === "performers" ? "scenes_count" : "scenes_count");
  }
  // Rounded down, so 99.8% filled never reads as complete and the shown
  // percentage agrees with the grade.
  const pctDown = (f) => `${Math.floor((f || 0) * 100)}%`;
  const toneOf = (f) => (f >= 0.85 ? "var(--gr)" : f >= 0.65 ? "var(--ye)" : f >= 0.45 ? "var(--or)" : "var(--re)");
  const winText = (p) => (p.key === "organized" ? tc(`把 ${fmtN(p.missing)} 个场景标记为已整理`, `mark ${fmtN(p.missing)} scenes organized`)
    : tc(`为 ${plural(p.missing, NOUN[p.g][0])} 补上${healthLabel(p)}`, `add ${p.label === "StashDB link" ? "StashDB links" : p.label.toLowerCase()} to ${plural(p.missing, NOUN[p.g][0], NOUN[p.g][1])}`));

  function renderHealth(el) {
    const m = app.model;
    const H = m.get(`health:${!!app.set.hideBox}`, () => healthModel(m, !!app.set.hideBox));
    const block = (g) => {
      const list = H.parts[g];
      if (!list.length) return `<div class="ins-empty">${tc("Stash 没有报告这些计数。", "Stash did not report these counts.")}</div>`;
      return list.map((p) => {
        const f = 1 - p.missing / p.total;
        const label = healthLabel(p);
        return `<div class="ins-row${p.missing ? " click" : ""}" style="--lw:minmax(100px,120px);--vw:150px;--c:${toneOf(f)}" ${p.missing ? `data-go="${esc(missingLink(g, p.key))}"` : ""}
          data-tip="${esc(tc(`${label}：${fmtN(p.total)} ${NOUN_ZH[g]}中已填 ${fmtN(p.total - p.missing)} ${COUNT_ZH[g]}${p.missing ? `\n点击列出未填的 ${fmtN(p.missing)} ${COUNT_ZH[g]}` : ""}`,
                              `${p.label}: ${fmtN(p.total - p.missing)} of ${fmtN(p.total)} ${NOUN[g][1]} have it${p.missing ? `\nclick to list the ${fmtN(p.missing)} without` : ""}`))}">
          <span class="l"><span>${esc(label)}</span></span><div class="ins-trk"><i style="width:${(f * 100).toFixed(1)}%"></i></div>
          <span class="v">${pctDown(f)} ${p.missing ? `<small style="color:var(--sx-bl-tx)">${tc(`${fmtN(p.missing)} 项缺失`, `${fmtN(p.missing)} missing`)}</small>` : `<small style="color:var(--up)">${tc("完整", "complete")}</small>`}</span></div>`;
      }).join("");
    };

    const P2 = problemChecks(m);
    const ringColor = H.score === null ? "var(--sx-tx3)" : H.score >= 0.8 ? "var(--sx-gr)" : H.score >= 0.66 ? "var(--sx-ye)" : H.score >= 0.5 ? "var(--sx-or)" : "var(--sx-re)";

    el.innerHTML = `
      <section class="ins-card ins-hero" style="--c:var(--ye);--ck:var(--sx-ye-tx)">
        <div><div class="k">${ic("pulse")}${tc("元数据健康", "METADATA HEALTH")}</div><div class="big">${esc(H.grade)}</div>
          <div class="s">${H.score === null ? tc("Stash 没有报告哪些字段已填。", "Stash did not report what is filled in.") : tc(`在 Stash 能知道的字段中，已填 <b>${pctDown(H.score)}</b>，按每处缺失对查找的影响程度加权。`, `<b>${pctDown(H.score)}</b> of what Stash can know is filled in, weighted by how much each gap gets in the way of finding things.`)}
            ${H.wins.length ? `<br>${tc("最快见效：", "Quickest wins: ")}${H.wins.map((w, i) => `<span class="ins-go" data-go="${esc(missingLink(w.p.g, w.p.key))}">${esc(winText(w.p))}</span>${i === 0 && w.grade !== H.grade ? tc(`（升到 ${esc(w.grade)}）`, ` (to ${esc(w.grade)})`) : ""}`).join(tc("，", ", "))}${tc("。", ".")}` : ""}</div></div>
        ${ring([{ f: H.score || 0, color: ringColor }], pctDown(H.score), tc("已填", "filled in"), 150)}
      </section>
      <div class="ins-grid">
        ${card({ title: tc("场景", "Scenes"), icon: "film", c: "or", right: fmtN(m.scenes.length), sub: tc("点一行可列出缺少该项的场景", "Click a row to list the scenes missing it") }, block("scenes"))}
        <div>
          ${card({ title: tc("演员", "Performers"), icon: "users", c: "ma", right: fmtN(m.performers.length) }, block("performers"))}
          ${card({ title: tc("工作室", "Studios"), icon: "studio", c: "cy", right: fmtN(m.studios.length) }, block("studios"))}
        </div>
      </div>
      <div class="ins-note" style="text-align:center">${P2.serious ? tc(`${plural(P2.serious, "thing")}像是错的，而不是缺失；`, `${plural(P2.serious, "thing")} look wrong rather than missing; `) : ""}${tc(`修复与检查在 <span class="ins-go" data-tab="actions">操作${ic("arrow")}</span> 标签页。`, `fixes and checks are on the <span class="ins-go" data-tab="actions">Actions${ic("arrow")}</span> tab.`)}</div>`;
  }

  // ── Collection ────────────────────────────────────────────────────────────

  const GENDERS = [["FEMALE", "Women", "ma"], ["MALE", "Men", "bl"], ["TRANSGENDER_FEMALE", "Trans women", "pu"], ["TRANSGENDER_MALE", "Trans men", "cy"],
                   ["NON_BINARY", "Non-binary", "ye"], ["INTERSEX", "Intersex", "gr"], ["", "Not set", "tx3"]];
  // Display-only Chinese for the gender labels above (the table itself is read
  // at load time and its keys are Stash's gender values).
  const GENDERS_ZH = { FEMALE: "女性", MALE: "男性", TRANSGENDER_FEMALE: "跨性别女性", TRANSGENDER_MALE: "跨性别男性",
                       NON_BINARY: "非二元", INTERSEX: "间性", "": "未设置" };

  function growthChart(g) {
    const W = 1000, H = 170, padL = 46, padB = 22, padT = 10;
    const max = Math.max(1, ...g.map((x) => x.total));
    const step = (W - padL) / Math.max(1, g.length - 1);
    const X = (i) => padL + i * step, Y = (v) => padT + (H - padT - padB) * (1 - v / max);
    const line = g.map((x, i) => `${i ? "L" : "M"}${X(i).toFixed(1)} ${Y(x.total).toFixed(1)}`).join(" ");
    const nice = (v) => { const p = Math.pow(10, Math.floor(Math.log10(Math.max(1, v)))); return Math.ceil(v / p) * p; };
    const top = nice(max);
    const ticks = [0, top / 2, top].filter((v) => v <= max * 1.001 || v === 0);
    const years = g.map((x, i) => ({ i, d: new Date(x.from) })).filter((x) => x.d.getMonth() === 0 || x.i === 0);
    const hit = g.map((x, i) => `<rect x="${(X(i) - step / 2).toFixed(1)}" y="0" width="${Math.max(2, step).toFixed(1)}" height="${H - padB}" fill="transparent"
      data-tip="${esc(tc(`${fmtDate(x.from, { month: "long", year: "numeric" })}\n新增 ${fmtN(x.added)}${x.out ? ` · 删除 ${fmtN(x.out)}` : ""} · 共 ${fmtN(x.total)}\n当时占磁盘 ${fmtBytes(x.size)}`,
        `${fmtDate(x.from, { month: "long", year: "numeric" })}\n+${fmtN(x.added)} added${x.out ? ` · −${fmtN(x.out)} deleted` : ""} · ${fmtN(x.total)} in all\n${fmtBytes(x.size)} on disk then`))}"/>`).join("");
    // 2.15.3 (IN3): the labels are HTML over the chart, not SVG text, which
    // preserveAspectRatio="none" squeezed on a narrow screen; a phone
    // scrolls the chart inside its own box
    const at = (x, y, tx) => `left:${(x / W * 100).toFixed(2)}%;top:${y.toFixed(1)}px;transform:translate(${tx},-80%)`;
    const labels = ticks.map((v) => `<span class="ins-gl" style="${at(padL - 6, Y(v) + 4, "-100%")}">${fmtN(v)}</span>`).join("") +
      years.map((x) => `<span class="ins-gl" style="${at(X(x.i), H - 5, x.i === 0 ? "0" : "-50%")}">${x.d.getFullYear()}</span>`).join("");
    return `<div class="ins-well ins-scroll" style="padding:8px 10px 4px"><div class="ins-gw">${labels}<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" preserveAspectRatio="none" style="display:block;overflow:visible">
      <defs><linearGradient id="ins-gg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--sx-gr)" stop-opacity=".45"/><stop offset="1" stop-color="var(--sx-gr)" stop-opacity="0"/></linearGradient></defs>
      ${ticks.map((v) => `<line x1="${padL}" x2="${W}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="var(--sx-ui)" stroke-width="1" vector-effect="non-scaling-stroke"/>`).join("")}
      ${years.map((x) => `<line x1="${X(x.i).toFixed(1)}" x2="${X(x.i).toFixed(1)}" y1="${H - padB}" y2="${H - padB + 4}" stroke="var(--sx-tx3)" vector-effect="non-scaling-stroke"/>`).join("")}
      <path d="${line} L${X(g.length - 1).toFixed(1)} ${H - padB} L${padL} ${H - padB} Z" fill="url(#ins-gg)"/>
      <path d="${line}" fill="none" stroke="var(--sx-gr-tx)" stroke-width="2.5" vector-effect="non-scaling-stroke"/>${hit}</svg></div></div>`;
  }

  function renderCollection(el) {
    const m = app.model, cs = app.col;
    const g = m.get("growth", () => growth(m.scenes, m.now, m.gone));
    const tags = m.get("tags", () => tagCounts(m.scenes));
    const net = m.get("networks", () => networks(m.studios, m.scenes));
    // 2.14.0: "Female + male" counts only the pairs of one female and one male performer (shown when the library has both)
    const gl = libGenders(m), mfOk = gl.some((x) => x.k === "FEMALE") && gl.some((x) => x.k === "MALE"), mf = mfOk && cs.pairs === "mf";
    const pr = m.get(`pairs:${mf}`, () => pairs(m.scenes, mf ? { mf: m.perfById } : null).slice(0, 12));
    const faces = m.get("faces", () => newFaces(m.scenes));
    const ages = m.get("ages", () => ageCounts(m.scenes, m.perfById));
    const N = m.scenes.length;

    const last12 = g.slice(-12), avg12 = last12.length ? last12.reduce((a, x) => a + x.added, 0) / last12.length : 0;
    const busiest = g.reduce((b, x) => (!b || x.added > b.added ? x : b), null);
    let doubled = null;
    if (g.length) { const now = g[g.length - 1].total; for (let i = g.length - 1; i >= 0; i--) if (g[i].total <= now / 2) { doubled = g.length - 1 - i; break; } }
    const recent = g.slice(-24).map((x) => ({ value: x.added, label: new Date(x.from).toLocaleDateString(undefined, { month: "short", year: "2-digit" }),
      tip: tc(`${fmtDate(x.from, { month: "long", year: "numeric" })}：新增 ${fmtN(x.added)}`, `${fmtDate(x.from, { month: "long", year: "numeric" })}: +${fmtN(x.added)}`), hi: busiest && x.key === busiest.key,
      click: x.added ? () => { const d = new Date(x.from), to = dayKey(new Date(d.getFullYear(), d.getMonth() + 1, 0).getTime());
        navigate(S([{ type: "created_at", modifier: "BETWEEN", value: { value: `${dayKey(x.from)} 00:00`, value2: `${to} 23:59` } }], "created_at")); } : null }));

    const tagSel = tags.find((t) => t.id === cs.tag) || tags[0];
    const co = tagSel ? m.get(`co:${tagSel.id}`, () => coTags(m.scenes, tagSel.id)) : { n: 0, rows: [] };

    // who is in it: performers with a scene here, or with "Count performers
    // with images only" also those only in images or galleries
    const withImages = app.set.imagePerformers;
    const inLib = m.get(`reach:${withImages}`, () => performerReach(m.scenes, m.performers, withImages)).ids;
    const genderN = new Map();
    for (const id of inLib) { const p = m.perfById.get(id); const k = p && p.gender ? p.gender : ""; genderN.set(k, (genderN.get(k) || 0) + 1); }
    const gTotal = Math.max(1, inLib.size);
    const allow = cs.gender === "ALL" ? null : cs.gender;
    const countries = new Map();
    let noCountry = 0;
    for (const id of inLib) {
      const p = m.perfById.get(id);
      if (!p || (allow !== null && (p.gender || "") !== allow)) continue;  // "" is Not set (2.11)
      const code = countryCode(p.country);
      if (!code) { noCountry += 1; continue; }
      countries.set(code, (countries.get(code) || 0) + 1);
    }
    const cRows = [...countries.entries()].sort((a, b) => b[1] - a[1]);
    const ageBars = [];
    for (let a = 18; a <= 50; a++) {
      const r = ages.get(a) || { n: 0, o: 0 };
      ageBars.push({ value: r.n, label: String(a), tip: tc(`年龄 ${a}：${plural(r.n, "appearance")}${m.noO ? "" : `，${os(r.o)}${r.n ? `（每场 ${(r.o / r.n).toFixed(2)}）` : ""}`}`,
                                                          `Age ${a}: ${plural(r.n, "appearance")}${m.noO ? "" : `, ${os(r.o)}${r.n ? ` (${(r.o / r.n).toFixed(2)} per scene)` : ""}`}`),
                     click: r.n ? () => navigate(S([{ type: "performer_age", modifier: "EQUALS", value: { value: a } }], "date")) : null });
    }
    const faceBars = faces.slice(-30).map((x) => ({ value: x.n, label: String(x.year), tip: tc(`${x.year} 年：${plural(x.n, "performer")}在这里首次出镜`, `${x.year}: ${plural(x.n, "performer")} in their first scene here`) }));
    const sMode = cs.studios;

    el.innerHTML = `
      ${card({ title: tc("增长", "Growth"), icon: "trend", c: "gr",
        sub: g.length ? tc(`${fmtN(N)} 个场景，自 ${fmtDate(g[0].from, { month: "long", year: "numeric" })} 起加入 · 过去一年平均每月 <b style="color:var(--hi)">${fmtN(Math.round(avg12))}</b> 个${busiest ? ` · 最忙的月份是 ${fmtDate(busiest.from, { month: "short", year: "numeric" })}（+${fmtN(busiest.added)}）` : ""}${doubled !== null && doubled > 0 ? ` · 最近 ${plural(doubled, "month")}翻了一倍` : ""}`, `${fmtN(N)} scenes added since ${fmtDate(g[0].from, { month: "long", year: "numeric" })} · <b style="color:var(--hi)">${fmtN(Math.round(avg12))}</b> a month over the last year${busiest ? ` · busiest month ${fmtDate(busiest.from, { month: "short", year: "numeric" })} (+${fmtN(busiest.added)})` : ""}${doubled !== null && doubled > 0 ? ` · doubled in the last ${plural(doubled, "month")}` : ""}`) : "" },
        g.length ? growthChart(g) + `<div style="margin-top:12px">${barChart(recent, { c: "gr", height: 90 })}</div><div class="ins-note">${tc("按月新增，最近 24 个月。点一个月可列出当时加入的内容。", "Added per month, last 24. Click a month to list what came in.")}</div>` : `<div class="ins-empty">${tc("没有加入日期。", "No added dates.")}</div>`)}
      <div class="ins-grid">
        ${card({ title: tc("热门标签", "Top tags"), icon: "tag", c: "gr", sub: tc("每个标签对应的场景数。点一个看看它常和什么一起出现。", "Scenes with each tag. Click one to see what goes with it.") },
          `<div class="ins-scroll" style="max-height:470px">${rows(tags.slice(0, 40).map((t) => ({ labelHtml: `<span style="${tagSel && t.id === tagSel.id ? "color:var(--hi);font-weight:600" : ""}">${esc(t.name)}</span>`,
            value: t.n, text: `${fmtN(t.n)} <small>${pctLess(t.n / Math.max(1, N))}</small>`, color: tagSel && t.id === tagSel.id ? "var(--sx-gr-tx)" : "var(--gr)",
            set: `col.tag=${t.id}`, tip: tc(`${t.name}：${plural(t.n, "scene")}`, `${t.name}: ${plural(t.n, "scene")}`) })), { lw: "minmax(110px,170px)", vw: "100px" })}</div>`)}
        ${card({ title: tagSel ? tc(`常与 ${esc(tagSel.name)} 一同出现`, `Goes with ${esc(tagSel.name)}`) : tc("常与…一同出现", "Goes with"), icon: "link", c: "gr",
          right: tagSel ? go(S([{ type: "tags", modifier: "INCLUDES", value: items(tagSel.id, tagSel.name) }]), tc(`${fmtN(tagSel.n)} 个场景`, `${fmtN(tagSel.n)} scenes`)) : "",
          sub: tc("它的场景中同时带有该标签的比例；lift 是相对整个媒体库高出多少倍。", "Share of its scenes that also have each tag; the lift is how much more often than across the library.") },
          co.rows.length ? rows(co.rows.slice(0, 14).map((r) => ({ label: r.name, value: r.share, text: co.sure ? `${pct(r.share)} <span class="ins-lift ${liftTone(r.lift)}">${r.lift.toFixed(1)}×</span>` : pct(r.share),
            color: !co.sure ? "var(--tx2)" : r.lift >= 1.25 ? "var(--gr)" : r.lift <= 0.8 ? "var(--re)" : "var(--tx2)",
            tip: tc(`${r.name}：${fmtN(co.n)} 个「${tagSel.name}」场景中有 ${fmtN(r.together)} 个`, `${r.name}: on ${fmtN(r.together)} of ${fmtN(co.n)} ${tagSel.name} scenes`),
            go: S([{ type: "tags", modifier: "INCLUDES_ALL", value: { items: [{ id: tagSel.id, label: tagSel.name }, { id: r.id, label: r.name }], excluded: [], depth: 0 } }]) })),
            { max: 1, lw: "minmax(110px,170px)", vw: "120px" }) : `<div class="ins-empty">${tc("与它共现的标签场景还不够多。", "Not enough scenes share a tag with it yet.")}</div>`)}
      </div>
      <div class="ins-grid">
        ${card({ title: tc("工作室", "Studios"), icon: "studio", c: "or", right: `${chipFor("col", "studios", "networks", tc("网络", "Networks"), "or")}${chipFor("col", "studios", "studios", tc("工作室", "Studios"), "or")}`,
          sub: sMode === "networks" ? tc(`母工作室与其下属站点合并计数。${plural(net.independent.studios, "independent studio")}持有 ${plural(net.independent.scenes, "scene")}。`, `A parent studio and its sites together. ${plural(net.independent.studios, "independent studio")} hold ${plural(net.independent.scenes, "scene")}.`) : tc("每个工作室的场景数", "Scenes per studio") },
          sMode === "networks"
            ? (net.networks.length ? rows(net.networks.slice(0, 14).map((x, i) => ({ label: x.name, value: x.scenes, text: `${fmtN(x.scenes)} <small>${plural(x.sites, "site")}</small>`,
                color: CYCLE[i % CYCLE.length], go: `/studios/${x.id}`, tip: tc(`${x.name}\n${plural(x.sites, "site")}在这里有场景\n${plural(x.scenes, "scene")} · ${fmtBytes(x.size)}`, `${x.name}\n${plural(x.sites, "site")} with scenes here\n${plural(x.scenes, "scene")} · ${fmtBytes(x.size)}`) })), { lw: "minmax(110px,170px)", vw: "120px" })
              : `<div class="ins-empty">${tc("这里没有设置了母工作室的工作室。", "No studio here has a parent set.")}</div>`) +
              (net.independent.list.length ? `<div class="ins-sub" style="margin:14px 0 6px">${tc("最大的独立工作室", "Largest independents")}</div>` +
                rows(net.independent.list.slice(0, 8).map((x) => ({ label: x.name, value: x.scenes, text: `${fmtN(x.scenes)} <small>${pct(x.scenes / Math.max(1, N))}</small>`,
                  color: "var(--tx2)", go: `/studios/${x.id}`, tip: tc(`${x.name}：${plural(x.scenes, "scene")}，${fmtBytes(x.size)}`, `${x.name}: ${plural(x.scenes, "scene")}, ${fmtBytes(x.size)}`) })),
                  { lw: "minmax(110px,170px)", vw: "120px", max: Math.max(1, ...net.networks.map((x) => x.scenes), net.independent.list[0].scenes) }) : "")
            : rows(net.studios.slice(0, 15).map((x, i) => ({ label: x.name, value: x.scenes, text: `${fmtN(x.scenes)} <small>${pct(x.scenes / Math.max(1, N))}</small>`,
                color: CYCLE[i % CYCLE.length], go: `/studios/${x.id}`, tip: tc(`${x.name}：${plural(x.scenes, "scene")}，${fmtBytes(x.size)}`, `${x.name}: ${plural(x.scenes, "scene")}, ${fmtBytes(x.size)}`) })), { lw: "minmax(110px,170px)", vw: "100px" }))}
        ${card({ title: tc("都有谁", "Who is in it"), icon: "globe", c: "ma", sub: tc(`${plural(inLib.size, "performer")}在这里有场景${withImages ? "、图片或图库" : ""}`, `${plural(inLib.size, "performer")} with a scene${withImages ? ", image or gallery" : ""} here`) },
          `<div class="ins-split">${GENDERS.filter(([k]) => genderN.get(k)).map(([k, label, c]) => `<i style="flex:${genderN.get(k)};background:var(--${c})" data-tip="${esc(isZh() ? GENDERS_ZH[k] : label)}: ${fmtN(genderN.get(k))} (${pct(genderN.get(k) / gTotal)})"></i>`).join("")}</div>
          <div class="ins-legend2" style="margin:0 0 12px">${GENDERS.filter(([k]) => genderN.get(k)).map(([k, label, c]) => `<span><i style="background:var(--${c})"></i>${esc(isZh() ? GENDERS_ZH[k] : label)} <b style="color:var(--hi);font-weight:600">${fmtN(genderN.get(k))}</b> ${pct(genderN.get(k) / gTotal)}</span>`).join("")}</div>
          ${genderChips(m, "col", "gender", cs.gender, "ma") || `<div class="ins-dims">${[["FEMALE", tc("女性", "Women")], ["MALE", tc("男性", "Men")], ["ALL", tc("全部", "Everyone")]].map(([k, l]) => chipFor("col", "gender", k, l, "ma")).join("")}</div>`}
          <div class="ins-scroll" style="max-height:330px">${cRows.length ? rows(cRows.map(([code, n]) => ({ labelHtml: `${flag(code)}<span>${esc(regionName(code))}</span>`, value: n,
            text: `${fmtN(n)}`, color: "var(--ma)", go: P([{ type: "country", modifier: "EQUALS", value: code }]) })), { lw: "minmax(130px,200px)", vw: "60px" }) : `<div class="ins-empty">${tc("没有设置国家。", "No countries set.")}</div>`}</div>
          <div class="ins-note">${tc(`${plural(cRows.length, "country", "countries")} · ${plural(noCountry, "performer")}没有填写`, `${plural(cRows.length, "country", "countries")} · ${plural(noCountry, "performer")} without one`)}</div>`)}
      </div>
      <div class="ins-grid">
        ${card({ title: tc("搭档", "Pairs"), icon: "link", c: "ma", sub: mf ? tc("同场次数最多的一女一男演员。点一下可列出他们。", "One female and one male performer who share the most scenes. Click to list them.") : tc("同场次数最多的演员。点一下可列出他们。", "Performers who share the most scenes. Click to list them."),
          right: mfOk ? `${chipFor("col", "pairs", "all", tc("全部", "Everyone"), "ma")}${chipFor("col", "pairs", "mf", tc("女 + 男", "Female + male"), "ma")}` : "" },
          pr.length ? pr.map((x) => { const a = m.perfById.get(x.a) || { id: x.a, name: tc(`演员 ${x.a}`, `Performer ${x.a}`) }, b = m.perfById.get(x.b) || { id: x.b, name: tc(`演员 ${x.b}`, `Performer ${x.b}`) };
            return `<div class="ins-li click" style="grid-template-columns:54px minmax(0,1fr) auto" data-go="${esc(S([{ type: "performers", modifier: "INCLUDES_ALL", value: { items: [{ id: a.id, label: a.name }, { id: b.id, label: b.name }], excluded: [], depth: 0 } }]))}">
              <span style="display:flex">${avatar(a, "sm")}<span style="margin-left:-6px">${avatar(b, "sm")}</span></span>
              <div class="n">${esc(a.name)} <span style="color:var(--tx2)">${tc("和", "and")}</span> ${esc(b.name)}</div><div class="v" style="color:var(--hi);font-weight:700">${plural(x.n, "scene")}</div></div>`; }).join("")
            : `<div class="ins-empty">${mf ? tc("还没有一女一男两位演员同场过。", "No female and male performer share a scene yet.") : tc("还没有两位演员同场过。", "No two performers share a scene yet.")}</div>`)}
        ${card({ title: tc("年龄与新面孔", "Ages and new faces"), icon: "user", c: "pu", sub: tc("每位演员在场景拍摄当天的年龄。点一个年龄可列出那些场景。", "Age of each performer on the scene's date. Click an age to list those scenes.") },
          barChart(ageBars, { c: "pu", height: 90 }) +
          `<div class="ins-sub" style="margin:14px 0 8px">${tc("每位演员在这里首次出镜的年份", "The year each performer's first scene here came out")}</div>` +
          (faceBars.length ? barChart(faceBars, { c: "ma", height: 70 }) : `<div class="ins-empty">${tc("没有发行日期。", "No release dates.")}</div>`))}
      </div>`;
  }

  // ── Movies (2.5, with Movies Toolkit) ─────────────────────────────────────

  // Links into a Movies Toolkit tab. Up to 2.5 Insights wrote the tab into
  // Movies Toolkit's own localStorage prefs ("moviesPrefs"); a plugin never
  // writes another plugin's keys (THEME "Saving", audit C8), so now:
  // - the link carries the tab, /movies?tab=chapters, for a new browser tab
  //   or a reload; Movies Toolkit has to read that parameter for it to work
  //   there (until it does, it opens on its last tab);
  // - within this page, once its page is drawn, its own tab button is
  //   pressed, its public behaviour (it saves its own pref itself).
  function mvUrl(tab) { return tab ? `/movies?tab=${encodeURIComponent(tab)}` : "/movies"; }
  function toolkitTab(tab, here) {
    if (!here) return;
    let n = 0;
    const timer = setInterval(() => {
      const b = document.querySelector(`.mv-page .mv-tab[data-tab="${tab}"]`);
      if (b || ++n > 40 || location.pathname !== "/movies") {
        clearInterval(timer);
        if (b && !b.classList.contains("on")) b.click();
      }
    }, 150);
  }
  const tk = (tab) => `data-go="${esc(mvUrl(tab))}" data-mvtab="${esc(tab)}"`;
  const tkGo = (tab, label) => `<span class="ins-go" ${tk(tab)}>${esc(label)}${ic("arrow")}</span>`;
  const G = (criteria, sort = "name", dir = "asc") => listUrl("/groups", criteria, sort, dir);
  // Stash's own group filters for each gap; their counts were checked to
  // match these on the user's Stash (is_missing has no "synopsis" for groups).
  const MOVIE_META_LINK = {
    cover: { type: "is_missing", modifier: "EQUALS", value: "front_image" }, date: { type: "is_missing", modifier: "EQUALS", value: "date" },
    studio: { type: "is_missing", modifier: "EQUALS", value: "studio" }, director: { type: "is_missing", modifier: "EQUALS", value: "director" },
    synopsis: { type: "synopsis", modifier: "IS_NULL", value: "" },
  };

  // Worked out again only when the movies or the scenes change.
  let mvMemo = { data: null, model: null, out: null };
  function moviesModel() {
    const d = app.mv.data, m = app.model;
    if (mvMemo.data !== d || mvMemo.model !== m) {
      mvMemo = { data: d, model: m, out: movieModel(d.groups, m.scenes, { legacy: new Map(Object.entries(d.legacy || {})) }) };
    }
    return mvMemo.out;
  }

  const poster = (x) => (x.poster ? `<img class="ins-poster" src="${esc(x.poster)}" alt="" loading="lazy">` : `<span class="ins-poster">${ic("movie")}</span>`);
  // A movie in a list: poster, name, a line under it, a value on the right.
  // Opens the movie in Stash, or with `go` somewhere else.
  function movieRow(x, o = {}) {
    const noO = app.model.noO;
    const tip = o.tip || `${x.name}\n${tc(`${plural(x.owned, "scene")} · 播放 ${fmtN(x.plays)}× · 观看 ${fmtDur(x.watch)}${noO ? "" : ` · ${os(x.o)}`}`, `${plural(x.owned, "scene")} · played ${fmtN(x.plays)}× · watched ${fmtDur(x.watch)}${noO ? "" : ` · ${os(x.o)}`}`)}`;
    return `<div class="ins-li mv click" data-go="${esc(o.go || `/groups/${x.id}`)}" data-tip="${esc(tip)}">${poster(x)}
      <div style="min-width:0"><div class="n">${esc(x.name)}</div><div class="sub">${o.sub || ""}</div>
      ${o.max ? `<div class="ins-trk" style="height:5px;margin-top:4px"><i style="width:${Math.max(2, Math.round((o.value / o.max) * 100))}%"></i></div>` : ""}</div>
      <div class="v" style="${o.vstyle || "color:var(--hi);font-weight:700"}">${o.text ?? ""}</div></div>`;
  }

  // Reads the movies again in the background (each check, and on first
  // showing the tab); a read that finds the same movies does not redraw.
  // The first time, the kept copy is shown while it reads.
  // 2.15.3 (audit 2026-11-10): findGroups(per_page: -1) ran on every load
  // and check even when the Movies tab was never opened; now only while
  // that tab is the one shown (opening it reads them).
  async function syncMovies(force) {
    const mv = app.mv;
    if (!moviesShown(app.set) || mv.busy) return;
    if (!moviesDue(shownTab())) return;
    if (!force && mv.data && Date.now() - (mv.data.at || 0) < 20000) return;
    mv.busy = true;
    let changed = false;
    try {
      if (!mv.data) {
        const c = await cacheGet(MOVIES_KEY);
        if (c && Array.isArray(c.groups)) { mv.data = c; mv.sig = JSON.stringify([c.groups, c.legacy]); if (app.root && shownTab() === "movies") render(); }
      }
      const d = (await readMovies()) || { at: Date.now(), groups: [], legacy: {} };
      const sig = JSON.stringify([d.groups, d.legacy]);
      cachePut(d, MOVIES_KEY);
      if (sig !== mv.sig || !mv.data) { mv.data = d; mv.sig = sig; changed = true; }
      else mv.data.at = d.at;
      if (mv.err) { mv.err = ""; changed = true; }
    } catch (e) {
      log(`Movies read failed: ${e.message}`, "error");
      if (!mv.data) { mv.err = e.message; changed = true; }
    } finally {
      mv.busy = false;
      if (changed && app.root && shownTab() === "movies") render();
    }
  }

  function renderMovies(el) {
    const mv = app.mv, m = app.model, noO = m.noO;
    if (!mv.data) {
      el.innerHTML = mv.err ? `<div class="ins-error">${tc(`Insights 读不了你的影片：${esc(mv.err)}。`, `Insights could not read your movies: ${esc(mv.err)}.`)} <button class="ins-btn" data-act="movies">${tc("重试", "Try again")}</button></div>`
        : `<div class="ins-progress">${tc("正在读取你的影片…", "Reading your movies…")}<div class="bar"><i></i></div></div>`;
      if (!mv.busy && !mv.err) syncMovies();
      return;
    }
    const M = moviesModel(), T = M.totals, n = T.movies;
    if (!n) {
      el.innerHTML = card({ title: tc("还没有影片", "No movies yet"), icon: "movie", c: "pu",
        sub: tc("Movies Toolkit 的「查找」标签页会翻遍你的场景，按链接和文件名找出它们所属的影片并生成影片，连同封面和详情。之后你的影片就会出现在这里。", "Movies Toolkit's Find tab looks through your scenes for the movies they belong to (by their links and file names) and makes them, with covers and details. Your movies show up here after that.") },
        `<div class="ins-btns" style="justify-content:flex-start;margin:0 0 4px 38px"><button class="ins-btn big" ${tk("find")}>${ic("search")} ${tc("打开 Movies Toolkit 的「查找」标签页", "Open Movies Toolkit's Find tab")}</button></div>`);
      return;
    }
    const libN = m.scenes.length, slots = M.movies.reduce((a, x) => a + x.owned, 0);
    const sceneById = m.get("sceneById", () => new Map(m.scenes.map((s) => [s.id, s])));

    // 2: your movies, ranked
    const rank = choice("mrank", mv.rank, noO, isZh() ? MOVIE_CHOICES_ZH : MOVIE_CHOICES);
    const ranked = rankMovies(M.movies, rank), list = ranked.slice(0, mv.more ? 50 : 10);
    const rmax = list.length ? movieValue(list[0], rank) : 1;
    const rtext = (x) => (rank === "watch" ? fmtDur(x.watch) : rank === "o" ? fmtN(x.o) : `${fmtN(x.plays)}×`);
    const rchips = choices("mrank", noO, isZh() ? MOVIE_CHOICES_ZH : MOVIE_CHOICES).map(([v, label]) =>
      `<button class="ins-chip${rank === v ? " on" : ""}" aria-pressed="${rank === v}" style="--c:var(--pu)" data-set="mv.rank=${v}">${label}</button>`).join("");
    const lastLine = (x) => (x.last ? tc(`上次观看 ${ago(x.last)}`, `last watched ${ago(x.last)}`) : tc("还没看过", "not watched yet"));

    // 4: how far each is watched
    const Wt = M.watching, wN = Wt.finished.length + Wt.part.length + Wt.never.length;
    const wSegs = [["finished", tc("已看完", "Finished"), "gr"], ["part", tc("看了一部分", "Part watched"), "ye"], ["never", tc("还没开始", "Never started"), "tx3"]];
    const wList = (key) => {
      const all = Wt[key], shown = all.slice(0, Number(mv[`wn_${key}`]) || 3);
      return shown.map((x) => movieRow(x, { text: "", sub: key === "part" ? tc(`${fmtN(x.played)} / ${plural(x.owned, "scene")} 已播放`, `${fmtN(x.played)} of ${plural(x.owned, "scene")} played`)
        : key === "finished" ? `${plural(x.owned, "scene")} · ${lastLine(x)}` : `${plural(x.owned, "scene")}${x.created ? tc(` · 加入于 ${ago(x.created)}`, ` · added ${ago(x.created)}`) : ""}` })).join("") +
        (all.length > shown.length ? `<div class="ins-note" style="margin:2px 0 0 40px">${moreBtn(`mv.wn_${key}`, shown.length, all.length)}</div>` : "");
    };

    // 3: numbering
    const inc = M.incomplete, incShown = mv.gapsAll ? inc : inc.slice(0, 6);
    // "missing 2 of 1–3" read as two missing; the numbers and the range apart
    const missText = (g) => tc(`缺第 ${g.missing.join("、")} 号${g.n > g.missing.length ? `，另有 ${fmtN(g.n - g.missing.length)} 个` : ""} · 编号到 ${fmtN(g.max)}`, `missing no. ${g.missing.join(", ")}${g.n > g.missing.length ? ` and ${fmtN(g.n - g.missing.length)} more` : ""} · numbered up to ${fmtN(g.max)}`);

    // 6: years and studios
    const Y = movieYears(M.movies);
    const yBars = Y.bars.map((b) => ({ label: b.label, value: b.n, tip: tc(`${Y.unit === "decade" ? `${b.label} 年代` : b.label}：${plural(b.n, "movie")}`, `${Y.unit === "decade" ? `The ${b.label}` : b.label}: ${plural(b.n, "movie")}`),
      click: b.n ? () => navigate(G([{ type: "date", modifier: "BETWEEN", value: { value: `${b.from}-01-01`, value2: `${b.to}-12-31` } }], "date")) : null }));
    const topStudios = M.studios.slice(0, Number(mv.studiosN) || 12);

    // 7: chapters
    const C = M.chapters, cN = C.files.length;

    el.innerHTML = `
      <div class="ins-tiles">
        ${tile("movie", "pu", tc("影片", "Movies"), fmtN(n), Wt.empty.length ? tc(`${plural(Wt.empty.length, "movie")}还没有场景`, `${plural(Wt.empty.length, "movie")} with no scenes yet`) : tc(`平均每部 ${(slots / n).toFixed(1)} 个场景`, `${(slots / n).toFixed(1)} scenes each on average`), "/groups")}
        ${tile("film", "or", tc("属于影片的场景", "Scenes in a movie"), fmtN(T.inMovie), tc(`占媒体库的 ${pct(libN ? T.inMovie / libN : 0)}`, `${pct(libN ? T.inMovie / libN : 0)} of the library`),
          S([{ type: "groups", modifier: "NOT_NULL", value: { items: [], excluded: [], depth: 0 } }], "date"))}
        ${tile("clock", "cy", tc("影片总时长", "Movie runtime"), fmtDur(T.runtime), T.runtime ? tc(`连续观看 ${nonstop(T.runtime)}`, `${nonstop(T.runtime)} nonstop`) : tc("还没有时长", "no lengths yet"))}
        ${tile("disk", "bl", tc("整部影片的文件", "Full-movie files"), fmtN(T.fullFiles), tc("时长一小时以上，属于某部影片", "an hour or more, in a movie"), mvUrl("chapters"), tc("本身就是整部影片的文件：时长一小时以上，属于某部影片。打开 Movies Toolkit 的「章节」标签页。", "Files that are a whole movie: an hour or more, in a movie. Opens Movies Toolkit's Chapters tab."), `data-mvtab="chapters"`)}
        ${tile("flag", "gr", tc("已设章节", "With chapters"), fmtN(T.withChapters), T.fullFiles ? tc(`占整部影片文件的 ${pct(T.withChapters / T.fullFiles)}`, `${pct(T.withChapters / T.fullFiles)} of full-movie files`) : tc("没有整部影片的文件", "no full-movie files"), mvUrl("chapters"),
          tc("打开 Movies Toolkit 的「章节」标签页", "Opens Movies Toolkit's Chapters tab"), `data-mvtab="chapters"`)}
      </div>
      <div class="ins-grid">
        ${card({ title: tc("你的影片", "Your movies"), icon: "trophy", c: "pu", right: rchips,
          sub: rank === "watch" ? tc("在 Stash 里的播放时长，按一部影片的所有场景累加。", "Time played in Stash, over all of a movie's scenes.") : rank === "o" ? tc("一部影片所有场景的 O 数累加。", "O's on a movie's scenes, added up.") : tc("一部影片所有场景的播放次数累加。", "Plays of a movie's scenes, added up.") },
          (list.length ? list.map((x) => movieRow(x, { value: movieValue(x, rank), max: rmax, text: rtext(x),
            sub: tc(`${plural(x.owned, "scene")} · ${lastLine(x)}`, `${plural(x.owned, "scene")} owned · ${lastLine(x)}`) })).join("")
            : `<div class="ins-empty">${rank === "o" ? tc("你的影片还没有一次 O。", "None of your movies has an O yet.") : tc("你的影片还没有播放过。", "None of your movies has been played yet.")}</div>`) +
          (ranked.length > 10 ? `<div class="ins-note"><button class="ins-chip" data-set="mv.more=${mv.more ? "false" : "true"}">${mv.more ? tc("少显示一些", "show fewer") : tc(`再显示 ${plural(Math.min(50, ranked.length) - 10, "movie")}`, `show ${fmtN(Math.min(50, ranked.length) - 10)} more`)}</button></div>` : ""))}
        ${card({ title: tc("观看进度", "Watching"), icon: "play", c: "cy", sub: tc("已看完：你手上的场景全都播放过。看了一部分：有些播放过。", "Finished: every scene of it you have is played. Part watched: some are.") },
          (wN ? `<div class="ins-split">${wSegs.map(([k, , c]) => Wt[k].length ? `<i style="width:${((Wt[k].length / wN) * 100).toFixed(2)}%;background:var(--${c})" data-tip="${esc(`${plural(Wt[k].length, "movie")}`)}"></i>` : "").join("")}</div>` : "") +
          wSegs.map(([k, label, c]) => `<div class="ins-mvh"><i style="background:var(--${c})"></i>${label} <b>${fmtN(Wt[k].length)}</b><span style="color:var(--tx2)">${pct(wN ? Wt[k].length / wN : 0)}</span></div>` +
            (Wt[k].length ? wList(k) : `<div class="ins-empty" style="padding:4px 0 0 18px">${tc("没有。", "None.")}</div>`)).join(""))}
      </div>
      <div class="ins-grid">
        ${card({ title: tc("完整度", "Completeness"), icon: "gap", c: "ye", sub: tc("影片编号最高值之下缺失的场景号。每项都会在 Movies Toolkit 里打开该影片。", "Scene numbers missing below a movie's highest. Each opens the movie in Movies Toolkit.") },
          `<div class="ins-stats" style="margin:0 0 10px"><span><b style="color:var(--gr)">${fmtN(M.complete)}</b>${tc("完整", "complete")}</span><span><b style="color:var(--ye)">${fmtN(inc.length)}</b>${tc("有缺口", "with gaps")}</span>
            <span><b style="color:var(--tx1b)">${fmtN(M.unnumbered)}</b>${tc("未编号", "not numbered")}</span></div>` +
          (inc.length ? `<div class="${mv.gapsAll && inc.length > 8 ? "ins-scroll" : ""}">${incShown.map((x) => movieRow(x, { go: `/movies?g=${x.id}`, sub: `<span class="ins-miss">${esc(missText(x.gaps))}</span>`,
              text: tc(`缺 ${fmtN(x.gaps.n)} 个`, `${fmtN(x.gaps.n)} missing`), vstyle: "color:var(--ye);font-weight:600;font-size:12px", tip: tc(`${x.name}\n${missText(x.gaps)}\n会在 Movies Toolkit 里打开它`, `${x.name}\n${missText(x.gaps)}\nOpens it in Movies Toolkit`) })).join("")}</div>` +
              (inc.length > 6 ? `<div class="ins-note"><button class="ins-chip" data-set="mv.gapsAll=${mv.gapsAll ? "false" : "true"}">${mv.gapsAll ? tc("少显示一些", "show fewer") : tc(`显示全部 ${plural(inc.length, "movie")}`, `show all ${fmtN(inc.length)}`)}</button></div>` : "")
            : `<div class="ins-empty">${tc("没有已编号的影片存在缺口。", "No numbered movie has a gap.")}</div>`))}
        ${card({ title: tc("元数据缺口", "Metadata gaps"), icon: "pulse", c: "or", right: tkGo("movies", tc("用 Movies Toolkit 补全", "Fill in with Movies Toolkit")), sub: tc("缺少各项的影片数。点一项可在 Stash 中列出它们。", "Movies missing each. Click one to list them in Stash.") },
          rows(M.meta.map((r) => ({ label: isZh() ? MOVIE_META_ZH[r.key] : r.label, value: r.n, text: `${fmtN(r.n)} <small>${pct(r.n / n)}</small>`, color: r.n ? "var(--or)" : "var(--gr)",
            go: MOVIE_META_LINK[r.key] ? G([MOVIE_META_LINK[r.key]]) : null, tip: tc(`${plural(r.n, "movie")}缺少${MOVIE_META_ZH[r.key]}`, `${plural(r.n, "movie")} without ${r.label === "Cover" ? "a cover" : r.label === "Release date" ? "a release date" : `a ${r.label.toLowerCase()}`}`) })),
            { max: n, lw: "minmax(100px,130px)", vw: "96px" }) +
          `<div class="ins-btns" style="justify-content:flex-start"><button class="ins-btn" ${tk("movies")}>${ic("movie")} ${tc("用 Movies Toolkit 补全", "Fill in with Movies Toolkit")}</button>
            <span class="ins-note" style="margin:0">${tc("它的「你的影片」标签页会去查这些影片，只补空着的字段。", "Its Your movies tab looks them up and fills in only what is empty.")}</span></div>`)}
      </div>
      ${card({ title: Y.unit === "decade" ? tc("按年代发行", "Released, by decade") : tc("按年份发行", "Released, by year"), icon: "calendar", c: "ye",
        sub: tc(`点一根柱子可列出那些影片。${Y.undated ? `另有 ${plural(Y.undated, "movie")}没有发行日期，未显示。` : ""}`, `Click a bar to list those movies.${Y.undated ? ` ${plural(Y.undated, "movie")} without a release date ${Y.undated === 1 ? "is" : "are"} not shown.` : ""}`) },
        yBars.length ? barChart(yBars, { c: "ye" }) : `<div class="ins-empty">${tc("还没有发行日期。", "No release dates yet.")}</div>`)}
      <div class="ins-grid">
        ${card({ title: tc("工作室排行", "Top studios"), icon: "studio", c: "gr", sub: tc("按影片数量 · 点击可列出", "By number of movies · click to list them") },
          (topStudios.length ? rows(topStudios.map((s) => ({ label: s.name, value: s.n, text: fmtN(s.n), color: "var(--gr)",
            go: G([{ type: "studios", modifier: "INCLUDES", value: items(s.id, s.name) }], "date", "desc"), tip: tc(`${s.name}：${plural(s.n, "movie")}`, `${s.name}: ${plural(s.n, "movie")}`) })), { lw: "minmax(120px,220px)", vw: "48px" })
            : `<div class="ins-empty">${tc("还没有影片有工作室。", "No movie has a studio yet.")}</div>`) +
          `<div class="ins-note">${M.studios.length > topStudios.length ? `${moreBtn("mv.studiosN", topStudios.length, M.studios.length)} ` : ""}${M.noStudio ? tc(`${plural(M.noStudio, "movie")}没有工作室。`, `${plural(M.noStudio, "movie")} without a studio.`) : ""}</div>`)}
        ${card({ title: tc("章节", "Chapters"), icon: "flag", c: "gr", right: tkGo("chapters", tc("打开「章节」标签页", "Open the Chapters tab")),
          sub: tc("整部影片的文件（时长一小时以上，属于某部影片）以及 Movies Toolkit 是否已为它们设好章节。", "Full-movie files (an hour or more, in a movie) and whether Movies Toolkit has set their chapters.") },
          (cN ? `<div class="ins-stats" style="margin:0 0 6px"><span><b>${fmtN(cN)}</b>${tc("整部影片的文件", "full-movie files")}</span><span><b style="color:var(--gr)">${fmtN(C.with.length)}</b>${tc("已设章节", "with chapters")}</span>
              <span><b style="color:var(--tx1b)">${fmtN(C.without.length)}</b>${tc("未设", "without")}</span></div>
            <div class="ins-split"><i style="width:${((C.with.length / cN) * 100).toFixed(2)}%;background:var(--gr)"></i><i style="width:${((C.without.length / cN) * 100).toFixed(2)}%;background:var(--ui3)"></i></div>` +
            (C.old ? `<div class="ins-note" style="margin:0 0 6px">${tc(`还有 ${plural(C.old, "file")}的章节仍是 Movies Toolkit 1.0 的标记；它的「章节」标签页会把它们迁移过来。`, `${plural(C.old, "file")} still ${C.old === 1 ? "has" : "have"} chapters as markers from Movies Toolkit 1.0; its Chapters tab moves them.`)}</div>` : "") +
            (C.without.length ? `<div class="ins-sub" style="margin:8px 0 2px">${tc("最长的未设章节文件", "Longest without chapters")}</div>` + C.without.slice(0, 5).map((f) => {
              const s = sceneById.get(f.id) || { id: f.id, title: tc(`场景 ${f.id}`, `Scene ${f.id}`) };
              return `<div class="ins-li click" data-go="/scenes/${esc(f.id)}">${thumb(s)}<div style="min-width:0"><div class="n">${esc(s.title)}</div>
                <div class="sub">${esc((M.movies.find((x) => x.id === f.movie) || {}).name || "")}</div></div><div class="v" style="color:var(--tx1b)">${fmtDur(f.dur)}</div></div>`;
            }).join("") : `<div class="ins-empty">${tc("每个整部影片的文件都设了章节。", "Every full-movie file has chapters.")}</div>`)
            : `<div class="ins-empty">${tc("影片里没有时长一小时以上的文件。", "No file in a movie runs an hour or more.")}</div>`) +
          `<div class="ins-btns" style="justify-content:flex-start"><button class="ins-btn" ${tk("chapters")}>${ic("flag")} ${tc("打开 Movies Toolkit 的「章节」标签页", "Open Movies Toolkit's Chapters tab")}</button></div>`)}
      </div>`;
  }

  // ── Controls (one delegated click handler on the root) ────────────────────

  // 2.16.1 (design audit): on a phone the tabs are one row that scrolls sideways (THEME); the picked
  // tab is scrolled to the middle of it after each draw, so a tab past the edge is never picked unseen
  // 2.20.0: and the side with more tabs fades (data-fade "l", "r" or "lr", Movies' tabsInView); the strip
  // is new on every draw, so each one gets its own scroll listener once
  function tabInView(root) {
    try {
      const on = root.querySelector(".ins-tab.on"), strip = on && on.parentNode;
      if (!strip || !(strip.scrollWidth > strip.clientWidth)) return;
      const s = strip.getBoundingClientRect(), t = on.getBoundingClientRect();
      strip.scrollLeft += (t.left - s.left) - (s.width - t.width) / 2;
      const fade = () => { strip.dataset.fade = (strip.scrollLeft > 2 ? "l" : "") + (strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 2 ? "r" : ""); };
      fade();
      strip.addEventListener("scroll", fade, { passive: true });
    } catch (_) {}
  }

  // The click targets that are not a control already: a tab stop and a role
  // each (a link when it opens a page, else a button). Idempotent; a pill
  // with nothing to do ("+3 more", data-go="#" stripped) gets none.
  function focusables(root) {
    if (!root || !root.querySelectorAll) return;
    for (const e of root.querySelectorAll(ACT_SEL)) {
      if (e === root || e.hasAttribute("tabindex") || /^(BUTTON|A|INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(e.tagName)) continue;
      e.setAttribute("tabindex", "0");
      if (e.tagName !== "TR" && !e.hasAttribute("role")) e.setAttribute("role", e.dataset.go ? "link" : "button");
      // 2.16.1 (design audit): a bar, a dot or a day with no words of its own (or only its number) is
      // named by its tooltip, so a screen reader hears "Sun 1 Nov: 0 O's", not nothing or "3"
      if (!e.hasAttribute("aria-label") && e.dataset.tip && /^[\d.,\s]*$/.test(e.textContent || "")) e.setAttribute("aria-label", e.dataset.tip.replace(/\n/g, ", "));
    }
  }
  // Enter or Space on a focused target is a click (with Ctrl/Cmd/Shift held
  // a page opens in a new tab, as a click does). Typing is left alone.
  function keyActs(ev) {
    if (!(ev.key === "Enter" || ev.key === " ") || ev.altKey || ev.repeat || ev.defaultPrevented) return false;
    const t = ev.target;
    if (!t || RT.isTextEntry(t) || /^(BUTTON|A|SUMMARY)$/.test(t.tagName || "")) return false;
    return !!(t.matches && t.matches(ACT_SEL) && t.getAttribute("tabindex") === "0");
  }
  // The calendar's arrows (2.15.3): one tab stop, the arrow keys move a day
  // (up, down) or a week (left, right), Home and End to the first and last day.
  function calKey(ev) {
    const t = ev.target;
    if (!t || !t.closest || !t.dataset || !t.dataset.day || ev.altKey || ev.ctrlKey || ev.metaKey) return false;
    const cal = t.closest(".ins-cal");
    if (!cal || !CAL_KEYS.includes(ev.key)) return false;
    ev.preventDefault();
    const cells = [...cal.children];
    const j = calStep(cells.indexOf(t), ev.key, cells.length, (k) => !!(cells[k] && cells[k].dataset && cells[k].dataset.day));
    const to = cells[j];
    if (to && to !== t) { t.setAttribute("tabindex", "-1"); to.setAttribute("tabindex", "0"); to.focus(); }
    return true;
  }
  function onKey(ev) {
    if (calKey(ev)) return;
    if (!keyActs(ev)) return;
    ev.preventDefault();
    onClick(ev);
  }

  // 2.22.0 (N2): a bar is 6 px wide on a phone: a tap in a chart takes the
  // nearest one that opens something. rects: [{l, r}] of those bars.
  function nearestBar(rects, x, far = 24) {
    let best = -1, d = far;
    rects.forEach((b, i) => { const k = x < b.l ? b.l - x : x > b.r ? x - b.r : 0; if (k < d) { d = k; best = i; } });
    return best;
  }
  function tappedBar(ev) {
    const box = window.innerWidth < 576 && ev.target.closest && !ev.target.closest(".ins-bar[data-bar]") && ev.target.closest(".ins-chart");
    if (!box || !(ev.clientX > 0)) return null;
    const all = [...box.querySelectorAll(".ins-bar[data-bar]")];
    return all[nearestBar(all.map((b) => { const q = b.getBoundingClientRect(); return { l: q.left, r: q.right }; }), ev.clientX)] || null;
  }
  function onClick(ev) {
    const t = tappedBar(ev) || (ev.target.closest && ev.target.closest(ACT_SEL));
    // the panel carries data-tab itself (for its colour): a click on blank
    // space would find it and act as a tab click (user report: blank areas
    // jumped the page to the top)
    if (!t || t === app.root || !app.root.contains(t)) return;
    // a tab only swaps the content; the page stays where it is
    // 2.15.3: the tab goes into the address too (?tab=, the rest kept), and
    // the movies are read when their tab is opened
    if (t.dataset.tab) { if (t.dataset.tab === "settings") SETTINGS.forget(); app.tab = t.dataset.tab; setPref("tab", app.tab); writeTab(app.tab); render(); syncMovies(); return; }
    if (t.dataset.hub) { onHub(t); return; }
    if (t.dataset.jump) { document.getElementById(t.dataset.jump)?.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
    if (t.dataset.set) {
      const i = t.dataset.set.indexOf("=");
      const path = t.dataset.set.slice(0, i), raw = t.dataset.set.slice(i + 1);
      const [grp, key] = path.split(".");
      const val = raw === "null" ? null : raw === "true" ? true : raw === "false" ? false : raw;
      app[grp][key] = val;
      if (grp === "you" && key === "kind") app.you.offset = 0;
      if (grp === "you" && key === "dim") { setPref("dim", val); app.you.sort = "auto"; }
      // 2.11: kept between visits (forum: "can we perm enable this?")
      if (grp === "you" && key === "small") setPref("small", val);
      if (grp === "you" && key === "wgender") setPref("wgender", val);
      // 2.21.0: What works for you on scenes or pictures, kept like the trait
      if (grp === "you" && key === "wsrc") setPref("wsrc", val);
      // a different rule makes a different selection: hand ticks start over
      if (grp === "acts" && (key === "mode" || key === "sharp")) { app.acts.ticks = new Map(); app.acts.armed = false; }
      // a changed merge switch changes what the armed second click would do
      if (grp === "acts" && key === "merge") app.acts.armed = false;
      if (grp === "col" && key === "gender") setPref("gender", val);
      if (grp === "col" && key === "pairs") setPref("pairs", val);
      if (grp === "lib" && key === "timeline") app.lib.year = null;
      if (grp === "mv" && key === "rank") { setPref("mrank", val); app.mv.more = false; }
      render();
      if (grp === "you" && key === "dim") document.getElementById("ins-works")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (t.dataset.nav) { app.you.offset = Math.min(0, app.you.offset + Number(t.dataset.nav)); render(); return; }
    if (t.dataset.daynav) {
      const d = parseDay(app.you.day || dayKey(Date.now()));
      const next = addDays(d, Number(t.dataset.daynav));
      if (next <= dayStart(Date.now())) app.you.day = dayKey(next);
      render(); document.getElementById("ins-otd")?.scrollIntoView({ block: "nearest" });
      return;
    }
    if (t.dataset.day) {
      app.tab = "you"; app.you.day = t.dataset.day; writeTab("you"); render();
      document.getElementById("ins-otd")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (t.dataset.bar) { const f = CLICKS[+t.dataset.bar]; if (f) f(); return; }
    if (t.dataset.go) {
      const newTab = t.dataset.go !== "#" && (ev.ctrlKey || ev.metaKey || ev.shiftKey);
      if (t.dataset.mvtab) toolkitTab(t.dataset.mvtab, !newTab);
      if (newTab) window.open(t.dataset.go, "_blank", "noopener"); else navigate(t.dataset.go);
      return;
    }
    if (t.dataset.act === "refresh") {
      // 2.22.0 (review 2026-12-22, N9): only what changed; the Actions tab keeps its lists and ticks
      if (!app.acts.run || app.acts.run.finished) { if (app.hub.at) { app.hub.at = 0; app.hub.force = true; } if (app.data) refresh(false); else load(); }
      return;
    }
    if (t.dataset.act === "refreshall") {
      if (app.syncing || app.loading || app.acts.reBusy || app.acts.state === "scanning") return;
      if (!app.acts.run || app.acts.run.finished) { app.acts = freshActs(); if (app.hub.at) { app.hub.at = 0; app.hub.force = true; } refresh(true); }
      return;
    }
    if (t.dataset.act === "import") { importOStats(t); return; }
    if (t.dataset.act === "movies") { app.mv.err = ""; render(); syncMovies(true); return; }
    if (t.dataset.act === "dups") { scanDuplicates(); return; }
    if (t.dataset.act === "dtick") {
      const a = app.acts, id = t.dataset.id;
      const it = dupState().plans.flatMap((p) => p.items).find((i) => i.s.id === id);
      if (it) a.ticks.set(id, !it.on);
      a.armed = false; render(); return;
    }
    if (t.dataset.act === "dtag") { tagTicked(t); return; }
    if (t.dataset.act === "dremove") {
      const a = app.acts;
      if (!a.armed) {
        a.armed = true; a.armedAt = Date.now(); render();
        clearTimeout(a.armTimer);
        a.armTimer = setTimeout(() => { if (a.armed) { a.armed = false; if (app.tab === "actions") render(); } }, 6000);
        return;
      }
      // 2.15.2 (audit D2): the second click of a double-click is not a confirmation
      if (Date.now() - (a.armedAt || 0) < ARM_MIN_MS) return;
      removeTicked(); return;
    }
    if (t.dataset.act === "reencode") { tagReencode(t); return; }
    if (t.dataset.act === "reundo") { undoReencode(t); return; }
    if (t.dataset.act === "phash") { runPhash(t); return; }
  }

  // Library to-do's buttons (2.8)
  function onHub(t) {
    const H = app.hub, a = t.dataset.hub, id = t.dataset.id || "", key = t.dataset.key || "";
    if (a === "reload") { hubLoad(true); return; }
    if (a === "scanall") { hubScanAll(); return; }
    if (a === "all") { setPref("hubSkip", []); drawHub(); return; }
    if (a === "none") { setPref("hubSkip", [...H.cards.keys()]); drawHub(); return; }
    if (a === "skip") {
      const skip = hubSkip();
      setPref("hubSkip", skip.includes(id) ? skip.filter((x) => x !== id) : [...skip, id]);
      drawHub(); return;
    }
    if (a === "qclose") { H.queue = null; drawHub(); return; }
    if (a === "fold") {             // 2.17.0: a toolkit's row opens and closes
      const o = hubOpen();
      setPref("hubOpen", o.includes(id) ? o.filter((x) => x !== id) : [...o, id]);
      if (o.includes(id)) { const c = H.cards.get(id); if (c) c.msg = ""; if (String(H.armed).startsWith(`${id}|`)) H.armed = ""; }
      drawHub(); return;
    }
    // a quick action shows what it will do first; the second button runs it
    if (a === "arm") { H.armed = `${id}|${key}`; drawHub(); return; }
    if (a === "disarm") { H.armed = ""; drawHub(); return; }
    if (a === "go") { H.armed = ""; hubRun(id, key); }
  }

  async function importOStats(btn) {
    btn.disabled = true; btn.textContent = tc("正在导入…", "Importing…");
    try {
      const saved = await updateConfig((mine) => {
        const stored = parseWatch(mine.watch);
        if (stored === null) throw new Error(tc("已保存的观看时间无法读取", "stored watch time could not be read"));
        return { ...mine, watch: JSON.stringify(mergeOStats(stored, app.ostats.data).merged), ostatsImported: "true" };
      });
      app.config = saved;
      app.watch = parseWatch(saved.watch) || {};
      app.model = buildModel(app.data, app.watch, app.lockdown, app.set, app.watchScenes, pictureOs(app.slideshow));
      render();
    } catch (e) {
      // 2.15.0: the suite's toast and words (was "Failed: <msg>" on the button)
      btn.disabled = false; btn.textContent = tc("导入", "Import");
      RT.toast(tc(`未导入：${e.message}`, `Not imported: ${e.message}`), "error");
    }
  }

  // ── Loading ───────────────────────────────────────────────────────────────

  // Opens at once from the last read, however old (user, 2.3: Insights
  // "refreshes every time I open the browser"; the full read is ~50 s on
  // 21,000 scenes), then brings it up to date in the background. Only a
  // browser with no cache at all waits for the full read.
  async function load() {
    if (app.loading) return;
    app.loading = true; app.error = "";
    let fresh = false;
    try {
      const [plugins, installed] = await Promise.all([readPlugins(), readInstalled()]);
      applySettings(plugins ? plugins[PLUGIN_ID] || {} : null, true, installed, plugins);
      app.config = (plugins && plugins[PLUGIN_ID]) || {};
      prefsFromServer(app.config.prefs);
      app.watch = parseWatch(app.config.watch) || {};
      app.watchScenes = parseWatch(app.config.watchScenes) || {};
      app.pics = parsePics(app.config.pics) || app.pics;   // 2.21.0
      app.lockdown = parseLockdown(plugins && plugins.Lockdown);
      app.slideshow = plugins ? parseSlideshow(plugins[SLIDESHOW_ID]) : app.slideshow;
      let data = app.data || await cacheGet();
      if (!data || !Array.isArray(data.scenes)) {
        app.model = null;
        app.progress = tc("正在读取你的媒体库…", "Reading your library…");
        render();
        data = await loadLibrary((t) => { app.progress = t; const p = app.root?.querySelector(".ins-progress"); if (p) p.firstChild.textContent = t; }, null, true);
        // a read that went on from kept pages ends with the quick check (below)
        fresh = !data.resumed;
        delete data.resumed;
        cachePut(data);
      }
      setData(data);
      checkOStats();
      syncMovies();
    } catch (e) {
      log(`Load failed: ${e.message}`, "error");
      app.error = e.message;
    } finally {
      app.loading = false;
      render();
    }
    if (app.data && !fresh) refresh(false);
  }
  function setData(data) {
    app.data = data;
    app.model = buildModel(data, app.watch, app.lockdown, app.set, app.watchScenes, pictureOs(app.slideshow));
  }

  // Brings what is shown up to date while it stays on screen: a check and
  // only what changed, or with `full` everything again (Refresh). A check
  // this Stash cannot do (an older one without the filters) reads everything.
  // A failure leaves the shown data as it is.
  async function refresh(full) {
    if (app.syncing || app.loading || !app.data) return;
    const say = (t) => { app.syncing = t; renderMeta(); };
    say(full ? tc("重新读取全部内容…", "reading everything again…") : tc("正在检查改动…", "checking for changes…"));
    // the movies are read alongside (a second or so), not after
    syncMovies(full);
    try {
      let r = null;
      if (!full) {
        try { r = await syncLibrary(app.data, say); }
        catch (e) {
          // 2.15.3 (audit 2026-11-10): a failed check silently became a
          // full library read (50 s on 21,000 scenes). Only a Stash that
          // cannot do the check reads everything; otherwise it is said, what
          // was read stays, and the kept copy is not rewritten.
          if (!CHECK_UNKNOWN.test(String(e && e.message))) {
            log(`Check failed: ${e.message}`, "error");
            const text = checkFailedText(app.data.at);
            app.syncNote = text.replace(/^C/, "c");
            RT.toast(text, "warn", { id: "ins-check" });
            return;
          }
          log(`This Stash cannot check (${e.message}); reading everything`);
        }
      }
      if (!r) r = { data: await loadLibrary(say, app.data), changed: null };
      // 2.15.3: a check that found nothing does not rewrite the whole library
      // into IndexedDB (the kept copy's own check time is then older, which
      // only widens the next check a little)
      if (r.changed !== 0) cachePut(r.data);
      // watch time and Lockdown runs may have moved too
      const [plugins, installed] = await Promise.all([readPlugins(), readInstalled()]);
      applySettings(plugins ? plugins[PLUGIN_ID] || {} : null, true, installed, plugins);
      if (plugins) {
        if (plugins[PLUGIN_ID]) { app.config = plugins[PLUGIN_ID]; app.watch = parseWatch(app.config.watch) || app.watch; app.watchScenes = parseWatch(app.config.watchScenes) || app.watchScenes; app.pics = parsePics(app.config.pics) || app.pics; app.pimg.oAt = 0; }
        app.lockdown = parseLockdown(plugins.Lockdown);
        app.slideshow = parseSlideshow(plugins[SLIDESHOW_ID]);
      }
      app.syncNote = r.changed === null ? "" : r.changed ? tc(`${plural(r.changed, "scene")}有改动`, `${plural(r.changed, "scene")} changed`) : tc("无改动", "no changes");
      setData(r.data);
    } catch (e) {
      log(`Refresh failed: ${e.message}`, "error");
      app.syncNote = tc("无法检查，显示上次读取的结果", "could not check; showing the last read");
    } finally {
      app.syncing = "";
      render();
    }
  }

  async function checkOStats() {
    if (app.ostats || app.config.ostatsImported === "true") return;
    try {
      const r = await fetch(`/plugin/ostats/assets/watch_data.json?t=${Date.now()}`, { cache: "no-store" });
      if (!r.ok) return;
      const data = await r.json();
      const { days } = mergeOStats({}, data);
      if (days) { app.ostats = { data, days }; render(); }
    } catch (_) {}
  }

  // ── Mounting on the Stats page ────────────────────────────────────────────
  // Stash draws its numbers as three ".stats" rows; Insights goes after the
  // last one (after the first put it between them). Insights covers every
  // one of those numbers, so by user request Stash's rows are hidden unless
  // the "Show Stash's own numbers" setting is on. Never by removing React's
  // elements (Stats Enhancer hid a tile by position and resized the rest).
  //
  // 2.4: the hiding is Insights.css, which Stash loads with the plugin, so
  // it is there before the Stats page is first drawn. Up to 2.3 a stylesheet
  // was added by the 1 s timer once on /stats, so after a click on Stats the
  // rows showed for up to a second whatever the setting (forum: "a slight
  // delay where the normal stash stats show"), and the setting was read once
  // per page load, so changing it did nothing until a reload. Now the
  // setting is an attribute on <html> that Insights.css reads, set at once
  // from the last value seen and checked again every time Stats opens.

  const onStats = () => /^\/stats\/?$/.test(location.pathname);
  // 2.18.0 (audit 2026-12-10, G5-8): where the dashboard goes. After Stash's
  // last .stats row, as always; when that row is not there after a few
  // seconds on the page (Stash renamed it), at the end of the page's main
  // container instead, said once in the console. It was silent: no
  // dashboard and no word why. Pure, tested: the document and how long the
  // page has gone without the row in; { el, where, fallback } or null.
  function statsPlace(doc, waitedMs) {
    const rows = doc.querySelectorAll(".stats");
    if (rows.length) return { el: rows[rows.length - 1], where: "afterend", fallback: false };
    if (!(waitedMs >= 5000)) return null;
    for (const sel of [".main", "main", "#root"]) {
      const el = doc.querySelector(sel);
      if (el) return { el, where: "beforeend", fallback: true, sel };
    }
    return null;
  }
  let statsWait = 0, statsSaid = false;
  const showNativeRows = (on) => document.documentElement.toggleAttribute("data-ins-native", !!on);
  showNativeRows(app.set.showNative);

  // Applies the settings from Insights' config (`quiet`: the caller builds
  // the model itself). A changed "Hide O's" or "Count performers with images
  // only" rebuilds what is shown from the data already read.
  //
  // 2.5: `cfg` null (the config read failed) keeps the settings as they
  // are; `installed` (Stash's plugin list, or null when that read failed)
  // says whether Movies Toolkit is there. The Movies tab follows both, and
  // its movies are read the moment it first shows.
  // `all` (2.6): every plugin's config, for Movies Toolkit's rename; null
  // or a failed plugin list keeps the last answer.
  function applySettings(cfg, quiet, installed, all) {
    const prev = app.set;
    const next = { ...(cfg === null ? prev : { ...parseSettings(cfg), ...parseMovieSetting(cfg) }),
                   movies: installed ? moviesInstalled(installed) : !!prev.movies,
                   slideshow: installed ? slideshowInstalled(installed) : !!prev.slideshow,
                   moviesName: installed && all ? moviesRenamed(installed, all) : !!prev.moviesName };
    app.set = next;
    try {
      localStorage.setItem(SET_KEY, JSON.stringify({ showStashNumbers: next.showNative, hideO: next.hideO, imagePerformers: next.imagePerformers, hideStashBox: next.hideBox,
                                                     hideMovies: next.hideMovies, moviesToolkit: next.movies, moviesName: next.moviesName,
                                                     slideshow: next.slideshow }));
    } catch (_) {}
    showNativeRows(next.showNative);
    const mvChanged = moviesShown(prev) !== moviesShown(next);
    if (mvChanged && moviesShown(next)) syncMovies();
    if (!quiet && app.data && (prev.hideO !== next.hideO || prev.imagePerformers !== next.imagePerformers)) { setData(app.data); render(); }
    else if (!quiet && (mvChanged || prev.moviesName !== next.moviesName || !!prev.hideBox !== !!next.hideBox) && app.model) render();
  }
  async function checkSettings() {
    const [plugins, installed] = await Promise.all([readPlugins(), readInstalled()]);
    applySettings(plugins ? plugins[PLUGIN_ID] || {} : null, false, installed, plugins);
  }
  // Read when Stats opens: by load() the first time, by mount() after that.

  // 2.15.3 (audit 2026-11-10): the tab in the address. Opening Stats with
  // ?tab=<key> shows that tab; a click on a tab writes it (replaceState,
  // every other parameter kept; never stripped).
  function writeTab(key) {
    try { history.replaceState(history.state, "", location.pathname + withTab(location.search, key) + location.hash); } catch (_) {}
  }

  function mount() {
    if (!onStats()) return;
    // 2.18.0: put in the fallback place, it moves under the row once the row shows
    if (app.root && app.root.isConnected && !(app.placedFallback && document.querySelector(".stats"))) return;
    const fromUrl = tabOf(location.search, TABS.map((x) => x[0]));
    if (fromUrl) app.tab = fromUrl;
    if (!statsWait) statsWait = Date.now();
    const place = statsPlace(document, Date.now() - statsWait);
    if (!place) return;
    if (place.fallback && !statsSaid) {
      statsSaid = true;
      log(`Stash's Stats rows (.stats) were not found; the dashboard is at the end of ${place.sel} instead`, "error");
    }
    injectStyles();
    if (!app.root) {
      app.root = document.createElement("div");
      app.root.id = "insights";
      app.root.addEventListener("click", onClick);
      // 2.15.0: rows, tiles, pills and bars were mouse-only (div/span/tr
      // with data-go and friends): each one gets a tab stop, and Enter or
      // Space does what a click does. Native buttons and links are left alone.
      app.root.addEventListener("keydown", onKey);
      try { new MutationObserver(() => focusables(app.root)).observe(app.root, { childList: true, subtree: true }); } catch (_) {}
    // Middle-click (or Ctrl/Cmd/Shift-click) on anything that goes to a page
    // opens it in a new tab, as a link would; most of these are buttons and
    // rows, not <a href> (user report: middle-click did nothing). The
    // mousedown stops Chrome's autoscroll from starting first. A real link
    // is left to the browser.
    const goEl = (ev) => { const g = ev.target.closest && ev.target.closest("[data-go]"); return g && app.root.contains(g) && g.dataset.go && g.dataset.go !== "#" && !g.matches("a[href]") ? g : null; };
    app.root.addEventListener("mousedown", (ev) => { if (ev.button === 1 && goEl(ev)) ev.preventDefault(); });
    app.root.addEventListener("auxclick", (ev) => {
      const g = ev.button === 1 && goEl(ev);
      if (g) { ev.preventDefault(); if (g.dataset.mvtab) toolkitTab(g.dataset.mvtab, false); window.open(g.dataset.go, "_blank", "noopener"); }
    });
      wireTips(app.root);
    }
    place.el.insertAdjacentElement(place.where, app.root);
    app.placedFallback = place.fallback;
    // found where it belongs: a later redraw without the row waits again
    if (!place.fallback) statsWait = 0;
    // back on the page after a while: check again, still showing what is
    // there; a refresh reads the settings too, otherwise they are read alone
    if (app.model || app.loading) {
      render();
      if (app.data && Date.now() - app.data.at > 2 * 60000) refresh(false); else checkSettings();
    }
    else load();
  }

  // ═══ Start ═════════════════════════════════════════════════════════════════
  // One 1 s timer does everything that runs off the Stats page: the
  // watch-time tick (a cheap check of one element on scene pages, nothing
  // elsewhere), a once-a-minute flush, and noticing the Stats page. O Stats
  // ran two page-wide observers and two intervals on every page.

  let ticks = 0;
  setInterval(() => {
    ticks += 1;
    trackTick();
    stashViewTick(Date.now());          // 2.21.0: Stash's image page and viewer (one look for .Lightbox)
    if (ticks % 30 === 0) { try { localStorage.setItem(ALIVE, String(Date.now())); } catch (_) {} flushPics(); }
    if (ticks % 60 === 0) flushWatch();
    if (onStats()) mount(); else { hideTip(); statsWait = 0; }
  }, 1000);

  // React redraws the Stats page after data loads; put the dashboard back
  // at once rather than up to a second later. Only observes on that page,
  // and mounts as soon as it notices the page, not on the next 1 s tick.
  // 2.15.0: the suite's route signal starts and stops it (was a 500 ms poll)
  let obs = null;
  function onRoute() {
    if (onStats() && !obs) {
      obs = new MutationObserver(() => { if (!app.root || !app.root.isConnected) mount(); });
      obs.observe(document.body, { childList: true, subtree: true });
      mount();
    } else if (!onStats() && obs) { obs.disconnect(); obs = null; }
  }
  RT.onRoute(onRoute);
  onRoute();

  try { localStorage.setItem(ALIVE, String(Date.now())); } catch (_) {}
  setTimeout(flushWatch, 5000);      // anything a closed tab left behind
  // 2.17.3: the seconds in memory are written before the tab is given up
  // (another tab then sends them), and whenever the tab is hidden
  // 2.21.0: the picture on screen is reported and the pictures waiting are kept the same way. Not sent
  // from here: a closing tab is hidden first, and a send would take them off disk before its request is cut
  // off; the 30 s tick sends them, or another tab does once this one is gone
  window.addEventListener("pagehide", () => { WK.save(); stashViewEnd(); savePics(); try { localStorage.setItem(ALIVE, "0"); } catch (_) {} });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") { WK.save(); stashViewEnd(); savePics(); } });
  // 2.22.0: what the live test load needs from the parts set up after the hook above
  if (window.__INSIGHTS_TEST_LIVE__) Object.assign(window.__InsightsTest, { app, pctLess, tagReencode, undoReencode, strongestPulls, buildModel, lockdownCard, calendarHtml, moreBtn, checkRow, FPS_LINK, barChart, hubHtml, renderAll, renderMovies });
  mount();
})();
