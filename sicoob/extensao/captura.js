/*
 * Roda dentro das páginas do Sicoob (mundo da própria página), desde o início.
 * Guarda as respostas da internet do próprio Sicoob que falam de boletos ("nosso número"),
 * para a extensão ler a lista de boletos mesmo que a tela mude de formato.
 * Só lê; não altera nada e não envia nada para fora.
 */
(function () {
  if (window.__wcSicoobCap) return;
  window.__wcSicoobCap = true;
  var guardadas = window.__wcSicoob = window.__wcSicoob || [];
  function guardar(url, texto) {
    try {
      if (!texto || texto.length > 4e6 || !/nosso/i.test(texto)) return;
      var t = texto.trim(); if (t[0] !== '{' && t[0] !== '[') return;
      guardadas.push({ url: String(url || '').slice(0, 300), quando: Date.now(), json: JSON.parse(t) });
      while (guardadas.length > 30) guardadas.shift();
    } catch (e) { /* não era JSON */ }
  }
  var f0 = window.fetch;
  if (f0) window.fetch = function () {
    var a = arguments;
    return f0.apply(this, a).then(function (r) {
      try { r.clone().text().then(function (t) { guardar(r.url || (a[0] && a[0].url) || a[0], t); }, function () {}); } catch (e) { /* nada */ }
      return r;
    });
  };
  var X = window.XMLHttpRequest && window.XMLHttpRequest.prototype;
  if (X) {
    var abrir = X.open, enviar = X.send;
    X.open = function (m, u) { this.__wcUrl = u; return abrir.apply(this, arguments); };
    X.send = function () {
      var x = this;
      x.addEventListener('load', function () { try { if (!x.responseType || x.responseType === 'text') guardar(x.__wcUrl, x.responseText); else if (x.responseType === 'json') guardar(x.__wcUrl, JSON.stringify(x.response)); } catch (e) { /* nada */ } });
      return enviar.apply(this, arguments);
    };
  }
})();
