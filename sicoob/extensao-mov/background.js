/*
 * Busca as planilhas da Movimentação de boletos no Sicoob, usando a aba do internet banking que já está logada.
 * Só consulta e exporta (o mesmo que clicar em Consultar e Exportar → XLSX). Não mexe em nenhum boleto.
 * Ações: 'status' (há aba do Sicoob logada?) e 'consulta' ({ tipo 1-5, de, ate, empresa? } → arquivo XLSX em base64).
 */
var MOV = 'https://ib.sicoob.com.br/sicoobnet/pages/cobranca/boleto/movimentacao.xhtml';

async function abaSicoob() {
  var abas = await chrome.tabs.query({ url: 'https://ib.sicoob.com.br/*' });
  // prefere a que já está na Movimentação; depois qualquer uma fora da tela de login
  abas.sort(function (a, b) { var pa = /movimentacao\.xhtml/.test(a.url) ? 0 : /#\/login/.test(a.url) ? 2 : 1, pb = /movimentacao\.xhtml/.test(b.url) ? 0 : /#\/login/.test(b.url) ? 2 : 1; return pa - pb; });
  return abas[0] || null;
}
function esperaCarregar(id, ms) {
  return new Promise(function (ok) {
    var fim = setTimeout(function () { chrome.tabs.onUpdated.removeListener(f); ok(); }, ms || 30000);
    function f(tid, info) { if (tid === id && info.status === 'complete') { clearTimeout(fim); chrome.tabs.onUpdated.removeListener(f); setTimeout(ok, 1500); } }
    chrome.tabs.onUpdated.addListener(f);
  });
}
async function situacao(aba) {
  var r = await chrome.scripting.executeScript({ target: { tabId: aba.id }, world: 'MAIN', func: function () {
    var t = (document.body ? document.body.innerText : '');
    if (/extensao-nao-instalada/.test(location.href) || /instalar a extens/i.test(t)) return 'semExtensaoSicoob';
    if (/#\/login/.test(location.href) || /Acesse o internet banking/i.test(t) || /QR Code/i.test(t) && !/Sair/.test(t)) return 'login';
    if (document.getElementById('idTipoConsulta')) return 'movimentacao';
    return 'logado';
  } });
  return r && r[0] && r[0].result;
}
async function preparar() {
  var aba = await abaSicoob();
  if (!aba) return { ok: false, motivo: 'aba', erro: 'Abra o Sicoob (ib.sicoob.com.br) numa aba deste Chrome e entre pelo QR Code.' };
  var s = await situacao(aba);
  if (s === 'login') return { ok: false, motivo: 'login', erro: 'O Sicoob está na tela de login: entre pelo QR Code no celular.' };
  if (s === 'semExtensaoSicoob') return { ok: false, motivo: 'seguranca', erro: 'Este Chrome não tem a extensão de segurança do Sicoob. Use o Chrome em que você entra no Sicoob.' };
  if (s !== 'movimentacao') {
    await chrome.tabs.update(aba.id, { url: MOV });
    await esperaCarregar(aba.id, 30000);
    s = await situacao(aba);
    if (s !== 'movimentacao') return { ok: false, motivo: 'login', erro: 'Não consegui abrir Cobrança → Consulta → Movimentação. Confira se o Sicoob ainda está logado.' };
  }
  return { ok: true, aba: aba };
}

chrome.runtime.onMessage.addListener(function (msg, sender, responder) {
  if (!msg || (msg.acao !== 'status' && msg.acao !== 'consulta')) return false;
  (async function () {
    try {
      if (msg.acao === 'status') {
        var aba = await abaSicoob();
        if (!aba) return responder({ ok: true, aba: false, logado: false });
        var s = await situacao(aba);
        return responder({ ok: true, aba: true, logado: s === 'movimentacao' || s === 'logado', situacao: s });
      }
      var p = await preparar(); if (!p.ok) return responder(p);
      var r = await chrome.scripting.executeScript({ target: { tabId: p.aba.id }, world: 'MAIN', func: consultarExportar, args: [String(msg.tipo), msg.de, msg.ate, msg.empresa || ''] });
      var v = r && r[0] && r[0].result;
      responder(v || { ok: false, erro: 'O Sicoob não respondeu.' });
    } catch (e) { responder({ ok: false, erro: 'Não consegui usar a aba do Sicoob: ' + (e && e.message || e) }); }
  })();
  return true;
});

/* Roda dentro da aba da Movimentação (mesma origem, com o login da pessoa): preenche o filtro, clica em Consultar e exporta em XLSX. */
async function consultarExportar(tipo, de, ate, empresa) {
  var t0 = Date.now();
  // aba do Sicoob em segundo plano: o Chrome atrasa muito os relógios (setTimeout), então a espera é pelo aviso do próprio PrimeFaces
  // de que a consulta terminou (pfAjaxComplete), sem ficar perguntando de tempos em tempos.
  function ocioso() { return !(window.PrimeFaces && PrimeFaces.ajax && PrimeFaces.ajax.Queue && !PrimeFaces.ajax.Queue.isEmpty()); }
  function depoisDoAjax(acao, ms) {
    return new Promise(function (ok) {
      var feito = false, $j = window.jQuery || window.$;
      function fim(v) { if (feito) return; feito = true; if ($j) $j(document).off('pfAjaxComplete', aoTerminar); ok(v); }
      function aoTerminar() { if (ocioso()) Promise.resolve().then(function () { fim(true); }); }
      if ($j) $j(document).on('pfAjaxComplete', aoTerminar);
      acao();
      if (ocioso()) return fim(true); // a ação não disparou consulta ao servidor
      setTimeout(function () { fim(ocioso()); }, ms);
    });
  }
  async function espera() { /* compatibilidade */ }
  function el(id) { return document.getElementById(id); }
  function avisos() { return ['alertas:errosGerais', 'idPeriodoAlert', 'idCpfCnpjSacadoAlert'].map(function (i) { var e = el(i); return e ? e.innerText.trim() : ''; }).filter(Boolean).join(' '); }
  try {
    if (!el('idTipoConsulta')) return { ok: false, motivo: 'login', erro: 'A tela da Movimentação não está aberta (o Sicoob pode ter saído).' };
    if (empresa && el('idEmpresa')) {
      var op = Array.prototype.filter.call(el('idEmpresa').options, function (o) { return o.text.toUpperCase().indexOf(String(empresa).toUpperCase()) >= 0; })[0];
      if (!op) return { ok: false, erro: 'A empresa "' + empresa + '" não aparece no Sicoob.' };
      if (el('idEmpresa').value !== op.value) await depoisDoAjax(function () { el('idEmpresa').value = op.value; el('idEmpresa').dispatchEvent(new Event('change', { bubbles: true })); }, 60000);
    }
    var s = el('idTipoConsulta');
    if (s.value !== tipo) await depoisDoAjax(function () { s.value = tipo; s.dispatchEvent(new Event('change', { bubbles: true })); }, 60000);
    ['idCpfCnpjSacado', 'idNomePagador'].forEach(function (i) { if (el(i)) el(i).value = ''; });
    el('idDataEntradaInicio_input').value = de; el('idDataEntradaFim_input').value = ate;
    var terminou = await depoisDoAjax(function () { el('idBtnConsulta').click(); }, 240000);
    if (!terminou) return { ok: false, erro: 'O Sicoob demorou demais para responder à consulta.' };
    var tab = el('idTabelaMovimentacao'), pag = el('idTabelaMovimentacao_paginator_bottom');
    var nomeTipo = s.options[s.selectedIndex] ? s.options[s.selectedIndex].text : tipo;
    if (!tab) { var av = avisos(); return av && !/imagens do tipo/i.test(av) ? { ok: false, erro: 'O Sicoob avisou: ' + av } : { ok: true, vazio: true, tipoNome: nomeTipo, de: de, ate: ate, ms: Date.now() - t0 }; }
    var paginas = pag ? (pag.innerText.match(/de\s+(\d+)/) || [])[1] : '1';
    var f = document.getElementById('j_id_x') || s.form, fd = new FormData(f), bot = Array.prototype.filter.call(document.querySelectorAll('a'), function (a) { return /Exportar/.test(a.textContent) && /addSubmitParam/.test(a.getAttribute('onclick') || ''); })[0];
    if (!bot) return { ok: false, erro: 'Não achei o botão Exportar do Sicoob.' };
    fd.set('codTipoArquivo', '2'); fd.set(bot.id, bot.id); fd.set(f.id + '_SUBMIT', '1');
    var r = await fetch(f.action, { method: 'POST', body: fd, credentials: 'include' });
    var tipoArq = r.headers.get('content-type') || '', disp = r.headers.get('content-disposition') || '';
    if (!/spreadsheet|excel|octet/.test(tipoArq)) return { ok: false, motivo: 'login', erro: 'O Sicoob não devolveu a planilha (a sessão pode ter expirado).' };
    var u = new Uint8Array(await r.arrayBuffer()), b = '';
    for (var i = 0; i < u.length; i += 0x8000) b += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    var nome = (disp.match(/filename="?([^";]+)/) || [])[1] || ('sicoobnet-relatorio-movimentacao-' + tipo + '.xlsx');
    return { ok: true, nome: nome, b64: btoa(b), bytes: u.length, paginas: +paginas || 1, tipoNome: nomeTipo, de: de, ate: ate, ms: Date.now() - t0 };
  } catch (e) { return { ok: false, erro: String(e && e.message || e) }; }
}
