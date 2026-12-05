/* PxRsz: alle Frontend-Erweiterungen in EINER Datei (weniger Requests, weniger 429-Risiko). */
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

const PX_VERSION = "4.0.0";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const redraw = () => app.graph?.setDirtyCanvas(true, true);
const safe = (label, fn) => {
  try { return fn(); } catch (e) { console.error(`[PxRsz] ${label} fehlgeschlagen:`, e); }
};

/* ======================= Float Radio Switch ======================= */
const FRS_NODE = "PxFloatRadioSwitch";
const FRS_MAX = 20;
const FRS_MIN = 2;
const RW = 26;      // Breite des Radio-Bereichs rechts
const MARGIN = 15;  // Standard-Rand der Widgets

function setHidden(w, hide) {
  if (!w) return;
  if (hide) {
    if (!w._px) w._px = { type: w.type, computeSize: w.computeSize, own: Object.prototype.hasOwnProperty.call(w, "computeSize") };
    w.type = "converted-widget";
    w.hidden = true;
    w.computeSize = () => [0, -4];
  } else if (w._px) {
    w.type = w._px.type;
    if (w._px.own) w.computeSize = w._px.computeSize;
    else delete w.computeSize;
    w.hidden = false;
    delete w._px;
  }
}

function setSlotHidden(node, name, hide) {
  const idx = (node.inputs || []).findIndex((i) => i.name === name);
  if (idx < 0) return;
  const slot = node.inputs[idx];
  if (hide && slot.link != null) node.disconnectInput(idx);
  slot.hidden = hide;
}

