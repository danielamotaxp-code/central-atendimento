/*
 * Ponte entre a página Verificação Sicoob (plataforma) e a extensão.
 * Duas extensões usam este mesmo arquivo: "Duplicados" (canal ext-sicoob-dup) e "Cancelados" (canal ext-sicoob-canc).
 * A página manda window.postMessage({ para: canal, acao, ... }) e recebe { de: canal, ... }.
 */
(function () {
  var M = chrome.runtime.getManifest(), VERSAO = M.version;
  var CANAL = /cancelad/i.test(M.name) ? 'ext-sicoob-canc' : 'ext-sicoob-dup';
  document.documentElement.setAttribute('data-' + CANAL, VERSAO);
  var porta = null;
  function conectar() {
    if (porta) return porta;
    porta = chrome.runtime.connect({ name: 'sicoob' });
    porta.onMessage.addListener(function (m) { window.postMessage(Object.assign({ de: CANAL }, m), location.origin); });
    porta.onDisconnect.addListener(function () { porta = null; window.postMessage({ de: CANAL, acao: 'desconectou' }, location.origin); });
    return porta;
  }
  window.addEventListener('message', function (e) {
    if (e.source !== window || !e.data || e.data.para !== CANAL) return;
    if (e.data.acao === 'versao') { window.postMessage({ de: CANAL, acao: 'versao', versao: VERSAO }, location.origin); return; }
    var d = Object.assign({}, e.data); delete d.para;
    conectar().postMessage(d);
  });
})();
