// Kitabxanasız sadə XLSX oxuma/yazma (yalnız JSZip lazımdır)
(function (root) {
  'use strict';
  const Z = () => (typeof JSZip !== 'undefined' ? JSZip : require('jszip'));
  const unesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCharCode(parseInt(n, 16))).replace(/&amp;/g, '&');
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  const colIdx = ref => { const m = /^([A-Z]+)/.exec(ref)[1]; let n = 0; for (const ch of m) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  const colName = i => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

  async function readXlsx(data) {
    const zip = await Z().loadAsync(data);
    const txt = async p => { const f = zip.file(p); return f ? await f.async('string') : null; };
    const wbx = await txt('xl/workbook.xml'), rel = await txt('xl/_rels/workbook.xml.rels');
    const ss = [];
    const sst = await txt('xl/sharedStrings.xml');
    if (sst) for (const m of sst.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
      let t = ''; for (const x of m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) t += unesc(x[1]); ss.push(t);
    }
    const rels = {}; for (const m of rel.matchAll(/<Relationship\b[^>]*>/g)) {
      const id = /\bId="([^"]*)"/.exec(m[0]), tg = /\bTarget="([^"]*)"/.exec(m[0]); if (id && tg) rels[id[1]] = tg[1];
    }
    const sheets = [];
    for (const m of wbx.matchAll(/<sheet\b[^>]*>/g)) {
      const name = unesc(/\bname="([^"]*)"/.exec(m[0])[1]); const rid = /r:id="([^"]*)"/.exec(m[0])[1];
      let tg = rels[rid]; tg = tg.startsWith('/') ? tg.slice(1) : 'xl/' + tg;
      const xml = await txt(tg); if (!xml) continue;
      const rows = [];
      for (const rm of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
        const rn = /\br="(\d+)"/.exec(rm[0]); const ri = rn ? +rn[1] - 1 : rows.length; const arr = [];
        if (rm[1]) for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
          const at = cm[1]; const ref = /\br="([A-Z]+\d+)"/.exec(at); if (!ref) continue; const ci = colIdx(ref[1]);
          const t = (/\bt="([^"]*)"/.exec(at) || [])[1]; const body = cm[2] || ''; let v = '';
          const vm = /<v>([\s\S]*?)<\/v>/.exec(body);
          if (t === 's') v = vm ? ss[+vm[1]] : '';
          else if (t === 'inlineStr') { v = ''; for (const x of body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) v += unesc(x[1]); }
          else if (t === 'str' || t === 'e') v = vm ? unesc(vm[1]) : '';
          else if (t === 'b') v = vm ? vm[1] === '1' : '';
          else v = vm && vm[1] !== '' ? Number(vm[1]) : '';
          arr[ci] = v;
        }
        rows[ri] = arr;
      }
      for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
      sheets.push({ name, rows });
    }
    return sheets;
  }

  // sheets: [{name, rows:[[...]], widths:[..], header:true}]; Date obyekti də qəbul olunur
  async function writeXlsx(sheets) {
    const zip = new (Z())();
    zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>');
    zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
    zip.file('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + sheets.map((s, i) => `<sheet name="${esc(s.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>');
    zip.file('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') + '<Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
    // stil 0 normal, 1 başlıq (qalın, mavi fon, ağ yazı), 2 tarix, 3 qalın, 4 rəqəm 0.00
    zip.file('xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="DD.MM.YYYY"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1F4E78"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf fontId="2" applyFont="1"/><xf numFmtId="4" applyNumberFormat="1"/></cellXfs></styleSheet>');
    sheets.forEach((s, si) => {
      const widths = s.widths || [];
      let x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">';
      x += '<sheetViews><sheetView workbookViewId="0">' + (s.header !== false ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : '') + '</sheetView></sheetViews>';
      if (widths.length) x += '<cols>' + widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols>';
      x += '<sheetData>';
      s.rows.forEach((r, ri) => {
        x += `<row r="${ri + 1}">`;
        (r || []).forEach((v, ci) => {
          if (v === null || v === undefined || v === '') return; const ref = colName(ci) + (ri + 1);
          const bold = r.__bold;
          if (v instanceof Date) { const ser = Math.round(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate()) / 86400000) + 25569; x += `<c r="${ref}" s="2"><v>${ser}</v></c>`; }
          else if (typeof v === 'number') x += `<c r="${ref}" s="${bold ? 3 : 4}"><v>${v}</v></c>`;
          else x += `<c r="${ref}" t="inlineStr" s="${(s.header !== false && ri === 0) ? 1 : (bold ? 3 : 0)}"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
        });
        x += '</row>';
      });
      x += '</sheetData></worksheet>';
      zip.file(`xl/worksheets/sheet${si + 1}.xml`, x);
    });
    return await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  }
  root.XLSXIO = { readXlsx, writeXlsx };
  if (typeof module !== 'undefined') module.exports = root.XLSXIO;
})(typeof window !== 'undefined' ? window : globalThis);