function setupFloatRadioSwitch(node) {
  const get = (n) => node.widgets?.find((w) => w.name === n);
  const countW = get("inputs");
  const selW = get("selected");
  if (!countW || !selW) {
    console.warn("[PxRsz] PxFloatRadioSwitch: Widgets 'inputs'/'selected' fehlen.");
    return;
  }
  const rows = [];
  for (let i = 1; i <= FRS_MAX; i++) rows.push(get("value_" + i));

  const select = (i) => {
    selW.value = i;
    if (selW.callback) selW.callback(i);
    node.setDirtyCanvas(true, true);
    redraw();
  };
  const inRadioZone = (x) => x >= node.size[0] - MARGIN - RW - 2;

  const drawRadio = (ctx, i, width, y, h) => {
    const cx = width - MARGIN - RW / 2;
    const cy = y + h / 2;
    const active = Number(selW.value) === i;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.strokeStyle = active ? "#6fd36f" : "#999";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    if (active) {
      ctx.beginPath();
      ctx.arc(cx, cy, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = "#6fd36f";
      ctx.fill();
    }
    ctx.restore();
  };

  rows.forEach((w, k) => {
    if (!w) return;
    const i = k + 1;
    safe(`Radio-Zeile ${i}`, () => {
      if (typeof w.drawWidget === "function") {
        const o = w.drawWidget;
        w.drawWidget = function (ctx, opts) {
          o.call(this, ctx, { ...opts, width: opts.width - RW });
          drawRadio(ctx, i, opts.width, this.y, this.height ?? LiteGraph.NODE_WIDGET_HEIGHT);
        };
      } else {
        const o = w.draw;
        w.draw = function (ctx, n, width, y, h) {
          if (o) o.call(this, ctx, n, width - RW, y, h);
          drawRadio(ctx, i, width, y, h ?? LiteGraph.NODE_WIDGET_HEIGHT);
        };
      }
      const oc = w.onClick;
      w.onClick = function (opts) {
        const e = opts && opts.e;
        if (e && e.canvasX != null && inRadioZone(e.canvasX - node.pos[0])) {
          select(i);
          return;
        }
        return oc ? oc.apply(this, arguments) : undefined;
      };
      const od = w.onDrag;
      if (typeof od === "function") {
        w.onDrag = function (opts) {
          const e = opts && opts.e;
          if (e && e.canvasX != null && inRadioZone(e.canvasX - node.pos[0])) return;
          return od.apply(this, arguments);
        };
      }
    });
  });

  const prevDown = node.onMouseDown;
  node.onMouseDown = function (e, pos, canvas) {
    const count = Math.max(FRS_MIN, Math.min(FRS_MAX, parseInt(countW.value) || FRS_MIN));
    if (inRadioZone(pos[0])) {
      for (let i = 1; i <= count; i++) {
        const w = rows[i - 1];
        if (!w) continue;
        const y = w.last_y ?? w.y;
        const h = w.height ?? LiteGraph.NODE_WIDGET_HEIGHT;
        if (y != null && pos[1] >= y && pos[1] <= y + h) {
          select(i);
          return true;
        }
      }
    }
    return prevDown ? prevDown.apply(this, arguments) : false;
  };

  const apply = () => safe("apply", () => {
    const count = Math.max(FRS_MIN, Math.min(FRS_MAX, parseInt(countW.value) || FRS_MIN));
    rows.forEach((w, k) => {
      const hide = k + 1 > count;
      setHidden(w, hide);
      setSlotHidden(node, "value_" + (k + 1), hide);
    });
    if (Number(selW.value) > count) selW.value = count;
    if (Number(selW.value) < 1) selW.value = 1;
    setHidden(selW, true);
    setSlotHidden(node, "selected", true);
    const size = node.computeSize();
    node.setSize([Math.max(node.size[0], size[0]), size[1]]);
    redraw();
  });

  const prevCb = countW.callback;
  countW.callback = function () {
    const r = prevCb ? prevCb.apply(this, arguments) : undefined;
    apply();
    return r;
  };
  const prevCfg = node.onConfigure;
  node.onConfigure = function () {
    const r = prevCfg ? prevCfg.apply(this, arguments) : undefined;
    apply();
    return r;
  };
  apply();
}

/* ========================== Px Auto Reset Int ========================== */
const ARI_NODE = "PxAutoResetInt";
const BADGE_H = 20;
const BADGE_TICK_MS = 100;

const getARNodes = () => {
  const nodes = app.graph?.nodes || app.graph?._nodes || [];
  return nodes.filter((n) => n.type === ARI_NODE || n.comfyClass === ARI_NODE);
};

function findIntWidget(node, name) {
  const outer = node.widgets?.find((w) => w.name === name);
  if (!outer) return null;
  if (Array.isArray(outer.widgets)) return outer.widgets[0];
  if (outer.widget && typeof outer.widget === "object") return outer.widget;
  return outer;
}

const getResetTarget = (node) => node.widgets?.find((w) => w.name === "reset_value")?.value ?? 0;

function setValue(node, valW, resetVal) {
  valW.value = resetVal;
  valW.callback?.(resetVal);
  if (valW.element) valW.element.dispatchEvent(new Event("input"));
  node.setDirtyCanvas?.(true, true);
}

function flashBadge(node, text, color) {
  node._ariBadgeText = text;
  node._ariBadgeClr = color;
  redraw();
  node._ariTimer = setTimeout(() => {
    node._ariBadgeText = "";
    node._ariTimer = null;
    redraw();
  }, 3000);
}

function applyInstantReset(node, reason = "interrupted") {
  const valW = findIntWidget(node, "value");
  if (!valW) return;
  clearAriTimer(node);
  const resetVal = getResetTarget(node);
  setValue(node, valW, resetVal);
  flashBadge(node, `⚠ reset (${reason}) → ${resetVal}`, "rgba(200,180,40,0.90)");
}

function applyQueueEmptyReset(node) {
  const modeW = node.widgets?.find((w) => w.name === "reset_mode");
  const delayW = node.widgets?.find((w) => w.name === "reset_delay_seconds");
  const valW = findIntWidget(node, "value");
  if (!modeW || !valW) return;

  clearAriTimer(node);
  const resetVal = getResetTarget(node);

  if (modeW.value === "Auto") {
    setValue(node, valW, resetVal);
    flashBadge(node, `✔ auto reset → ${resetVal}`, "rgba(40,160,80,0.85)");
  } else if (modeW.value === "Manual") {
    const delayMs = Math.max(1, delayW?.value ?? 3) * 1000;
    node._ariTimerEnd = Date.now() + delayMs;
    node._ariBadgeClr = "rgba(200,120,20,0.90)";

    const tick = () => {
      if (!node._ariTimerEnd) return;
      const left = node._ariTimerEnd - Date.now();
      if (left <= 0) return;
      node._ariBadgeText = `⏱ reset in ${(left / 1000).toFixed(1)} s`;
      redraw();
      node._ariTickTimer = setTimeout(tick, BADGE_TICK_MS);
    };
    tick();

    node._ariTimer = setTimeout(() => {
      clearTimeout(node._ariTickTimer);
      node._ariTickTimer = null;
      node._ariTimerEnd = null;
      node._ariTimer = null;
      setValue(node, valW, resetVal);
      flashBadge(node, `✔ manual reset → ${resetVal}`, "rgba(40,160,80,0.85)");
    }, delayMs);
  }
}

function clearAriTimer(node) {
  if (node._ariTimer) { clearTimeout(node._ariTimer); node._ariTimer = null; }
  if (node._ariTickTimer) { clearTimeout(node._ariTickTimer); node._ariTickTimer = null; }
  node._ariTimerEnd = null;
  node._ariBadgeText = "";
  redraw();
}

function syncDelayVisibility(node) {
  const modeW = node.widgets?.find((w) => w.name === "reset_mode");
  const delayW = node.widgets?.find((w) => w.name === "reset_delay_seconds");
  if (!delayW) return;
  delayW.hidden = modeW?.value !== "Manual";
  node.setSize(node.computeSize());
  redraw();
}

/* Queue-Zustand: primaer aus dem "status"-Event (kein HTTP-Request), Fallback /queue mit Retry. */
let lastRemaining = null;
let resetPending = false;

async function queueIsEmpty() {
  if (lastRemaining !== null) return lastRemaining === 0;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const q = await api.getQueue();
      return (q.queue_running?.length ?? 0) + (q.queue_pending?.length ?? 0) === 0;
    } catch (e) {
      console.warn(`[PxAutoResetInt] getQueue fehlgeschlagen (Versuch ${attempt + 1}):`, e);
      await sleep(500 * 2 ** attempt);
    }
  }
  return false;
}

