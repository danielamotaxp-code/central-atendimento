/*
 * Ponte entre a página Verificação Sicoob (plataforma) e a extensão "Plataforma – Sicoob (planilhas)".
 * A página manda window.postMessage({ para: 'ext-sicoob-mov', acao, pedido, ... }) e recebe { de: 'ext-sicoob-mov', pedido, ... }.
 */
(function () {
  var CANAL = 'ext-sicoob-mov', VERSAO = chrome.runtime.getManifest().version;
  document.documentElement.setAttribute('data-' + CANAL, VERSAO);
  window.addEventListener('message', function (e) {
    if (e.source !== window || !e.data || e.data.para !== CANAL) return;
    var d = Object.assign({}, e.data); delete d.para;
    if (d.acao === 'versao') { window.postMessage({ de: CANAL, acao: 'versao', versao: VERSAO, pedido: d.pedido }, location.origin); return; }
    try {
      chrome.runtime.sendMessage(d, function (r) {
        var erro = chrome.runtime.lastError ? chrome.runtime.lastError.message : null;
        window.postMessage(Object.assign({ de: CANAL, pedido: d.pedido }, r || { ok: false, erro: erro || 'sem resposta da extensão' }), location.origin);
      });
    } catch (err) {
      window.postMessage({ de: CANAL, pedido: d.pedido, ok: false, erro: 'A extensão foi atualizada: recarregue a página (Ctrl+F5).' }, location.origin);
    }
  });
})();
