/*
 * Wisecoop – Sicoob (service worker). Usado pelas duas extensões (Duplicados e Cancelados).
 * Usa a aba do Sicoob em que a pessoa JÁ FEZ O LOGIN (a extensão nunca digita senha).
 * Para cada pagador da lista, na tela Cobrança → Consulta → Boleto:
 *   escolhe a conta, preenche CPF/CNPJ do pagador e o período de vencimento, clica em Consultar
 *   e lê a lista de boletos (pela tela e, se houver, pela resposta do próprio Sicoob).
 * Só consulta: não clica em baixa, prorrogação nem nada que altere boletos.
 */
var SICOOB = 'https://ib.sicoob.com.br/';
// tela Cobrança → Consulta → Boleto (vista ao vivo em 10/12/2026: página própria, fora do menu Angular)
var CONSULTA = 'https://ib.sicoob.com.br/sicoobnet/pages/cobranca/boleto/consulta.xhtml';
var parar = false, rodando = false, abaBoa = null;

function abasSicoob() { return chrome.tabs.query({ url: ['https://*.sicoob.com.br/*'] }); }
function rodar(alvo, func, args) {
  return chrome.scripting.executeScript({ target: alvo, world: 'MAIN', func: func, args: args || [] });
}
function espera(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }

/* ======== funções que rodam DENTRO das páginas do Sicoob (cada uma precisa ser completa) ======== */

// estado de cada quadro da página: logado? a tela de consulta de boleto está aberta?
function sicoobEstado() {
  function N(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[:*]/g, '').replace(/\s+/g, ' ').trim(); }
  var txt = N(document.body ? document.body.innerText : '');
  var temCampo = /cpf\/cnpj pagador/.test(txt) && /nosso numero/.test(txt);
  var temBotao = Array.prototype.some.call(document.querySelectorAll('button,input[type=button],input[type=submit],a'), function (b) { return N(b.innerText || b.value) === 'consultar'; });
  var login = !!document.querySelector('input[type=password]');
  var contas = /lista de contas/.test(txt) && /acessar conta/.test(txt);
  return { url: location.href.slice(0, 200), topo: window === window.top, logado: contas || /\bola,/.test(txt) || /\boperador\b/.test(txt), contas: contas, login: login, form: temCampo && temBotao };
}

// na "Lista de contas" (logo depois do login), clica em "Acessar conta" na linha da conta pedida (ex.: 54.270-9)
function sicoobEntrarConta(conta) {
  function N(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); }
  function vis(e) { return !!(e && (e.offsetWidth || e.offsetHeight || e.getClientRects().length)); }
  var d = String(conta || '').replace(/\D/g, '');
  var bots = Array.prototype.filter.call(document.querySelectorAll('a,button,[role=button],div,span'), function (e) { return vis(e) && N(e.innerText) === 'acessar conta'; });
  bots.sort(function (a, b) { return a.querySelectorAll('*').length - b.querySelectorAll('*').length; });
  for (var i = 0; i < bots.length; i++) {
    var c = bots[i];
    for (var k = 0; k < 8 && c; k++) {
      c = c.parentElement; if (!c) break;
      var t = N(c.innerText), qtd = (t.match(/acessar conta/g) || []).length;
      if (qtd > 1) break; // passou da linha
      if (d && t.replace(/\D/g, '').indexOf(d) >= 0) { (bots[i].closest('a,button,[role=button]') || bots[i]).click(); return { ok: true }; }
    }
  }
  var busca = Array.prototype.find.call(document.querySelectorAll('input'), function (e) { return vis(e) && /buscar|pesquis/i.test(e.placeholder || ''); });
  return { ok: false, msg: 'Não achei a conta ' + conta + ' na lista de contas do Sicoob' + (busca ? ' (confira se ela aparece na lista).' : '.') };
}

