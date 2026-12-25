(function () {
  "use strict";
  const root = document.getElementById("forest-dashboard");
  if (!root) return;

  // Theme "auto" follows the visitor's system setting
  if (root.dataset.theme === "auto") {
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const set = () => { root.dataset.theme = mq.matches ? "dark" : "light"; };
    set(); mq.addEventListener("change", set);
  }

  const MEASURES = {
    volume_m3:     { label: "Volume", unit: "m³", digits: 0, haDigits: 1 },
    n_trees:       { label: "Number of trees", unit: "trees", digits: 0, haDigits: 1 },
    basal_area_m2: { label: "Basal area", unit: "m²", digits: 1, haDigits: 2 }
  };
  const RAMP = ["#d5efd0", "#a3d69b", "#63b363", "#2c8a3f", "#0c5c28"];
  const INDICES = {
    richness: { label: "Species richness", digits: 0, help: "number of species" },
    shannon:  { label: "Shannon diversity (H′)", digits: 2, help: "higher means more diverse" },
    simpson:  { label: "Simpson diversity (1 − D)", digits: 2, help: "0 to 1, higher means more diverse" },
    evenness: { label: "Pielou evenness (J)", digits: 2, help: "0 to 1, where 1 means equally abundant species" }
  };
  const DEFAULTS = { comp: "", species: "", measure: "volume_m3", index: "shannon" };
  const state = { ...DEFAULTS };

  const fmt = (v, d = 0) => v.toLocaleString("en", { minimumFractionDigits: d, maximumFractionDigits: d });
  const sum = (rows, k) => rows.reduce((t, r) => t + r[k], 0);
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  const get = f => fetch(`${root.dataset.base}${f}?v=${root.dataset.version}`).then(r => {
    if (!r.ok) throw new Error(f + ": HTTP " + r.status);
    return r.json();
  });

  Promise.all(["summary.json", "species.json", "compartments.geojson", "excluded.geojson"].map(get))
    .then(start)
    .catch(e => {
      console.error("Forest dashboard:", e);
      root.replaceChildren(el("p", "fd-status", "The forest data could not be loaded. Please try again later."));
    });

  function start([data, species, geo, excluded]) {
    const { meta, rows } = data;
    const div = Object.fromEntries(data.diversity.map(d => [d.compartment_id, d]));
    const idx = (id, k) => div[id] && typeof div[id][k] === "number" ? div[id][k] : null;
    const isMixed = c => c.startsWith("Mixed");
    const names = Object.fromEntries(species.map(s => [s.species_code, s.local_name || s.scientific_name || s.species_code]));
    const sci = Object.fromEntries(species.map(s => [s.species_code, s.scientific_name || ""]));
    const comps = Object.fromEntries(geo.features.map(f => [f.properties.compartment_id, f.properties]));
    const compIds = Object.keys(comps).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));

    // ---- Page skeleton ----
    root.replaceChildren();
    if (meta.synthetic) root.append(el("p", "fd-banner", "Demonstration only: these are synthetic data, not real measurements."));

    const controls = el("div", "fd-controls");
    const selects = {};
    function addSelect(key, label, options) {
      const l = el("label", "", label), s = el("select");
      options.forEach(([v, t]) => s.add(new Option(t, v)));
      s.value = state[key];
      s.addEventListener("change", () => { state[key] = s.value; update(key === "comp"); });
      l.append(s); controls.append(l); selects[key] = s;
    }
    addSelect("comp", "Block", [["", "All blocks"], ...compIds.map(c => [c, comps[c].name])]);
    addSelect("species", "Species", [["", "All species"], ...species.map(s => [s.species_code, names[s.species_code]])]);
    let shownSpecies = "";
    addSelect("measure", "Measure", Object.entries(MEASURES).map(([k, m]) => [k, m.label]));
    addSelect("index", "Diversity index", Object.entries(INDICES).map(([k, i]) => [k, i.label]));
    const reset = el("button", "fd-reset", "Reset");
    reset.type = "button";
    reset.addEventListener("click", () => {
      Object.assign(state, DEFAULTS);
      update(true);
    });
    controls.append(reset);

    const cards = el("div", "fd-cards");
    cards.setAttribute("aria-live", "polite");
    const main = el("div", "fd-main");
    function panel(cls) {
      const p = el("section", "fd-panel " + cls), h = el("h3"), s = el("p", "fd-sub"), b = el("div");
      p.append(h, s, b); main.append(p);
      return { h, s, b };
    }
    const pMap = panel("map"), pHist = panel("hist"), pSp = panel("species"),
      pDiv = panel("diversity"), pIvi = panel("ivi");
    const mapDiv = el("div", "fd-map"), legend = el("div", "fd-legend");
    pMap.b.append(mapDiv, legend);
    const tip = el("div", "fd-tip"); tip.hidden = true;
    const note = el("p", "fd-note",
      `Source: ${meta.source}. DBH classes include their lower limit; poles are below ${meta.pole_max} cm DBH. ` +
      `“Other species” holds unidentified trees and species with fewer than ${meta.rare_total} trees in the forest. ` +
      (meta.min_trees > 1 ? `To protect individual trees, species with fewer than ${meta.min_trees} trees in a block also go there, ` +
        `and DBH classes with fewer than ${meta.min_trees} trees of a species in a block are pooled as “Mixed”. ` : "") +
      `Block totals include every tree. Richness, Shannon, Simpson and evenness use all identified trees (${meta.identified_pct}%); ` +
      "importance values use the groups shown.");
    root.append(controls, cards, main, note, tip);

    function hover(node, text) {
      const show = (x, y) => {
        tip.textContent = text; tip.hidden = false;
        const w = tip.offsetWidth, h = tip.offsetHeight;
        tip.style.left = Math.max(6, Math.min(x + 12, innerWidth - w - 6)) + "px";
        tip.style.top = (y - h - 10 < 6 ? y + 16 : y - h - 10) + "px";
      };
      node.addEventListener("pointermove", e => show(e.clientX, e.clientY));
      node.addEventListener("pointerleave", () => { tip.hidden = true; });
      node.addEventListener("focus", () => {
        if (!node.matches(":focus-visible")) return;
        const r = node.getBoundingClientRect(); show(r.left + r.width / 2, r.top);
      });
      node.addEventListener("blur", () => { tip.hidden = true; });
    }

    function table(head, body) {
      const d = el("details"), wrap = el("div", "fd-scroll"), t = el("table");
      d.append(el("summary", "", "Show as table"));
      const hr = t.createTHead().insertRow();
      head.forEach(h => { const c = el("th", "", h); c.scope = "col"; hr.append(c); });
      const tb = t.createTBody();
      body.forEach(r => { const tr = tb.insertRow(); r.forEach(v => tr.append(el("td", "", v))); });
      wrap.append(t); d.append(wrap);
      return d;
    }
    // Keep an open table open, and keyboard focus in place, when a panel is redrawn
    function redraw(p, nodes) {
      const open = !!p.b.querySelector("details[open]");
      const key = p.b.contains(document.activeElement) ? document.activeElement.dataset.key : null;
      p.b.replaceChildren(...nodes);
      if (open) { const d = p.b.querySelector("details"); if (d) d.open = true; }
      if (key) { const n = p.b.querySelector(`[data-key="${CSS.escape(key)}"]`); if (n) n.focus(); }
    }

    // ---- Map ----
    const map = L.map(mapDiv, { scrollWheelZoom: false, zoomSnap: 0.25, zoomControl: false });
    L.control.zoom({ position: "topright" }).addTo(map);
    const bases = {
      StreetMap: L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        className: "fd-street", maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      }),
      EsriImage: L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
        maxZoom: 19, maxNativeZoom: 18, attribution: "Imagery &copy; Esri, Maxar, Earthstar Geographics, and the GIS User Community"
      })
    };
    let base = "StreetMap";
    bases[base].addTo(map);
    const hidden = new Set();      // blocks switched off in the layer panel
    const holes = L.geoJSON(excluded, {
      style: { className: "fd-hatch", color: "#777", weight: 1, fillOpacity: 1 },
      onEachFeature(f, l) { l.bindTooltip(f.properties.name, { sticky: true }); }
    }).addTo(map);
    const polys = L.geoJSON(geo, {
      onEachFeature(f, layer) {
        const id = f.properties.compartment_id;
        layer.bindTooltip(id, { permanent: true, direction: "center", className: "fd-code" });
        layer.on("click", () => { state.comp = state.comp === id ? "" : id; update(false); });
        layer.on("mousemove", e => {
          const p = f.properties, m = MEASURES[state.measure];
          tip.textContent = `${p.name}${p.forest_type ? " (" + p.forest_type + ")" : ""}\n` +
            `${fmt(perHa(id), m.haDigits)} ${m.unit}/ha\nArea: ${fmt(p.area_ha, 1)} ha` +
            (idx(id, "richness") === null ? "" : `\nSpecies: ${idx(id, "richness")}`);
          tip.hidden = false;
          tip.style.left = Math.min(e.originalEvent.clientX + 14, innerWidth - tip.offsetWidth - 6) + "px";
          tip.style.top = Math.max(6, e.originalEvent.clientY - tip.offsetHeight - 10) + "px";
        });
        layer.on("mouseout", () => { tip.hidden = true; });
      }
    }).addTo(map);
    const zoomTo = () => {
      let b = polys.getBounds();
      polys.eachLayer(l => { if (l.feature.properties.compartment_id === state.comp) b = l.getBounds(); });
      map.fitBounds(b, { padding: [18, 18], maxZoom: 16, animate: false });  // an animated zoom can be skipped if another is running
    };
    zoomTo();
    // Hatch pattern for excluded areas, placed in the map's own SVG
    const svg = mapDiv.querySelector(".leaflet-overlay-pane svg");
    if (svg && holes.getLayers().length) svg.insertAdjacentHTML("afterbegin",
      '<defs><pattern id="fd-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">' +
      '<rect width="6" height="6" fill="#fff" fill-opacity=".55"/><path d="M0 0V6M0 0H6" stroke="#777"/></pattern></defs>');
    let mapWidth = mapDiv.offsetWidth;
    new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
      if (mapDiv.offsetWidth && mapDiv.offsetWidth !== mapWidth) { mapWidth = mapDiv.offsetWidth; zoomTo(); }
    }).observe(mapDiv);

    const perHa = id => sum(rows.filter(r => r.compartment_id === id &&
      (!state.species || r.species_code === state.species)), state.measure) / comps[id].area_ha;

    function drawMap(m) {
      const vals = Object.fromEntries(compIds.map(id => [id, perHa(id)]));
      const v = Object.values(vals), lo = Math.min(...v), hi = Math.max(...v);
      const step = (hi - lo) / RAMP.length;
      const bin = x => step > 0 ? Math.min(RAMP.length - 1, Math.floor((x - lo) / step)) : 0;
      polys.eachLayer(l => {
        const id = l.feature.properties.compartment_id, on = id === state.comp;
        l.setStyle({ color: base === "EsriImage" ? (on ? "#ffe600" : "#fff") : (on ? "#111" : "#0c5c28"),
          weight: on ? 3.5 : base === "EsriImage" ? 1.5 : 1, opacity: 1,
          fillColor: RAMP[bin(vals[id])], fillOpacity: 0.5 });
        if (on && map.hasLayer(l)) l.bringToFront();
      });
      legend.replaceChildren();
      const who = state.species ? names[state.species] : "all species";
      pMap.h.textContent = `${m.label} per hectare by block`;
      pMap.s.textContent = `${m.unit}/ha, ${who}. Select a block to filter.`;
      const n = step > 0 ? RAMP.length : 1;
      for (let i = 0; i < n; i++) {
        const s = el("span"), sw = el("i"); sw.style.background = `color-mix(in srgb, ${RAMP[i]} 50%, #fff)`;  // as seen on the map
        s.append(sw, n === 1 ? fmt(lo, m.haDigits)
          : `${fmt(lo + i * step, m.haDigits)}–${fmt(lo + (i + 1) * step, m.haDigits)}`);
        legend.append(s);
      }
    }

    // ---- Layer panel (affects the map only, not the figures) ----
    const boxes = {};
    function showBlocks() {
      polys.eachLayer(l => hidden.has(l.feature.properties.compartment_id) ? l.remove() : l.addTo(map));
      holes.eachLayer(l => hidden.has(l.feature.properties.compartment_id) ? l.remove() : l.addTo(map));
      compIds.forEach(id => { boxes[id].checked = !hidden.has(id); });
      boxes.all.checked = hidden.size === 0;
      boxes.all.indeterminate = hidden.size > 0 && hidden.size < compIds.length;
      drawMap(MEASURES[state.measure]);
    }
    const layerControl = L.control({ position: "topleft" });
    layerControl.onAdd = () => {
      const box = el("div", "fd-layers"), btn = el("button", "", "Layers"), body = el("div", "fd-layers-body");
      btn.type = "button"; btn.setAttribute("aria-expanded", "false"); body.hidden = true;
      btn.addEventListener("click", () => {
        body.hidden = !body.hidden;
        btn.setAttribute("aria-expanded", String(!body.hidden));
      });
      const option = (type, text, checked, onChange, cls) => {
        const l = el("label", cls || ""), i = el("input");
        i.type = type; i.checked = checked;
        if (type === "radio") i.name = "fd-base";
        i.addEventListener("change", () => onChange(i.checked));
        l.append(i, text); body.append(l);
        return i;
      };
      Object.keys(bases).forEach(k => option("radio", k, k === base, () => {
        bases[base].remove(); base = k; bases[k].addTo(map);
        drawMap(MEASURES[state.measure]);
      }));
      body.append(el("hr"));
      boxes.all = option("checkbox", "Block", true, on => {
        hidden.clear();
        if (!on) compIds.forEach(id => hidden.add(id));
        showBlocks();
      }, "parent");
      compIds.forEach(id => {
        boxes[id] = option("checkbox", id, true, on => { if (on) hidden.delete(id); else hidden.add(id); showBlocks(); }, "child");
      });
      box.append(btn, body);
      L.DomEvent.disableClickPropagation(box); L.DomEvent.disableScrollPropagation(box);
      return box;
    };
    layerControl.addTo(map);

    // ---- Charts ----
    function niceStep(max) {
      const raw = max / 4, p = Math.pow(10, Math.floor(Math.log10(raw)));
      return [1, 2, 2.5, 5, 10].map(k => k * p).find(s => s >= raw);
    }
    function drawHist(sel, m, scope) {
      pHist.h.textContent = `${m.label} by DBH class`;
      pHist.s.textContent = `${m.unit}, ${scope}`;
      const total = sum(sel, state.measure);
      if (!total) return redraw(pHist, [el("p", "", "No published records for this selection.")]);
      const bins = meta.dbh_classes.map(c => ({ c, v: sum(sel.filter(r => r.dbh_class === c), state.measure) }))
        .filter(b => !isMixed(b.c) || b.v > 0);
      const max = Math.max(...bins.map(b => b.v)), st = niceStep(max), top = Math.ceil(max / st - 1e-9) * st;
      const plot = el("div", "fd-hist"), cols = el("div", "fd-cols"), x = el("div", "fd-xlab");
      const dec = st >= 1 && Number.isInteger(st) ? 0 : Math.min(3, Math.ceil(-Math.log10(st)) + 1);
      for (let t = st; t <= top + st / 1e6; t += st) {
        const g = el("div", "fd-tick"); g.style.bottom = t / top * 100 + "%";
        g.append(el("span", "", fmt(t, dec))); plot.append(g);
      }
      bins.forEach(b => {
        const col = el("div", "fd-col" + (isMixed(b.c) ? " mixed" : "")), bar = el("i");
        const text = `${isMixed(b.c) ? b.c + ": small DBH classes pooled for privacy" : b.c + " cm"}\n${fmt(b.v, m.digits)} ${m.unit} (${fmt(b.v / total * 100, 1)}%)`;
        bar.style.height = b.v / top * 100 + "%";
        col.tabIndex = 0; col.dataset.key = b.c; col.setAttribute("role", "img");
        col.setAttribute("aria-label", text.replace("\n", ": "));
        hover(col, text); col.append(bar); cols.append(col);
        x.append(el("span", "", b.c));
      });
      plot.append(cols);
      redraw(pHist, [plot, x, el("p", "fd-xtitle", "DBH class (cm)"),
        table(["DBH class (cm)", m.unit, "Share"], bins.map(b => [b.c, fmt(b.v, m.digits), fmt(b.v / total * 100, 1) + "%"]))]);
    }
    function drawSpecies(inComp, m, place) {
      pSp.h.textContent = `${m.label} by species`;
      pSp.s.textContent = `${m.unit}, ${place}. Select a species to filter.`;
      const total = sum(inComp, state.measure);
      const items = species.map(s => ({ id: s.species_code, v: sum(inComp.filter(r => r.species_code === s.species_code), state.measure) }))
        .filter(s => s.v > 0)
        .sort((a, b) => (a.id === "OTHER") - (b.id === "OTHER") || b.v - a.v);
      if (!items.length) return redraw(pSp, [el("p", "", "No published records for this selection.")]);
      redraw(pSp, [barList(items.map(s => ({ ...s, name: names[s.id], text: fmt(s.v, m.digits),
        tip: `${full(s.id)}\n${fmt(s.v, m.digits)} ${m.unit} (${fmt(s.v / total * 100, 1)}%)` })), "species"),
        table(["Species", m.unit, "Share"],
          items.map(s => [names[s.id], fmt(s.v, m.digits), fmt(s.v / total * 100, 1) + "%"]))]);
    }
    const full = id => names[id] + (sci[id] ? ` (${sci[id]})` : "");

    // Clickable horizontal bars; key is the filter they set ("species" or "comp")
    function barList(items, key) {
      const max = Math.max(...items.map(s => s.v)) || 1, box = el("div", "fd-list");
      items.forEach(s => {
        const on = state[key] === s.id;
        const b = el("button", "fd-sp" + (state[key] && !on ? " dim" : ""));
        b.type = "button"; b.dataset.key = s.id; b.setAttribute("aria-pressed", on);
        const tr = el("span", "tr"), bar = el("i");
        bar.style.width = s.v / max * 100 + "%";
        tr.append(bar, el("em", "", s.text));
        b.append(el("span", "nm", s.name), tr);
        hover(b, s.tip);
        b.addEventListener("click", () => { state[key] = on ? "" : s.id; tip.hidden = true; update(false); });
        box.append(b);
      });
      return box;
    }

    // ---- Diversity ----
    function drawDiversity() {
      const ix = INDICES[state.index];
      pDiv.h.textContent = `${ix.label} by block`;
      pDiv.s.textContent = `${ix.help[0].toUpperCase() + ix.help.slice(1)}. Select a block to filter.`;
      const show = (id, k) => idx(id, k) === null ? "–" : fmt(idx(id, k), INDICES[k].digits);
      const ids = compIds.filter(id => div[id]);
      redraw(pDiv, [barList(ids.map(id => ({ id, v: idx(id, state.index) || 0, name: comps[id].name,
        text: show(id, state.index), tip: `${comps[id].name}\n${ix.label}: ${show(id, state.index)}` })), "comp"),
        table(["Block", "Richness", "Shannon", "Simpson", "Evenness"],
          [["Whole forest", ""], ...ids.map(id => [comps[id].name, id])]
            .map(([n, id]) => [n, ...Object.keys(INDICES).map(k => show(id, k))]))]);
    }
    // Importance value (%) = mean of relative density, relative dominance (basal area) and,
    // for the whole forest, relative frequency (compartments where the species occurs).
    function drawIvi(inComp, place) {
      const useFreq = !state.comp;
      pIvi.h.textContent = "Importance value by species";
      pIvi.s.textContent = `%, ${place}. Mean of relative density${useFreq ? ", dominance and frequency" : " and dominance"}.`;
      const N = sum(inComp, "n_trees"), BA = sum(inComp, "basal_area_m2");
      if (!N) return redraw(pIvi, [el("p", "", "No published records for this selection.")]);
      const items = species.map(s => {
        const r = inComp.filter(x => x.species_code === s.species_code);
        return { id: s.species_code, rd: sum(r, "n_trees") / N * 100, rb: sum(r, "basal_area_m2") / BA * 100,
          f: new Set(r.map(x => x.compartment_id)).size };
      }).filter(s => s.f > 0);
      const F = items.reduce((t, s) => t + s.f, 0);
      items.forEach(s => { s.rf = s.f / F * 100; s.v = useFreq ? (s.rd + s.rb + s.rf) / 3 : (s.rd + s.rb) / 2; });
      items.sort((a, b) => (a.id === "OTHER") - (b.id === "OTHER") || b.v - a.v);
      const parts = s => [s.rd, s.rb, ...(useFreq ? [s.rf] : [])].map(v => fmt(v, 1));
      const heads = ["Density", "Dominance", ...(useFreq ? ["Frequency"] : [])];
      redraw(pIvi, [barList(items.map(s => ({ ...s, name: names[s.id], text: fmt(s.v, 1),
        tip: `${full(s.id)}\nImportance value: ${fmt(s.v, 1)}%\n` + parts(s).map((v, i) => `${heads[i]}: ${v}%`).join("\n") })), "species"),
        table(["Species", ...heads.map(h => "Rel. " + h.toLowerCase() + " (%)"), "Importance (%)"],
          items.map(s => [names[s.id], ...parts(s), fmt(s.v, 1)]))]);
    }

    let lastComp = "";
    function update(zoom) {
      // Offer only the species shown for the selected block; drop a selection that is not there
      const present = new Set(rows.filter(r => !state.comp || r.compartment_id === state.comp).map(r => r.species_code));
      if (state.species && !present.has(state.species)) state.species = "";
      const list = species.filter(s => present.has(s.species_code)), listKey = list.map(s => s.species_code).join();
      if (listKey !== shownSpecies) {
        selects.species.replaceChildren(new Option("All species", ""),
          ...list.map(s => new Option(names[s.species_code], s.species_code)));
        shownSpecies = listKey;
      }
      // Selecting a block that is switched off on the map switches it back on
      if (state.comp !== lastComp && hidden.delete(state.comp)) showBlocks();
      lastComp = state.comp;
      Object.entries(selects).forEach(([k, s]) => { s.value = state[k]; });
      const m = MEASURES[state.measure];
      const inComp = rows.filter(r => !state.comp || r.compartment_id === state.comp);
      const sel = inComp.filter(r => !state.species || r.species_code === state.species);
      const area = state.comp ? comps[state.comp].area_ha : compIds.reduce((t, c) => t + comps[c].area_ha, 0);
      const place = state.comp ? comps[state.comp].name : "all blocks";
      const isPole = r => meta.pole_classes.includes(r.dbh_class), loose = sel.filter(r => r.dbh_class === "Mixed");
      const size = rs => [fmt(sum(rs, "n_trees")), `${fmt(sum(rs, "volume_m3"))} m³` +
        (loose.length ? `; ${fmt(sum(loose, "n_trees"))} not split` : "")];
      const n = sum(sel, "n_trees"), vol = sum(sel, "volume_m3"), ba = sum(sel, "basal_area_m2");

      cards.replaceChildren(...[
        ["All trees", fmt(n), `${fmt(n / area, 1)} per ha`],
        ["Volume (m³)", fmt(vol), `${fmt(vol / area, 1)} m³ per ha`],
        ["Basal area (m²/ha)", fmt(ba / area, 2), `${fmt(area, 1)} ha`],
        ["Mean DBH (cm)", n ? fmt(sum(sel, "sum_dbh_cm") / n, 1) : "–", state.species ? names[state.species] : "All species"],
        [`Poles (under ${meta.pole_max} cm)`, ...size(sel.filter(isPole))],
        [`Trees (${meta.pole_max} cm and over)`, ...size(sel.filter(r => !isPole(r) && r.dbh_class !== "Mixed"))]
      ].map(([a, b, c]) => { const d = el("div", "fd-card"); d.append(el("span", "", a), el("b", "", b), el("span", "", c)); return d; }));

      drawMap(m);
      drawHist(sel, m, `${state.species ? names[state.species] : "all species"}, ${place}`);
      drawSpecies(inComp, m, place);
      drawDiversity();
      drawIvi(inComp, place);
      if (zoom) zoomTo();
    }
    update(false);
  }
})();
