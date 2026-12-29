export const HOST_SHIM = `(function () {
  var VALID_TYPES = { number: 1, text: 1, choice: 1, date: 1 };
  var actionFns = Object.create(null);
  var pendingStore = Object.create(null);
  var nextReqId = 1;

  function post(msg) {
    window.parent.postMessage(msg, "*");
  }

  function trimText(s, max) {
    var out = String(s == null ? "" : s).replace(/\\s+/g, " ").trim();
    return out.length > max ? out.slice(0, max) : out;
  }

  function formatErr(err) {
    if (err instanceof Error) {
      var msg = err.message || err.name || "Error";
      var line = extractLine(err.stack);
      return trimText(line ? msg + " (line " + line + ")" : msg, 300);
    }
    if (err && typeof err === "object" && typeof err.message === "string") {
      return trimText(err.message, 300);
    }
    return trimText(String(err), 300);
  }

  function extractLine(stack) {
    if (typeof stack !== "string") return "";
    var m = /:(\\d+):\\d+/.exec(stack);
    return m ? m[1] : "";
  }

  function reportError(message) {
    post({ type: "walkup:error", message: trimText(message, 300) });
  }

  window.addEventListener("error", function (ev) {
    var msg = (ev && ev.message) || (ev && ev.error && ev.error.message) || "Script error";
    var line = ev && ev.lineno ? " (line " + ev.lineno + ")" : "";
    reportError(msg + line);
  });

  window.addEventListener("unhandledrejection", function (ev) {
    reportError("Unhandled rejection: " + formatErr(ev ? ev.reason : "unknown"));
  });

  var origConsoleError = console.error;
  console.error = function () {
    var parts = [];
    for (var i = 0; i < arguments.length; i++) {
      var arg = arguments[i];
      if (arg instanceof Error) {
        parts.push(formatErr(arg));
      } else if (arg && typeof arg === "object") {
        try {
          parts.push(JSON.stringify(arg));
        } catch (_e) {
          parts.push(String(arg));
        }
      } else {
        parts.push(String(arg));
      }
    }
    reportError("console.error: " + parts.join(" "));
    if (typeof origConsoleError === "function") {
      try {
        origConsoleError.apply(console, arguments);
      } catch (_e) {}
    }
  };

  function validateActions(list) {
    var fns = Object.create(null);
    var infos = [];
    if (!Array.isArray(list)) {
      reportError("host.actions expects an array.");
      return { fns: fns, infos: infos };
    }
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item || typeof item !== "object") {
        reportError("Action #" + (i + 1) + " must be an object.");
        continue;
      }
      if (typeof item.name !== "string" || !item.name.trim()) {
        reportError("Action #" + (i + 1) + " needs a non-empty string name.");
        continue;
      }
      var name = item.name.trim();
      if (typeof item.run !== "function") {
        reportError('Action "' + name + '" needs a run function.');
        continue;
      }
      if (Object.prototype.hasOwnProperty.call(fns, name)) {
        reportError('Duplicate action name "' + name + '".');
        continue;
      }
      if (item.when != null && typeof item.when !== "string") {
        reportError('Action "' + name + '" has a non-string "when" field.');
        continue;
      }
      var cleanParams = Object.create(null);
      var rawParams = item.params == null ? {} : item.params;
      if (typeof rawParams !== "object" || Array.isArray(rawParams)) {
        reportError('Action "' + name + '" has invalid params (expected an object).');
        continue;
      }
      var paramOk = true;
      var keys = Object.keys(rawParams);
      for (var j = 0; j < keys.length; j++) {
        var k = keys[j];
        var spec = rawParams[k];
        if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
          reportError('Action "' + name + '" param "' + k + '" must be an object.');
          paramOk = false;
          break;
        }
        if (!VALID_TYPES[spec.type]) {
          reportError('Action "' + name + '" param "' + k + '" has unknown type "' + String(spec.type) + '".');
          paramOk = false;
          break;
        }
        var cleanSpec = {
          type: spec.type,
          about: typeof spec.about === "string" ? spec.about : ""
        };
        if (spec.type === "choice") {
          if (!Array.isArray(spec.options) || spec.options.length === 0) {
            reportError('Action "' + name + '" choice param "' + k + '" needs a non-empty options list.');
            paramOk = false;
            break;
          }
          var opts = [];
          for (var oi = 0; oi < spec.options.length; oi++) {
            if (typeof spec.options[oi] !== "string") {
              reportError('Action "' + name + '" choice param "' + k + '" options must be strings.');
              paramOk = false;
              break;
            }
            opts.push(spec.options[oi]);
          }
          if (!paramOk) break;
          cleanSpec.options = opts;
        }
        if (spec.optional) cleanSpec.optional = true;
        cleanParams[k] = cleanSpec;
      }
      if (!paramOk) continue;
      fns[name] = item.run;
      infos.push({
        name: name,
        when: typeof item.when === "string" ? item.when : "",
        params: cleanParams
      });
    }
    return { fns: fns, infos: infos };
  }

  function waitFrameAnd50() {
    return new Promise(function (resolve) {
      var finished = false;
      function done() {
        if (finished) return;
        finished = true;
        setTimeout(resolve, 50);
      }
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(done);
        setTimeout(done, 100);
      } else {
        setTimeout(done, 50);
      }
    });
  }

  function parseNumericAttr(el) {
    var raw = el.getAttribute("data-value");
    if (raw === null || raw.trim() === "") return NaN;
    return Number(raw);
  }

  function takeSnapshot() {
    var text = ((document.body && document.body.innerText) || "").trim().slice(0, 4000);
    var totals = Object.create(null);
    var nodes = document.querySelectorAll("[data-total]");
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var key = el.getAttribute("data-total");
      if (!key) continue;
      totals[key] = parseNumericAttr(el);
    }
    var mainEl = document.querySelector("[data-main]");
    var main = mainEl ? parseNumericAttr(mainEl) : null;
    return { text: text, totals: totals, main: main };
  }

  function isElementVisible(el) {
    if (!el || !el.getClientRects || el.getClientRects().length === 0) return false;
    var rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    var cs = window.getComputedStyle(el);
    if (!cs) return true;
    if (cs.display === "none" || cs.visibility === "hidden" || cs.visibility === "collapse") return false;
    if (parseFloat(cs.opacity) === 0) return false;
    return true;
  }

  function inspectPage() {
    var docEl = document.documentElement;
    var body = document.body;
    var clientWidth = (docEl && docEl.clientWidth) || window.innerWidth || 0;
    var scrollWidth = Math.max((docEl && docEl.scrollWidth) || 0, (body && body.scrollWidth) || 0);
    var shortButtons = [];
    var btns = document.querySelectorAll('button, [role="button"], input[type="button"], input[type="submit"], input[type="reset"]');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      if (!isElementVisible(b)) continue;
      var rect = b.getBoundingClientRect();
      if (rect.height < 51.9) {
        var label = trimText(b.innerText || b.textContent || b.getAttribute("aria-label") || b.value || "", 60);
        shortButtons.push({ label: label, height: rect.height });
      }
    }
    var dataValues = [];
    var valEls = document.querySelectorAll("[data-value]");
    for (var j = 0; j < valEls.length; j++) {
      var ve = valEls[j];
      if (!ve.hasAttribute("data-total") && !isElementVisible(ve)) continue;
      var num = parseNumericAttr(ve);
      if (Number.isFinite(num)) dataValues.push(num);
    }
    return {
      clientWidth: clientWidth,
      scrollWidth: scrollWidth,
      shortButtons: shortButtons,
      dataValues: dataValues
    };
  }

  window.addEventListener("message", function (e) {
    if (e.source !== window.parent) return;
    var d = e.data;
    if (!d || typeof d !== "object") return;

    if (d.type === "walkup:loadDataResult" || d.type === "walkup:saveDataResult") {
      var entry = pendingStore[d.id];
      if (!entry) return;
      delete pendingStore[d.id];
      if (d.ok) {
        entry.resolve(d.type === "walkup:loadDataResult" ? d.data : undefined);
      } else {
        entry.reject(new Error(d.error || "Storage error"));
      }
      return;
    }

    if (d.type === "walkup:run") {
      var fn = Object.prototype.hasOwnProperty.call(actionFns, d.name) ? actionFns[d.name] : null;
      if (!fn) {
        post({ type: "walkup:runResult", id: d.id, ok: false, error: 'Unknown action "' + String(d.name) + '".' });
        return;
      }
      Promise.resolve()
        .then(function () {
          return fn(d.params || {});
        })
        .then(waitFrameAnd50)
        .then(function () {
          post({ type: "walkup:runResult", id: d.id, ok: true });
        })
        .catch(function (err) {
          post({ type: "walkup:runResult", id: d.id, ok: false, error: formatErr(err) });
        });
      return;
    }

    if (d.type === "walkup:snapshot") {
      try {
        post({ type: "walkup:snapshotResult", id: d.id, snapshot: takeSnapshot() });
      } catch (err) {
        post({ type: "walkup:snapshotResult", id: d.id, error: formatErr(err) });
      }
      return;
    }

    if (d.type === "walkup:inspect") {
      try {
        post({ type: "walkup:inspectResult", id: d.id, info: inspectPage() });
      } catch (err) {
        post({ type: "walkup:inspectResult", id: d.id, error: formatErr(err) });
      }
    }
  });

  var hostApi = Object.freeze({
    actions: function (list) {
      var res = validateActions(list);
      actionFns = res.fns;
      post({ type: "walkup:actions", actions: res.infos });
    },
    say: function (text) {
      post({ type: "walkup:say", text: text == null ? "" : String(text) });
    },
    qr: function (amount, label) {
      var num =
        typeof amount === "number"
          ? amount
          : typeof amount === "string" && amount.trim() !== ""
            ? Number(amount)
            : NaN;
      post({ type: "walkup:qr", amount: num, label: label == null ? null : String(label) });
    },
    remind: function (name, text) {
      post({
        type: "walkup:remind",
        name: name == null ? "" : String(name),
        text: text == null ? "" : String(text)
      });
    },
    load: function () {
      var id = nextReqId++;
      return new Promise(function (resolve, reject) {
        pendingStore[id] = { resolve: resolve, reject: reject };
        post({ type: "walkup:loadData", id: id });
      });
    },
    save: function (data) {
      var clean;
      try {
        clean = data === undefined ? null : JSON.parse(JSON.stringify(data));
      } catch (err) {
        var msg = "host.save requires JSON data: " + formatErr(err);
        reportError(msg);
        return Promise.reject(new Error(msg));
      }
      var id = nextReqId++;
      return new Promise(function (resolve, reject) {
        pendingStore[id] = { resolve: resolve, reject: reject };
        post({ type: "walkup:saveData", id: id, data: clean });
      });
    }
  });

  Object.defineProperty(window, "host", {
    value: hostApi,
    enumerable: true,
    writable: false,
    configurable: false
  });
})();`;