async function maybeReset() {
  if (!resetPending) return;
  if (!(await queueIsEmpty())) return;
  resetPending = false;
  for (const node of getARNodes()) safe("Queue-Reset", () => applyQueueEmptyReset(node));
}

function setupAutoResetListeners() {
  api.addEventListener("status", (e) => {
    const r = e?.detail?.exec_info?.queue_remaining;
    if (typeof r === "number") {
      lastRemaining = r;
      maybeReset();
    }
  });
  api.addEventListener("execution_success", async () => {
    resetPending = true;
    await sleep(200);
    maybeReset();
  });
  api.addEventListener("execution_interrupted", () => {
    resetPending = false;
    for (const node of getARNodes()) safe("Interrupt-Reset", () => applyInstantReset(node, "interrupted"));
  });
}

/* ============================ Registrierung ============================ */
app.registerExtension({
  name: "PxRsz.Extensions",

  async beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData.name !== ARI_NODE) return;

    const _onCreated = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function () {
      _onCreated?.apply(this, arguments);
      this._ariTimer = null;
      this._ariTickTimer = null;
      this._ariTimerEnd = null;
      this._ariBadgeText = "";
      this._ariBadgeClr = "rgba(40,160,80,0.85)";

      const modeW = this.widgets?.find((w) => w.name === "reset_mode");
      if (modeW) {
        syncDelayVisibility(this);
        const _cb = modeW.callback;
        modeW.callback = (v, ...rest) => {
          _cb?.call(this, v, ...rest);
          syncDelayVisibility(this);
        };
      }
    };

    const _onConfigure = nodeType.prototype.onConfigure;
    nodeType.prototype.onConfigure = function () {
      const r = _onConfigure?.apply(this, arguments);
      syncDelayVisibility(this);
      return r;
    };

    const _onDrawFg = nodeType.prototype.onDrawForeground;
    nodeType.prototype.onDrawForeground = function (ctx) {
      _onDrawFg?.apply(this, arguments);
      if (!this._ariBadgeText) return;
      const [nw, nh] = this.size;
      ctx.save();
      ctx.fillStyle = this._ariBadgeClr;
      ctx.beginPath();
      ctx.roundRect(4, nh - BADGE_H - 4, nw - 8, BADGE_H, 4);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 11px monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(this._ariBadgeText, nw / 2, nh - BADGE_H / 2 - 4);
      ctx.restore();
    };

    const _onRemoved = nodeType.prototype.onRemoved;
    nodeType.prototype.onRemoved = function () {
      _onRemoved?.apply(this, arguments);
      clearAriTimer(this);
    };
  },

  nodeCreated(node) {
    if (node.comfyClass === FRS_NODE) safe("FloatRadioSwitch", () => setupFloatRadioSwitch(node));
  },

  setup() {
    safe("AutoReset-Listener", setupAutoResetListeners);
    console.info(`[PxRsz] Frontend-Erweiterung ${PX_VERSION} geladen.`);
  },
});
