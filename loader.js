// GitHub-dan ən son proqramı çəkir, tapılmasa yaddaşdakını, o da yoxdursa yerli versiyanı açır.
const URL_RAW = 'https://raw.githubusercontent.com/Aytac1999/Bank-t-snifat-proqram-e/main/Bank_tesnifat.html';
const st = document.getElementById('st'), fr = document.getElementById('f');
document.getElementById('loc').onclick = () => { location.href = 'local.html'; };
const V = chrome.runtime.getManifest().version;
function send(html) { const go = () => fr.contentWindow.postMessage({ html }, '*'); fr.contentWindow ? setTimeout(go, 150) : fr.addEventListener('load', go); }
(async () => {
  let html = null, from = '';
  try {
    const r = await fetch(URL_RAW + '?t=' + Date.now(), { cache: 'no-store' });
    if (r.ok) { html = await r.text(); from = 'GitHub-dan (ən son)'; chrome.storage.local.set({ lastHtml: html, lastTime: Date.now() }); }
  } catch (e) { }
  if (!html) { const s = await chrome.storage.local.get('lastHtml'); if (s.lastHtml) { html = s.lastHtml; from = 'yaddaşdan (internet yoxdur)'; } }
  if (!html || html.indexOf('<html') < 0) { location.href = 'local.html'; return; }
  st.textContent = 'Əlavə ' + V + ' · proqram ' + from;
  fr.addEventListener('load', () => fr.contentWindow.postMessage({ html }, '*'));
  if (fr.contentDocument && fr.contentDocument.readyState === 'complete') fr.contentWindow.postMessage({ html }, '*');
})();
