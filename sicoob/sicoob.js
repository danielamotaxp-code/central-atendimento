/*
 * Verificação Sicoob (lado WattWise) — pedido da Daniela em 10/12/2026.
 * Duas abas, cada uma com a sua extensão do Chrome:
 *   Boletos duplicados  → extensão "Wisecoop – Sicoob Duplicados"  (canal ext-sicoob-dup)
 *   Boletos cancelados  → extensão "Wisecoop – Sicoob Cancelados"  (canal ext-sicoob-canc)
 * Fluxo: enviar a planilha (.xlsx, com o filtro que ela já tem) → criar a planilha no Google →
 *   a extensão consulta cada pagador no Sicoob (aba já logada) → o resultado vai para a planilha Google →
 *   nos boletos com problema, a equipe marca Regularizado / Não regularizado (na página ou na própria planilha).
 * Lista das verificações: central-atendimento-dados/verificacao-sicoob/registro.json (para toda a equipe).
 */
(function (raiz) {
  'use strict';

  /* =================== núcleo (sem tela; testável) =================== */
  var N = function (s) { return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); };
  var dig = function (s) { return String(s == null ? '' : s).replace(/\D/g, ''); };
  function numero(v) {
    if (typeof v === 'number') return v;
    var s = String(v == null ? '' : v).replace(/[^\d,.-]/g, '');
    if (!s) return NaN;
    if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
    return parseFloat(s);
  }
  function dataBR(v) {
    if (v == null || v === '') return '';
    if (typeof v === 'number' && v > 20000 && v < 80000) { var d = new Date(Math.round((v - 25569) * 864e5)); return p2(d.getUTCDate()) + '/' + p2(d.getUTCMonth() + 1) + '/' + d.getUTCFullYear(); }
    var s = String(v).trim(), m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    if (m) return m[3] + '/' + m[2] + '/' + m[1];
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/.exec(s);
    if (m) return p2(m[1]) + '/' + p2(m[2]) + '/' + (m[3].length === 2 ? '20' + m[3] : m[3]);
    return s;
  }
  function p2(n) { return ('0' + n).slice(-2); }
  function docPadrao(v) { var d = dig(v); if (!d) return ''; return d.length <= 11 ? ('00000000000' + d).slice(-11) : ('00000000000000' + d).slice(-14); }
  function fmtDoc(d) { d = docPadrao(d); return d.length === 11 ? d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') : d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5'); }
  function brl(n) { return isNaN(n) ? '' : n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); }
  // janela da consulta no Sicoob: 10 dias antes até 20 dias depois do vencimento do sistema
  // (o boleto pode ter sido emitido com outro vencimento — ex.: sistema 10/12, Sicoob 17/12 — e a fatura do mês seguinte fica de fora)
  function janela(venc) {
    var m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(venc); if (!m) return null;
    var d = Date.UTC(+m[3], +m[2] - 1, +m[1]), f = function (t) { var x = new Date(t); return p2(x.getUTCDate()) + '/' + p2(x.getUTCMonth() + 1) + '/' + x.getUTCFullYear(); };
    return { de: f(d - 10 * 864e5), ate: f(d + 20 * 864e5) };
  }
  function mesInteiro(venc) { var m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(venc); if (!m) return null; var ult = new Date(Date.UTC(+m[3], +m[2], 0)).getUTCDate(); return { de: '01/' + m[2] + '/' + m[3], ate: p2(ult) + '/' + m[2] + '/' + m[3] }; }

  // colunas da planilha do sistema (gateway) que a verificação usa
  var COLS = {
    cliente: function (h) { return h === 'cliente'; },
    instalacao: function (h) { return h === 'instalacao'; },
    mes: function (h) { return /^mes ref/.test(h); },
    doc: function (h) { return /^cpf/.test(h); },
    valor: function (h) { return h === 'valor do boleto'; },
    venc: function (h) { return /^data (de )?vencimento/.test(h); },
    status: function (h) { return h === 'status da fatura'; }
  };
  function mapaCols(cab) {
    var m = {}; cab.forEach(function (h, i) { var n = N(h); Object.keys(COLS).forEach(function (k) { if (m[k] == null && COLS[k](n)) m[k] = i; }); });
    return m;
  }

  // situação do boleto no Sicoob
  function categoria(sit) {
    var s = N(sit);
    if (/baixad|cancelad|exclu|devolvid|estornad|rejeitad/.test(s)) return 'baixado';
    if (/liquidad|pago|quitad|recebid|compensad/.test(s)) return 'pago';
    return 'aberto';
  }
  // compara os boletos do Sicoob (do pagador, no mês) com UMA fatura da planilha
  function classificar(tipo, fat, boletos, esperados) {
    var lista = (boletos || []).map(function (b) { return { nosso: b.nosso || '', venc: dataBR(b.venc), valor: numero(b.valor), situacao: b.situacao || '', cat: categoria(b.situacao) }; });
    var iguais = lista.filter(function (b) { return Math.abs(b.valor - fat.valor) < 0.01; }); // mesmo valor, na janela do vencimento
    var outros = lista.filter(function (b) { return iguais.indexOf(b) < 0; });
    var r = { iguais: iguais.length, nosso: iguais.map(function (b) { return b.nosso + (b.venc && b.venc !== fat.venc ? ' (venc. ' + b.venc + ')' : ''); }).join(', '), situacao: iguais.map(function (b) { return b.situacao || '—'; }).join(', '),
      outros: outros.map(function (b) { return b.venc + ' ' + brl(b.valor) + ' (' + (b.situacao || '—') + ')'; }).join('; ') };
    if (tipo === 'duplicados') {
      var ativos = iguais.filter(function (b) { return b.cat !== 'baixado'; }), pagos = iguais.filter(function (b) { return b.cat === 'pago'; }), max = Math.max(1, esperados || 1);
      if (ativos.length > max) { r.resultado = pagos.length > max ? 'Duplicado – pago mais de uma vez' : 'Duplicado'; r.nivel = 'ruim'; }
      else if (ativos.length) { r.resultado = 'Sem duplicidade'; r.nivel = 'ok'; }
      else if (iguais.length) { r.resultado = 'Só boleto baixado/cancelado'; r.nivel = 'meio'; }
      else { r.resultado = 'Não encontrado no Sicoob'; r.nivel = 'meio'; }
    } else {
      var abertos = iguais.filter(function (b) { return b.cat === 'aberto'; }), pg = iguais.filter(function (b) { return b.cat === 'pago'; });
      if (abertos.length) { r.resultado = 'NÃO cancelado no Sicoob (em aberto)'; r.nivel = 'ruim'; }
      else if (pg.length) { r.resultado = 'Pago no Sicoob'; r.nivel = 'meio'; }
      else if (iguais.length) { r.resultado = 'Cancelado no Sicoob ✓'; r.nivel = 'ok'; }
      else { r.resultado = 'Sem boleto no Sicoob ✓'; r.nivel = 'ok'; }
    }
    return r;
  }
  function nivelDe(res) {
    var s = N(res); if (!s) return '';
    if (/^duplicado|^nao cancelado|^divergente/.test(s)) return 'ruim';
    if (/^sem duplicidade|✓|^acima de r\$ 20/.test(s)) return 'ok';
    if (/^erro/.test(s)) return 'erro';
    return 'meio';
  }
  function precisaRegularizar(res) { var n = nivelDe(res); return n === 'ruim' || /^pago no sicoob/.test(N(res)); }

  // filtro: [{ col, tipo: 'valores', valores: [...] } | { col, tipo: 'menor', valor: 20 }]
  function passa(linha, filtros, cab) {
    return filtros.every(function (f) {
      var i = cab.indexOf(f.col); if (i < 0) return true;
      var v = linha[i];
      if (f.tipo === 'menor') return !isNaN(numero(v)) && numero(v) < f.valor;
      if (f.tipo === 'maior') return !isNaN(numero(v)) && numero(v) > f.valor;
      var t = v == null ? '' : String(v);
      return f.valores.some(function (x) { return x === t || (x === '(vazio)' && t === ''); });
    });
  }
  function textoFiltro(f) {
    if (f.tipo === 'menor') return f.col + ' abaixo de ' + brl(f.valor);
    if (f.tipo === 'maior') return f.col + ' acima de ' + brl(f.valor);
    return f.col + ' = ' + (f.valores.length > 3 ? f.valores.slice(0, 3).join(', ') + ' e mais ' + (f.valores.length - 3) : f.valores.join(', '));
  }

  // lê os filtros que a planilha do Excel já tem (tabela ou filtro da aba)
  async function filtrosDoExcel(bytes, cab, linhaCab) {
    if (!raiz.JSZip) return [];
    var zip = await raiz.JSZip.loadAsync(bytes), xmls = [];
    Object.keys(zip.files).forEach(function (n) { if (/^xl\/(tables\/table\d+|worksheets\/sheet1)\.xml$/.test(n)) xmls.push(n); });
    var out = [];
    for (var k = 0; k < xmls.length; k++) {
      var doc = new DOMParser().parseFromString(await zip.file(xmls[k]).async('string'), 'application/xml');
      var af = doc.getElementsByTagName('autoFilter')[0]; if (!af) continue;
      var ref = af.getAttribute('ref') || '', ini = /^([A-Z]+)/.exec(ref), c0 = ini ? colNum(ini[1]) : 0;
      Array.prototype.forEach.call(af.getElementsByTagName('filterColumn'), function (fc) {
        var col = cab[c0 + (+fc.getAttribute('colId'))]; if (!col) return;
        var vals = Array.prototype.map.call(fc.getElementsByTagName('filter'), function (f) { return f.getAttribute('val'); });
        if (fc.getElementsByTagName('filters')[0] && fc.getElementsByTagName('filters')[0].getAttribute('blank') === '1') vals.push('(vazio)');
        if (vals.length) out.push({ col: col, tipo: 'valores', valores: vals });
        Array.prototype.forEach.call(fc.getElementsByTagName('customFilter'), function (cf) {
          var op = cf.getAttribute('operator'), v = parseFloat(cf.getAttribute('val'));
          if (isNaN(v)) return;
          if (op === 'lessThan' || op === 'lessThanOrEqual') out.push({ col: col, tipo: 'menor', valor: v + (op === 'lessThanOrEqual' ? 0.001 : 0) });
          if (op === 'greaterThan' || op === 'greaterThanOrEqual') out.push({ col: col, tipo: 'maior', valor: v - (op === 'greaterThanOrEqual' ? 0.001 : 0) });
        });
      });
      if (out.length) break; // a tabela manda; o filtro da aba só se não houver tabela
    }
    return out;
  }
  function colNum(l) { var n = 0; for (var i = 0; i < l.length; i++) n = n * 26 + (l.charCodeAt(i) - 64); return n - 1; }
  function colLetra(n) { var s = ''; n++; while (n > 0) { var r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; }

  // lê o Excel: acha a linha de títulos (Cliente, CPF / CNPJ…) e devolve { cab, linhas }
  function lerExcel(bytes) {
    var wb = raiz.XLSX.read(bytes, { type: 'array' });
    for (var s = 0; s < wb.SheetNames.length; s++) {
      var m = raiz.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[s]], { header: 1, raw: true, defval: null, blankrows: false });
      for (var i = 0; i < Math.min(m.length, 15); i++) {
        var cab = (m[i] || []).map(function (c) { return c == null ? '' : String(c).trim(); }), mc = mapaCols(cab);
        if (mc.doc != null && mc.valor != null && mc.venc != null) {
          var linhas = m.slice(i + 1).filter(function (l) { return l && l.some(function (c) { return c != null && c !== ''; }); }).map(function (l) {
            var x = cab.map(function (_, j) { return l[j] == null ? '' : l[j]; });
            if (mc.venc != null) x[mc.venc] = dataBR(x[mc.venc]);
            if (mc.doc != null && x[mc.doc] !== '') x[mc.doc] = docPadrao(x[mc.doc]);
            return x;
          });
          return { aba: wb.SheetNames[s], cab: cab, linhaCab: i, linhas: linhas };
        }
      }
    }
    throw new Error('Não achei na planilha as colunas "CPF / CNPJ", "Valor do Boleto" e "Data Vencimento Boleto". Use a planilha de faturas do sistema (gateway).');
  }

  // colunas novas da planilha Google (antes das colunas do sistema)
  var NOVAS = ['Resultado Sicoob', 'Regularização', 'Observação', 'Boletos iguais no Sicoob', 'Faturas iguais no sistema', 'Nosso número (Sicoob)', 'Situação no Sicoob', 'Outros boletos do pagador (Sicoob)', 'Verificado em', 'Regularizado por', 'Chave (não alterar)'];
  var C = { res: 0, reg: 1, obs: 2, iguais: 3, esperados: 4, nosso: 5, sit: 6, outros: 7, quando: 8, por: 9, chave: 10 };
  var OPCOES_REG = ['Regularizado', 'Não regularizado', 'Não precisa regularizar'];
  var NAO_PRECISA = 'Não precisa regularizar';

  // monta as linhas da planilha Google a partir do Excel filtrado
  function montarLinhas(ex, filtros, sic, tipoV, quando) {
    var mc = mapaCols(ex.cab), sel = ex.linhas.filter(function (l) { return passa(l, filtros, ex.cab); });
    // quantas faturas (não canceladas) do sistema têm o mesmo pagador, vencimento e valor: é o número certo de boletos
    var conta = {};
    ex.linhas.forEach(function (l) { if (mc.status != null && N(l[mc.status]) === 'cancelado') return; var k = l[mc.doc] + '|' + l[mc.venc] + '|' + numero(l[mc.valor]).toFixed(2); conta[k] = (conta[k] || 0) + 1; });
    var usadas = {};
    var linhas = sel.map(function (l) {
      var base = [l[mc.instalacao], l[mc.mes], l[mc.venc], numero(l[mc.valor]).toFixed(2), l[mc.doc]].join('|'), ch = base;
      usadas[base] = (usadas[base] || 0) + 1; if (usadas[base] > 1) ch = base + '#' + usadas[base];
      var nova = NOVAS.map(function () { return ''; });
      nova[C.esperados] = conta[l[mc.doc] + '|' + l[mc.venc] + '|' + numero(l[mc.valor]).toFixed(2)] || 1;
      nova[C.chave] = ch;
      if (sic) preencher(nova, cruzar(tipoV, { cliente: l[mc.cliente], valor: numero(l[mc.valor]), venc: l[mc.venc], status: mc.status != null ? l[mc.status] : '' }, sic, nova[C.esperados]), quando);
      return nova.concat(l.map(function (v) { return v === null ? '' : v; }));
    });
    return { cab: NOVAS.concat(ex.cab), linhas: linhas };
  }

  function curto(t, n) { t = String(t || ''); return t.length > n ? t.slice(0, n - 1) + '…' : t; }
  // sem problema (sem duplicidade / cancelado / acima de R$ 20): a Regularização já sai "Não precisa regularizar".
  // Não mexe no que a equipe já marcou (Regularizado / Não regularizado).
  function preencher(nova, r, quando) {
    var atual = nova[C.reg] || '';
    if (nivelDe(r.resultado) === 'ok') { if (!atual || atual === NAO_PRECISA) nova[C.reg] = NAO_PRECISA; }
    else if (atual === NAO_PRECISA) nova[C.reg] = '';
    nova[C.res] = r.resultado; nova[C.iguais] = r.iguais; nova[C.nosso] = r.nosso; nova[C.sit] = r.situacao; nova[C.outros] = curto(r.outros, 400); nova[C.quando] = quando || ''; }

  // da planilha Google (valores lidos) para a lista de faturas da tela
  function faturasDaPlanilha(valores) {
    var cab = (valores[0] || []).map(String), mc = mapaCols(cab.slice(NOVAS.length)), o = NOVAS.length;
    var ic = {}; Object.keys(C).forEach(function (k) { ic[k] = cab.indexOf(NOVAS[C[k]]); if (ic[k] < 0) ic[k] = C[k]; });
    return valores.slice(1).map(function (l, i) {
      var g = function (j) { return j == null || j < 0 ? '' : (l[j] == null ? '' : String(l[j])); };
      return { linha: i + 2, chave: g(ic.chave), cliente: g(o + mc.cliente), inst: g(o + mc.instalacao), mes: g(o + mc.mes), doc: docPadrao(g(o + mc.doc)), venc: dataBR(g(o + mc.venc)),
        valor: numero(g(o + mc.valor)), status: mc.status != null ? g(o + mc.status) : '', esperados: +g(ic.esperados) || 1, resultado: g(ic.res), reg: g(ic.reg), obs: g(ic.obs), iguais: g(ic.iguais), nosso: g(ic.nosso), sit: g(ic.sit), outros: g(ic.outros), quando: g(ic.quando), por: g(ic.por) };
    }).filter(function (f) { return f.chave || f.doc; });
  }
  // consultas ao Sicoob: uma por pagador e mês de vencimento
  function grupos(faturas) {
    var g = {}, out = [];
    faturas.forEach(function (f) {
      var p = janela(f.venc); if (!f.doc || !p) return;
      var id = f.doc + '|' + p.de;
      if (!g[id]) { g[id] = { id: id, doc: f.doc, de: p.de, ate: p.ate, faturas: [] }; out.push(g[id]); }
      g[id].faturas.push(f);
    });
    return out;
  }

  /* ---- planilhas da Movimentação do Sicoob (Cobrança → Consulta → Movimentação → Exportar XLSX) ----
     Uma planilha por "Tipo consulta": Entrada, Liquidação e baixa, Vencido, A vencer, Prorrogação.
     Colunas (vistas em 10/12/2026): Sacado, Nosso Número, Seu Número, Entrada, Vencimento, Dt. Limite Pgto, Valor (R$);
     Liquidação e baixa vem em grupos ("58-LIQUIDAÇÃO - VIA COMPENSAÇÃO", "82-BAIXA - PEDIDO CEDENTE"…) com Dt. Liquid.
     O título e o cabeçalho se repetem a cada página. Não há CPF/CNPJ: o cruzamento é pelo nome do pagador + valor. */
  var TIPOS_MOV = { entrada: 'Entrada', liquidacao: 'Liquidação e baixa', vencido: 'Vencido', avencer: 'A vencer', prorrogacao: 'Prorrogação', protesto: 'Protesto / cartório' };
  function tipoMov(t) { t = N(t); if (/^entrada/.test(t)) return 'entrada'; if (/protest|cartori/.test(t)) return 'protesto'; if (/liquid|baixa/.test(t)) return 'liquidacao'; if (/^vencid/.test(t)) return 'vencido'; if (/a vencer/.test(t)) return 'avencer'; if (/prorrog/.test(t)) return 'prorrogacao'; if (/protest|cartori/.test(t)) return 'protesto'; return ''; }
  function lerMovimentacao(bytes, nomeArq) {
    var wb = raiz.XLSX.read(bytes, { type: 'array' }), m = raiz.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null, blankrows: false });
    var out = { arquivo: nomeArq || '', tipo: '', de: '', ate: '', conta: '', boletos: [] }, cab = null, grupo = '';
    var depois = function (l, rot) { var i = l.findIndex(function (c) { return N(c) === N(rot); }); if (i < 0) return null; for (var j = i + 1; j < l.length; j++) if (l[j] != null && l[j] !== '') return l[j]; return null; };
    m.forEach(function (l) {
      if (!l) return;
      var cel = l.filter(function (c) { return c != null && c !== ''; });
      if (!cel.length) return;
      if (!out.tipo && depois(l, 'Tipo Consulta:') != null) out.tipo = tipoMov(depois(l, 'Tipo Consulta:'));
      if (!out.de && depois(l, 'Data Inicial:') != null) out.de = dataBR(depois(l, 'Data Inicial:'));
      if (!out.ate && depois(l, 'Data Final:') != null) out.ate = dataBR(depois(l, 'Data Final:'));
      if (!out.conta && depois(l, 'Conta Corrente:') != null) out.conta = String(depois(l, 'Conta Corrente:'));
      if (N(l[1]) === 'sacado' || N(cel[0]) === 'sacado') { cab = {}; l.forEach(function (c, i) { if (c != null && c !== '') cab[N(c)] = i; }); return; }
      if (cel.length === 1 && typeof cel[0] === 'string' && /^\d+\s*-\s*\S/.test(cel[0].trim())) { grupo = cel[0].trim(); return; }
      if (!cab) return;
      var g = function (k) { return cab[k] == null ? null : l[cab[k]]; }, sac = g('sacado'), venc = dataBR(g('vencimento')), valor = numero(g('valor (r$)'));
      if (!sac || !/^\d{2}\/\d{2}\/\d{4}$/.test(venc) || isNaN(valor) || /^(total|ordenado|gerado)/.test(N(sac))) return;
      out.boletos.push({ sacado: String(sac).trim(), nosso: String(g('nosso numero') || '').trim(), seu: String(g('seu numero') || '').trim(), entrada: dataBR(g('entrada')), venc: venc, valor: valor, grupo: grupo, liq: dataBR(g('dt. liquid.')) });
    });
    if (!out.tipo) throw new Error((nomeArq || 'Arquivo') + ': não parece uma planilha da Movimentação do Sicoob (falta "Tipo Consulta").');
    return out;
  }
  function diaNum(d) { var m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(d || ''); return m ? Date.UTC(+m[3], +m[2] - 1, +m[1]) / 864e5 : NaN; }
  function nomeChave(s) { return N(s).replace(/[^a-z0-9 ]/g, ' ').replace(/\b(ltda|me|eireli|s a|sa|epp)\b/g, ' ').replace(/\s+/g, ' ').trim(); }
  function mesmoNome(a, b) { a = nomeChave(a); b = nomeChave(b); if (!a || !b) return false; return a === b || (b.length >= 12 && a.indexOf(b) === 0) || (a.length >= 12 && b.indexOf(a) === 0) || a.slice(0, 24) === b.slice(0, 24); }
  // junta as planilhas: lista de boletos (Entrada + os que só aparecem nas outras) com a situação de cada um
  function juntarSicoob(planilhas) {
    var porNosso = {}, lista = [];
    function pega(b) { var k = b.nosso || (b.sacado + '|' + b.valor + '|' + b.venc); if (!porNosso[k]) { porNosso[k] = Object.assign({ situacao: '', cat: 'desconhecida' }, b); lista.push(porNosso[k]); } return porNosso[k]; }
    var ordem = ['entrada', 'prorrogacao', 'avencer', 'vencido', 'protesto', 'liquidacao'];
    ordem.forEach(function (t) {
      planilhas.filter(function (p) { return p.tipo === t; }).forEach(function (p) {
        p.boletos.forEach(function (b) {
          var x = pega(b);
          if (t === 'prorrogacao') { x.prorrogado = b.venc; x.venc = b.venc; }
          if (t === 'avencer') { x.cat = 'aberto'; x.situacao = 'A vencer'; }
          if (t === 'vencido') { x.cat = 'aberto'; x.situacao = 'Vencido'; }
          if (t === 'protesto') { x.cat = 'protesto'; x.situacao = 'Em protesto'; }
          if (t === 'liquidacao') { var bx = /baixa/i.test(b.grupo) && !/liquid/i.test(b.grupo), pr = bx && /protest/i.test(b.grupo); x.cat = pr ? 'protesto' : bx ? 'baixado' : 'pago'; x.situacao = (b.grupo || (bx ? 'Baixa' : 'Liquidação')).replace(/^\d+\s*-\s*/, '').trim() + (b.liq ? ' em ' + b.liq : ''); }
        });
      });
    });
    var porValor = {};
    lista.forEach(function (b) { var k = b.valor.toFixed(2); (porValor[k] = porValor[k] || []).push(b); });
    return { lista: lista, porValor: porValor, tipos: planilhas.map(function (p) { return p.tipo; }) };
  }
  var JANELA_ANTES = 15, JANELA_DEPOIS = 25;
  // cruza UMA fatura do sistema com os boletos do Sicoob: mesmo pagador (nome) + mesmo valor, vencimento de 15 dias antes a 25 depois
  function cruzar(tipo, fat, sic, esperados) {
    var d0 = diaNum(fat.venc);
    var achados = (sic.porValor[fat.valor.toFixed(2)] || []).filter(function (b) { var d = diaNum(b.venc); return mesmoNome(fat.cliente, b.sacado) && (isNaN(d0) || (d >= d0 - JANELA_ANTES && d <= d0 + JANELA_DEPOIS)); });
    var bol = achados.map(function (b) { return { nosso: b.nosso, venc: b.venc, valor: b.valor, situacao: b.situacao || 'situação não encontrada nas planilhas', cat: b.cat }; });
    var r = { iguais: bol.length, nosso: bol.map(function (b) { return b.nosso + (b.venc !== fat.venc ? ' (venc. ' + b.venc + ')' : ''); }).join(', '), situacao: bol.map(function (b) { return b.situacao; }).join(', '), outros: '' };
    // outros boletos do mesmo pagador na janela, com outro valor
    var outros = sic.lista.filter(function (b) { var d = diaNum(b.venc); return achados.indexOf(b) < 0 && mesmoNome(fat.cliente, b.sacado) && d >= d0 - JANELA_ANTES && d <= d0 + JANELA_DEPOIS; });
    r.outros = outros.map(function (b) { return b.venc + ' ' + brl(b.valor) + ' (' + (b.situacao || 'situação ?') + ')'; }).join('; ');
    var pagos = bol.filter(function (b) { return b.cat === 'pago'; }), abertos = bol.filter(function (b) { return b.cat === 'aberto' || b.cat === 'protesto'; }), desc = bol.filter(function (b) { return b.cat === 'desconhecida'; }), max = Math.max(1, esperados || 1);
    if (tipo === 'situacao') {
      // situação do boleto no Sicoob, comparada com o status da fatura no sistema
      var prot = bol.filter(function (b) { return b.cat === 'protesto'; }), venc = bol.filter(function (b) { return b.cat === 'aberto' && /vencid/i.test(b.situacao); }),
        avenc = bol.filter(function (b) { return b.cat === 'aberto' && !/vencid/i.test(b.situacao); }), bxd = bol.filter(function (b) { return b.cat === 'baixado'; });
      var sitS = pagos.length ? 'quitado' : prot.length ? 'protesto' : venc.length ? 'vencido' : avenc.length ? 'aberto' : desc.length ? '' : bxd.length ? 'baixado' : 'nenhum';
      var st = N(fat.status), sisPago = !/aguard|cancel/.test(st) && /\bpag|quitad|liquidad|recebid/.test(st), sisAberto = /venc|aguard|abert|pendent|atras/.test(st), sisTxt = fat.status ? '"' + fat.status + '"' : 'sem status';
      if (sitS === 'quitado' && !sisPago && st) { r.resultado = 'Divergente: quitado no Sicoob, no sistema está ' + sisTxt; r.nivel = 'ruim'; }
      else if ((sitS === 'vencido' || sitS === 'aberto' || sitS === 'protesto') && sisPago) { r.resultado = 'Divergente: ' + (sitS === 'protesto' ? 'em protesto' : sitS === 'vencido' ? 'vencido' : 'em aberto') + ' no Sicoob, no sistema está ' + sisTxt; r.nivel = 'ruim'; }
      else if (sitS === 'quitado') { r.resultado = 'Quitado ✓'; r.nivel = 'ok'; }
      else if (sitS === 'protesto') { r.resultado = 'Em protesto'; r.nivel = 'meio'; }
      else if (sitS === 'vencido') { r.resultado = 'Vencido'; r.nivel = 'meio'; }
      else if (sitS === 'aberto') { r.resultado = 'Em aberto (a vencer) ✓'; r.nivel = 'ok'; }
      else if (sitS === 'baixado') { r.resultado = 'Baixado/cancelado no Sicoob' + (sisAberto ? ', no sistema está ' + sisTxt : ''); r.nivel = 'meio'; }
      else if (sitS === '') { r.resultado = 'Conferir: situação não encontrada'; r.nivel = 'meio'; }
      else { r.resultado = 'Não encontrado no Sicoob'; r.nivel = 'meio'; }
    } else if (tipo === 'duplicados') {
      var ativos = pagos.length + abertos.length;
      if (pagos.length > max) { r.resultado = 'Duplicado – pago mais de uma vez'; r.nivel = 'ruim'; }
      else if (ativos > max) { r.resultado = 'Duplicado'; r.nivel = 'ruim'; }
      else if (ativos + desc.length > max) { r.resultado = 'Possível duplicado – conferir situação'; r.nivel = 'meio'; }
      else if (bol.length && !ativos && !desc.length) { r.resultado = 'Só boleto baixado/cancelado'; r.nivel = 'meio'; }
      else if (bol.length) { r.resultado = 'Sem duplicidade'; r.nivel = 'ok'; }
      else { r.resultado = 'Não encontrado no Sicoob'; r.nivel = 'meio'; }
    } else if (fat.valor >= 20) {
      r.resultado = 'Acima de R$ 20,00 – não precisa cancelar'; r.nivel = 'ok';
    } else {
      if (abertos.length) { r.resultado = 'NÃO cancelado no Sicoob (em aberto)'; r.nivel = 'ruim'; }
      else if (pagos.length) { r.resultado = 'Pago no Sicoob'; r.nivel = 'meio'; }
      else if (desc.length) { r.resultado = 'Conferir: situação não encontrada'; r.nivel = 'meio'; }
      else if (bol.length) { r.resultado = 'Cancelado no Sicoob ✓'; r.nivel = 'ok'; }
      else { r.resultado = 'Sem boleto no Sicoob ✓'; r.nivel = 'ok'; }
    }
    return r;
  }
  // duplicados só pelo Sicoob: mesmo pagador + mesmo valor, vencimentos até 20 dias de distância, 2 ou mais não baixados
  function duplicadosSicoob(sic) {
    var grupos = {}, out = [];
    sic.lista.forEach(function (b) { var k = nomeChave(b.sacado) + '|' + b.valor.toFixed(2); (grupos[k] = grupos[k] || []).push(b); });
    Object.keys(grupos).forEach(function (k) {
      var g = grupos[k].filter(function (b) { return b.cat !== 'baixado'; }).sort(function (a, b) { return diaNum(a.venc) - diaNum(b.venc); });
      for (var i = 0; i < g.length; i++) {
        var bloco = [g[i]]; while (i + 1 < g.length && diaNum(g[i + 1].venc) - diaNum(bloco[0].venc) <= 20) bloco.push(g[++i]);
        if (bloco.length > 1) out.push(bloco);
      }
    });
    return out;
  }
  // períodos sugeridos para exportar, a partir dos vencimentos da planilha do sistema (pedido da Daniela: cada tipo tem o seu período)
  function periodosSugeridos(vencs, hojeD) {
    var ds = vencs.map(diaNum).filter(function (x) { return !isNaN(x); }); if (!ds.length) return null;
    var f = function (d) { var x = new Date(d * 864e5); return p2(x.getUTCDate()) + '/' + p2(x.getUTCMonth() + 1) + '/' + x.getUTCFullYear(); };
    var h = hojeD || Math.floor((Date.now() - 3 * 3600e3) / 864e5), ini = Math.min.apply(null, ds), fim = Math.max.apply(null, ds);
    return { entrada: { de: f(ini - 35), ate: f(Math.min(h, fim)) }, liquidacao: { de: f(ini - 35), ate: f(h) }, vencido: { de: f(ini - JANELA_ANTES), ate: f(h - 1) }, avencer: { de: f(h), ate: f(Math.max(fim + JANELA_DEPOIS, h + 1)) }, prorrogacao: { de: f(ini - 35), ate: f(h) }, protesto: { de: f(ini - 35), ate: f(h) } };
  }

  var nucleo = { N: N, lerMovimentacao: lerMovimentacao, juntarSicoob: juntarSicoob, cruzar: cruzar, duplicadosSicoob: duplicadosSicoob, mesmoNome: mesmoNome, periodosSugeridos: periodosSugeridos, numero: numero, dataBR: dataBR, docPadrao: docPadrao, categoria: categoria, classificar: classificar, nivelDe: nivelDe, passa: passa, textoFiltro: textoFiltro,
    filtrosDoExcel: filtrosDoExcel, preencher: preencher, C: C, lerExcel: lerExcel, montarLinhas: montarLinhas, faturasDaPlanilha: faturasDaPlanilha, grupos: grupos, mesInteiro: mesInteiro, janela: janela, NOVAS: NOVAS, colLetra: colLetra, precisaRegularizar: precisaRegularizar };
  raiz.VSNucleo = nucleo;
  if (typeof document === 'undefined' || !document.getElementById('painel')) return;

  /* =================== tela =================== */
  var REPO = 'danielamotaxp-code/central-atendimento-dados', PASTA = 'verificacao-sicoob', ABA = 'Verificação';
  var TIPOS = {
    duplicados: { nome: 'Boletos duplicados', canal: 'ext-sicoob-dup', ext: 'Wisecoop – Sicoob Duplicados', zip: 'extensao-sicoob-duplicados.zip',
      oque: 'Para cada fatura da planilha, a página procura nas planilhas do Sicoob os boletos do <b>mesmo pagador (nome) e mesmo valor</b>, com vencimento de 15 dias antes a 25 dias depois do vencimento do sistema (no Sicoob ele pode ser outro: ex.: sistema 10/12, Sicoob 17/12). <b>Duplicado</b> = mais boletos pagos ou em aberto do que faturas no sistema. Além disso, a planilha do Google ganha a aba <b>Duplicados no Sicoob</b>, com todos os boletos repetidos do período, mesmo os que não estão na planilha do sistema.' },
    situacao: { nome: 'Situação dos boletos', canal: 'ext-sicoob-canc', ext: '', zip: '',
      oque: 'Envie a planilha do sistema com <b>todos os boletos</b> que quer conferir. Para cada um, a página acha o boleto no Sicoob (mesmo pagador e mesmo valor, vencimento de 15 dias antes a 25 dias depois) e mostra a situação: <b>Quitado</b>, <b>Vencido</b>, <b>Em protesto</b>, <b>Em aberto (a vencer)</b>, <b>Baixado/cancelado</b> ou <b>Não encontrado</b>. Quando o Sicoob e o <b>Status da fatura</b> no sistema não batem (ex.: quitado no Sicoob e vencido no sistema), aparece <b>Divergente</b> para regularizar.' },
    cancelados: { nome: 'Boletos cancelados', canal: 'ext-sicoob-canc', ext: 'Wisecoop – Sicoob Cancelados', zip: 'extensao-sicoob-cancelados.zip',
      oque: 'Faturas <b>abaixo de R$ 20,00</b> não podem ter boleto valendo. A página procura nas planilhas do Sicoob o boleto do pagador com o mesmo valor (vencimento de 15 dias antes a 25 dias depois): se estiver <b>em aberto</b>, aparece <b>NÃO cancelado no Sicoob</b> para você dar baixa.' }
  };
  var CONTA_PADRAO = '54.270-9';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var painel = $('#painel');
  var tipo = /cancel/.test(location.hash) ? 'cancelados' : /situac/.test(location.hash) ? 'situacao' : 'duplicados';
  var registro = [], excel = null, filtros = [], sicArqs = [], aberta = null, faturas = [], filtroTela = 'problema', ext = { dup: {}, canc: {} }, rodando = null;

  function toast(m) { var t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 5000); }
  function quem() { return (raiz.PLAT && PLAT.usuario && PLAT.usuario.nome) || 'equipe'; }
  function agora() { var d = new Date(); return p2(d.getDate()) + '/' + p2(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()); }
  function E() { return ext[tipo === 'duplicados' ? 'dup' : 'canc']; }

  /* ---------- GitHub (lista das verificações) ---------- */
  function token() { return raiz.PLAT && PLAT.token; }
  function urlGh(arq) { return 'https://api.github.com/repos/' + REPO + '/contents/' + (PASTA + '/' + arq).split('/').map(encodeURIComponent).join('/'); }
  function b64Texto(t) { var b = new TextEncoder().encode(t), s = ''; for (var i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); }
  async function lerJson(arq, padrao) {
    var r = await fetch(urlGh(arq) + '?t=' + Date.now(), { cache: 'no-store', headers: { Authorization: 'Bearer ' + token(), Accept: 'application/vnd.github+json' } });
    if (r.status === 404) return { valor: padrao, sha: null };
    if (!r.ok) throw new Error('Não consegui ler a lista de verificações (' + r.status + ').');
    var j = await r.json(), txt = new TextDecoder().decode(Uint8Array.from(atob(j.content.replace(/\n/g, '')), function (c) { return c.charCodeAt(0); }));
    return { valor: txt ? JSON.parse(txt) : padrao, sha: j.sha };
  }
  async function alterarRegistro(fn, msg) {
    for (var t = 0; t < 4; t++) {
      var a = await lerJson('registro.json', []), novo = fn(a.valor);
      var r = await fetch(urlGh('registro.json'), { method: 'PUT', headers: { Authorization: 'Bearer ' + token(), Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: msg + ' (' + quem() + ')', content: b64Texto(JSON.stringify(novo, null, 1) + '\n'), sha: a.sha || undefined }) });
      if (r.ok) { registro = novo; return novo; }
      if ((r.status === 409 || r.status === 422) && t < 3) { await new Promise(function (ok) { setTimeout(ok, 600 * (t + 1)); }); continue; }
      throw new Error('Não consegui salvar a lista de verificações (' + r.status + ').');
    }
  }

  /* ---------- Google Planilhas ---------- */
  function G() { return raiz.PLAT && PLAT.google; }
  function googleOk() { var g = G(); return !!(g && g.conectado && g.conectado()); }
  async function api(metodo, caminho, corpo) {
    var g = G(), t = g && g.token && g.token();
    if (!t) throw new Error('Conecte o Google (botão no topo da página) e tente de novo.');
    var r = await fetch('https://sheets.googleapis.com/v4/spreadsheets' + caminho, { method: metodo, headers: Object.assign({ Authorization: 'Bearer ' + t }, corpo ? { 'Content-Type': 'application/json' } : {}), body: corpo ? JSON.stringify(corpo) : undefined });
    if (!r.ok) { var m = ''; try { m = (await r.json()).error.message; } catch (e) { /* sem corpo */ } throw new Error('Google Planilhas: ' + (m || r.status)); }
    return r.json();
  }
  function intervalo(a) { return encodeURIComponent("'" + ABA + "'!" + a); }
  async function criarNoGoogle(nome, dados) {
    var ncol = dados.cab.length, nlin = dados.linhas.length + 1;
    var p = await api('POST', '', { properties: { title: nome, locale: 'pt_BR', timeZone: 'America/Sao_Paulo' },
      sheets: [{ properties: { title: ABA, gridProperties: { rowCount: Math.max(nlin + 10, 50), columnCount: ncol, frozenRowCount: 1, frozenColumnCount: 3 } } }] });
    var id = p.spreadsheetId, sid = p.sheets[0].properties.sheetId, todas = [dados.cab].concat(dados.linhas);
    for (var i = 0; i < todas.length; i += 2000) {
      await api('PUT', '/' + id + '/values/' + intervalo('A' + (i + 1)) + '?valueInputOption=RAW', { values: todas.slice(i, i + 2000) });
    }
    var cor = function (h) { return { red: parseInt(h.slice(0, 2), 16) / 255, green: parseInt(h.slice(2, 4), 16) / 255, blue: parseInt(h.slice(4, 6), 16) / 255 }; };
    var faixa = function (c0, c1) { return { sheetId: sid, startRowIndex: 1, endRowIndex: nlin, startColumnIndex: c0, endColumnIndex: c1 }; };
    var regra = function (col, texto, fundo, letra, tipoCond) { return { addConditionalFormatRule: { index: 0, rule: { ranges: [faixa(col, col + 1)], booleanRule: { condition: { type: tipoCond || 'TEXT_CONTAINS', values: [{ userEnteredValue: texto }] }, format: { backgroundColor: cor(fundo), textFormat: { foregroundColor: cor(letra), bold: true } } } } } }; };
    var pedidos = [
      { repeatCell: { range: { sheetId: sid, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: NOVAS.length }, cell: { userEnteredFormat: { backgroundColor: cor('d23c80'), textFormat: { bold: true, foregroundColor: cor('ffffff') }, wrapStrategy: 'WRAP', verticalAlignment: 'MIDDLE' } }, fields: 'userEnteredFormat(backgroundColor,textFormat,wrapStrategy,verticalAlignment)' } },
      { repeatCell: { range: { sheetId: sid, startRowIndex: 0, endRowIndex: 1, startColumnIndex: NOVAS.length, endColumnIndex: ncol }, cell: { userEnteredFormat: { backgroundColor: cor('e8eaf0'), textFormat: { bold: true }, wrapStrategy: 'WRAP', verticalAlignment: 'MIDDLE' } }, fields: 'userEnteredFormat(backgroundColor,textFormat,wrapStrategy,verticalAlignment)' } },
      { repeatCell: { range: faixa(C.reg, C.obs + 1), cell: { userEnteredFormat: { backgroundColor: cor('fff8e1') } }, fields: 'userEnteredFormat.backgroundColor' } },
      { setDataValidation: { range: faixa(C.reg, C.reg + 1), rule: { condition: { type: 'ONE_OF_LIST', values: OPCOES_REG.map(function (v) { return { userEnteredValue: v }; }) }, showCustomUi: true, strict: false } } },
      regra(C.res, 'Duplicado', 'fde8e6', 'b42318'), regra(C.res, 'NÃO cancelado', 'fde8e6', 'b42318'), regra(C.res, 'Pago no Sicoob', 'fdf0dc', 'a15c00'),
      regra(C.res, 'Não encontrado', 'fdf0dc', 'a15c00'), regra(C.res, 'Só boleto', 'fdf0dc', 'a15c00'), regra(C.res, 'Sem duplicidade', 'e3f4ea', '0f7a3d'), regra(C.res, '✓', 'e3f4ea', '0f7a3d'), regra(C.res, 'Erro', 'eceef4', '3c4463'),
      regra(C.reg, 'Não regularizado', 'fde8e6', 'b42318', 'TEXT_EQ'), regra(C.reg, 'Regularizado', 'e3f4ea', '0f7a3d', 'TEXT_EQ'), regra(C.reg, NAO_PRECISA, 'eceef4', '5d6580', 'TEXT_EQ'), regra(C.res, 'Acima de R$ 20', 'e3f4ea', '0f7a3d'), regra(C.res, 'Divergente', 'fde8e6', 'b42318'), regra(C.res, 'Quitado', 'e3f4ea', '0f7a3d'), regra(C.res, 'Em aberto', 'e3f4ea', '0f7a3d'), regra(C.res, 'Vencido', 'fdf0dc', 'a15c00'), regra(C.res, 'Em protesto', 'fdf0dc', 'a15c00'), regra(C.res, 'Baixado', 'eceef4', '3c4463'), regra(C.res, 'Conferir', 'fdf0dc', 'a15c00'),
      { updateDimensionProperties: { range: { sheetId: sid, dimension: 'COLUMNS', startIndex: 0, endIndex: 1 }, properties: { pixelSize: 230 }, fields: 'pixelSize' } },
      { updateDimensionProperties: { range: { sheetId: sid, dimension: 'COLUMNS', startIndex: 1, endIndex: 3 }, properties: { pixelSize: 170 }, fields: 'pixelSize' } },
      { updateDimensionProperties: { range: { sheetId: sid, dimension: 'COLUMNS', startIndex: C.outros, endIndex: C.outros + 1 }, properties: { pixelSize: 300 }, fields: 'pixelSize' } },
      { updateDimensionProperties: { range: { sheetId: sid, dimension: 'COLUMNS', startIndex: C.chave, endIndex: C.chave + 1 }, properties: { hiddenByUser: true }, fields: 'hiddenByUser' } },
      { setBasicFilter: { filter: { range: { sheetId: sid, startRowIndex: 0, endRowIndex: nlin, startColumnIndex: 0, endColumnIndex: ncol } } } }
    ];
    await api('POST', '/' + id + ':batchUpdate', { requests: pedidos });
    return { id: id, link: 'https://docs.google.com/spreadsheets/d/' + id + '/edit' };
  }
  async function lerPlanilha(id) {
    var j = await api('GET', '/' + id + '/values/' + intervalo('A1:ZZ') + '?valueRenderOption=FORMATTED_VALUE');
    return j.values || [];
  }
  async function gravarCelulas(id, dados) { // dados: [{ range: 'A5', values: [[...]] }]
    if (!dados.length) return;
    await api('POST', '/' + id + '/values:batchUpdate', { valueInputOption: 'RAW', data: dados.map(function (d) { return { range: "'" + ABA + "'!" + d.range, values: d.values }; }) });
  }
  // relê a coluna Chave para achar a linha certa (a planilha pode ter sido ordenada no Google)
  async function linhasPorChave(id) {
    var j = await api('GET', '/' + id + '/values/' + intervalo(colLetra(C.chave) + '1:' + colLetra(C.chave)));
    var m = {}; (j.values || []).forEach(function (l, i) { if (i && l[0]) m[l[0]] = i + 1; }); return m;
  }

  /* ---------- extensões ---------- */
  function extMsg(canal, m) { window.postMessage(Object.assign({ para: canal }, m), location.origin); }
  function lerVersoes() {
    ext.dup.versao = document.documentElement.getAttribute('data-ext-sicoob-dup') || ext.dup.versao || '';
    ext.canc.versao = document.documentElement.getAttribute('data-ext-sicoob-canc') || ext.canc.versao || '';
  }
  window.addEventListener('message', function (e) {
    if (e.source !== window || !e.data || (e.data.de !== 'ext-sicoob-dup' && e.data.de !== 'ext-sicoob-canc')) return;
    var qual = e.data.de === 'ext-sicoob-dup' ? 'dup' : 'canc', x = ext[qual], m = e.data;
    if (m.acao === 'versao') { x.versao = m.versao; desenharExt(); }
    else if (m.acao === 'status') { x.st = m; desenharExt(); }
    else if (m.acao === 'tela') { if (!m.ok && m.msg) toast(m.msg); extMsg(TIPOS[qual === 'dup' ? 'duplicados' : 'cancelados'].canal, { acao: 'verificar' }); }
    else if (m.acao === 'aberto') { setTimeout(function () { extMsg(e.data.de, { acao: 'verificar' }); }, 3000); }
    else if (m.acao === 'diagnostico') { var t = $('#vsDiag'); if (t) { t.hidden = false; t.value = JSON.stringify({ versao: m.versao, quadros: m.dados }, null, 1); t.select(); try { navigator.clipboard.writeText(t.value); toast('Diagnóstico copiado. Cole na conversa com o Claude.'); } catch (er) { /* seleciona */ } } }
    else if (rodando && rodando.qual === qual) tratarRodada(m);
  });
  function verificarExt() { lerVersoes(); extMsg(TIPOS[tipo].canal, { acao: 'versao' }); extMsg(TIPOS[tipo].canal, { acao: 'verificar' }); }

  /* ---------- desenho ---------- */
  function desenhar() {
    document.querySelectorAll('.vs-abas [data-tipo]').forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.tipo === tipo)); });
    var T = TIPOS[tipo];
    if (aberta) return desenharAberta();
    painel.innerHTML =
      '<p class="vs-dica" style="margin:0">' + T.oque + '</p>' +
      '<section class="card vs-passo"><span class="vs-num">1</span><div><h2>Planilha do sistema</h2><p class="vs-dica">A planilha de faturas do sistema (gateway, .xlsx). O filtro que ela já tem é usado; você pode tirar ou acrescentar filtros aqui.</p>' +
        '<div class="vs-linha"><input type="file" id="vsArq" accept=".xlsx,.xls"></div><div id="vsNova"></div></div></section>' +
      '<section class="card vs-passo"><span class="vs-num">2</span><div><h2>Planilhas do Sicoob</h2><p class="vs-dica">No Sicoob: Cobrança → Consulta → <b>Movimentação</b> (conta 54.270-9) → para cada <b>Tipo consulta</b>, coloque o período, clique em Consultar → <b>Exportar</b> → <b>Formato XLSX</b>. Anexe todas aqui de uma vez (pode selecionar várias). A página reconhece o tipo de cada uma.</p>' +
        '<div class="vs-linha"><input type="file" id="vsSic" accept=".xlsx,.xls" multiple></div><div id="vsSicLista"></div>' +
        '<div id="vsBusca" class="vs-busca"></div></div></section>' +
      '<section class="card vs-passo"><span class="vs-num">3</span><div><h2>Comparar e criar no Google</h2><div id="vsCriarBox"></div></div></section>' +
      '<section class="card vs-passo"><span class="vs-num">4</span><div><h2>Verificações de ' + esc(T.nome.toLowerCase()) + '</h2><p class="vs-dica">Abra uma verificação para ver o resultado e marcar o que foi regularizado.</p><div class="vs-lista" id="vsLista"></div></div></section>';
    $('#vsArq').onchange = function () { if (this.files[0]) carregarExcel(this.files[0]); };
    $('#vsSic').onchange = function () { var a = Array.from(this.files); this.value = ''; if (a.length) carregarSicoob(a, false); };
    desenharBusca();
    desenharNova(); desenharSicoob(); desenharCriar(); desenharLista();
  }
  /* ---------- Buscar no Sicoob (extensão "Plataforma – Sicoob (planilhas)", canal ext-sicoob-mov) ---------- */
  var MOVX = 'ext-sicoob-mov', pedidosMov = {}, busca = { rodando: false, parar: false, log: [], st: null };
  var EMPRESAS = [['WISECOOP', 'WISECOOP (WattWise)'], ['SMARTBEN', 'SMARTBEN'], ['WATTCOOP', 'WATTCOOP']];
  var TIPO_COD = { entrada: '1', liquidacao: '2', vencido: '3', avencer: '4', prorrogacao: '5' };
  function extMov() { return document.documentElement.getAttribute('data-' + MOVX) || ''; }
  function pedirMov(acao, dados, ms) {
    return new Promise(function (ok) {
      var id = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      var t = setTimeout(function () { delete pedidosMov[id]; ok({ ok: false, erro: 'A extensão não respondeu a tempo.' }); }, ms || 30000);
      pedidosMov[id] = function (r) { clearTimeout(t); ok(r); };
      window.postMessage(Object.assign({ para: MOVX, acao: acao, pedido: id }, dados || {}), location.origin);
    });
  }
  window.addEventListener('message', function (e) {
    if (e.source !== window || !e.data || e.data.de !== MOVX || !e.data.pedido) return;
    var f = pedidosMov[e.data.pedido]; if (f) { delete pedidosMov[e.data.pedido]; f(e.data); }
  });
  function isoDeBR(d) { var m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(d || ''); return m ? m[3] + '-' + m[2] + '-' + m[1] : ''; }
  function brDeIso(d) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ''); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; }
  function periodoPadrao() {
    if (excel) { var mc = mapaCols(excel.cab), ds = excel.linhas.filter(function (l) { return passa(l, filtros, excel.cab); }).map(function (l) { return l[mc.venc]; }).filter(function (v) { return !isNaN(diaNum(v)); }).sort(function (a, b) { return diaNum(a) - diaNum(b); });
      if (ds.length) return { de: ds[0], ate: ds[ds.length - 1] }; }
    var h = new Date(), ult = new Date(h.getFullYear(), h.getMonth() + 1, 0).getDate();
    return { de: '01/' + p2(h.getMonth() + 1) + '/' + h.getFullYear(), ate: p2(ult) + '/' + p2(h.getMonth() + 1) + '/' + h.getFullYear() };
  }
  async function statusMov() {
    if (!extMov()) { busca.st = null; return; }
    var r = await pedirMov('status', {}, 15000); busca.st = r; desenharBusca(true);
  }
  function desenharBusca(soStatus) {
    var el = $('#vsBusca'); if (!el) return;
    var v = extMov(), st = busca.st, pronto = v && v >= '1.0.1' && st && st.ok && st.logado;
    var stTxt = !v ? '<span class="vs-tag ruim">extensão não instalada</span> Instale a extensão (passo a passo abaixo) e recarregue a página (Ctrl+F5).'
      : !st ? '<span class="vs-tag">conferindo…</span>'
      : !st.ok ? '<span class="vs-tag ruim">erro</span> ' + esc(st.erro || '')
      : !st.aba ? '<span class="vs-tag ruim">Sicoob fechado</span> Clique em Abrir o Sicoob e entre pelo QR Code.'
      : st.situacao === 'semExtensaoSicoob' ? '<span class="vs-tag ruim">Chrome errado</span> Este Chrome não tem a extensão de segurança do Sicoob. Use o Chrome em que você entra no Sicoob.'
      : !st.logado ? '<span class="vs-tag ruim">Sicoob sem login</span> Entre no Sicoob pelo QR Code no celular.'
      : v < '1.0.1' ? '<span class="vs-tag ruim">atualize a extensão</span> Salve a extensão de novo (passo a passo abaixo) e clique em ↻ nela em chrome://extensions.'
      : '<span class="vs-tag ok">pronto</span> Extensão ' + esc(v) + ' · Sicoob logado numa aba deste Chrome.';
    if (soStatus && $('#vsBuscaSt')) { $('#vsBuscaSt').innerHTML = stTxt; if ($('#vsAbrirSicoob')) { $('#vsAbrirSicoob').nextSibling.textContent = pronto ? 'O Sicoob já está logado numa aba: pode clicar em Buscar no Sicoob.' : 'Abre o Sicoob numa aba nova: entre pelo QR Code no celular e volte para esta página.'; } var b0 = $('#vsBuscar'); if (b0 && !busca.rodando) b0.disabled = !pronto; return; }
    var pp = periodoPadrao(), de = ($('#vsBDe') && $('#vsBDe').value) || isoDeBR(pp.de), ate = ($('#vsBAte') && $('#vsBAte').value) || isoDeBR(pp.ate), emp = ($('#vsBEmp') && $('#vsBEmp').value) || 'WISECOOP';
    el.innerHTML = '<h3 style="margin:14px 0 6px">Buscar no Sicoob (automático)</h3>' +
      '<p class="vs-dica" style="margin-top:0"><b>O login é no próprio site do Sicoob</b>, numa aba do Chrome (botão “Abrir o Sicoob” logo abaixo), pelo QR Code no celular, como sempre. A plataforma não pede login: a extensão usa essa aba já logada. Depois, escolha o período dos <b>vencimentos</b> dos boletos. A extensão consulta e exporta sozinha, no Sicoob já logado, a Entrada, a Liquidação e baixa, o Vencido, o A vencer e a Prorrogação, cada um com o período certo, e anexa aqui. Só consulta e exporta: não mexe em nenhum boleto.</p>' +
      '<div class="vs-linha" style="margin:4px 0 12px"><a class="btn" id="vsAbrirSicoob" href="https://ib.sicoob.com.br/sicoobnet/ib/" target="_blank" rel="noopener">Abrir o Sicoob</a><span class="vs-dica">' + (pronto ? 'O Sicoob já está logado numa aba: pode clicar em Buscar no Sicoob.' : 'Abre o Sicoob numa aba nova: entre pelo QR Code no celular e volte para esta página.') + '</span></div>' +
      '<div class="vs-linha"><div class="field"><label for="vsBDe">Vencimentos de</label><input type="date" id="vsBDe" value="' + esc(de) + '"></div>' +
      '<div class="field"><label for="vsBAte">até</label><input type="date" id="vsBAte" value="' + esc(ate) + '"></div>' +
      '<div class="field"><label for="vsBEmp">Empresa no Sicoob</label><select id="vsBEmp">' + EMPRESAS.map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === emp ? ' selected' : '') + '>' + esc(x[1]) + '</option>'; }).join('') + '</select></div></div>' +
      '<label class="vs-dica" style="display:block;margin-top:8px"><input type="checkbox" id="vsBSalvar"' + (!$('#vsBSalvar') || $('#vsBSalvar').checked ? ' checked' : '') + '> Salvar também cada planilha no computador (pasta Downloads)</label>' +
      '<label class="vs-dica" style="display:block;margin-top:4px"><input type="checkbox" id="vsBProrr"' + ($('#vsBProrr') && $('#vsBProrr').checked ? ' checked' : '') + '> Buscar também a Prorrogação (opcional; deixa a busca mais demorada)</label>' +
      '<p class="vs-dica" style="margin:6px 0 0">Tempo esperado: a <b>Entrada</b> e a <b>Liquidação e baixa</b> são as maiores (um mês de vencimentos tem cerca de 150 páginas no Sicoob, mais ou menos 1 minuto cada); Vencido e A vencer levam segundos.</p>' +
      '<div class="vs-linha" style="margin-top:10px"><button class="btn" id="vsBuscar"' + (pronto && !busca.rodando ? '' : ' disabled') + '>' + (busca.rodando ? 'Buscando…' : 'Buscar no Sicoob') + '</button>' +
      (busca.rodando ? '<button class="btn ghost" id="vsBParar">Parar</button>' : '') + '<button class="btn ghost peq" id="vsBConf">Conferir de novo</button><span class="vs-dica" id="vsBuscaSt">' + stTxt + '</span></div>' +
      (busca.log.length ? '<div class="vs-rolagem" style="margin-top:10px"><table class="vs-tabela"><thead><tr><th>Tipo consulta</th><th>Período</th><th>Resultado</th><th>Tempo</th><th>Arquivo</th></tr></thead><tbody>' +
        busca.log.map(function (l) { return '<tr><td><b>' + esc(l.tipo) + '</b></td><td>' + esc(l.de + ' a ' + l.ate) + '</td><td><span class="vs-tag ' + l.nivel + '">' + esc(l.res) + '</span>' + (l.det ? ' <small class="muted">' + esc(l.det) + '</small>' : '') + '</td><td>' + esc(l.tempo || '') + '</td><td>' + (l.arquivo ? '<button class="btn ghost peq" data-baixar="' + busca.log.indexOf(l) + '">Baixar</button>' : '') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '') +
      '<details class="vs-inst" style="margin-top:10px"' + (v ? '' : ' open') + '><summary><b>Como instalar a extensão (só na primeira vez)</b></summary><ol>' +
        '<li>Use o <b>Chrome em que você entra no Sicoob</b> (o que tem a extensão de segurança do Sicoob).</li>' +
        '<li>Clique em <button type="button" class="btn ghost peq" id="vsExtSalvar">📁 Salvar a extensão no computador</button> e escolha onde guardar (ex.: Documentos). A plataforma cria lá a pasta <b>plataforma-sicoob</b>. <span class="vs-dica" id="vsExtSalvarMsg"></span><br><small class="muted">Se o botão não funcionar: <a href="extensao-sicoob-planilhas.zip" download>baixe o .zip</a> e descompacte numa pasta fixa.</small></li>' +
        '<li>Clique em <button type="button" class="btn ghost peq" id="vsExtCopiar">📋 Copiar o endereço das extensões</button>, abra uma aba nova (Ctrl+T), cole (Ctrl+V) e aperte Enter. Ligue o <b>Modo do desenvolvedor</b> (chavinha no canto de cima, à direita). <span class="vs-dica" id="vsExtCopiarMsg"></span></li>' +
        '<li>Clique em <b>Carregar sem compactação</b> e escolha a pasta <b>plataforma-sicoob</b>. Deve aparecer <b>Plataforma – Sicoob (planilhas)</b>.</li>' +
        '<li>Volte aqui e aperte <b>Ctrl+F5</b>. O status acima fica <b>pronto</b> quando o Sicoob estiver logado.</li></ol></details>';
    if ($('#vsBuscar')) $('#vsBuscar').onclick = buscarNoSicoob;
    el.querySelectorAll('[data-baixar]').forEach(function (b) { b.onclick = function () { baixarArq(busca.log[+b.dataset.baixar]); }; });
    if ($('#vsBParar')) $('#vsBParar').onclick = function () { busca.parar = true; this.disabled = true; };
    $('#vsBConf').onclick = function () { busca.st = null; desenharBusca(true); statusMov(); };
    $('#vsExtCopiar').onclick = function () { var m = $('#vsExtCopiarMsg'); navigator.clipboard.writeText('chrome://extensions').then(function () { m.textContent = '✔ Copiado.'; }, function () { m.textContent = 'Digite chrome://extensions na barra de endereço.'; }); };
    $('#vsExtSalvar').onclick = salvarExtMov;
  }
  async function salvarExtMov() {
    var m = $('#vsExtSalvarMsg');
    if (!window.showDirectoryPicker) { m.textContent = 'Seu navegador não permite criar pastas: use o link do .zip.'; return; }
    try {
      var destino = await window.showDirectoryPicker({ id: 'extensao-sicoob', mode: 'readwrite', startIn: 'documents' });
      m.textContent = 'Salvando…';
      var pasta = await destino.getDirectoryHandle('plataforma-sicoob', { create: true });
      for (var nome of ['manifest.json', 'background.js', 'ponte.js', 'icone.png']) {
        var r = await fetch('extensao-mov/' + nome + '?v=' + Date.now(), { cache: 'no-store' }); if (!r.ok) throw new Error('não consegui baixar ' + nome);
        var fh = await pasta.getFileHandle(nome, { create: true }), w = await fh.createWritable(); await w.write(await r.blob()); await w.close();
      }
      m.innerHTML = '✔ Pasta <b>plataforma-sicoob</b> criada em "' + esc(destino.name) + '". Agora siga os passos 3 e 4.';
    } catch (e) { m.textContent = e && e.name === 'AbortError' ? '' : 'Não consegui salvar: ' + e.message; }
  }
  // salva a planilha exportada no computador (pasta Downloads), com o nome que o Sicoob dá
  function baixarArq(l) {
    if (!l.arquivo) return;
    var a = document.createElement('a'), url = URL.createObjectURL(l.arquivo), d = new Date();
    a.href = url; a.download = (l.nomeArq || 'sicoob.xlsx').replace(/\.xlsx$/i, '') + ' ' + p2(d.getDate()) + '-' + p2(d.getMonth() + 1) + '-' + d.getFullYear() + '.xlsx';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }
  async function buscarNoSicoob() {
    var de = brDeIso($('#vsBDe').value), ate = brDeIso($('#vsBAte').value), emp = $('#vsBEmp').value;
    if (!de || !ate || diaNum(de) > diaNum(ate)) return toast('Escolha o período: a data inicial antes da final.');
    var per = periodosSugeridos([de, ate]), ordem = ['entrada', 'liquidacao', 'vencido', 'avencer'].concat($('#vsBProrr') && $('#vsBProrr').checked ? ['prorrogacao'] : []);
    busca = { rodando: true, parar: false, st: busca.st, log: ordem.map(function (t) { return { t: t, tipo: TIPOS_MOV[t], de: per[t].de, ate: per[t].ate, res: 'na fila', nivel: '' }; }) };
    desenharBusca();
    var novos = [];
    for (var i = 0; i < ordem.length; i++) {
      var l = busca.log[i];
      if (busca.parar) { l.res = 'não feito (parado)'; l.nivel = 'meio'; continue; }
      l.res = 'consultando e exportando…'; l.nivel = ''; l.inicio = Date.now(); desenharBusca();
      var relogio = setInterval(function () { l.tempo = Math.round((Date.now() - l.inicio) / 1000) + ' s'; var c = document.querySelector('#vsBusca tbody tr:nth-child(' + (busca.log.indexOf(l) + 1) + ') td:last-child'); if (c) c.textContent = l.tempo; }, 1000);
      var t0 = Date.now(), r = await pedirMov('consulta', { tipo: TIPO_COD[l.t], de: l.de, ate: l.ate, empresa: emp }, 600000);
      clearInterval(relogio); l.tempo = Math.round((Date.now() - t0) / 1000) + ' s';
      if (!r.ok) {
        l.res = 'erro'; l.nivel = 'ruim'; l.det = r.erro || '';
        if (r.motivo === 'login' || r.motivo === 'aba' || r.motivo === 'seguranca') { busca.parar = true; for (var j = i + 1; j < ordem.length; j++) { busca.log[j].res = 'não feito'; busca.log[j].nivel = 'meio'; } break; }
        continue;
      }
      if (r.vazio) { var vz = { arquivo: '(nenhum boleto no Sicoob)', tipo: l.t, de: l.de, ate: l.ate, conta: '', boletos: [] }; sicArqs = sicArqs.filter(function (x) { return x.tipo !== l.t; }).concat([vz]); l.res = '0 boletos'; l.nivel = 'ok'; l.det = 'o Sicoob não tem boletos nesse período'; continue; }
      try {
        var bin = atob(r.b64), u = new Uint8Array(bin.length); for (var k = 0; k < bin.length; k++) u[k] = bin.charCodeAt(k);
        l.arquivo = new Blob([u], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }); l.nomeArq = r.nome;
        if (!$('#vsBSalvar') || $('#vsBSalvar').checked) baixarArq(l);
        var pl = lerMovimentacao(u, r.nome);
        if (pl.tipo !== l.t) throw new Error('o Sicoob devolveu a planilha de ' + (TIPOS_MOV[pl.tipo] || pl.tipo));
        sicArqs = sicArqs.filter(function (x) { return x.tipo !== pl.tipo; }).concat([pl]);
        l.res = pl.boletos.length.toLocaleString('pt-BR') + ' boletos'; l.nivel = 'ok'; l.det = r.nome + ' · ' + (r.paginas || 1) + ' página(s) no Sicoob';
        novos.push(l.t);
      } catch (e) { l.res = 'erro ao ler a planilha'; l.nivel = 'ruim'; l.det = e.message; }
      desenharBusca(); desenharSicoob(); desenharCriar();
    }
    busca.rodando = false; desenharBusca(); desenharSicoob(); desenharCriar();
    var erros = busca.log.filter(function (x) { return x.nivel === 'ruim'; }).length;
    toast(erros ? 'Busca no Sicoob terminou com ' + erros + ' erro(s): confira a lista.' : 'Planilhas do Sicoob anexadas ✓ Confira e clique em Comparar e criar no Google.');
  }

  async function carregarSicoob(arqs, substituir) {
    var erros = [];
    if (substituir) sicArqs = [];
    for (var i = 0; i < arqs.length; i++) {
      try {
        var p = lerMovimentacao(new Uint8Array(await arqs[i].arrayBuffer()), arqs[i].name);
        sicArqs = sicArqs.filter(function (x) { return x.tipo !== p.tipo; }).concat([p]); // um arquivo por tipo: o novo substitui
      } catch (e) { erros.push(e.message); }
    }
    if (erros.length) toast(erros.join(' '));
    desenharSicoob(); desenharCriar();
    return erros;
  }
  function sugeridos() {
    if (!excel) return null;
    var mc = mapaCols(excel.cab);
    return periodosSugeridos(excel.linhas.filter(function (l) { return passa(l, filtros, excel.cab); }).map(function (l) { return l[mc.venc]; }));
  }
  function desenharSicoob() {
    var el = $('#vsSicLista'); if (!el) return;
    var sug = sugeridos(), h = Math.floor((Date.now() - 3 * 3600e3) / 864e5);
    var linhas = Object.keys(TIPOS_MOV).map(function (t) {
      var a = sicArqs.filter(function (x) { return x.tipo === t; })[0], avisos = [];
      if (a && sug) {
        if (t === 'vencido' && diaNum(a.ate) < h - 1) avisos.push('termina antes de ontem: boletos que venceram depois ficam de fora');
        if (t === 'avencer' && diaNum(a.de) > h) avisos.push('deveria começar hoje');
        if ((t === 'liquidacao' || t === 'entrada') && diaNum(a.de) > diaNum(sug[t].de)) avisos.push('começa depois de ' + sug[t].de + ': o que foi ' + (t === 'entrada' ? 'emitido' : 'pago ou baixado') + ' antes fica sem situação');
        if (t === 'avencer' && diaNum(a.ate) < diaNum(sug.avencer.ate)) avisos.push('termina antes de ' + sug.avencer.ate);
      }
      var precisa = t === 'entrada' || t === 'liquidacao' || t === 'avencer' || t === 'vencido';
      return '<tr><td><b>' + TIPOS_MOV[t] + '</b>' + (precisa ? '' : ' <small class="muted">(opcional)</small>') + '</td>' +
        '<td>' + (a ? '<span class="vs-tag ' + (avisos.length ? 'meio' : 'ok') + '">' + a.boletos.length.toLocaleString('pt-BR') + ' boletos</span> <small class="muted">' + esc(a.de + ' a ' + a.ate) + '</small>' : '<span class="vs-tag ' + (precisa ? 'ruim' : '') + '">falta</span>') +
        (avisos.length ? '<div class="vs-det">⚠ ' + esc(avisos.join('; ')) + '</div>' : '') + '</td>' +
        '<td class="vs-dica">' + (sug ? 'Período sugerido: <b>' + sug[t].de + ' a ' + sug[t].ate + '</b>' : '') + '</td>' +
        '<td>' + (a ? '<button class="btn ghost peq" data-tirasic="' + t + '">Tirar</button>' : '') + '</td></tr>';
    }).join('');
    el.innerHTML = '<div class="vs-rolagem" style="margin-top:10px"><table class="vs-tabela"><thead><tr><th>Tipo consulta</th><th>Anexada</th><th>' + (sug ? 'Período para exportar' : 'Envie a planilha do sistema para ver os períodos') + '</th><th></th></tr></thead><tbody>' + linhas + '</tbody></table></div>' +
      '<p class="vs-dica">Cada tipo tem o seu período: <b>Vencido</b> vai de uma data anterior <b>até ontem</b>; <b>A vencer</b> vai de <b>hoje</b> até uma data posterior; <b>Entrada</b> vai de 35 dias antes do primeiro vencimento até o último vencimento (o boleto é emitido antes de vencer); <b>Liquidação e baixa</b> vai de 35 dias antes do primeiro vencimento até hoje.</p>';
    el.querySelectorAll('[data-tirasic]').forEach(function (b) { b.onclick = function () { sicArqs = sicArqs.filter(function (x) { return x.tipo !== b.dataset.tirasic; }); desenharSicoob(); desenharCriar(); }; });
  }
  function sicPronto() { return sicArqs.some(function (x) { return x.tipo === 'entrada'; }); }
  function desenharCriar() {
    var el = $('#vsCriarBox'); if (!el) return;
    var sel = excel ? excel.linhas.filter(function (l) { return passa(l, filtros, excel.cab); }) : [], hoje = new Date();
    var nomePadrao = 'Verificação Sicoob – ' + TIPOS[tipo].nome + ' – ' + p2(hoje.getDate()) + '-' + p2(hoje.getMonth() + 1) + '-' + hoje.getFullYear();
    var falta = [!excel ? 'a planilha do sistema (passo 1)' : !sel.length ? 'linhas no filtro (passo 1)' : '', !sicPronto() ? 'a planilha Entrada do Sicoob (passo 2)' : ''].filter(Boolean);
    var semSit = ['liquidacao', 'avencer', 'vencido'].filter(function (t) { return !sicArqs.some(function (x) { return x.tipo === t; }); });
    el.innerHTML = '<div class="vs-linha"><div class="field"><label for="vsNome">Nome da verificação</label><input id="vsNome" value="' + esc(($('#vsNome') && $('#vsNome').value) || nomePadrao) + '"></div></div>' +
      '<div class="vs-linha" style="margin-top:10px"><button class="btn" id="vsCriar"' + (falta.length ? ' disabled' : '') + '>Comparar e criar no Google</button>' +
      (falta.length ? '<span class="vs-dica">Falta ' + esc(falta.join(' e ')) + '.</span>' : semSit.length ? '<span class="vs-dica">⚠ Sem ' + semSit.map(function (t) { return TIPOS_MOV[t]; }).join(', ') + ': a situação de alguns boletos fica "não encontrada".</span>' : '') +
      (googleOk() ? '' : '<span class="vs-dica">Precisa do Google conectado (botão no topo da página).</span>') + '</div><div id="vsCriarMsg"></div>';
    $('#vsCriar').onclick = criar;
  }
  var SICOOB_URL = 'https://ib.sicoob.com.br/', ultimaIda = 0, vigia = null;
  function contaAtual() { return (aberta && aberta.conta) || CONTA_PADRAO; }
  // bloco do Sicoob (passo 1 da lista e topo da verificação aberta): abrir para o login → entrar na conta → tela de consulta
  function desenharExt() {
    lerVersoes();
    var T = TIPOS[tipo], x = E(), st = x.st || {}, pronto = !!(x.versao && st.form);
    var bola = !x.versao ? 'ruim' : st.form ? 'ok' : st.logado ? 'meio' : 'ruim';
    var txt = !x.versao ? 'Extensão não encontrada neste Chrome'
      : !st.aba ? 'Sicoob fechado: clique em Abrir o Sicoob e faça o login'
      : !st.logado ? 'Sicoob aberto, sem login: faça o login na aba do Sicoob (esta página percebe sozinha)'
      : st.contas ? 'Logado na lista de contas: entrando na conta ' + contaAtual() + '…'
      : !st.form ? 'Logado: abrindo Cobrança → Consulta → Boleto…'
      : 'Pronto: Sicoob logado na tela de consulta de boleto';
    var html = '<p class="vs-status"><span class="vs-bola ' + bola + '"></span>' + esc(txt) + (x.versao ? ' <small class="muted">(extensão ' + esc(x.versao) + ')</small>' : '') + '</p>' +
      '<div class="vs-linha"><button class="btn' + (pronto || (st.logado && x.versao) ? ' ghost' : '') + ' peq" data-x="abrir">1 · Abrir o Sicoob para o login</button>' +
      (x.versao ? '<button class="btn' + (st.logado && !st.form ? '' : ' ghost') + ' peq" data-x="tela"' + (st.logado && !st.form ? '' : ' disabled') + '>2 · Entrar na conta ' + esc(contaAtual()) + ' e abrir a consulta</button>' +
        '<button class="btn ghost peq" data-x="verificar">Conferir de novo</button><button class="btn ghost peq" data-x="diag" title="Se a extensão não conseguir ler o Sicoob, copie o diagnóstico e mande para o Claude">Diagnóstico</button>' : '') + '</div>';
    if (!x.versao) {
      html += '<p class="vs-dica"><b>Acabou de instalar?</b> Recarregue esta página (F5): o Chrome só liga a extensão nas páginas abertas depois da instalação.</p>' +
        ($('#vsExt') ? '<div class="vs-dica"><ol><li><a class="btn peq" href="' + T.zip + '" download>Baixar a extensão</a> e descompacte o arquivo.</li><li>No Chrome, abra <code>chrome://extensions</code>, ligue o <b>Modo do desenvolvedor</b> e clique em <b>Carregar sem compactação</b>, escolhendo a pasta descompactada.</li><li>Recarregue esta página.</li></ol></div>' : '<p class="vs-dica">Para instalar, volte para a lista (passo 1).</p>');
    } else {
      if (x.versao < '1.0.2') html += '<p class="note"><b>Há uma versão nova da extensão (1.0.2)</b>, que abre a consulta de boleto do jeito certo. <a href="' + T.zip + '" download>Baixe de novo</a>, descompacte por cima da pasta antiga e clique em ↻ (Recarregar) na extensão, em <code>chrome://extensions</code>.</p>';
      html += '<p class="vs-dica">Você faz o login no Sicoob (senha e token são seus). Depois disso a extensão entra na conta ' + esc(contaAtual()) + ', abre a consulta de boleto e só consulta: não dá baixa nem altera boletos.</p>';
    }
    html += '<textarea class="vs-diag" id="vsDiag" hidden readonly></textarea>';
    ['#vsExt', '#vsExtMini'].forEach(function (sel) {
      var el = $(sel); if (!el) return;
      el.innerHTML = html;
      el.querySelectorAll('[data-x]').forEach(function (b) {
        b.onclick = function () {
          var a = b.dataset.x;
          if (a === 'abrir') return abrirSicoob();
          if (a === 'tela') { ultimaIda = Date.now(); toast('Entrando na conta e abrindo a consulta de boleto…'); return extMsg(T.canal, { acao: 'irParaBoleto', conta: contaAtual() }); }
          extMsg(T.canal, { acao: a === 'diag' ? 'diagnostico' : 'verificar' }); if (a === 'verificar') toast('Conferindo a aba do Sicoob…');
        };
      });
    });
    // logado mas fora da tela de consulta: a extensão entra na conta e abre a consulta sozinha (uma vez a cada 25 s)
    // (10/12/2026: a consulta pelo Sicoob passou a ser por planilhas exportadas; a extensão fica parada até o botão "Buscar no Sicoob")
    // enquanto não estiver pronto, confere sozinha a cada 3 s (percebe o login sem precisar clicar)
    clearTimeout(vigia);
    if (false) vigia = setTimeout(function () { if (document.visibilityState === 'visible') extMsg(T.canal, { acao: 'verificar' }); }, 3000);
  }
  function desenharBarraExt() { desenharExt(); }
  // abre o Sicoob numa aba nova (o clique garante que o Chrome deixa abrir); se já houver aba do Sicoob, a extensão só mostra ela
  function abrirSicoob() {
    var x = E(), st = x.st || {};
    if (x.versao && st.aba) { extMsg(TIPOS[tipo].canal, { acao: 'abrir' }); return; }
    var w = null; try { w = window.open(SICOOB_URL, '_blank'); } catch (e) { /* bloqueado */ }
    if (!w && x.versao) extMsg(TIPOS[tipo].canal, { acao: 'abrir' });
    else if (!w) location.href = SICOOB_URL;
    toast('Faça o login na aba do Sicoob. Esta página percebe sozinha quando terminar.');
    if (x.versao) setTimeout(function () { extMsg(TIPOS[tipo].canal, { acao: 'verificar' }); }, 3000);
  }

  async function carregarExcel(arq) {
    var el = $('#vsNova'); el.innerHTML = '<p class="muted">Lendo a planilha…</p>';
    try {
      var bytes = new Uint8Array(await arq.arrayBuffer());
      excel = lerExcel(bytes); excel.arquivo = arq.name;
      filtros = await filtrosDoExcel(bytes, excel.cab, excel.linhaCab).catch(function () { return []; });
      excel.filtrosOriginais = filtros.length;
      var cv = excel.cab[mapaCols(excel.cab).valor];
      if (tipo === 'cancelados' && !filtros.some(function (f) { return f.col === cv && f.tipo === 'menor'; })) filtros.push({ col: cv, tipo: 'menor', valor: 20 });
      desenharNova();
    } catch (e) { excel = null; el.innerHTML = '<p class="note"><b>Não deu:</b> ' + esc(e.message) + '</p>'; }
  }
  function desenharNova() {
    var el = $('#vsNova'); if (!el) return;
    if (!excel) { el.innerHTML = ''; return; }
    var sel = excel.linhas.filter(function (l) { return passa(l, filtros, excel.cab); });
    el.innerHTML = '<div style="margin-top:12px;display:grid;gap:12px">' +
      '<p class="vs-total">' + esc(excel.arquivo) + ': ' + excel.linhas.length.toLocaleString('pt-BR') + ' linhas · com o filtro: <b>' + sel.length.toLocaleString('pt-BR') + '</b> para verificar</p>' +
      '<div><label>Filtro' + (excel.filtrosOriginais ? ' (veio da planilha)' : '') + '</label><div class="vs-chips" id="vsChips">' +
        (filtros.length ? filtros.map(function (f, i) { return '<span class="vs-chip">' + esc(textoFiltro(f)) + '<button type="button" data-tira="' + i + '" aria-label="Tirar filtro">×</button></span>'; }).join('') : '<span class="muted">Sem filtro: todas as linhas.</span>') +
        '<button class="btn ghost peq" type="button" id="vsMaisFiltro">+ Filtro</button></div><div id="vsFiltroNovo"></div></div>' +
      '</div>';
    el.querySelectorAll('[data-tira]').forEach(function (b) { b.onclick = function () { filtros.splice(+b.dataset.tira, 1); desenharNova(); }; });
    $('#vsMaisFiltro').onclick = novoFiltro;
    desenharSicoob(); desenharCriar();
  }
  function novoFiltro() {
    var el = $('#vsFiltroNovo');
    el.innerHTML = '<div class="vs-novo-filtro"><select id="vsFCol"><option value="">Coluna…</option>' + excel.cab.map(function (h) { return h ? '<option>' + esc(h) + '</option>' : ''; }).join('') + '</select><div id="vsFVal"></div></div>';
    $('#vsFCol').onchange = function () {
      var col = this.value, i = excel.cab.indexOf(col), box = $('#vsFVal'); if (!col) { box.innerHTML = ''; return; }
      var cont = {}; excel.linhas.forEach(function (l) { var v = l[i] === '' || l[i] == null ? '(vazio)' : String(l[i]); cont[v] = (cont[v] || 0) + 1; });
      var vals = Object.keys(cont), numerica = vals.length > 40 && vals.filter(function (v) { return !isNaN(numero(v)); }).length > vals.length * 0.8;
      if (numerica) {
        box.innerHTML = '<div class="vs-linha"><select id="vsFOp" style="width:auto"><option value="menor">abaixo de</option><option value="maior">acima de</option></select><input id="vsFNum" style="width:120px" inputmode="decimal" placeholder="20,00"><button class="btn peq" id="vsFOk">Aplicar</button></div>';
        $('#vsFOk').onclick = function () { var v = numero($('#vsFNum').value); if (isNaN(v)) return toast('Digite um valor.'); filtros.push({ col: col, tipo: $('#vsFOp').value, valor: v }); desenharNova(); };
        return;
      }
      vals.sort(function (a, b) { return cont[b] - cont[a]; });
      box.innerHTML = '<div class="vs-valores">' + vals.slice(0, 300).map(function (v) { return '<label><input type="checkbox" value="' + esc(v) + '">' + esc(v) + ' <span class="muted">(' + cont[v] + ')</span></label>'; }).join('') + '</div><button class="btn peq" id="vsFOk" style="margin-top:6px">Aplicar</button>';
      $('#vsFOk').onclick = function () { var v = Array.prototype.filter.call(box.querySelectorAll('input:checked'), function (c) { return true; }).map(function (c) { return c.value; }); if (!v.length) return toast('Marque pelo menos um valor.'); filtros.push({ col: col, tipo: 'valores', valores: v }); desenharNova(); };
    };
  }
  function resumoSic() { return sicArqs.map(function (x) { return { tipo: x.tipo, de: x.de, ate: x.ate, n: x.boletos.length }; }); }
  async function criar() {
    var b = $('#vsCriar'), msg = $('#vsCriarMsg');
    if (!googleOk()) { msg.innerHTML = '<p class="note"><b>Google desconectado.</b> <button class="btn peq" id="vsConG">Conectar Google</button></p>'; $('#vsConG').onclick = function () { G().entrarPelaPagina(); }; return; }
    var nome = $('#vsNome').value.trim() || 'Verificação Sicoob';
    b.disabled = true; b.textContent = 'Comparando e criando no Google…';
    try {
      var sic = juntarSicoob(sicArqs), dados = montarLinhas(excel, filtros, sic, tipo, agora());
      var g = await criarNoGoogle(nome, dados);
      var extra = 0;
      if (tipo === 'duplicados') extra = await abaDuplicadosSicoob(g.id, duplicadosSicoob(sic));
      var reg = { id: 'v' + Date.now().toString(36), tipo: tipo, nome: nome, planilhaId: g.id, link: g.link, conta: CONTA_PADRAO, arquivo: excel.arquivo, filtro: filtros.map(textoFiltro).join(' · '),
        linhas: dados.linhas.length, sicoob: resumoSic(), duplicadosSicoob: extra, criadoEm: new Date().toISOString(), criadoPor: quem(), resumo: null };
      await alterarRegistro(function (l) { return [reg].concat(l || []); }, 'Verificação Sicoob: nova (' + tipo + ')');
      excel = null; filtros = []; sicArqs = [];
      toast('Comparação pronta e planilha criada no Google ✓'); abrir(reg);
    } catch (e) { b.disabled = false; b.textContent = 'Comparar e criar no Google'; msg.innerHTML = '<p class="note"><b>Não deu:</b> ' + esc(e.message) + '</p>'; }
  }
  // planilhas criadas antes de 10/12 14h30: põe "Não precisa regularizar" na lista da coluna Regularização
  async function validacaoReg(id) {
    var info = await api('GET', '/' + id + '?fields=sheets.properties');
    var sh = (info.sheets || []).map(function (x) { return x.properties; }).filter(function (x) { return x.title === ABA; })[0]; if (!sh) return;
    var faixa = { sheetId: sh.sheetId, startRowIndex: 1, endRowIndex: sh.gridProperties.rowCount, startColumnIndex: C.reg, endColumnIndex: C.reg + 1 };
    await api('POST', '/' + id + ':batchUpdate', { requests: [
      { setDataValidation: { range: faixa, rule: { condition: { type: 'ONE_OF_LIST', values: OPCOES_REG.map(function (v) { return { userEnteredValue: v }; }) }, showCustomUi: true, strict: false } } },
      { addConditionalFormatRule: { index: 0, rule: { ranges: [faixa], booleanRule: { condition: { type: 'TEXT_EQ', values: [{ userEnteredValue: NAO_PRECISA }] }, format: { backgroundColor: { red: 0.925, green: 0.933, blue: 0.957 }, textFormat: { foregroundColor: { red: 0.365, green: 0.396, blue: 0.502 }, bold: true } } } } } }
    ] });
  }
  // aba extra: todos os boletos repetidos no Sicoob (mesmo pagador e valor, vencimentos até 20 dias de distância)
  async function abaDuplicadosSicoob(id, grupos) {
    var titulo = 'Duplicados no Sicoob';
    var cab = ['Grupo', 'Regularização', 'Observação', 'Sacado', 'Nosso número', 'Seu número', 'Entrada', 'Vencimento', 'Valor (R$)', 'Situação no Sicoob'];
    var linhas = []; grupos.forEach(function (g, i) { g.forEach(function (b) { linhas.push([i + 1, '', '', b.sacado, b.nosso, b.seu, b.entrada, b.venc, b.valor, b.situacao || 'situação não encontrada nas planilhas']); }); });
    var r = await api('POST', '/' + id + ':batchUpdate', { requests: [{ addSheet: { properties: { title: titulo, gridProperties: { rowCount: Math.max(linhas.length + 5, 20), columnCount: cab.length, frozenRowCount: 1 } } } }] });
    var sid = r.replies[0].addSheet.properties.sheetId;
    await api('PUT', '/' + id + '/values/' + encodeURIComponent("'" + titulo + "'!A1") + '?valueInputOption=RAW', { values: [cab].concat(linhas.length ? linhas : [['Nenhum boleto repetido no período ✓']]) });
    var cor = function (h) { return { red: parseInt(h.slice(0, 2), 16) / 255, green: parseInt(h.slice(2, 4), 16) / 255, blue: parseInt(h.slice(4, 6), 16) / 255 }; };
    await api('POST', '/' + id + ':batchUpdate', { requests: [
      { repeatCell: { range: { sheetId: sid, startRowIndex: 0, endRowIndex: 1 }, cell: { userEnteredFormat: { backgroundColor: cor('d23c80'), textFormat: { bold: true, foregroundColor: cor('ffffff') } } }, fields: 'userEnteredFormat(backgroundColor,textFormat)' } },
      { setDataValidation: { range: { sheetId: sid, startRowIndex: 1, endRowIndex: linhas.length + 1, startColumnIndex: 1, endColumnIndex: 2 }, rule: { condition: { type: 'ONE_OF_LIST', values: OPCOES_REG.map(function (v) { return { userEnteredValue: v }; }) }, showCustomUi: true } } },
      { updateDimensionProperties: { range: { sheetId: sid, dimension: 'COLUMNS', startIndex: 3, endIndex: 4 }, properties: { pixelSize: 300 }, fields: 'pixelSize' } },
      { updateDimensionProperties: { range: { sheetId: sid, dimension: 'COLUMNS', startIndex: 9, endIndex: 10 }, properties: { pixelSize: 300 }, fields: 'pixelSize' } }
    ] });
    return grupos.length;
  }
  // refaz o resultado da verificação aberta com planilhas novas do Sicoob (não mexe em Regularização / Observação)
  async function refazer(arqs) {
    var msg = $('#vsRefazerMsg'); msg.innerHTML = '<p class="muted">Lendo as planilhas…</p>';
    var antes = sicArqs; sicArqs = [];
    var erros = await carregarSicoob(arqs, true);
    if (!sicPronto()) { sicArqs = antes; msg.innerHTML = '<p class="note"><b>Falta a planilha Entrada.</b> ' + esc(erros.join(' ')) + '</p>'; return; }
    try {
      var sic = juntarSicoob(sicArqs), q = agora(), mapa = await linhasPorChave(aberta.planilhaId), dados = [];
      faturas.forEach(function (f) {
        var r = cruzar(tipo, { cliente: f.cliente, valor: f.valor, venc: f.venc, status: f.status }, sic, f.esperados), nova = [];
        nova[C.reg] = f.reg;
        preencher(nova, r, q);
        var l0 = mapa[f.chave] || f.linha;
        if ((nova[C.reg] || '') !== (f.reg || '')) { f.reg = nova[C.reg] || ''; dados.push({ range: colLetra(C.reg) + l0, values: [[f.reg]] }); }
        f.resultado = nova[C.res]; f.iguais = nova[C.iguais]; f.nosso = nova[C.nosso]; f.sit = nova[C.sit]; f.outros = nova[C.outros]; f.quando = q;
        var l = mapa[f.chave] || f.linha;
        dados.push({ range: colLetra(C.res) + l, values: [[f.resultado]] }, { range: colLetra(C.iguais) + l + ':' + colLetra(C.quando) + l, values: [[f.iguais, f.esperados, f.nosso, f.sit, f.outros, f.quando]] });
      });
      await validacaoReg(aberta.planilhaId).catch(function () { /* planilha antiga: segue */ });
      for (var i = 0; i < dados.length; i += 2000) await gravarCelulas(aberta.planilhaId, dados.slice(i, i + 2000));
      var res = resumoSic();
      await alterarRegistro(function (l) { return (l || []).map(function (r) { return r.id === aberta.id ? Object.assign({}, r, { sicoob: res }) : r; }); }, 'Verificação Sicoob: refeita');
      aberta.sicoob = res; sicArqs = [];
      msg.innerHTML = ''; toast('Resultado refeito com as planilhas novas ✓'); desenharAberta(); salvarResumo();
    } catch (e) { msg.innerHTML = '<p class="note"><b>Não deu:</b> ' + esc(e.message) + '</p>'; }
  }
  function desenharLista() {
    var el = $('#vsLista'); if (!el) return;
    var meus = registro.filter(function (r) { return r.tipo === tipo; });
    if (!meus.length) { el.innerHTML = '<p class="vs-vazio">Nenhuma verificação ainda. Comece pelo passo 1.</p>'; return; }
    el.innerHTML = meus.map(function (r) {
      var rs = r.resumo, d = new Date(r.criadoEm);
      var info = rs ? rs.verificadas + ' de ' + r.linhas + ' verificadas · <b style="color:var(--bad)">' + rs.problemas + ' com problema</b> · ' + rs.regularizadas + ' regularizadas' : r.linhas + ' linhas · ainda não verificada';
      return '<div class="vs-item"><div><strong>' + esc(r.nome) + '</strong><div class="vs-dica">' + info + '</div><div class="vs-dica">Criada por ' + esc(r.criadoPor) + ' em ' + d.toLocaleDateString('pt-BR') + (r.filtro ? ' · ' + esc(r.filtro) : '') + '</div></div>' +
        '<div class="vs-acoes"><button class="btn peq" data-abrir="' + esc(r.id) + '">Abrir</button><a class="btn ghost peq" target="_blank" rel="noopener" href="' + esc(r.link) + '">Abrir no Google</a><button class="btn perigo peq" data-exc="' + esc(r.id) + '">Excluir</button></div></div>';
    }).join('');
    el.querySelectorAll('[data-abrir]').forEach(function (b) { b.onclick = function () { abrir(registro.find(function (r) { return r.id === b.dataset.abrir; })); }; });
    el.querySelectorAll('[data-exc]').forEach(function (b) {
      b.onclick = async function () {
        var r = registro.find(function (x) { return x.id === b.dataset.exc; });
        if (!confirm('Excluir a verificação "' + r.nome + '" da plataforma?\n\nA planilha do Google continua no seu Drive (apague lá, se quiser).')) return;
        try { await alterarRegistro(function (l) { return l.filter(function (x) { return x.id !== r.id; }); }, 'Verificação Sicoob: excluída'); desenharLista(); toast('Excluída da plataforma.'); } catch (e) { toast(e.message); }
      };
    });
  }

  /* ---------- verificação aberta ---------- */
  async function abrir(reg) {
    aberta = reg; faturas = []; filtroTela = 'problema';
    if (location.hash !== '#' + tipo + '/' + reg.id) history.replaceState(null, '', '#' + tipo + '/' + reg.id);
    desenhar();
    await recarregar();
  }
  async function recarregar() {
    var el = $('#vsTabela'); if (el) el.innerHTML = '<p class="muted">Lendo a planilha do Google…</p>';
    if (!googleOk()) { if (el) { el.innerHTML = '<p class="note"><b>Google desconectado.</b> A verificação fica na planilha do Google. <button class="btn peq" id="vsConG">Conectar Google</button></p>'; $('#vsConG').onclick = function () { G().entrarPelaPagina(); }; } return; }
    try { faturas = faturasDaPlanilha(await lerPlanilha(aberta.planilhaId)); desenharAberta(); completarReg(); }
    catch (e) { if ($('#vsTabela')) $('#vsTabela').innerHTML = '<p class="note"><b>Não consegui ler a planilha:</b> ' + esc(e.message) + ' Se ela foi criada por outra pessoa, peça para compartilhar com você no Google.</p>'; }
  }
  // linhas sem problema e com Regularização vazia (planilhas criadas antes da regra): completa com "Não precisa regularizar"
  async function completarReg() {
    var falta = faturas.filter(function (f) { return !f.reg && nivelDe(f.resultado) === 'ok'; }); if (!falta.length) return;
    try {
      await validacaoReg(aberta.planilhaId).catch(function () { /* segue */ });
      var mapa = await linhasPorChave(aberta.planilhaId);
      await gravarCelulas(aberta.planilhaId, falta.map(function (f) { return { range: colLetra(C.reg) + (mapa[f.chave] || f.linha), values: [[NAO_PRECISA]] }; }));
      falta.forEach(function (f) { f.reg = NAO_PRECISA; });
      toast(falta.length + ' linha(s) sem problema marcadas como "' + NAO_PRECISA + '" na planilha ✓'); desenharAberta();
    } catch (e) { /* fica para a próxima vez */ }
  }
  function contagem() {
    var c = { total: faturas.length, verificadas: 0, problemas: 0, regularizadas: 0, naoReg: 0, ok: 0, atencao: 0, pendentes: 0 };
    faturas.forEach(function (f) {
      var n = nivelDe(f.resultado);
      if (f.resultado && n !== 'erro') c.verificadas++; else c.pendentes++;
      if (precisaRegularizar(f.resultado)) { c.problemas++; if (f.reg === 'Regularizado') c.regularizadas++; else c.naoReg++; }
      else if (n === 'ok') c.ok++; else if (n === 'meio') c.atencao++;
    });
    return c;
  }
  function desenharAberta() {
    var T = TIPOS[tipo], c = contagem();
    if (!$('#vsAberta')) {
      painel.innerHTML = '<button class="voltar" id="vsVoltar" style="align-self:flex-start;font:600 14px var(--f-body);color:var(--accent);background:none;border:0;padding:0;cursor:pointer">← Verificações de ' + esc(T.nome.toLowerCase()) + '</button>' +
        '<section class="card" id="vsAberta" style="display:grid;gap:14px"><div class="vs-linha" style="justify-content:space-between"><div><h2 id="vsTit"></h2><div class="vs-dica" id="vsSub"></div></div>' +
        '<div class="vs-acoes"><a class="btn ghost peq" target="_blank" rel="noopener" id="vsLinkG">Abrir no Google</a><button class="btn ghost peq" id="vsAtual">Atualizar do Google</button></div></div>' +
        '<div class="vs-dica" id="vsSicInfo"></div>' +
        '<div class="vs-linha"><label class="btn ghost peq" style="text-transform:none;letter-spacing:0">Refazer com planilhas novas do Sicoob<input type="file" id="vsRefazer" accept=".xlsx,.xls" multiple hidden></label><span class="vs-dica">Anexe de novo as planilhas da Movimentação (todas juntas). Regularização e Observação não são apagadas.</span></div><div id="vsRefazerMsg"></div>' +
        '<div class="vs-resumo" id="vsResumo"></div><div class="vs-rolagem" id="vsTabela"></div></section>';
      $('#vsVoltar').onclick = function () { if (rodando && !confirm('A verificação está rodando. Voltar para a lista mesmo assim? (ela continua até você clicar em Parar)')) return; aberta = null; history.replaceState(null, '', '#' + tipo); desenhar(); };
      $('#vsAtual').onclick = recarregar;
      $('#vsRefazer').onchange = function () { var a = Array.from(this.files); this.value = ''; if (a.length) refazer(a); };
    }
    $('#vsTit').textContent = aberta.nome;
    $('#vsSub').textContent = aberta.linhas + ' linhas' + (aberta.filtro ? ' · ' + aberta.filtro : '') + ' · criada por ' + aberta.criadoPor;
    $('#vsLinkG').href = aberta.link;
    $('#vsSicInfo').innerHTML = (aberta.sicoob ? 'Planilhas do Sicoob usadas: ' + aberta.sicoob.map(function (x) { return '<b>' + esc(TIPOS_MOV[x.tipo] || x.tipo) + '</b> ' + esc(x.de + ' a ' + x.ate) + ' (' + x.n + ')'; }).join(' · ') : '') +
      (aberta.duplicadosSicoob != null ? '<br>Aba <b>Duplicados no Sicoob</b> na planilha do Google: <b>' + aberta.duplicadosSicoob + '</b> grupo(s) de boletos repetidos no período.' : '');
    var cards = [['problema', c.problemas, tipo === 'duplicados' ? 'Duplicados / com problema' : tipo === 'situacao' ? 'Divergentes (Sicoob × sistema)' : 'Não cancelados / pagos', 'ruim'], ['naoreg', c.naoReg, 'Ainda não regularizados', 'ruim'], ['reg', c.regularizadas, 'Regularizados', 'ok'],
      ['atencao', c.atencao, 'Conferir (não achou etc.)', 'meio'], ['ok', c.ok, 'Sem problema', 'ok'], ['todos', c.total, 'Todas as linhas', '']];
    $('#vsResumo').innerHTML = cards.map(function (k) { return '<button class="vs-cont ' + k[3] + '" data-f="' + k[0] + '" aria-pressed="' + (filtroTela === k[0]) + '"><b>' + k[1].toLocaleString('pt-BR') + '</b><small>' + k[2] + '</small></button>'; }).join('');
    $('#vsResumo').querySelectorAll('[data-f]').forEach(function (b) { b.onclick = function () { filtroTela = b.dataset.f; desenharAberta(); }; });
    desenharTabela();
  }
  function visivel(f) {
    var n = nivelDe(f.resultado), prob = precisaRegularizar(f.resultado);
    switch (filtroTela) {
      case 'problema': return prob;
      case 'naoreg': return prob && f.reg !== 'Regularizado';
      case 'reg': return prob && f.reg === 'Regularizado';
      case 'atencao': return !prob && n === 'meio';
      case 'ok': return n === 'ok';
      case 'pendente': return !f.resultado || n === 'erro';
      default: return true;
    }
  }
  function desenharTabela() {
    var el = $('#vsTabela'); if (!el) return;
    var vis = faturas.filter(visivel);
    if (!faturas.length) { if (!el.innerHTML) el.innerHTML = '<p class="vs-vazio">Sem linhas.</p>'; return; }
    if (!vis.length) { el.innerHTML = '<p class="vs-vazio">' + (filtroTela === 'problema' && contagem().verificadas ? 'Nenhum boleto com problema ✓' : 'Nada aqui.') + '</p>'; return; }
    var max = 500;
    el.innerHTML = '<table class="vs-tabela"><thead><tr><th>Cliente</th><th>CPF / CNPJ</th><th>Instalação</th><th>Vencimento</th><th class="num">Valor</th><th>Resultado no Sicoob</th><th>Regularização</th><th>Observação</th></tr></thead><tbody>' +
      vis.slice(0, max).map(function (f) {
        var n = nivelDe(f.resultado), prob = precisaRegularizar(f.resultado);
        var det = [f.nosso ? 'Nosso nº ' + f.nosso : '', f.sit ? 'Situação: ' + f.sit : '', f.outros ? 'Outros no mês: ' + f.outros : '', f.quando ? 'Verificado em ' + f.quando : ''].filter(Boolean).join(' · ');
        return '<tr data-l="' + f.linha + '"' + (f.reg === 'Regularizado' ? ' class="vs-regularizado"' : '') + '><td>' + esc(f.cliente) + '</td><td>' + esc(fmtDoc(f.doc)) + '</td><td>' + esc(f.inst) + '</td><td>' + esc(f.venc) + '</td><td class="num">' + esc(brl(f.valor)) + '</td>' +
          '<td>' + (f.resultado ? '<span class="vs-tag ' + (n === 'erro' ? '' : n) + '">' + esc(f.resultado) + '</span>' : '<span class="muted">—</span>') + (det ? '<div class="vs-det">' + esc(det) + '</div>' : '') + '</td>' +
          '<td>' + (prob || f.reg ? '<select data-reg="' + esc(f.chave) + '"><option value=""></option>' + OPCOES_REG.map(function (o) { return '<option' + (f.reg === o ? ' selected' : '') + '>' + o + '</option>'; }).join('') + '</select>' + (f.por ? '<div class="vs-det">' + esc(f.por) + '</div>' : '') : '') + '</td>' +
          '<td>' + (prob || f.obs ? '<input data-obs="' + esc(f.chave) + '" value="' + esc(f.obs) + '" placeholder="Ex.: dei baixa no nº …">' : '') + '</td></tr>';
      }).join('') + '</tbody></table>' + (vis.length > max ? '<p class="vs-dica">Mostrando ' + max + ' de ' + vis.length + '. A lista completa está na planilha do Google.</p>' : '');
    el.querySelectorAll('[data-reg]').forEach(function (s) { s.onchange = function () { salvarReg(s.dataset.reg, { reg: s.value }); }; });
    el.querySelectorAll('[data-obs]').forEach(function (i) {
      var t = null, salvar = function () { clearTimeout(t); var f = faturas.find(function (x) { return x.chave === i.dataset.obs; }); if (f && f.obs !== i.value) salvarReg(i.dataset.obs, { obs: i.value }, true); };
      i.oninput = function () { clearTimeout(t); t = setTimeout(salvar, 1500); };
      i.onchange = salvar; i.onblur = salvar;
    });
  }
  async function salvarReg(chave, mud, semRedesenhar) {
    var f = faturas.find(function (x) { return x.chave === chave; }); if (!f) return;
    try {
      var mapa = await linhasPorChave(aberta.planilhaId), l = mapa[chave] || f.linha, dados = [];
      if ('reg' in mud) { f.reg = mud.reg; f.por = mud.reg ? quem() + ' em ' + agora() : ''; dados.push({ range: colLetra(C.reg) + l, values: [[f.reg]] }, { range: colLetra(C.por) + l, values: [[f.por]] }); }
      if ('obs' in mud) { f.obs = mud.obs; dados.push({ range: colLetra(C.obs) + l, values: [[f.obs]] }); }
      await gravarCelulas(aberta.planilhaId, dados);
      toast('Salvo na planilha ✓'); if (!semRedesenhar) desenharAberta(); salvarResumo();
    } catch (e) { toast('Não salvou: ' + e.message); }
  }
  var resumoT = null;
  function salvarResumo() {
    clearTimeout(resumoT);
    resumoT = setTimeout(function () {
      var c = contagem(), id = aberta && aberta.id; if (!id) return;
      alterarRegistro(function (l) { return (l || []).map(function (r) { return r.id === id ? Object.assign({}, r, { resumo: { verificadas: c.verificadas, problemas: c.problemas, regularizadas: c.regularizadas, em: new Date().toISOString() } }) : r; }); }, 'Verificação Sicoob: andamento').catch(function () { /* fica para a próxima */ });
    }, 1500);
  }

  /* ---------- rodar a extensão ---------- */
  function iniciar(tudo) {
    var x = E(), T = TIPOS[tipo];
    lerVersoes();
    if (!x.versao) return toast('Instale a extensão “' + T.ext + '” (passo 1 da lista).');
    if (!googleOk()) return toast('Conecte o Google no topo da página.');
    var alvo = faturas.filter(function (f) { return tudo || !f.resultado || nivelDe(f.resultado) === 'erro'; });
    var gs = grupos(alvo); if (!gs.length) return toast('Nada para verificar.');
    var semData = alvo.filter(function (f) { return !janela(f.venc) || !f.doc; });
    rodando = { qual: tipo === 'duplicados' ? 'dup' : 'canc', grupos: gs, porId: {}, pendentes: [], feitos: 0, problemas: 0, inicio: Date.now() };
    gs.forEach(function (g) { rodando.porId[g.id] = g; });
    if (semData.length) semData.forEach(function (f) { f.resultado = 'Erro: sem CPF/CNPJ ou vencimento'; rodando.pendentes.push(f); });
    $('#vsProg').hidden = false; progresso('Começando…');
    desenharAberta();
    extMsg(T.canal, { acao: 'consultar', conta: aberta.conta || CONTA_PADRAO, lista: gs.map(function (g) { return { id: g.id, doc: g.doc, de: g.de, ate: g.ate }; }) });
  }
  function progresso(txt) {
    if (!rodando) return;
    var t = rodando.grupos.length, f = rodando.feitos, pct = t ? Math.round(f / t * 100) : 0;
    $('#vsBarra').style.width = pct + '%';
    var seg = (Date.now() - rodando.inicio) / 1000, falta = f ? Math.round(seg / f * (t - f) / 60) : 0;
    $('#vsProgTxt').textContent = f + ' de ' + t + ' pagadores consultados' + (rodando.problemas ? ' · ' + rodando.problemas + ' com problema' : '') + (f && falta ? ' · faltam uns ' + falta + ' min' : '') + (txt ? ' · ' + txt : '');
  }
  var gravando = Promise.resolve();
  function descarregar(fim) {
    if (!rodando || (!fim && rodando.pendentes.length < 10)) return gravando;
    var lote = rodando.pendentes.splice(0), id = aberta.planilhaId;
    gravando = gravando.then(async function () {
      if (!lote.length) return;
      var mapa = await linhasPorChave(id);
      var dados = lote.map(function (f) {
        var l = mapa[f.chave] || f.linha;
        return [{ range: colLetra(C.res) + l, values: [[f.resultado]] }, { range: colLetra(C.iguais) + l + ':' + colLetra(C.quando) + l, values: [[f.iguais, f.esperados, f.nosso, f.sit, f.outros, f.quando]] }];
      });
      await gravarCelulas(id, [].concat.apply([], dados));
    }).catch(function (e) { toast('Não consegui gravar na planilha: ' + e.message); rodando && (rodando.pendentes = lote.concat(rodando.pendentes)); });
    return gravando;
  }
  function tratarRodada(m) {
    if (m.acao === 'comecou') return progresso('consultando…');
    if (m.acao === 'erro') { toast(m.msg); return; }
    if (m.acao === 'item') {
      var g = rodando.porId[m.id]; if (!g) return;
      rodando.feitos = m.n;
      g.faturas.forEach(function (f) {
        if (m.ok) {
          var r = classificar(tipo, f, m.boletos, f.esperados);
          f.resultado = r.resultado; f.iguais = r.iguais; f.nosso = r.nosso; f.sit = r.situacao; f.outros = r.outros;
          if (r.nivel === 'ruim' || precisaRegularizar(r.resultado)) rodando.problemas++;
        } else { f.resultado = 'Erro: ' + (m.msg || m.erro || 'sem resposta'); f.iguais = ''; f.nosso = ''; f.sit = ''; f.outros = ''; }
        f.quando = agora();
        rodando.pendentes.push(f);
      });
      progresso(); descarregar(false);
      if (m.n % 5 === 0 || !m.ok) desenharAberta();
      return;
    }
    if (m.acao === 'fim' || m.acao === 'desconectou') {
      var motivo = m.acao === 'desconectou' ? 'A extensão foi desligada ou recarregada.' : {
        ok: '', parado: 'Parado por você.', 'sem-aba': 'O Sicoob não está aberto no Chrome.', login: 'O Sicoob está sem login. Faça o login e clique em Continuar.',
        tela: (m.msg ? m.msg + ' ' : '') + 'Abra Cobrança → Consulta → Boleto na aba do Sicoob e clique em Continuar.', conta: m.msg || 'Conta não encontrada.', erro: m.msg || 'Erro na extensão.' }[m.motivo];
      descarregar(true).then(function () {
        var p = rodando ? rodando.problemas : 0; rodando = null;
        $('#vsProg').hidden = true;
        toast(motivo || ('Verificação concluída ✓' + (p ? ' — ' + p + ' com problema.' : ' — nenhum problema.')));
        if (motivo) $('#vsProgTxt').textContent = motivo;
        filtroTela = 'problema'; desenharAberta(); salvarResumo();
        verificarExt();
      });
    }
  }

  /* ---------- início ---------- */
  document.querySelectorAll('.vs-abas [data-tipo]').forEach(function (b) {
    b.onclick = function () {
      if (rodando) return toast('Espere terminar (ou clique em Parar) antes de trocar de aba.');
      tipo = b.dataset.tipo; aberta = null; excel = null; filtros = []; sicArqs = []; history.replaceState(null, '', '#' + tipo); desenhar();
    };
  });
  if (raiz.PLAT && PLAT.marca) { try { PLAT.marca('sicoob', ['wattwise']); } catch (e) { /* nada */ } }
  desenhar();
  setTimeout(statusMov, 800); setInterval(function () { if (!busca.rodando && $('#vsBusca')) statusMov(); }, 20000);
  // a extensão não é usada por enquanto (comparação por planilhas do Sicoob)
  if (!token()) { $('#vsLista') && ($('#vsLista').innerHTML = '<p class="note"><b>Sem acesso aos dados da plataforma.</b> Entre pelo portal.</p>'); return; }
  lerJson('registro.json', []).then(function (a) {
    registro = a.valor || []; desenharLista();
    var m = /^#(duplicados|cancelados|situacao)\/(\w+)/.exec(location.hash);
    if (m) { var r = registro.find(function (x) { return x.id === m[2]; }); if (r) { tipo = m[1]; abrir(r); } }
  }).catch(function (e) { var l = $('#vsLista'); if (l) l.innerHTML = '<p class="note"><b>Não deu:</b> ' + esc(e.message) + '</p>'; });
})(this);