// abre Cobrança → Consulta → Boleto pelo menu do topo
function sicoobIrParaBoleto() {
  function N(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[:*]/g, '').replace(/\s+/g, ' ').trim(); }
  function vis(e) { return !!(e && (e.offsetWidth || e.offsetHeight || e.getClientRects().length)); }
  function achar(t) {
    var lista = Array.prototype.filter.call(document.querySelectorAll('a,button,li,span,div,p'), function (e) { return vis(e) && N(e.innerText) === t; });
    lista.sort(function (a, b) { return a.querySelectorAll('*').length - b.querySelectorAll('*').length; });
    return lista[0] || null;
  }
  return new Promise(function (ok) {
    var c = achar('cobranca'); if (!c) return ok({ ok: false, msg: 'Não achei o menu Cobrança.' });
    c.click();
    var n = 0;
    (function tentar() {
      var b = achar('boleto');
      if (b) { b.click(); return ok({ ok: true }); }
      if (++n > 15) return ok({ ok: false, msg: 'Abri Cobrança, mas não achei Consulta → Boleto.' });
      setTimeout(tentar, 300);
    })();
  });
}

// consulta os boletos de UM pagador num período (roda no quadro que tem a tela de consulta)
function sicoobConsultar(p) {
  function N(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[:*º°]/g, '').replace(/\s+/g, ' ').trim(); }
  function vis(e) { return !!(e && (e.offsetWidth || e.offsetHeight || e.getClientRects().length)); }
  function dorme(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
  function dig(s) { return String(s || '').replace(/\D/g, ''); }
  function textoProprio(e) { var t = ''; e.childNodes.forEach(function (n) { if (n.nodeType === 3) t += n.textContent; }); return t; }
  function rotulos(teste) {
    var out = [];
    document.querySelectorAll('label,span,div,td,th,p,b,strong,legend').forEach(function (e) {
      if (!vis(e)) return;
      var t = N(textoProprio(e)); if (!t && !e.children.length) t = N(e.textContent);
      if (t && teste(t)) out.push(e);
    });
    return out;
  }
  function campos(teste, qtd) {
    var ls = rotulos(teste);
    for (var i = 0; i < ls.length; i++) {
      var l = ls[i];
      if (qtd === 1 && l.htmlFor) { var el = document.getElementById(l.htmlFor); if (el && vis(el)) return [el]; }
      var c = l;
      for (var k = 0; k < 4 && c; k++) {
        c = c.parentElement; if (!c) break;
        var ins = Array.prototype.filter.call(c.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]),select,textarea'), function (x) {
          return vis(x) && (l.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING);
        });
        if (ins.length >= qtd) return ins.slice(0, qtd);
      }
    }
    return null;
  }
  function botao(t) {
    return Array.prototype.filter.call(document.querySelectorAll('button,input[type=button],input[type=submit],a,span[role=button]'), function (b) { return vis(b) && N(b.innerText || b.value) === t && !b.disabled; })[0] || null;
  }
  function por(el, v) {
    if (!el) return false;
    if (el.tagName === 'SELECT') {
      var alvo = N(v), d = dig(v), op = Array.prototype.find.call(el.options, function (o) { return N(o.text) === alvo; })
        || Array.prototype.find.call(el.options, function (o) { return alvo && N(o.text).indexOf(alvo) >= 0; })
        || (d.length >= 4 ? Array.prototype.find.call(el.options, function (o) { return dig(o.text).indexOf(d) >= 0 || dig(o.value).indexOf(d) >= 0; }) : null);
      if (!op) return false;
      if (el.value !== op.value) { el.value = op.value; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }
      return true;
    }
    var set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    el.focus(); set.call(el, ''); el.dispatchEvent(new Event('input', { bubbles: true }));
    set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: '0' }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
    return true;
  }
  function carregando() {
    return Array.prototype.some.call(document.querySelectorAll('[class*=load],[class*=spinner],[class*=carregando],[class*=aguarde],[class*=blockUI],[class*=overlay]'), function (e) {
      return vis(e) && e.getBoundingClientRect().width > 20 && getComputedStyle(e).visibility !== 'hidden' && +getComputedStyle(e).opacity > 0.1;
    });
  }
  // ---- lista de boletos na tela ----
  function tabelas() {
    return Array.prototype.filter.call(document.querySelectorAll('table'), function (t) {
      if (!vis(t)) return false;
      var cab = t.querySelector('thead') || t.querySelector('tr'); return cab && /nosso/.test(N(cab.innerText));
    });
  }
  function cabecalhos(t) {
    var linha = t.querySelector('thead tr:last-child') || t.querySelector('tr');
    return Array.prototype.map.call(linha.querySelectorAll('th,td'), function (c) { return N(c.innerText); });
  }
  function qual(h) {
    if (/nosso/.test(h)) return 'nosso';
    if (/seu n/.test(h)) return 'seu';
    if (/venc/.test(h)) return 'venc';
    if (/situa|status|estado/.test(h)) return 'situacao';
    if (/cpf|cnpj|documento/.test(h)) return 'doc';
    if (/pagador|sacado|nome/.test(h)) return 'pagador';
    if (/emiss/.test(h)) return 'emissao';
    if (/pago|liquid|recebid/.test(h)) return 'pago';
    if (/valor/.test(h)) return 'valor';
    return '';
  }
  function lerTela() {
    var out = [];
    tabelas().forEach(function (t) {
      var cab = cabecalhos(t).map(qual), linhas = t.querySelectorAll('tbody tr');
      if (!linhas.length) linhas = Array.prototype.slice.call(t.querySelectorAll('tr'), 1);
      Array.prototype.forEach.call(linhas, function (tr) {
        var cel = tr.querySelectorAll('td'); if (cel.length < 2) return;
        var b = {}; cab.forEach(function (k, i) { if (k && cel[i] && !b[k]) b[k] = (cel[i].innerText || '').replace(/\s+/g, ' ').trim(); });
        if (b.nosso || b.valor) out.push(b);
      });
    });
    return out;
  }
  function assinatura() { return tabelas().map(function (t) { return t.innerText.length + ':' + t.innerText.slice(0, 400); }).join('|'); }
  function semResultado(txtAntes) {
    var agora = N(document.body.innerText), m = /(nenhum (registro|boleto|titulo|resultado)[^.]{0,40}|nao (foram |foi )?encontrad[^.]{0,40}|sem (registros|resultados|boletos))/.exec(agora);
    return m && txtAntes.indexOf(m[1]) < 0 ? m[1] : (m && Date.now() - inicio > 4000 ? m[1] : '');
  }
  function proxima(t) {
    var c = t; for (var k = 0; k < 5 && c; k++) c = c.parentElement || c;
    var cands = Array.prototype.filter.call((c || document).querySelectorAll('a,button,li,span'), function (e) {
      if (!vis(e)) return false;
      var r = N((e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '')), x = N(e.innerText);
      return /proxim|next|seguinte/.test(r) || x === '›' || x === '»' || x === '>' || x === 'proxima' || x === 'proximo';
    });
    var b = cands[0]; if (!b) return null;
    var desab = b.disabled || /disab|inativ/.test(N(b.className + ' ' + (b.parentElement ? b.parentElement.className : ''))) || b.getAttribute('aria-disabled') === 'true';
    return desab ? null : b;
  }
  // ---- lista de boletos pela resposta do Sicoob (quando houver) ----
  function lerRede(desde) {
    var achados = [];
    (window.__wcSicoob || []).forEach(function (r) {
      if (r.quando < desde) return;
      (function busca(o, prof) {
        if (!o || prof > 6) return;
        if (Array.isArray(o)) {
          if (o.length && o[0] && typeof o[0] === 'object' && Object.keys(o[0]).some(function (k) { return /nosso/i.test(k); })) { achados.push(o); return; }
          o.forEach(function (x) { busca(x, prof + 1); }); return;
        }
        if (typeof o === 'object') Object.keys(o).forEach(function (k) { busca(o[k], prof + 1); });
      })(r.json, 0);
    });
    if (!achados.length) return null;
    var out = [], vistos = {};
    achados.forEach(function (arr) {
      arr.forEach(function (o) {
        var b = {};
        Object.keys(o).forEach(function (k) {
          var v = o[k]; if (v == null || typeof v === 'object') return;
          var kk = k.toLowerCase();
          if (/nosso/.test(kk) && !b.nosso) b.nosso = String(v);
          else if (/seunum|seu_num|numerodocumento|seu/.test(kk) && !b.seu) b.seu = String(v);
          else if (/venc/.test(kk) && !b.venc) b.venc = String(v);
          else if (/situa|status|estado/.test(kk) && !b.situacao) b.situacao = String(v);
          else if (/cpf|cnpj|documentopagador|numerodocumentopagador/.test(kk) && !b.doc) b.doc = String(v);
          else if (/nome/.test(kk) && !b.pagador) b.pagador = String(v);
          else if (/emiss/.test(kk) && !b.emissao) b.emissao = String(v);
          else if (/valor(titulo|nominal|boleto|documento)?$/.test(kk) && !b.valor) b.valor = String(v);
          else if (/(valorpago|valorliquid|valorrecebid)/.test(kk) && !b.pago) b.pago = String(v);
        });
        if (b.nosso && !vistos[b.nosso]) { vistos[b.nosso] = 1; out.push(b); }
      });
    });
    return out;
  }

  var inicio = Date.now();
  return (async function () {
    // a tela de consulta não está à vista (ex.: ficou na lista do resultado): tenta voltar
    if (!campos(function (t) { return t === 'cpf/cnpj pagador'; }, 1)) {
      var v = botao('voltar') || botao('nova consulta'); if (v) { v.click(); await dorme(1200); }
    }
    var cpf = campos(function (t) { return t === 'cpf/cnpj pagador' || t === 'cpf/cnpj do pagador'; }, 1);
    if (!cpf) return { erro: 'tela', msg: 'A tela Cobrança → Consulta → Boleto não está aberta na aba do Sicoob.' };
    var limpar = botao('limpar'); if (limpar) { limpar.click(); await dorme(500); }
    if (p.conta) {
      var ct = campos(function (t) { return t === 'conta'; }, 1);
      if (ct && ct[0].tagName === 'SELECT' && !por(ct[0], p.conta)) {
        // a conta é de outra empresa da lista: troca a Empresa e espera o Sicoob atualizar as contas
        var emp = campos(function (t) { return t === 'empresa'; }, 1), achou = false;
        if (emp && emp[0].tagName === 'SELECT') {
          for (var ei = 0; ei < emp[0].options.length && !achou; ei++) {
            emp[0].value = emp[0].options[ei].value; emp[0].dispatchEvent(new Event('change', { bubbles: true }));
            await dorme(2500);
            ct = campos(function (t) { return t === 'conta'; }, 1);
            achou = !!(ct && por(ct[0], p.conta));
          }
        }
        if (!achou) return { erro: 'conta', msg: 'A conta ' + p.conta + ' não aparece na lista de contas da tela de consulta.' };
      }
      await dorme(300);
    }
    var ctr = campos(function (t) { return /^n.? ?contrato$/.test(t) || t === 'numero contrato' || t === 'contrato'; }, 1);
    if (ctr && ctr[0].tagName === 'SELECT' && (!ctr[0].value || /selecione/.test(N(ctr[0].options[ctr[0].selectedIndex] && ctr[0].options[ctr[0].selectedIndex].text)))) {
      var op = Array.prototype.find.call(ctr[0].options, function (o) { return o.value && !/selecione/.test(N(o.text)); });
      if (op) { ctr[0].value = op.value; ctr[0].dispatchEvent(new Event('change', { bubbles: true })); await dorme(300); }
    }
    ['nosso numero', 'seu numero', 'nome pagador'].forEach(function (r) { var c = campos(function (t) { return t === r; }, 1); if (c && c[0].value) por(c[0], ''); });
    var per = campos(function (t) { return t === 'periodo'; }, 1);
    if (per && per[0].tagName === 'SELECT') { por(per[0], 'data vencimento') || por(per[0], 'vencimento'); await dorme(400); }
    cpf = campos(function (t) { return t === 'cpf/cnpj pagador' || t === 'cpf/cnpj do pagador'; }, 1);
    por(cpf[0], p.doc);
    var datas = campos(function (t) { return t === 'data vencimento' || t === 'data de vencimento' || t === 'vencimento'; }, 2);
    if (!datas) return { erro: 'tela', msg: 'Não achei os campos de Data vencimento (de / até) na tela de consulta.' };
    por(datas[0], p.de); por(datas[1], p.ate);
    await dorme(250);
    var antes = N(document.body.innerText), sigAntes = assinatura(), desde = Date.now();
    var bt = botao('consultar'); if (!bt) return { erro: 'tela', msg: 'Não achei o botão Consultar.' };
    bt.click();
    var achou = false, viuCarregar = false, msgVazio = '';
    while (Date.now() - desde < 30000) {
      await dorme(350);
      if (carregando()) { viuCarregar = true; continue; }
      if (lerRede(desde)) { achou = true; break; }
      var sig = assinatura();
      if (sig && sig !== sigAntes) { await dorme(400); achou = true; break; }
      msgVazio = semResultado(antes); if (msgVazio) break;
      if ((viuCarregar || Date.now() - desde > 5000) && sig && Date.now() - desde > 2500) { achou = true; break; } // mesma lista de antes
      if (Date.now() - desde > 12000 && !sig) break;
    }
    if (!achou && !msgVazio) {
      var aviso = Array.prototype.filter.call(document.querySelectorAll('[class*=erro],[class*=error],[class*=alert],[role=alert],.toast,.mensagem'), vis).map(function (e) { return e.innerText.trim(); }).filter(Boolean).join(' | ').slice(0, 300);
      if (aviso && !/sucesso/i.test(aviso)) return { erro: 'sicoob', msg: 'O Sicoob respondeu: ' + aviso };
      if (document.querySelector('input[type=password]')) return { erro: 'login', msg: 'O login do Sicoob caiu.' };
      return { ok: true, boletos: [], fonte: 'vazio', nota: 'Nenhuma lista apareceu em 30 s.' };
    }
    var rede = lerRede(desde);
    var tela = lerTela(), paginas = 1, vistos = {};
    tela.forEach(function (b) { vistos[(b.nosso || '') + '|' + (b.valor || '')] = 1; });
    var tbs = tabelas();
    while (!rede && tbs.length && paginas < 40) {
      var prox = proxima(tbs[0]); if (!prox) break;
      var s0 = assinatura(); prox.click(); paginas++;
      var t0 = Date.now(); while (Date.now() - t0 < 10000 && (assinatura() === s0 || carregando())) await dorme(300);
      if (assinatura() === s0) break;
      var novos = lerTela().filter(function (b) { var k = (b.nosso || '') + '|' + (b.valor || ''); if (vistos[k]) return false; vistos[k] = 1; return true; });
      if (!novos.length) break;
      tela = tela.concat(novos); tbs = tabelas();
    }
    var lista = rede && rede.length >= tela.length ? rede : tela;
    return { ok: true, boletos: lista, fonte: rede && lista === rede ? 'rede' : 'tela', paginas: paginas };
  })().catch(function (e) { return { erro: 'rede', msg: e.message }; });
}