export function prepareHtml(html: string, fontCss: string): string {
  const safeCss = fontCss.replace(/<\/style/gi, "<\\/style");
  const inject = `<style>${safeCss}</style><script>${HOST_SHIM}</script>`;

  const headMatch = /<head\b[^>]*>/i.exec(html);
  if (headMatch) {
    const idx = headMatch.index + headMatch[0].length;
    return html.slice(0, idx) + inject + html.slice(idx);
  }

  const htmlMatch = /<html\b[^>]*>/i.exec(html);
  if (htmlMatch) {
    const idx = htmlMatch.index + htmlMatch[0].length;
    return `${html.slice(0, idx)}<head>${inject}</head>${html.slice(idx)}`;
  }

  const doctypeMatch = /<!doctype\b[^>]*>/i.exec(html);
  if (doctypeMatch) {
    const idx = doctypeMatch.index + doctypeMatch[0].length;
    const rest = html.slice(idx);
    const hasBody = /<body\b/i.test(rest);
    return hasBody
      ? `${html.slice(0, idx)}<html><head>${inject}</head>${rest}</html>`
      : `${html.slice(0, idx)}<html><head>${inject}</head><body>${rest}</body></html>`;
  }

  const hasBody = /<body\b/i.test(html);
  return hasBody
    ? `<!doctype html><html><head>${inject}</head>${html}</html>`
    : `<!doctype html><html><head>${inject}</head><body>${html}</body></html>`;
}
