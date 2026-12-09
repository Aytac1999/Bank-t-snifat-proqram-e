(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const B = window.BT, X = window.XLSXIO, T = B.T;
  let accounts = []; // {file, acc, cur, kind, rows(raw), data(parsed), error}
  let aqtaInv = null, state = null;
  const fmt = n => (n || 0).toLocaleString('az', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function parseCsv(text) {
    const sep = (text.split('\n')[0].match(/;/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) { const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
      else if (ch === '"') q = true; else if (ch === sep) { row.push(cur); cur = ''; }
      else if (ch === '\n') { row.push(cur.replace(/\r$/, '')); rows.push(row); row = []; cur = ''; } else cur += ch; }
    if (cur || row.length) { row.push(cur); rows.push(row); } return rows;
  }
  async function addFiles(list) {
    for (const f of list) {
      try {
        let sheets;
        if (/\.csv$/i.test(f.name)) sheets = [{ name: 'CSV', rows: parseCsv(await f.text()) }];
        else sheets = await X.readXlsx(await f.arrayBuffer());
        const good = sheets.filter(s => B.findTable(s.rows));
        if (!good.length) { accounts.push({ file: f.name, acc: f.name, cur: B.guessCur(f.name), kind: B.guessKind(f.name), error: 'Cədvəl başlığı tapılmadı (Tarix, Məxaric, Mədaxil)' }); continue; }
        for (const s of good) { const nm = good.length > 1 ? f.name.replace(/\.\w+$/, '') + ' / ' + s.name : f.name.replace(/\.\w+$/, '');
          accounts.push({ file: f.name + '|' + s.name, acc: nm, cur: B.guessCur(nm), kind: B.guessKind(nm), rows: s.rows }); }
      } catch (e) { accounts.push({ file: f.name, acc: f.name, cur: 'AZN', kind: 'cari', error: String(e.message || e) }); }
    }
    renderFiles();
  }
  function renderFiles() {
    $('fl').innerHTML = accounts.length ? '<table><tr><th>Hesab (ad)</th><th>Valyuta</th><th>Növ</th><th></th></tr>' + accounts.map((a, i) =>
      `<tr><td><input type="text" size="42" value="${esc(a.acc)}" data-i="${i}" data-f="acc"> ${a.error ? '<span class="err">' + esc(a.error) + '</span>' : ''}</td>
      <td><select data-i="${i}" data-f="cur">${['AZN', 'EUR', 'USD'].map(c => `<option${a.cur === c ? ' selected' : ''}>${c}</option>`).join('')}</select></td>
      <td><select data-i="${i}" data-f="kind"><option value="cari"${a.kind === 'cari' ? ' selected' : ''}>Cari hesab</option><option value="kart"${a.kind === 'kart' ? ' selected' : ''}>Biznes kart</option></select></td>
      <td><button class="sec" data-del="${i}">Sil</button></td></tr>`).join('') + '</table>' : '';
    $('go').disabled = !accounts.some(a => !a.error);
  }
  $('fl').addEventListener('input', e => { const i = e.target.dataset.i; if (i !== undefined) accounts[i][e.target.dataset.f] = e.target.value; });
  $('fl').addEventListener('click', e => { if (e.target.dataset.del !== undefined) { accounts.splice(+e.target.dataset.del, 1); renderFiles(); } });
  $('drop').onclick = () => $('files').click();
  $('files').onchange = e => { addFiles([...e.target.files]); e.target.value = ''; };
  ['dragover', 'dragenter'].forEach(ev => $('drop').addEventListener(ev, e => { e.preventDefault(); $('drop').classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => $('drop').addEventListener(ev, e => { e.preventDefault(); $('drop').classList.remove('over'); }));
  $('drop').addEventListener('drop', e => addFiles([...e.dataTransfer.files]));
  $('aqta').onchange = async e => { const f = e.target.files[0]; if (!f) { aqtaInv = null; return; } const sh = await X.readXlsx(await f.arrayBuffer()); aqtaInv = []; sh.forEach(s => aqtaInv.push(...B.readAqta(s.rows))); $('aqtaMsg').textContent = aqtaInv.length + ' faktura oxundu'; };

  // AMB məzənnəsi
  const rateCache = {}; let eurTable = null; // {isoDate: rate}
  $('eurTable').onchange = async e => { const f = e.target.files[0]; if (!f) { eurTable = null; return; } const sh = await X.readXlsx(await f.arrayBuffer()); eurTable = {}; sh.forEach(s => s.rows.forEach(r => { const d = B.pdate(r[0]); const v = B.pnum(r[1]); if (d && v > 0) eurTable[d] = v; })); $('eurMsg').textContent = Object.keys(eurTable).length + ' gün oxundu'; };
  function fromTable(cur, isoDate) { if (cur !== 'EUR' || !eurTable) return 0; let d = new Date(isoDate + 'T12:00:00Z'); for (let k = 0; k < 15; k++) { const i = d.toISOString().slice(0, 10); if (eurTable[i]) return eurTable[i]; d = new Date(d.getTime() - 86400000); } return 0; }
  async function getRate(cur, isoDate) {
    if (cur === 'AZN') return 1; if (cur === 'USD' && eurTable) return 1.70; const tv = fromTable(cur, isoDate); if (tv) return tv; const key = cur + '|' + isoDate; if (rateCache[key]) return rateCache[key];
    const st = (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) ? chrome.storage.local : null;
    if (st) { const o = await st.get('amb_' + key); if (o['amb_' + key]) return (rateCache[key] = o['amb_' + key]); }
    let d = new Date(isoDate + 'T12:00:00Z');
    for (let k = 0; k < 8; k++) {
      const dd = String(d.getUTCDate()).padStart(2, '0'), mm = String(d.getUTCMonth() + 1).padStart(2, '0');
      try { const r = await fetch(`https://www.cbar.az/currencies/${dd}.${mm}.${d.getUTCFullYear()}.xml`); if (r.ok) { const x = new DOMParser().parseFromString(await r.text(), 'text/xml'); const v = x.querySelector(`Valute[Code="${cur}"] Value`); if (v) { const val = parseFloat(v.textContent); if (val > 0) { rateCache[key] = val; if (st) st.set({ ['amb_' + key]: val }); return val; } } } } catch (e) { }
      d = new Date(d.getTime() - 86400000);
    }
    return cur === 'USD' ? 1.70 : 0; // USD üçün 1.70, avro tapılmasa 0 (xəbərdarlıq)
  }

  $('go').onclick = async () => {
    $('go').disabled = true; $('st').textContent = 'Oxunur...';
    let all = []; const used = accounts.filter(a => !a.error);
    for (const a of used) { const rd = B.readStatement(a.rows, { file: a.file, acc: a.acc, cur: a.cur, kind: a.kind }); all = all.concat(rd.rows); }
    const f = $('from').value.trim(), t = $('to').value.trim(); if (f) all = all.filter(r => r.date >= f); if (t) all = all.filter(r => r.date <= t);
    $('st').textContent = 'Təsnif olunur...';
    const ex = B.runAll(all); let aq = null;
    if (aqtaInv) aq = B.matchAqta(all, aqtaInv.map(x => ({ ...x, used: false })));
    // yenidən hesablararası/AQTA-dan sonra komissiya sayı dəyişmir; məzənnələr:
    const need = B.neededRates(all), rates = {}; let missing = 0;
    for (let i = 0; i < need.length; i++) { $('st').textContent = `AMB məzənnələri: ${i + 1}/${need.length}`; const [c, d] = need[i].split('|'); rates[need[i]] = await getRate(c, d); if (!rates[need[i]]) missing++; }
    const sum = B.summarize(all, (c, d) => rates[c + '|' + d] || 0);
    state = { all, ex, aq, sum, missing, rates };
    $('st').textContent = missing ? `Diqqət: ${missing} gün üçün avro məzənnəsi tapılmadı` : ''; $('go').disabled = false; show();
  };

  const months = sum => [...new Set([...Object.keys(sum.months), ...Object.keys(sum.fx), ...Object.keys(sum.cashtax)])].sort();
  function show() {
    const { all, ex, aq, sum } = state; $('res').style.display = '';
    const check = all.filter(r => r.cat === T.CHECK || r.conf === 'Aşağı');
    const fxT = Object.values(sum.fx).reduce((a, b) => a + b, 0), ctT = Object.values(sum.cashtax).reduce((a, b) => a + b, 0);
    $('cards').innerHTML = `<div><div class="muted">Bank komissiyası (AZN)</div><div class="big">${fmt(sum.total)}</div></div>
      <div><div class="muted">Valyuta kurs fərqi (ayrıca xərc)</div><div class="big">${fmt(fxT)}</div></div>
      <div><div class="muted">1% nağdlaşdırma vergisi</div><div class="big">${fmt(ctT)}</div></div>
      <div><div class="muted">Hesablar arası cütlər</div><div class="big">${ex.links.length}</div></div>
      <div><div class="muted">Yoxlanmalı sətirlər</div><div class="big">${check.length}</div></div>
      <div><div class="muted">Təyinatda gizli komissiya?</div><div class="big">${ex.hidden.length}</div></div>`;
    const tabs = [['m', 'Aylar üzrə komissiya'], ['fx', 'Kurs fərqi'], ['own', 'Hesablar arası'], ['chk', 'Yoxlanmalı'], ['hid', 'Gizli komissiya'], ['aqta', 'AQTA'], ['all', 'Bütün sətirlər']];
    $('tabs').innerHTML = tabs.map(t => `<button data-t="${t[0]}">${t[1]}</button>`).join(''); tab('m');
  }
  $('tabs').addEventListener('click', e => { if (e.target.dataset.t) tab(e.target.dataset.t); });
  function tab(k) {
    [...$('tabs').children].forEach(b => b.classList.toggle('on', b.dataset.t === k));
    const { all, ex, aq, sum } = state; let h = '';
    if (k === 'm') {
      const ms = Object.keys(sum.months).sort();
      h = '<div class="scroll"><table><tr><th>Ay</th>' + sum.types.map(t => `<th class="n">${esc(t)}</th>`).join('') + '<th class="n">Cəmi</th></tr>' + ms.map(m => { const r = sum.months[m]; return `<tr><td>${m}</td>${sum.types.map(t => `<td class="n">${r[t] ? fmt(r[t]) : ''}</td>`).join('')}<td class="n"><b>${fmt(Object.values(r).reduce((a, b) => a + b, 0))}</b></td></tr>`; }).join('') + `<tr><td><b>Cəmi</b></td>${sum.types.map(t => `<td class="n"><b>${fmt(ms.reduce((a, m) => a + (sum.months[m][t] || 0), 0))}</b></td>`).join('')}<td class="n"><b>${fmt(sum.total)}</b></td></tr></table></div><p class="muted">EUR/USD komissiyalar həmin günün AMB məzənnəsi ilə AZN-ə çevrilib.</p>`;
    } else if (k === 'fx') {
      const ms = [...new Set([...Object.keys(sum.fx), ...Object.keys(sum.cashtax)])].sort();
      h = '<table><tr><th>Ay</th><th class="n">Valyuta kurs fərqi</th><th class="n">1% nağdlaşdırma vergisi</th></tr>' + ms.map(m => `<tr><td>${m}</td><td class="n">${fmt(sum.fx[m])}</td><td class="n">${fmt(sum.cashtax[m])}</td></tr>`).join('') + '</table><p class="muted">Kurs fərqi: bankın "VALYUTA/NƏĞD KURS FƏRQI" sətirləri + valyuta satışında (dollar/avro öz manat hesabına çevriləndə) AMB məzənnəsi ilə bankın "AZN dəyəri" arasındakı fərq. Komissiyaya əlavə edilmir.</p>';
    } else if (k === 'own') {
      h = rowsTable(ex.links.map(l => ({ date: l.from.date, acc: l.from.acc + ' → ' + l.to.acc, amt: l.from.debit, cur: l.from.cur, note: (l.from.note || '') + (l.fee ? ' | fərq ' + l.fee : '') })), ['date', 'acc', 'amt', 'cur', 'note'], ['Tarix', 'Hesablar', 'Məbləğ', 'Val.', 'Qeyd']);
    } else if (k === 'chk') {
      h = rowsTable(all.filter(r => r.cat === T.CHECK || r.conf === 'Aşağı'), ['date', 'acc', 'purpose', 'debit', 'credit', 'cat', 'note'], ['Tarix', 'Hesab', 'Təyinat', 'Məxaric', 'Mədaxil', 'Kateqoriya', 'Qeyd']);
    } else if (k === 'hid') {
      h = ex.hidden.length ? rowsTable(ex.hidden.map(x => ({ date: x.row.date, acc: x.row.acc, purpose: x.row.purpose, debit: x.row.debit, comm: x.comm, why: x.why })), ['date', 'acc', 'purpose', 'debit', 'comm', 'why'], ['Tarix', 'Hesab', 'Təyinat', 'Məxaric', 'Komissiya?', 'Səbəb']) : '<p class="muted">Təyinat mətnində gizli komissiya tapılmadı.</p>';
    } else if (k === 'aqta') {
      if (!aq) h = '<p class="muted">AQTA çıxarışı yüklənməyib.</p>';
      else h = `<p>Uyğun gələn ödəniş: <b>${aq.matched.length}</b>. Ödənişi tapılmayan faktura: <b>${aq.unpaid.length}</b> (${fmt(aq.unpaid.reduce((a, x) => a + x.amt, 0))} AZN)</p>` +
        rowsTable(aq.matched.map(m => ({ date: m.row.date, acc: m.row.acc, debit: m.row.debit, inv: m.inv.map(x => x.no + ' (' + x.date + ': ' + x.amt + ')').join(', '), ins: m.inside || '' })), ['date', 'acc', 'debit', 'ins', 'inv'], ['Tarix', 'Hesab', 'Məbləğ', 'Daxildə komissiya', 'Fakturalar']) +
        '<h3>Ödənişi tapılmayan fakturalar</h3>' + rowsTable(aq.unpaid, ['date', 'no', 'amt'], ['Tarix', 'Faktura №', 'Məbləğ']);
    } else h = rowsTable(all, ['date', 'acc', 'cp', 'purpose', 'debit', 'credit', 'cur', 'cat', 'sub', 'conf', 'note'], ['Tarix', 'Hesab', 'Qarşı tərəf', 'Təyinat', 'Məxaric', 'Mədaxil', 'Val.', 'Kateqoriya', 'Alt kateqoriya', 'Əminlik', 'Qeyd']);
    $('view').innerHTML = h;
  }
  function rowsTable(rows, keys, heads) {
    const num = new Set(['debit', 'credit', 'amt', 'comm', 'ins']);
    return `<div class="scroll"><table><tr>${heads.map(h => `<th>${h}</th>`).join('')}</tr>` + rows.slice(0, 3000).map(r => `<tr class="${r.conf === 'Aşağı' ? 'low' : ''}">${keys.map(k => `<td class="${num.has(k) ? 'n' : ''}">${num.has(k) ? (r[k] ? fmt(r[k]) : '') : esc(r[k])}</td>`).join('')}</tr>`).join('') + '</table></div>' + (rows.length > 3000 ? '<p class="muted">İlk 3000 sətir göstərilir; hamısı Excel-dədir.</p>' : '');
  }

  $('dl').onclick = async () => {
    const { all, ex, aq, sum } = state; const sheets = [];
    sheets.push({ name: 'Təsnifat', widths: [11, 22, 24, 50, 12, 12, 6, 28, 28, 9, 50, 12, 12], rows: [['Tarix', 'Hesab', 'Qarşı tərəf', 'Təyinat', 'Məxaric', 'Mədaxil', 'Val.', 'Kateqoriya', 'Alt kateqoriya', 'Əminlik', 'Qeyd', 'Məxaric AZN', 'Ay'], ...all.map(r => [new Date(r.date + 'T00:00:00'), r.acc, r.cp, r.purpose, r.debit || '', r.credit || '', r.cur, r.cat, r.sub, r.conf, r.note, r.debit ? B.r2(r.azn || 0) : '', r.ym])] });
    const ms = Object.keys(sum.months).sort(); const mr = [['Ay', ...sum.types, 'Cəmi (AZN)', 'Kurs fərqi', '1% nağdlaşdırma vergisi']];
    ms.concat(Object.keys(sum.fx).concat(Object.keys(sum.cashtax)).filter(m => !ms.includes(m))).sort().filter((v, i, a) => a.indexOf(v) === i).forEach(m => { const r = sum.months[m] || {}; mr.push([m, ...sum.types.map(t => r[t] || ''), B.r2(Object.values(r).reduce((a, b) => a + b, 0)), sum.fx[m] || '', sum.cashtax[m] || '']); });
    const last = ['CƏMİ']; for (let c = 1; c < mr[0].length; c++) last.push(B.r2(mr.slice(1).reduce((a, r) => a + (+r[c] || 0), 0))); last.__bold = true; mr.push(last);
    sheets.push({ name: 'Komissiya aylar üzrə', widths: [10, ...Array(mr[0].length - 1).fill(18)], rows: mr });
    sheets.push({ name: 'Hesablar arası', widths: [11, 50, 12, 6, 70], rows: [['Tarix', 'Hesablar', 'Məbləğ', 'Val.', 'Qeyd'], ...ex.links.map(l => [new Date(l.from.date + 'T00:00:00'), l.from.acc + ' → ' + l.to.acc, l.from.debit, l.from.cur, (l.from.note || '') + (l.fee ? ' | fərq ' + l.fee : '')])] });
    sheets.push({ name: 'Yoxlanmalı', widths: [11, 22, 60, 12, 12, 28, 50], rows: [['Tarix', 'Hesab', 'Təyinat', 'Məxaric', 'Mədaxil', 'Kateqoriya', 'Qeyd'], ...all.filter(r => r.cat === T.CHECK || r.conf === 'Aşağı').map(r => [new Date(r.date + 'T00:00:00'), r.acc, r.purpose, r.debit || '', r.credit || '', r.cat, r.note])] });
    if (ex.hidden.length) sheets.push({ name: 'Gizli komissiya', widths: [11, 22, 60, 12, 12, 50], rows: [['Tarix', 'Hesab', 'Təyinat', 'Məxaric', 'Komissiya?', 'Səbəb'], ...ex.hidden.map(x => [new Date(x.row.date + 'T00:00:00'), x.row.acc, x.row.purpose, x.row.debit, x.comm, x.why])] });
    if (aq) { sheets.push({ name: 'AQTA uyğunluq', widths: [11, 22, 12, 14, 90], rows: [['Tarix', 'Hesab', 'Məbləğ', 'Daxildə komissiya', 'Fakturalar'], ...aq.matched.map(m => [new Date(m.row.date + 'T00:00:00'), m.row.acc, m.row.debit, m.inside || '', m.inv.map(x => x.no + ' (' + x.date + ': ' + x.amt + ')').join(', ')])] });
      sheets.push({ name: 'AQTA ödənişi tapılmayan', widths: [11, 30, 12], rows: [['Tarix', 'Faktura №', 'Məbləğ'], ...aq.unpaid.map(x => [new Date(x.date + 'T00:00:00'), x.no, x.amt])] }); }
    const data = await X.writeXlsx(sheets); const url = URL.createObjectURL(new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const a = document.createElement('a'); a.href = url; a.download = 'Bank_tesnifat.xlsx'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
})();