// diagnóstico (para ajustar a extensão se a tela do Sicoob for diferente): só nomes de campos e cabeçalhos
function sicoobDiagnostico() {
  function vis(e) { return !!(e && (e.offsetWidth || e.offsetHeight || e.getClientRects().length)); }
  var t = function (s) { return String(s || '').replace(/\s+/g, ' ').trim().slice(0, 60); };
  return {
    url: location.href.slice(0, 200), topo: window === window.top,
    rotulos: Array.prototype.filter.call(document.querySelectorAll('label'), vis).map(function (l) { return t(l.innerText); }).slice(0, 40),
    campos: Array.prototype.filter.call(document.querySelectorAll('input,select'), vis).map(function (e) { return e.tagName.toLowerCase() + (e.type ? ':' + e.type : '') + (e.id ? '#' + e.id : '') + (e.name ? '[' + e.name + ']' : ''); }).slice(0, 40),
    botoes: Array.prototype.filter.call(document.querySelectorAll('button,input[type=button],input[type=submit]'), vis).map(function (b) { return t(b.innerText || b.value); }).slice(0, 30),
    tabelas: Array.prototype.filter.call(document.querySelectorAll('table'), vis).map(function (x) { var c = x.querySelector('thead') || x.querySelector('tr'); return { cab: t(c ? c.innerText : ''), linhas: x.querySelectorAll('tbody tr').length }; }).slice(0, 10),
    respostas: (window.__wcSicoob || []).slice(-5).map(function (r) { return { url: r.url.replace(/\?.*/, ''), chaves: (function ch(o, p) { if (!o || p > 4) return []; if (Array.isArray(o)) return o.length ? ch(o[0], p + 1) : []; if (typeof o === 'object') return Object.keys(o).slice(0, 25).concat([].concat.apply([], Object.keys(o).map(function (k) { return typeof o[k] === 'object' ? ch(o[k], p + 1).map(function (x) { return k + '.' + x; }) : []; })).slice(0, 25)); return []; })(r.json, 0) }; })
  };
}

