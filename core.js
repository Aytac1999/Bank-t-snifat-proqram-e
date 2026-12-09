(function (root) {
  'use strict';
  const norm = s => { if (s === null || s === undefined) return ''; s = String(s).replace(/[əƏıİ]/g, m => ({ 'ə': 'e', 'Ə': 'e', 'ı': 'i', 'İ': 'i' }[m])); return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim(); };
  const r2 = x => Math.round((x + Number.EPSILON) * 100) / 100;
  function pnum(v) {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    if (v === null || v === undefined || v === '') return 0;
    let s = String(v).replace(/[\s ]/g, '').replace(/[^\d.,\-]/g, ''); if (!s) return 0;
    const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
    if (lc >= 0 && ld >= 0) s = lc > ld ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (lc >= 0) s = /,\d{1,2}$/.test(s) ? s.replace(',', '.') : s.replace(/,/g, '');
    const n = parseFloat(s); return isNaN(n) ? 0 : n;
  }
  const iso = (y, m, d) => y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  function pdate(v) {
    if (typeof v === 'number' && v > 20000 && v < 80000) { const d = new Date(Math.round((v - 25569) * 86400000)); return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); }
    if (v instanceof Date) return iso(v.getFullYear(), v.getMonth() + 1, v.getDate());
    if (typeof v === 'string') {
      let m = /(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})/.exec(v); if (m) return iso(+m[3], +m[2], +m[1]);
      m = /(\d{4})-(\d{2})-(\d{2})/.exec(v); if (m) return iso(+m[1], +m[2], +m[3]);
    }
    return null;
  }
  const dayNum = s => Math.round(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 86400000);

  const HDR = {
    date: ['tarix', 'date'], debit: ['mexaric', 'debet', 'debit', 'cixis'], credit: ['medaxil', 'kredit', 'credit', 'daxilolma', 'giris'],
    bal: ['qaliq', 'balance'], purpose: ['teyinat', 'description', 'details', 'aciqlama', 'melumat', 'narrative', 'purpose', 'odenisin', 'tesvir'],
    cp: ['qarsi teref', 'alici', 'gonderen', 'benificiar', 'counterparty', 'muxbir', 'odeyen', 'eks hesab'], amount: ['mebleg', 'amount'], cur: ['valyuta', 'currency'], aznv: ['azn deyeri', 'azn ekvivalent', 'azn equivalent']
  };
  function findTable(rows) {
    for (let i = 0; i < Math.min(rows.length, 60); i++) {
      const cells = (rows[i] || []).map(norm); const cols = {};
      for (const role of ['date', 'debit', 'credit', 'bal', 'purpose', 'cp', 'amount', 'cur', 'aznv']) {
        const j = cells.findIndex((c, k) => c && Object.values(cols).indexOf(k) < 0 && HDR[role].some(h => c.includes(h)) && !(role === 'date' && /qiymet|vaxt/.test(c)));
        if (j >= 0) cols[role] = j;
      }
      if (cols.date !== undefined && ((cols.debit !== undefined && cols.credit !== undefined) || cols.amount !== undefined)) return { hdr: i, cols };
    }
    return null;
  }
  function guessCur(name) { const n = String(name).toUpperCase(); if (/\bEUR\b|EUR/.test(n)) return 'EUR'; if (/USD/.test(n)) return 'USD'; return 'AZN'; }
  function guessKind(name) { return /kart|card/i.test(name) ? 'kart' : 'cari'; }

  function readStatement(rows, meta) {
    const tb = findTable(rows); if (!tb) return { rows: [], error: 'Başlıq sətri tapılmadı (Tarix / Məxaric / Mədaxil)' };
    const c = tb.cols, out = [];
    for (let i = tb.hdr + 1; i < rows.length; i++) {
      const r = rows[i] || []; const d = pdate(r[c.date]); if (!d) continue;
      let debit = 0, credit = 0;
      if (c.debit !== undefined) { debit = Math.abs(pnum(r[c.debit])); credit = Math.abs(pnum(r[c.credit])); }
      else { const a = pnum(r[c.amount]); if (a < 0) debit = -a; else credit = a; }
      if (!debit && !credit) continue;
      let rcur = meta.cur; if (c.cur !== undefined) { const v = String(r[c.cur] || '').trim().toUpperCase(); if (/^(AZN|EUR|USD)$/.test(v)) rcur = v; }
      const aznv = c.aznv !== undefined ? Math.abs(pnum(r[c.aznv]) || 0) : 0;
      out.push({ file: meta.file, acc: meta.acc, cur: rcur, acur: meta.cur, aznv, kind: meta.kind, line: i + 1, date: d, ym: d.slice(0, 7),
        cp: c.cp !== undefined ? String(r[c.cp] || '') : '', purpose: c.purpose !== undefined ? String(r[c.purpose] || '') : '',
        debit, credit, bal: c.bal !== undefined ? pnum(r[c.bal]) : null, cat: '', sub: '', comm: false, conf: '', note: '' });
    }
    return { rows: out };
  }

  const T = { FX: 'Valyuta/nağd kurs fərqi', OWN: 'Öz hesabları arası köçürmə', COMM: 'Bank xərcləri', CASHTAX: '1 faiz nağdlaşdırma vergisi', AQTA: 'AQTA', CUST: 'Gömrük və idxal', CONV: 'Konvertasiya', CHECK: 'Yoxlanmalı' };
  const set = (r, cat, sub, comm, conf, note) => { r.cat = cat; r.sub = sub || ''; r.comm = !!comm; r.conf = conf; if (note) r.note = note; };

  function commSub(t) {
    if (/kart sifaris/.test(t)) return 'Kart sifarişi (əmək haqqı)';
    if (/maas|emek haqq|salary/.test(t)) return 'Maaş ödəmə komissiyası';
    if (/konvertasiya|mubadile|conversion|valyuta alis/.test(t)) return 'Konvertasiya haqqı';
    if (/xarici|swift|sepa|foreign|international|beynelxalq|ourcharge|correspondent|intermediary/.test(t)) return 'Xarici köçürmə haqqı';
    if (/nagd/.test(t)) return 'Nağdlaşdırma komissiyası';
    if (/kart xidmet|card fee|kart haqq/.test(t)) return 'Kart xidmət haqqı';
    if (/surcharge|gpp|hop|hokumet odenis/.test(t)) return 'Əlavə haqq (HÖP/GPP)';
    return 'Köçürmə komissiyası';
  }

  function classifyOne(r) {
    const t = norm(r.purpose + ' ' + r.cp); const D = r.debit, C = r.credit;
    if (/kurs ferqi/.test(t)) return set(r, T.FX, 'Valyuta/nağd kurs fərqi', false, 'Yüksək');
    if (/nagdlashdirma vergisi|nagdlasdirma vergisi|tax_f_sahibkar/.test(t)) return set(r, T.CASHTAX, '', false, 'Yüksək', 'Nağdlaşdırmanın 1%-i, bank komissiyasına daxil deyil');
    // Apus / kart sətirləri
    if (/^rtl\./.test(norm(r.purpose))) {
      const m = /;\s*([\d.]+)\s*(azn|eur|usd)\s*;/.exec(norm(r.purpose));
      if (!m) { if (D && D <= 3) return set(r, T.COMM, 'Kart xidmət haqqı (aylıq)', true, 'Yüksək'); }
      else {
        const tok = parseFloat(m[1]); r.tok = tok;
        if (Math.abs(D - tok) < 0.011) { set(r, T.CUST, 'Apus kart ödənişi (təyinat göstərilməyib)', false, 'Orta'); r.cardMain = true; return; }
        if (D && D < tok * 0.06) return set(r, T.COMM, 'Kart əməliyyatı komissiyası', true, 'Yüksək');
      }
    }
    if (D && /sadelesdirilmis vergi|nagdlasdirma vergi|\bsp\b/.test(t)) return set(r, 'Sadələşdirilmiş vergi', '', false, 'Orta', 'Nağdlaşdırma 1%-dirsə 721, ayrıca ödənişdirsə 521.06');
    const commWord = /komissiya|commission|tarif|surcharge|\bfee\b|mubadile\w* (uzre )?xid\w* haqq|konvertasiya (uzre )?xid\w* haqq|konvertasiya haqq|kart sifaris|swift|bank xerc|\bkom tutulur|huquqi sh?exsl\w* .*kocurm|ule?ke xarici/.test(t);
    if (D && (commWord || (/xid+m*et haqq/.test(t) && D < 50 && !/aqta|gomruk|icare|sigorta|laborator/.test(t)))) return set(r, T.COMM, commSub(t), true, 'Yüksək');
    if (D && D <= 10 && /^az\d{2}[a-z]{4}\d+ hesablararasi transfer/.test(t)) return set(r, T.COMM, 'Köçürmə komissiyası', true, 'Orta', 'Hesablararası transfer mətni, kiçik məbləğ');
    if (/oz hesab|ozumun hesab|hesablar arasi|hesablararasi|own account|internal transfer|cari hesabdan.*kart|kartdan cari|biznes kart.*(kocurme|medaxil)|karta kocurme/.test(t)) return set(r, T.OWN, '', false, 'Orta');
    if (/konvertasiya|konvetasiya|valyuta alis|valyuta satis|currency (exchange|purchase)|\bfx\b/.test(t)) return set(r, T.CONV, '', false, 'Yüksək');
    if (/aqta|qida tehlukesizliyi|laboratoriya sinaq/.test(t)) return set(r, T.AQTA, '', false, 'Yüksək');
    if (D && /nagd (cixaris|pul)|nagdlasdirma|cek ile|\bcek\b/.test(t)) return set(r, 'Nağdlaşdırma', '', false, 'Orta');
    if (/gomruk|rusum|\bygb\b|customs|\bgb\b/.test(t)) return set(r, T.CUST, '', false, 'Orta');
    if (/issizlik/.test(t)) return set(r, 'İşsizlik sığortası', '', false, 'Yüksək');
    if (/dsmf|sosial sigorta|\bsedi\b|isedi/.test(t)) return set(r, 'DSMF / sosial sığorta', '', false, 'Yüksək');
    if (/icbari tibbi|\bits\b/.test(t)) return set(r, 'İcbari tibbi sığorta', '', false, 'Yüksək');
    if (/emek haqq|maas|salary/.test(t)) return set(r, 'Əmək haqqı', '', false, 'Orta');
    if (/\bedv\b|\bvat\b/.test(t) && D) return set(r, 'ƏDV ödənişi', '', false, 'Orta');
    if (/vergi|budce|dovlet|\btax\b/.test(t) && D) return set(r, 'Vergi ödənişi', '', false, 'Orta');
    if (/icare|anbar xidmet|rent\b/.test(t)) return set(r, 'İcarə haqqı', '', false, 'Orta');
    if (/daşima|dasima|logistika|konteyner|transport/.test(t)) return set(r, 'Daşınma xidməti', '', false, 'Orta');
    if (/tesisci|abdurehmanov|akif|\bborc\b|loan|mohkemlen/.test(t)) return set(r, C ? 'Təsisçi borcu / mədaxil' : 'Təsisçi borcunun qaytarılması', '', false, 'Orta', 'Müqavilə nömrəsi və şəxsi yoxlayın');
    if (/sigorta/.test(t)) return set(r, 'Sığorta ödənişi', '', false, 'Orta');
    if (r.cur !== 'AZN' && D) return set(r, 'Xarici təchizatçıya ödəniş/avans', '', false, 'Orta');
    if (C) return set(r, 'Debitordan daxilolma', 'Müştəri ödənişi (yoxlanmalı)', false, 'Aşağı');
    return set(r, T.CHECK, 'Məxaric (təsnif edilməyib)', false, 'Aşağı');
  }

  // Eyni təyinat təkrarlanan kiçik sətir = komissiya (məs. 6 AZN)
  function pairDupDesc(rows) {
    for (let i = 1; i < rows.length; i++) {
      let a = rows[i - 1], b = rows[i];
      if (a.file !== b.file || a.date !== b.date || !a.debit || !b.debit || a.comm || b.comm || !norm(a.purpose) || norm(a.purpose) !== norm(b.purpose)) continue;
      if (a.debit < b.debit) { const x = a; a = b; b = x; }
      if (b.debit < a.debit * 0.06 && b.debit < 50) set(b, T.COMM, 'Köçürmə komissiyası', true, 'Orta', 'Təyinat yanındakı sətirlə eynidir, məbləğ kiçikdir');
    }
  }
  // Nağd çıxarış günü 1% vergi / 0.5% komissiya
  function cashDay(rows) {
    for (const c of rows) if (c.cat === 'Nağdlaşdırma' && c.debit) {
      for (const x of rows) if (x.file === c.file && x.date === c.date && x !== c && x.debit) {
        const ratio = x.debit / c.debit;
        if (Math.abs(ratio - 0.01) < 0.0005 && /sadelesdirilmis|vergi|\bsp\b|nagd/.test(norm(x.purpose))) set(x, T.CASHTAX, '', false, 'Yüksək', 'Nağdlaşdırmanın 1%-i (721), bank komissiyasına daxil deyil');
        else if (Math.abs(ratio - 0.005) < 0.0003 && !x.comm) set(x, T.COMM, 'Nağdlaşdırma komissiyası', true, 'Yüksək');
      }
    }
  }

  // Hesablar arası: bir hesabın məxarici = digər hesabın mədaxili
  function crossAccount(rows, opts) {
    const tol = (opts && opts.dayTol) || 3; const links = [];
    const deb = rows.filter(r => r.debit && !r.comm && r.cat !== T.FX && r.cat !== T.CASHTAX);
    const cred = rows.filter(r => r.credit);
    const used = new Set();
    const hint = r => /hesab|kart|karta|own|ozum|mohkemlen|cari/.test(norm(r.purpose + ' ' + r.cp));
    for (const pass of [0, 1]) for (const d of deb) {
      if (used.has(d)) continue; let best = null, bd = 99;
      for (const c of cred) {
        if (used.has(c) || c.acc === d.acc || c.cur !== d.cur) continue;
        const diff = d.debit - c.credit; const ok = pass === 0 ? Math.abs(diff) < 0.011 : (diff > 0.011 && diff / d.debit <= 0.06 && (d.kind === 'kart' || c.kind === 'kart') && (hint(d) || hint(c)));
        if (!ok) continue; const dd = Math.abs(dayNum(c.date) - dayNum(d.date)); if (dd > tol) continue;
        if (dd < bd) { bd = dd; best = c; }
      }
      if (!best) continue;
      // kiçik məbləğlər üçün mətn işarəsi tələb et (təsadüfi üst-üstə düşməni azaltmaq)
      const strong = d.debit >= 100 || hint(d) || hint(best) || d.kind === 'kart' || best.kind === 'kart';
      used.add(d); used.add(best);
      const was = [d, best].filter(x => x.cat !== T.OWN && x.cat !== T.CHECK && x.cat !== 'Debitordan daxilolma').map(x => x.cat);
      const fee = pass === 1 ? r2(d.debit - best.credit) : 0;
      for (const x of [d, best]) {
        if (!strong) { x.note = (x.note ? x.note + '; ' : '') + 'Digər hesabda eyni məbləğ var (' + (x === d ? best.acc : d.acc) + ', ' + (x === d ? best.date : d.date) + ') – hesablar arası ola bilər'; x.conf = 'Aşağı'; continue; }
        const oldCat = x.cat; set(x, T.OWN, (x === d ? d.acc + ' → ' + best.acc : d.acc + ' → ' + best.acc), false, 'Yüksək',
          (was.length && oldCat !== T.OWN ? 'Əvvəl "' + oldCat + '" idi – təyinat səhv ola bilər; ' : '') + (fee ? 'Fərq ' + fee + ' ' + d.cur + ' (gizli komissiya ola bilər); ' : '') + 'Qarşı sətir: ' + (x === d ? best.acc + ' ' + best.date : d.acc + ' ' + d.date));
      }
      links.push({ from: d, to: best, fee });
    }
    return links;
  }

  // Təyinatın içində kiçik rəqəm (komissiya) axtar
  function hiddenCommission(rows) {
    const out = [];
    for (const r of rows) {
      if (!r.debit || r.comm || ![T.CUST, T.AQTA, T.CHECK, 'Xarici təchizatçıya ödəniş/avans', 'Debitordan daxilolma'].includes(r.cat)) continue;
      const nums = []; for (const m of String(r.purpose).matchAll(/(?<![\d.,])(\d{1,6}(?:[.,]\d{1,2})?)(?![\d.,]|\d)/g)) { const v = pnum(m[1]); if (v > 0 && v < r.debit && !/^\d{1,2}[.,]\d{1,2}[.,]\d{2,4}/.test(m[0])) nums.push(v); }
      let hit = null;
      for (const a of nums) { const b = r2(r.debit - a); if (b > 0 && b <= a * 0.06 && nums.some(x => Math.abs(x - b) < 0.011)) { hit = { pay: a, comm: b, why: 'Təyinatda həm ' + a + ', həm ' + b + ' var, cəmi = ' + r.debit }; break; } }
      if (!hit && /komis|\bfee\b|tarif|surcharge|\bkom\b/.test(norm(r.purpose))) for (const b of nums) if (b / r.debit <= 0.06) { hit = { pay: r2(r.debit - b), comm: b, why: 'Təyinatda kiçik məbləğ ' + b + ' komissiya sözü ilə' }; break; }
      if (hit) out.push({ row: r, ...hit });
    }
    return out;
  }

  // AQTA çıxarışı
  function readAqta(rows) {
    let h = -1, c = {};
    for (let i = 0; i < Math.min(rows.length, 30); i++) { const cells = (rows[i] || []).map(norm); const a = cells.findIndex(x => x.startsWith('tarix')), b = cells.findIndex(x => x.includes('umumi mebleg')); if (a >= 0 && b >= 0) { h = i; c = { d: a, a: b, n: cells.findIndex(x => x.includes('sened')) }; break; } }
    if (h < 0) return [];
    const out = []; for (let i = h + 1; i < rows.length; i++) { const r = rows[i] || []; const d = pdate(r[c.d]); if (!d) continue; const a = pnum(r[c.a]); if (a > 0) out.push({ date: d, no: c.n >= 0 ? String(r[c.n] || '') : '', amt: a, used: false }); }
    return out;
  }
  function subsetSum(items, target, tol) { const n = items.length; if (n > 16) return null; for (let k = 1; k <= n; k++) { const idx = []; const rec = (s, start, sum) => { if (idx.length === k) return Math.abs(sum - target) < tol; for (let i = start; i < n; i++) { idx.push(i); if (rec(s, i + 1, sum + items[i].amt)) return true; idx.pop(); } return false; }; if (rec(0, 0, 0)) return idx.slice().map(i => items[i]); } return null; }
  function matchAqta(rows, inv) {
    const res = [];
    // kart ödənişləri
    for (const r of rows) if (r.cardMain && r.cat !== T.AQTA) {
      const dn = dayNum(r.date); const cand = inv.filter(x => !x.used && dn - dayNum(x.date) >= 0 && dn - dayNum(x.date) <= 5);
      const m = subsetSum(cand, r.debit, 0.011);
      if (m) { m.forEach(x => x.used = true); const was = r.cat; set(r, T.AQTA, 'AQTA (kartla ödəniş)', false, 'Yüksək', 'Əvvəl "' + was + '" idi; fakturalar: ' + m.map(x => x.no).join(', ')); res.push({ row: r, inv: m, inside: 0 }); }
      else { // komissiya məbləğin daxilindədir?
        const m2 = cand.length ? subsetSum(cand, r2(r.debit / 1.0), 99999) : null; void m2;
      }
    }
    // komissiyası daxildə olan ödənişlər (məbləğ = faktura cəmi + ≤3%)
    for (const r of rows) if ((r.cardMain || /hop|hokumet|apus/.test(norm(r.purpose))) && r.cat !== T.AQTA && r.debit) {
      const dn = dayNum(r.date); const cand = inv.filter(x => !x.used && dn - dayNum(x.date) >= 0 && dn - dayNum(x.date) <= 5);
      for (let k = 1; k <= Math.min(cand.length, 6); k++) { let found = null; const idx = []; const rec = st => { if (idx.length === k) { const s = idx.reduce((a, i) => a + cand[i].amt, 0); if (r.debit > s + 0.005 && r.debit <= s * 1.03) { found = idx.slice(); return true; } return false; } for (let i = st; i < cand.length; i++) { idx.push(i); if (rec(i + 1)) return true; idx.pop(); } return false; }; if (rec(0)) { const m = found.map(i => cand[i]); const s = m.reduce((a, x) => a + x.amt, 0); m.forEach(x => x.used = true); set(r, T.AQTA, 'AQTA (komissiya daxildə)', false, 'Orta', 'Faktura cəmi ' + r2(s) + ', komissiya daxildə: ' + r2(r.debit - s)); r.insideComm = r2(r.debit - s); res.push({ row: r, inv: m, inside: r.insideComm }); break; } }
    }
    // cari/digər hesabdan birbaşa AQTA ödənişləri (gün üzrə cəm)
    const byDay = {}; for (const r of rows) if (r.cat === T.AQTA && r.debit && !r.cardMain && !r.comm && !r.matchedAqta) { (byDay[r.date + '|' + r.acc] = byDay[r.date + '|' + r.acc] || []).push(r); }
    for (const k in byDay) { const arr = byDay[k]; const sum = r2(arr.reduce((a, x) => a + x.debit, 0)); const dn = dayNum(arr[0].date); const cand = inv.filter(x => !x.used && dn - dayNum(x.date) >= 0 && dn - dayNum(x.date) <= 5); const m = subsetSum(cand, sum, 0.011); if (m) { m.forEach(x => x.used = true); arr.forEach(x => x.matchedAqta = true); res.push({ row: arr[0], inv: m, inside: 0, group: arr.length }); } }
    return { matched: res, unpaid: inv.filter(x => !x.used) };
  }

  // Valyuta hesabından çıxan məbləğ ilə eyni gün AZN hesabına daxil olan "AZN dəyəri" üst-üstə düşürsə: öz konvertasiyasıdır
  function fxPairs(rows) {
    const cr = rows.filter(r => r.credit > 0 && r.acur === 'AZN');
    for (const r of rows) {
      if (!(r.acur && r.acur !== 'AZN' && r.aznv > 0 && r.debit > 0) || r.comm || r.cat === T.OWN || r.cat === T.CONV) continue;
      const m = cr.find(c => c.file !== r.file && !c.fxUsed && Math.abs(dayNum(c.date) - dayNum(r.date)) <= 1 && Math.abs(c.credit - r.aznv) < 0.011);
      if (m) { m.fxUsed = true; set(r, T.CONV, 'Valyuta satışı (öz hesabına)', false, 'Yüksək', 'Dollar/avro satılıb, manat öz hesabına daxil olub'); if (m.cat !== T.OWN) set(m, T.OWN, '', false, 'Yüksək', 'Valyuta satışından daxilolma'); }
    }
  }

  function runAll(rows, opts) {
    const byFile = {}; rows.forEach(r => (byFile[r.file] = byFile[r.file] || []).push(r));
    for (const f in byFile) { byFile[f].forEach(classifyOne); pairDupDesc(byFile[f]); cashDay(byFile[f]); }
    const links = crossAccount(rows, opts);
    fxPairs(rows);
    return { links, hidden: hiddenCommission(rows) };
  }

  function summarize(rows, rate) {
    const months = {}, types = new Set(); const fx = {}, cashtax = {}; let total = 0;
    for (const r of rows) {
      const amt = r.debit; const azn = r.cur === 'AZN' ? amt : r2(amt * rate(r.cur, r.date)); r.azn = azn;
      if (r.comm) { const m = months[r.ym] = months[r.ym] || {}; m[r.sub] = r2((m[r.sub] || 0) + azn); types.add(r.sub); total += azn; }
      else if (r.acur && r.acur !== 'AZN' && r.aznv > 0 && r.debit > 0 && (r.cat === T.OWN || r.cat === T.CONV)) { const d = r2(r.debit * rate(r.acur, r.date) - r.aznv); if (d > 0.004) { r.fxd = d; fx[r.ym] = r2((fx[r.ym] || 0) + d); } }
      else if (r.cat === T.FX) fx[r.ym] = r2((fx[r.ym] || 0) + azn);
      else if (r.cat === T.CASHTAX) cashtax[r.ym] = r2((cashtax[r.ym] || 0) + azn);
    }
    return { months, types: [...types].sort(), fx, cashtax, total: r2(total) };
  }
  const neededRates = rows => { const s = new Set(); rows.forEach(r => { if (r.cur !== 'AZN' && r.debit) s.add(r.cur + '|' + r.date); }); return [...s]; };

  root.BT = { norm, pnum, pdate, findTable, readStatement, guessCur, guessKind, runAll, readAqta, matchAqta, summarize, neededRates, T, r2, classifyOne };
  if (typeof module !== 'undefined') module.exports = root.BT;
})(typeof window !== 'undefined' ? window : globalThis);
