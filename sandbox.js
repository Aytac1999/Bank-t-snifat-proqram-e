window.addEventListener('message', e => { if (e.data && e.data.html) { document.open(); document.write(e.data.html); document.close(); } }, { once: true });