/* ======== achar a aba e o quadro certos ======== */
function estadoAbas() {
  return abasSicoob().then(function (abas) {
    if (!abas.length) return { aba: null };
    abas.sort(function (a, b) { return (b.id === abaBoa) - (a.id === abaBoa) || (b.active - a.active); });
    return abas.reduce(function (p, aba) {
      return p.then(function (melhor) {
        if (melhor && melhor.form) return melhor;
        return rodar({ tabId: aba.id, allFrames: true }, sicoobEstado).then(function (rs) {
          var est = { aba: aba, logado: false, login: false, form: false, frameId: null };
          (rs || []).forEach(function (r) { var x = r.result || {}; if (x.logado) est.logado = true; if (x.login) est.login = true; if (x.contas) est.contas = true; if (x.form && est.frameId == null) { est.form = true; est.frameId = r.frameId; } });
          if (est.form) est.logado = true;
          if (!melhor || (est.logado && !melhor.logado) || est.form) return est;
          return melhor;
        }, function (e) { return melhor || { aba: aba, erro: e.message }; });
      });
    }, Promise.resolve(null)).then(function (x) { if (x && x.aba && x.logado) abaBoa = x.aba.id; return x; });
  });
}

// abre a tela de consulta direto pelo endereço e espera ela aparecer (até 20 s)
function abrirConsulta(tabId) {
  return chrome.tabs.update(tabId, { url: CONSULTA }).then(function () {
    var t0 = Date.now();
    return (function esperar() {
      return espera(1200).then(estadoAbas).then(function (y) {
        if (y && y.form) return y;
        if (Date.now() - t0 > 20000) return y;
        return esperar();
      });
    })();
  });
}

