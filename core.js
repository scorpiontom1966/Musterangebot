/* Musterangebot-Generator – Kernlogik (benötigt globales PDFLib) */
(function (root) {
  "use strict";
  const L = () => root.PDFLib;

  // ---------- Hilfen ----------
  const latin1 = (bytes) => { let s = ""; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)); return s; };
  const toBytes = (str) => { const b = new Uint8Array(str.length); for (let i = 0; i < str.length; i++) b[i] = str.charCodeAt(i) & 255; return b; };
  const norm = (s) => s.replace(/\s+/g, " ").trim();
  const mul = (a, b) => [a[0]*b[0]+a[1]*b[2], a[0]*b[1]+a[1]*b[3], a[2]*b[0]+a[3]*b[2], a[2]*b[1]+a[3]*b[3], a[4]*b[0]+a[5]*b[2]+b[4], a[4]*b[1]+a[5]*b[3]+b[5]];
  const WS = /[\x00\t\n\f\r ]/, DELIM = /[()<>\[\]{}\/%]/;

  // ---------- Tokenizer ----------
  function tokenize(s) {
    const toks = []; let i = 0; const n = s.length;
    while (i < n) {
      const c = s[i];
      if (WS.test(c)) { i++; continue; }
      if (c === "%") { while (i < n && s[i] !== "\n" && s[i] !== "\r") i++; continue; }
      const start = i;
      if (c === "(") {
        let depth = 1, out = ""; i++;
        while (i < n && depth > 0) {
          const ch = s[i];
          if (ch === "\\") {
            const nx = s[i + 1];
            const map = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", "(": "(", ")": ")", "\\": "\\" };
            if (nx in map) { out += map[nx]; i += 2; }
            else if (/[0-7]/.test(nx)) { let o = ""; i++; while (o.length < 3 && /[0-7]/.test(s[i])) o += s[i++]; out += String.fromCharCode(parseInt(o, 8) & 255); }
            else if (nx === "\r") { i += (s[i + 2] === "\n") ? 3 : 2; }
            else if (nx === "\n") { i += 2; }
            else { out += nx || ""; i += 2; }
          } else { if (ch === "(") depth++; else if (ch === ")") { depth--; if (!depth) { i++; break; } } out += ch; i++; }
        }
        toks.push({ t: "str", v: out, s: start, e: i }); continue;
      }
      if (c === "<" && s[i + 1] === "<") { toks.push({ t: "dict<", s: i, e: i + 2 }); i += 2; continue; }
      if (c === ">" && s[i + 1] === ">") { toks.push({ t: "dict>", s: i, e: i + 2 }); i += 2; continue; }
      if (c === "<") { const j = s.indexOf(">", i); toks.push({ t: "hex", v: s.slice(i + 1, j).replace(/\s+/g, ""), s: i, e: j + 1 }); i = j + 1; continue; }
      if (c === "[" || c === "]" || c === "{" || c === "}") { toks.push({ t: c, s: i, e: i + 1 }); i++; continue; }
      if (c === "/") { i++; while (i < n && !WS.test(s[i]) && !DELIM.test(s[i])) i++; toks.push({ t: "name", v: s.slice(start + 1, i), s: start, e: i }); continue; }
      while (i < n && !WS.test(s[i]) && !DELIM.test(s[i])) i++;
      const w = s.slice(start, i);
      if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(w)) toks.push({ t: "num", v: parseFloat(w), s: start, e: i });
      else {
        toks.push({ t: "op", v: w, s: start, e: i });
        if (w === "BI") { // Inline-Bild überspringen
          const m = s.slice(i).search(/\sEI(\s|$)/); if (m < 0) break; i += m + 3;
        }
      }
    }
    return toks;
  }

  // ---------- Text-Operationen mit Position ermitteln ----------
  function textRuns(s) {
    const toks = tokenize(s);
    const runs = [];
    let ctm = [1,0,0,1,0,0], stack = [], tm = [1,0,0,1,0,0], tlm = [1,0,0,1,0,0], font = null, size = 0, lead = 0;
    let ops = [], opStart = null, arrDepth = 0, arr = null, dictDepth = 0;
    for (const tk of toks) {
      if (opStart === null) opStart = tk.s;
      if (tk.t === "dict<") { dictDepth++; ops.push(tk); continue; }
      if (tk.t === "dict>") { dictDepth--; ops.push(tk); continue; }
      if (dictDepth > 0) { ops.push(tk); continue; }
      if (tk.t === "[") { arrDepth++; if (arrDepth === 1) arr = { t: "arr", v: [], s: tk.s }; continue; }
      if (tk.t === "]") { arrDepth--; if (arrDepth === 0) { arr.e = tk.e; ops.push(arr); arr = null; } continue; }
      if (arrDepth > 0) { arr.v.push(tk); continue; }
      if (tk.t !== "op") { ops.push(tk); continue; }
      const o = tk.v, a = ops.map(x => x.v);
      switch (o) {
        case "q": stack.push(ctm.slice()); break;
        case "Q": ctm = stack.pop() || [1,0,0,1,0,0]; break;
        case "cm": ctm = mul(a.slice(-6), ctm); break;
        case "BT": tm = [1,0,0,1,0,0]; tlm = tm.slice(); break;
        case "Tf": font = ops[ops.length - 2].v; size = a[a.length - 1]; break;
        case "TL": lead = a[0]; break;
        case "Tm": tm = a.slice(-6); tlm = tm.slice(); break;
        case "Td": tlm = mul([1,0,0,1,a[0],a[1]], tlm); tm = tlm.slice(); break;
        case "TD": lead = -a[1]; tlm = mul([1,0,0,1,a[0],a[1]], tlm); tm = tlm.slice(); break;
        case "T*": tlm = mul([1,0,0,1,0,-lead], tlm); tm = tlm.slice(); break;
        case "Tj": case "TJ": case "'": case '"': {
          if (o === "'" || o === '"') { tlm = mul([1,0,0,1,0,-lead], tlm); tm = tlm.slice(); }
          let txt = "", hex = false;
          const parts = o === "TJ" ? (ops[ops.length - 1].v || []) : [ops[ops.length - 1]];
          const nums = [];
          for (const p of parts) { if (p.t === "str") txt += p.v; else if (p.t === "hex") hex = true; else if (p.t === "num") nums.push(p.v); }
          let kern = 0;
          if (nums.length >= 3 && nums.length >= txt.length / 2) { const srt = nums.slice().sort((a, b) => a - b); const med = srt[srt.length >> 1]; if (Math.abs(med) >= 10) kern = med; }
          const m = mul(tm, ctm);
          const scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
          runs.push({ text: txt, hex, x: m[4], y: m[5], size: size * scale, rawSize: size, kern, font, s: opStart, e: tk.e });
          break;
        }
      }
      ops = []; opStart = null;
    }
    return runs;
  }

  // ---------- Zeilen bilden ----------
  function lines(runs) {
    const ls = [];
    for (const r of runs) {
      if (!norm(r.text)) continue;
      let l = ls.find(l => Math.abs(l.y - r.y) < 1.5);
      if (!l) { l = { y: r.y, runs: [] }; ls.push(l); }
      l.runs.push(r);
    }
    ls.forEach(l => { l.runs.sort((a, b) => a.x - b.x); l.text = norm(l.runs.map(r => r.text).join(" ")); l.x = l.runs[0].x; });
    return ls.sort((a, b) => b.y - a.y);
  }

  // ---------- Hauptfunktion ----------
  async function generate(templateBytes, data) {
    const { PDFDocument, PDFName, PDFArray, PDFRef, StandardFonts, decodePDFRawStream } = L();
    const doc = await PDFDocument.load(templateBytes, { updateMetadata: false });
    const helv = await doc.embedFont(StandardFonts.Helvetica);
    const helvB = await doc.embedFont(StandardFonts.HelveticaBold);
    const ctx = doc.context;
    const report = { pages: doc.getPageCount(), header: 0, blocks: [] };
    const clean = (t) => Array.from(t).map(ch => { try { helv.encodeText(ch); return ch; } catch (e) { return ch === "–" || ch === "—" ? "-" : "?"; } }).join("");

    const kunde = clean(norm(data.apotheke) + (norm(data.ort) ? ", " + norm(data.ort) : ""));
    const block = [data.apotheke, data.inhaber, data.strasse, (norm(data.plz) + " " + norm(data.ort))].map(v => clean(norm(v)));

    doc.getPages().forEach((page, pi) => {
      const node = page.node;
      const fonts = node.Resources() && node.Resources().lookup(PDFName.of("Font"));
      const isBold = (fname) => {
        try { const f = fonts.lookup(PDFName.of(fname)); const bf = f.lookup(PDFName.of("BaseFont")).toString(); return /Bold|Black|Heavy/i.test(bf); } catch (e) { return false; }
      };
      // Content-Streams einsammeln
      let contents = node.get(PDFName.of("Contents"));
      let refs = [];
      if (contents instanceof PDFRef) { const obj = ctx.lookup(contents); if (obj instanceof PDFArray) refs = obj.asArray(); else refs = [contents]; }
      else if (contents instanceof PDFArray) refs = contents.asArray();
      if (!refs.length) return;
      const streams = refs.map(r => { const st = ctx.lookup(r); return latin1(decodePDFRawStream(st).decode()); });
      const allRuns = []; streams.forEach((s, si) => textRuns(s).forEach(r => { r.si = si; allRuns.push(r); }));
      const ls = lines(allRuns);
      const pageH = page.getHeight();
      const jobs = []; // {line, newText}

      // Kopfzeile: "Datum" und "Kunde"
      for (const l of ls) {
        if (l.y < pageH * 0.85) continue;
        const lab = norm(l.runs[0].text);
        if (lab === "Angebotsnummer") {
          jobs.push({ line: { runs: [l.runs[0]] }, text: "Kostenvoranschlag", maxW: 99 });
          if (l.runs.length > 1) jobs.push({ line: { runs: l.runs.slice(1) }, text: "" });
          report.angebotsnr = (report.angebotsnr || 0) + 1;
          continue;
        }
        if ((lab === "Datum" || lab === "Kunde") && l.runs.length > 1) {
          const val = { runs: l.runs.slice(1) }; val.x = val.runs[0].x; val.y = val.runs[0].y;
          jobs.push({ line: val, text: lab === "Datum" ? data.datum : kunde, maxW: 262 }); report.header++;
        }
      }
      // Angebotsnummer im Fließtext entfernen (z. B. Auftragserteilung "über QUO-… / IXOS.premium")
      const QUO = /\s*QUO-[A-Z0-9-]+(\s*\/\s*\d*)?\s*/;
      for (const l of ls) {
        if (l.y >= pageH * 0.85) continue;
        for (const r of l.runs) if (norm(r.text) === "Ihr persönliches IXOS-Angebot") { jobs.push({ line: { runs: [r] }, text: "Ihr persönlicher IXOS-Kostenvoranschlag", maxW: page.getWidth() - r.x - r.x }); report.titel = 1; }
        for (const r of l.runs) if (/^\s*Dieses Angebot ist/.test(r.text)) { jobs.push({ line: { runs: [r] }, text: clean(norm(r.text.replace("Dieses Angebot", "Dieser Kostenvoranschlag"))) }); report.fliesstext = (report.fliesstext || 0) + 1; }
        for (const r of l.runs) if (QUO.test(r.text)) { jobs.push({ line: { runs: [r] }, text: clean(norm(r.text.replace(QUO, " ").replace(/\bAngebot der Fa\./, "Kostenvoranschlag der Fa."))) }); report.fliesstext = (report.fliesstext || 0) + 1; }
      }
      // Adressblöcke nach "Für Ihre" und nach "zwischen" (AV-Vertrag)
      const pageText = ls.map(l => l.text).join("\n");
      ls.forEach((l, i) => {
        const isCover = l.text === "Für Ihre";
        const isAV = l.text === "zwischen" && /Auftragsverarbeitung/.test(pageText);
        if (!isCover && !isAV) return;
        const next = ls.slice(i + 1, i + 5);
        if (next.length < 4) return;
        const x0 = next[0].x;
        if (!next.every((n, k) => Math.abs(n.x - x0) < 2 && (k === 0 || next[k - 1].y - n.y < 30))) return;
        next.forEach((n, k) => jobs.push({ line: n, text: block[k] }));
        report.blocks.push({ page: pi + 1, art: isCover ? "Deckblatt" : "AV-Vertrag", alt: next.map(n => n.text) });
      });
      if (!jobs.length) return;

      // Alte Textoperationen an Ort und Stelle ersetzen (Ebenen-Reihenfolge und Clipping bleiben erhalten)
      const keyR = node.newFontDictionary("MAHelv", helv.ref).asString().slice(1);
      const keyB = node.newFontDictionary("MAHelvB", helvB.ref).asString().slice(1);
      const edits = streams.map(() => []);
      for (const j of jobs) {
        const runs = j.line.runs, r0 = runs[0];
        const bold = isBold(r0.font), f = bold ? helvB : helv;
        let sz = r0.rawSize;
        const maxW = j.maxW ? j.maxW / (r0.size / r0.rawSize) : 0;
        const kern = r0.kern || 0;
        const widthAt = (z) => f.widthOfTextAtSize(j.text, z) - (j.text.length - 1) * kern / 1000 * z;
        if (maxW && j.text) { const w = widthAt(sz); if (w > maxW) sz = sz * maxW / w; }
        let enc;
        if (!j.text) enc = "()";
        else if (kern) enc = "[" + Array.from(j.text).map(ch => f.encodeText(ch).toString()).join(" " + kern + " ") + "]";
        else enc = f.encodeText(j.text).toString();
        const restore = r0.font ? ` /${r0.font} ${r0.rawSize} Tf` : "";
        edits[r0.si].push({ s: r0.s, e: r0.e, rep: ` /${bold ? keyB : keyR} ${+sz.toFixed(3)} Tf ${enc} ${kern && j.text ? "TJ" : "Tj"}${restore} ` });
        for (const r of runs.slice(1)) edits[r.si].push({ s: r.s, e: r.e, rep: " " });
      }
      refs.forEach((r, si) => {
        if (!edits[si].length) return;
        let s = streams[si];
        for (const ed of edits[si].sort((a, b) => b.s - a.s)) s = s.slice(0, ed.s) + ed.rep + s.slice(ed.e);
        const ns = ctx.flateStream(toBytes(s));
        if (r instanceof PDFRef) ctx.assign(r, ns); else node.set(PDFName.of("Contents"), ctx.register(ns));
      });
    });
    report.ok = report.header > 0 && report.blocks.length > 0;
    const out = await doc.save();
    return { bytes: out, report };
  }

  function fileName(data) {
    const safe = (s) => norm(s).replace(/[\\/:*?"<>|]+/g, "-");
    return `Musterangebot ${safe(data.apotheke)} ${safe(data.inhaber)} ${safe(data.datum)}.pdf`;
  }

  root.Musterangebot = { generate, fileName, _textRuns: textRuns, _lines: lines };
})(typeof window !== "undefined" ? window : globalThis);