/* ======== conversa com a plataforma ======== */
chrome.runtime.onConnect.addListener(function (porta) {
  if (porta.name !== 'sicoob') return;
  function enviar(m) { try { porta.postMessage(m); } catch (e) { /* a plataforma fechou */ } }
  function status() {
    return estadoAbas().then(function (x) {
      x = x || {};
      enviar({ acao: 'status', aba: !!x.aba, logado: !!x.logado, contas: !!x.contas && !x.form, login: !!x.login, form: !!x.form, erro: x.erro || '' });
      return x;
    }).catch(function (e) { enviar({ acao: 'status', aba: false, erro: e.message }); return {}; });
  }
  porta.onMessage.addListener(function (msg) {
    if (msg.acao === 'abrir') {
      abasSicoob().then(function (abas) {
        var a = abas.filter(function (x) { return x.id === abaBoa; })[0] || abas[0];
        if (a) return chrome.tabs.update(a.id, { active: true }).then(function () { return chrome.windows.update(a.windowId, { focused: true }); });
        return chrome.tabs.create({ url: SICOOB });
      }).then(function () { enviar({ acao: 'aberto' }); });
    } else if (msg.acao === 'verificar') {
      status();
    } else if (msg.acao === 'irParaBoleto') {
      estadoAbas().then(function (x) {
        if (!x || !x.aba) return enviar({ acao: 'tela', ok: false, msg: 'Abra o Sicoob e faça o login primeiro.' });
        if (x.form) return enviar({ acao: 'tela', ok: true });
        if (!x.logado) return enviar({ acao: 'tela', ok: false, msg: 'Faça o login no Sicoob primeiro.' });
        var conta = msg.conta || '';
        var passo1 = x.contas ? rodar({ tabId: x.aba.id, allFrames: true }, sicoobEntrarConta, [conta]).then(function (rs) {
          var ok = (rs || []).some(function (r) { return r.result && r.result.ok; });
          if (!ok) { var m = (rs || []).map(function (r) { return r.result && r.result.msg; }).filter(Boolean)[0]; throw new Error(m || 'Não consegui entrar na conta ' + conta + '.'); }
          return espera(5000);
        }) : Promise.resolve();
        return passo1.then(function () { return abrirConsulta(x.aba.id); }).then(function () {
          return status().then(function (y) { enviar({ acao: 'tela', ok: !!(y && y.form), msg: (y && y.form) ? '' : 'Não consegui abrir Cobrança → Consulta → Boleto. Abra pelo menu do Sicoob.' }); });
        });
      }).catch(function (e) { enviar({ acao: 'tela', ok: false, msg: e.message }); });
    } else if (msg.acao === 'diagnostico') {
      abasSicoob().then(function (abas) {
        return Promise.all(abas.map(function (a) { return rodar({ tabId: a.id, allFrames: true }, sicoobDiagnostico).then(function (rs) { return (rs || []).map(function (r) { return r.result; }); }, function (e) { return [{ erro: e.message }]; }); }));
      }).then(function (d) { enviar({ acao: 'diagnostico', dados: d, versao: chrome.runtime.getManifest().version }); });
    } else if (msg.acao === 'parar') {
      parar = true;
    } else if (msg.acao === 'consultar') {
      if (rodando) return enviar({ acao: 'erro', msg: 'Já há uma verificação em andamento nesta extensão.' });
      var lista = (msg.lista || []).slice(), conta = msg.conta || '';
      parar = false; rodando = true;
      estadoAbas().then(function (x) {
        if (!x || !x.aba) return enviar({ acao: 'fim', motivo: 'sem-aba' });
        if (!x.logado) return enviar({ acao: 'fim', motivo: 'login', parouEm: 0 });
        return (x.form ? Promise.resolve(x) : abrirConsulta(x.aba.id)).then(function (y) {
        if (!y || !y.form) return enviar({ acao: 'fim', motivo: 'tela', parouEm: 0 });
        x = y;
        var alvo = { tabId: x.aba.id, frameIds: [x.frameId] }, i = 0;
        function umaVez(it) { return rodar(alvo, sicoobConsultar, [{ doc: it.doc, de: it.de, ate: it.ate, conta: conta }]).then(function (r) { return r && r[0] && r[0].result; }); }
        function naAba(it) {
          return umaVez(it).catch(function () {
            // a página do Sicoob recarregou: acha de novo o quadro da consulta
            return espera(2000).then(estadoAbas).then(function (y) {
              if (!y || !y.logado) return { erro: 'login', msg: 'A aba do Sicoob saiu do login.' };
              if (!y.form) return { erro: 'tela', msg: 'A tela de consulta de boleto fechou na aba do Sicoob.' };
              alvo = { tabId: y.aba.id, frameIds: [y.frameId] }; return umaVez(it);
            });
          });
        }
        function proximo() {
          if (parar) return enviar({ acao: 'fim', motivo: 'parado', parouEm: i });
          if (i >= lista.length) return enviar({ acao: 'fim', motivo: 'ok' });
          var it = lista[i++];
          enviar({ acao: 'comecou', id: it.id, n: i, total: lista.length });
          return naAba(it).then(function (r) {
            r = r || { erro: 'rede', msg: 'Sem resposta da aba do Sicoob.' };
            if (r.erro === 'rede' || r.erro === 'tela') return espera(1500).then(function () { return naAba(it); }).then(function (r2) { return r2 || r; });
            return r;
          }).then(function (r) {
            enviar(Object.assign({ acao: 'item', id: it.id, n: i, total: lista.length }, r));
            if (r.erro === 'login') return enviar({ acao: 'fim', motivo: 'login', parouEm: i - 1 });
            if (r.erro === 'tela') return enviar({ acao: 'fim', motivo: 'tela', msg: r.msg, parouEm: i - 1 });
            if (r.erro === 'conta') return enviar({ acao: 'fim', motivo: 'conta', msg: r.msg, parouEm: i - 1 });
            return espera(400).then(proximo);
          });
        }
        return proximo();
        });
      }).catch(function (e) { enviar({ acao: 'fim', motivo: 'erro', msg: e.message }); })
        .then(function () { rodando = false; });
    }
  });
});
