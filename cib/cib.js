/*
 * CIB dos Geradores — pedido da Daniela em 14/12/2026 (Demandas da CEO: "Planilha dos geradores com o CIB").
 * Uma planilha do Google para cada empresa (WeGen, SmartBen, WattWise), uma linha por usina (instalação) de cada gerador:
 *   dados do gerador · endereço completo · CIB · Situação do CIB · Contato com o gerador · Data do contato · Observação.
 * Entrada: a planilha de geradores que já é usada em Faturas e Contratos
 *   - WattWise: ordem de pagamento (wattwise.app.br → Gerador → Ordem de pagamento → Gerar relatório);
 *   - WeGen e SmartBen: relatório completo de usinas do Origem (RelatorioUsinas-completo….xls).
 * Enviar a planilha de novo só acrescenta usinas novas: o que a equipe preencheu nunca é apagado.
 * Registro das planilhas: central-atendimento-dados/cib/registro.json.
 */
(function (raiz) {
  'use strict';

  /* =================== núcleo (sem tela; testável) =================== */
  var N = function (s) { return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); };
  var dig = function (s) { return String(s == null ? '' : s).replace(/\D/g, ''); };
  var MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  function chavePer(v) { var m = /([a-z]+)\s*\/\s*(\d{4})/.exec(N(v)); var k = m ? MESES.indexOf(m[1]) : -1; return k >= 0 ? m[2] + ('0' + (k + 1)).slice(-2) : ''; }
  function fmtDoc(v) { var d = dig(v); if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4'); if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5'); return String(v == null ? '' : v).trim(); }

  // relatórios XML do Origem (.xls que é XML DataSet): [{ tag: valor }] ou null
  function desescapar(t) {
    return t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(Number(n)); })
      .replace(/&#x([0-9a-f]+);/gi, function (m, n) { return String.fromCharCode(parseInt(n, 16)); }).replace(/&amp;/g, '&');
  }
  function linhasOrigem(bytes) {
    var ini = new TextDecoder('utf-8').decode(bytes.subarray(0, 400)).replace(/^﻿/, '');
    if (!/^\s*<\?xml/.test(ini) || !/<DocumentElement[\s>]/.test(ini)) return null;
    var txt = new TextDecoder('utf-8').decode(bytes), out = [], re = /<Set>([\s\S]*?)<\/Set>/g, m;
    while ((m = re.exec(txt))) {
      var o = {}, rc = /<([A-Za-z_][\w.\-]*)>([\s\S]*?)<\/\1>/g, c;
      while ((c = rc.exec(m[1]))) o[c[1].replace(/_x([0-9a-f]{4})_/gi, function (a, h) { return String.fromCharCode(parseInt(h, 16)); })] = desescapar(c[2]).trim();
      out.push(o);
    }
    return out;
  }
  // matriz [[cabeçalho...], [linha...]] de qualquer arquivo aceito
  function matrizDoArquivo(bytes, nome) {
    var L = linhasOrigem(bytes);
    if (L) { var tags = {}; L.forEach(function (l) { Object.keys(l).forEach(function (k) { tags[k] = 1; }); }); var cab = Object.keys(tags); return [cab].concat(L.map(function (l) { return cab.map(function (k) { return l[k] == null ? '' : l[k]; }); })); }
    var wb = raiz.XLSX.read(bytes, { type: 'array', cellDates: false });
    return raiz.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
  }

  // colunas reconhecidas (ordem de pagamento da WattWise, relatório de usinas do Origem ou outra planilha parecida)
  var COLS = {
    inst: [/^instala|^num.*instala|^n.? ?instala/],
    uc: [/^unidade ?consumidora$|^uc$/],
    gerador: [/^nome ?gerador$|^gerador$|^nomeusina$|^nome ?usina$/, /^nome$/],
    razao: [/^razao ?social$/],
    doc: [/^cnpj$|^cpf ?\/? ?cnpj$|^cpf$|^documento$/],
    sigla: [/^sigla$/],
    conexao: [/^tipo ?conex/],
    status: [/^status ?contrato$|^statuscontrato$/],
    periodo: [/^periodo$|^mes$|^mes de referencia$/],
    endereco: [/^endereco ?completo$/, /^endereco$|^logradouro$|^rua$/],
    numero: [/^numero$|^n.?$/],
    complemento: [/^complemento$/],
    bairro: [/^bairro$/],
    cidade: [/^cidade$|^municipio$/],
    uf: [/^uf$|^estado$/],
    cep: [/^cep$/]
  };
  var STATUS_ATIVO = /^(conectado|em processo de desconexao)$/;

  // lê a planilha e devolve as usinas (uma por instalação), sem repetir
  function lerGeradores(bytes, nome) {
    var m = matrizDoArquivo(bytes, nome), h = -1, mapa = null;
    for (var i = 0; i < Math.min(m.length, 15); i++) {
      var cab = (m[i] || []).map(N), mc = {};
      Object.keys(COLS).forEach(function (k) { COLS[k].some(function (re) { var j = cab.findIndex(function (c) { return re.test(c); }); if (j >= 0) { mc[k] = j; return true; } return false; }); });
      if (mc.inst != null && (mc.gerador != null || mc.razao != null)) { h = i; mapa = mc; break; }
    }
    if (h < 0) throw new Error('Não achei as colunas de instalação e de gerador nessa planilha. Use a ordem de pagamento (WattWise) ou o relatório completo de usinas do Origem (WeGen e SmartBen).');
    var g = function (l, k) { return mapa[k] == null ? '' : String(l[mapa[k]] == null ? '' : l[mapa[k]]).trim(); };
    var linhas = m.slice(h + 1).filter(function (l) { return l && /^\d{9,}$/.test(dig(g(l, 'inst'))) && !/^9+$/.test(dig(g(l, 'inst'))); });
    var tipo = mapa.periodo != null ? 'ordem' : mapa.status != null ? 'usinas' : 'outra';
    // relatório de usinas: só Conectado e Em processo de desconexão (como em Faturas e Contratos)
    if (tipo === 'usinas') linhas = linhas.filter(function (l) { return STATUS_ATIVO.test(N(g(l, 'status'))); });
    // ordem de pagamento: usinas dos 2 meses mais recentes; de cada instalação fica a linha mais nova
    var corte = '';
    if (tipo === 'ordem') { var ks = {}; linhas.forEach(function (l) { var k = chavePer(g(l, 'periodo')); if (k) ks[k] = 1; }); var o = Object.keys(ks).sort(); corte = o.length > 1 ? o[o.length - 2] : (o[0] || ''); }
    var porInst = {};
    linhas.forEach(function (l) {
      var per = chavePer(g(l, 'periodo')); if (corte && per && per < corte) return;
      var inst = dig(g(l, 'inst')), atual = porInst[inst];
      if (atual && atual._per && per && per < atual._per) return;
      var end = [g(l, 'endereco'), g(l, 'numero'), g(l, 'complemento'), g(l, 'bairro')].filter(Boolean).join(', ');
      var nomeG = g(l, 'gerador') || g(l, 'razao');
      if (tipo === 'usinas') nomeG = nomeG.replace(new RegExp('\\s*' + inst + '\\s*$'), ''); // o Origem põe a instalação no fim do nome
      porInst[inst] = { _per: per, inst: inst, uc: dig(g(l, 'uc')), gerador: nomeG, razao: g(l, 'razao'), doc: fmtDoc(g(l, 'doc')), sigla: g(l, 'sigla'), conexao: g(l, 'conexao'),
        periodo: g(l, 'periodo'), endereco: end, cidade: g(l, 'cidade'), uf: g(l, 'uf').toUpperCase(), cep: g(l, 'cep') };
    });
    var out = Object.keys(porInst).map(function (k) { return porInst[k]; }).sort(function (a, b) { return N(a.gerador).localeCompare(N(b.gerador)) || a.inst.localeCompare(b.inst); });
    return { tipo: tipo, usinas: out, temEndereco: mapa.endereco != null || mapa.cidade != null, arquivo: nome || '' };
  }

  // colunas da planilha do Google
  var COLUNAS = ['Gerador', 'Razão social', 'CPF/CNPJ', 'Número da instalação', 'Unidade consumidora', 'Sigla', 'Tipo de conexão', 'Último período',
    'Endereço completo', 'Cidade', 'UF', 'CEP', 'CIB', 'Situação do CIB', 'Contato com o gerador', 'Data do contato', 'Observação', 'Chave (não alterar)'];
  var C = {}; COLUNAS.forEach(function (n, i) { C[n] = i; });
  var SITUACOES = ['A buscar', 'CIB preenchido', 'Sem CIB – rural', 'Sem CIB – urbano'];
  var CONTATOS = ['Não é necessário', 'A solicitar', 'Solicitado ao gerador', 'Gerador respondeu'];
  function linhaDe(u) {
    var l = COLUNAS.map(function () { return ''; });
    l[C['Gerador']] = u.gerador; l[C['Razão social']] = u.razao; l[C['CPF/CNPJ']] = u.doc; l[C['Número da instalação']] = u.inst; l[C['Unidade consumidora']] = u.uc;
    l[C['Sigla']] = u.sigla; l[C['Tipo de conexão']] = u.conexao; l[C['Último período']] = u.periodo;
    l[C['Endereço completo']] = u.endereco; l[C['Cidade']] = u.cidade; l[C['UF']] = u.uf; l[C['CEP']] = u.cep;
    l[C['Situação do CIB']] = 'A buscar'; l[C['Contato com o gerador']] = 'Não é necessário'; l[C['Chave (não alterar)']] = u.inst;
    return l;
  }
  // CIB: 7 letras ou números + dígito (AAAAAAA-D), com ou sem o traço
  function cibValido(v) { return /^[0-9A-Z]{7}-?[0-9A-Z]$/.test(String(v || '').trim().toUpperCase()); }
  // contato que combina com a situação (não troca o que a equipe já marcou quando ainda faz sentido)
  function contatoCerto(sit, contato) {
    var s = N(sit), c = String(contato || '').trim();
    if (/^sem cib/.test(s)) return (!c || c === 'Não é necessário') ? 'A solicitar' : c;
    if (/^cib preenchido/.test(s)) return (c === 'Solicitado ao gerador' || c === 'Gerador respondeu') ? 'Gerador respondeu' : 'Não é necessário';
    if (/^a buscar/.test(s)) return (c === 'Gerador respondeu' || c === 'Solicitado ao gerador') ? c : 'Não é necessário';
    return c;
  }
  function resumo(valores) {
    var cab = (valores[0] || []).map(String), ix = function (n) { var i = cab.indexOf(n); return i < 0 ? C[n] : i; };
    var r = { total: 0, sit: {}, cont: {}, invalidos: 0, repetidos: 0, semEndereco: 0 }, porCib = {};
    valores.slice(1).forEach(function (l) {
      if (!l || !dig(l[ix('Número da instalação')])) return;
      r.total++;
      var s = l[ix('Situação do CIB')] || 'A buscar', c = l[ix('Contato com o gerador')] || '', cib = String(l[ix('CIB')] || '').trim().toUpperCase().replace('-', '');
      r.sit[s] = (r.sit[s] || 0) + 1; if (c) r.cont[c] = (r.cont[c] || 0) + 1;
      if (cib && !cibValido(cib)) r.invalidos++;
      if (cib) (porCib[cib] = porCib[cib] || {})[N(l[ix('Gerador')])] = 1;
      if (!String(l[ix('Endereço completo')] || '').trim()) r.semEndereco++;
    });
    Object.keys(porCib).forEach(function (k) { if (Object.keys(porCib[k]).length > 1) r.repetidos++; });
    return r;
  }

  /* ---------- CIB já achado em planilhas anteriores (um gerador não pode ter CIB novo) ---------- */
  function chaveGer(doc, nome) { var d = dig(doc); return d.length >= 11 ? 'd' + d : (String(nome || '').trim() ? 'n' + N(nome) : ''); }
  // junta o que já foi preenchido em planilhas (valores com cabeçalho): por instalação e por gerador
  function mapaAntigo(listas) {
    var porInst = {}, porGer = {};
    (listas || []).forEach(function (valores) {
      var cab = ((valores && valores[0]) || []).map(String);
      (valores || []).slice(1).forEach(function (l) {
        var o = {}; cab.forEach(function (n, i) { o[n] = l && l[i] != null ? String(l[i]).trim() : ''; });
        var k = dig(o['Chave (não alterar)'] || o['Número da instalação']); if (!k) return;
        var cib = String(o['CIB'] || '').toUpperCase();
        if (!porInst[k] || (!porInst[k]['CIB'] && cib)) porInst[k] = o;
        if (cib) [chaveGer(o['CPF/CNPJ'], ''), chaveGer('', o['Gerador']), chaveGer('', o['Razão social'])].forEach(function (g) { if (g) (porGer[g] = porGer[g] || {})[cib] = k; });
      });
    });
    return { porInst: porInst, porGer: porGer };
  }
  var HERDA = ['Razão social', 'CPF/CNPJ', 'Endereço completo', 'Cidade', 'UF', 'CEP', 'CIB', 'Situação do CIB', 'Contato com o gerador', 'Data do contato', 'Observação'];
  // completa a linha nova com o que a planilha antiga já tinha; devolve 'inst' (mesma usina), 'ger' (CIB de outra usina do mesmo gerador), 'varios' ou ''
  function herdar(linha, m) {
    if (!m) return '';
    var o = m.porInst[dig(linha[C['Chave (não alterar)']])];
    if (o) {
      HERDA.forEach(function (n) { if (o[n] && !String(linha[C[n]] || '').trim()) linha[C[n]] = o[n]; });
      if (o['Situação do CIB']) linha[C['Situação do CIB']] = o['Situação do CIB'];
      if (o['Contato com o gerador']) linha[C['Contato com o gerador']] = o['Contato com o gerador'];
      if (o['CIB']) return 'inst';
    }
    if (String(linha[C['CIB']] || '').trim()) return '';
    var cibs = null;
    [chaveGer(linha[C['CPF/CNPJ']], ''), chaveGer('', linha[C['Gerador']]), chaveGer('', linha[C['Razão social']])].some(function (g) { if (g && m.porGer[g]) { cibs = m.porGer[g]; return true; } return false; });
    if (!cibs) return '';
    var ks = Object.keys(cibs), obs = String(linha[C['Observação']] || '').trim();
    if (ks.length === 1) {
      linha[C['CIB']] = ks[0]; linha[C['Situação do CIB']] = 'CIB preenchido'; linha[C['Contato com o gerador']] = 'Não é necessário';
      linha[C['Observação']] = (obs ? obs + ' · ' : '') + 'CIB trazido da planilha anterior (mesmo gerador, instalação ' + cibs[ks[0]] + ')';
      return 'ger';
    }
    linha[C['Observação']] = (obs ? obs + ' · ' : '') + 'Este gerador já tem CIB na planilha anterior: ' + ks.join(', ') + ' — escolha o certo';
    return 'varios';
  }
  function linhasHerdadas(usinas, m) {
    var cont = { inst: 0, ger: 0, varios: 0 };
    var linhas = usinas.map(function (u) { var l = linhaDe(u), r = herdar(l, m); if (r) cont[r]++; return l; });
    return { linhas: linhas, cont: cont };
  }

  var nucleo = { lerGeradores: lerGeradores, linhaDe: linhaDe, COLUNAS: COLUNAS, C: C, cibValido: cibValido, contatoCerto: contatoCerto, resumo: resumo, chavePer: chavePer, mapaAntigo: mapaAntigo, herdar: herdar, linhasHerdadas: linhasHerdadas };
  raiz.CIBNucleo = nucleo;
  if (typeof document === 'undefined' || !document.getElementById('painel')) return;

  /* =================== tela =================== */
  var EMP = {
    wegen: { nome: 'WeGen', sistema: 'Origem', entrada: 'relatório completo de usinas do Origem' },
    smartben: { nome: 'SmartBen', sistema: 'Origem', entrada: 'relatório completo de usinas do Origem' },
    wattwise: { nome: 'WattWise', sistema: 'wattwise.app.br', entrada: 'ordem de pagamento' }
  };
  var REPO = 'danielamotaxp-code/central-atendimento-dados', PASTA = 'cib', ABA = 'CIB dos Geradores';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var painel = $('#painel');
  // lado WeGen e SmartBen (lado=ws) separado do lado WattWise (lado=ww), como no resto da plataforma
  var LADO = /[?&]lado=ww/.test(location.search) ? 'ww' : /[?&]lado=ws/.test(location.search) ? 'ws' : '';
  var DO_LADO = LADO === 'ww' ? ['wattwise'] : LADO === 'ws' ? ['wegen', 'smartben'] : ['wegen', 'smartben', 'wattwise'];
  var emp0 = (/(wegen|smartben|wattwise)/.exec(location.hash) || [])[1];
  var emp = (emp0 && DO_LADO.indexOf(emp0) >= 0 && emp0) || (LADO ? DO_LADO[DO_LADO.length > 1 ? 1 : 0] : null) || (function () { try { var e = raiz.PLAT && typeof PLAT.espaco === 'function' && PLAT.espaco(); return e && /wattwise/.test(e.id || '') ? 'wattwise' : 'smartben'; } catch (x) { return 'smartben'; } })();
  var registro = {}, lido = null, res = null, ocupado = false, valsCache = null, filtroMsg = { q: '', so: 'pendentes' };
  function toast(m) { var t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 5000); }
  function quem() { return (raiz.PLAT && PLAT.usuario && PLAT.usuario.nome) || 'equipe'; }
  function p2(n) { return ('0' + n).slice(-2); }
  function hojeBR() { var d = new Date(); return p2(d.getDate()) + '/' + p2(d.getMonth() + 1) + '/' + d.getFullYear(); }

  /* ---------- GitHub (registro das planilhas) ---------- */
  function token() { return raiz.PLAT && PLAT.token; }
  function urlGh(arq) { return 'https://api.github.com/repos/' + REPO + '/contents/' + (PASTA + '/' + arq).split('/').map(encodeURIComponent).join('/'); }
  function b64Texto(t) { var b = new TextEncoder().encode(t), s = ''; for (var i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); }
  async function lerRegistro() {
    var r = await fetch(urlGh('registro.json') + '?t=' + Date.now(), { cache: 'no-store', headers: { Authorization: 'Bearer ' + token(), Accept: 'application/vnd.github+json' } });
    if (r.status === 404) return { valor: {}, sha: null };
    if (!r.ok) throw new Error('Não consegui ler o registro das planilhas (' + r.status + ').');
    var j = await r.json(); return { valor: JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(j.content.replace(/\n/g, '')), function (c) { return c.charCodeAt(0); })) || '{}'), sha: j.sha };
  }
  async function salvarRegistro(fn, msg) {
    for (var t = 0; t < 4; t++) {
      var a = await lerRegistro(), novo = fn(a.valor || {});
      var r = await fetch(urlGh('registro.json'), { method: 'PUT', headers: { Authorization: 'Bearer ' + token(), Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: msg + ' (' + quem() + ')', content: b64Texto(JSON.stringify(novo, null, 1) + '\n'), sha: a.sha || undefined }) });
      if (r.ok) { registro = novo; return novo; }
      if ((r.status === 409 || r.status === 422) && t < 3) { await new Promise(function (ok) { setTimeout(ok, 600 * (t + 1)); }); continue; }
      throw new Error('Não consegui salvar o registro (' + r.status + ').');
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
  function cor(h) { return { red: parseInt(h.slice(0, 2), 16) / 255, green: parseInt(h.slice(2, 4), 16) / 255, blue: parseInt(h.slice(4, 6), 16) / 255 }; }
  function L(i) { var s = ''; i++; while (i > 0) { var r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; }
  // fórmulas com ponto e vírgula: a planilha é criada em pt_BR (testado em 14/12/2026)
  // formatação: Arial 12, centralizado, bordas só na tabela, cabeçalho colorido, listas e cores de situação
  function pedidosFormato(sid, nlin) {
    var ncol = COLUNAS.length, tudo = { sheetId: sid, startRowIndex: 0, endRowIndex: nlin, startColumnIndex: 0, endColumnIndex: ncol };
    var col = function (n) { return { sheetId: sid, startRowIndex: 1, endRowIndex: nlin, startColumnIndex: C[n], endColumnIndex: C[n] + 1 }; };
    var borda = { style: 'SOLID', color: cor('9aa3b5') };
    var regraF = function (n, formula, fundo, letra) { return { addConditionalFormatRule: { index: 0, rule: { ranges: [col(n)], booleanRule: { condition: { type: 'CUSTOM_FORMULA', values: [{ userEnteredValue: formula }] }, format: { backgroundColor: cor(fundo), textFormat: { foregroundColor: cor(letra), bold: true } } } } } }; };
    var regraT = function (n, texto, fundo, letra) { return { addConditionalFormatRule: { index: 0, rule: { ranges: [col(n)], booleanRule: { condition: { type: 'TEXT_EQ', values: [{ userEnteredValue: texto }] }, format: { backgroundColor: cor(fundo), textFormat: { foregroundColor: cor(letra), bold: true } } } } } }; };
    var S = L(C['Situação do CIB']), K = L(C['CIB']), Gc = L(C['Gerador']), Ct = L(C['Contato com o gerador']);
    return [
      { repeatCell: { range: tudo, cell: { userEnteredFormat: { textFormat: { fontFamily: 'Arial', fontSize: 12 }, horizontalAlignment: 'CENTER', verticalAlignment: 'MIDDLE', wrapStrategy: 'WRAP' } }, fields: 'userEnteredFormat.textFormat.fontFamily,userEnteredFormat.textFormat.fontSize,userEnteredFormat.horizontalAlignment,userEnteredFormat.verticalAlignment,userEnteredFormat.wrapStrategy' } },
      { repeatCell: { range: { sheetId: sid, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: ncol }, cell: { userEnteredFormat: { backgroundColor: cor('1f2a44'), textFormat: { fontFamily: 'Arial', fontSize: 12, bold: true, foregroundColor: cor('ffffff') } } }, fields: 'userEnteredFormat.backgroundColor,userEnteredFormat.textFormat' } },
      { repeatCell: { range: { sheetId: sid, startRowIndex: 0, endRowIndex: 1, startColumnIndex: C['CIB'], endColumnIndex: C['Observação'] + 1 }, cell: { userEnteredFormat: { backgroundColor: cor('2f6f4f') } }, fields: 'userEnteredFormat.backgroundColor' } },
      { updateBorders: { range: tudo, top: borda, bottom: borda, left: borda, right: borda, innerHorizontal: borda, innerVertical: borda } },
      { setDataValidation: { range: col('Situação do CIB'), rule: { condition: { type: 'ONE_OF_LIST', values: SITUACOES.map(function (v) { return { userEnteredValue: v }; }) }, showCustomUi: true, strict: true } } },
      { setDataValidation: { range: col('Contato com o gerador'), rule: { condition: { type: 'ONE_OF_LIST', values: CONTATOS.map(function (v) { return { userEnteredValue: v }; }) }, showCustomUi: true, strict: true } } },
      { setDataValidation: { range: col('Data do contato'), rule: { condition: { type: 'DATE_IS_VALID' }, strict: false } } },
      { repeatCell: { range: col('Data do contato'), cell: { userEnteredFormat: { numberFormat: { type: 'DATE', pattern: 'dd/mm/yyyy' } } }, fields: 'userEnteredFormat.numberFormat' } },
      regraT('Situação do CIB', 'CIB preenchido', 'e3f4ea', '0f7a3d'), regraT('Situação do CIB', 'Sem CIB – rural', 'fdf0dc', 'a15c00'), regraT('Situação do CIB', 'Sem CIB – urbano', 'fdf0dc', 'a15c00'), regraT('Situação do CIB', 'A buscar', 'eceef4', '3c4463'),
      regraT('Contato com o gerador', 'A solicitar', 'fde8e6', 'b42318'), regraT('Contato com o gerador', 'Solicitado ao gerador', 'fff4cc', '8a6100'), regraT('Contato com o gerador', 'Gerador respondeu', 'e3f4ea', '0f7a3d'), regraT('Contato com o gerador', 'Não é necessário', 'eceef4', '5d6580'),
      // Sem CIB e ninguém marcou contato: avisa
      regraF('Contato com o gerador', '=AND(LEFT($' + S + '2;7)="Sem CIB";OR($' + Ct + '2="";$' + Ct + '2="Não é necessário"))', 'fde8e6', 'b42318'),
      // CIB fora do formato AAAAAAA-D
      regraF('CIB', '=AND(LEN(TRIM($' + K + '2))>0;NOT(REGEXMATCH(UPPER(TRIM($' + K + '2));"^[0-9A-Z]{7}-?[0-9A-Z]$")))', 'fde8e6', 'b42318'),
      // o mesmo CIB em geradores diferentes
      regraF('CIB', '=AND(LEN(TRIM($' + K + '2))>0;COUNTIFS($' + K + ':$' + K + ';$' + K + '2;$' + Gc + ':$' + Gc + ';"<>"&$' + Gc + '2)>0)', 'fbd5f0', '8a1561'),
      // CIB preenchido sem marcar a situação
      regraF('Situação do CIB', '=AND(LEN(TRIM($' + K + '2))>0;$' + S + '2="A buscar")', 'fff4cc', '8a6100'),
      { updateDimensionProperties: { range: { sheetId: sid, dimension: 'COLUMNS', startIndex: 0, endIndex: ncol }, properties: { pixelSize: 150 }, fields: 'pixelSize' } },
      { updateDimensionProperties: { range: { sheetId: sid, dimension: 'COLUMNS', startIndex: 0, endIndex: 2 }, properties: { pixelSize: 260 }, fields: 'pixelSize' } },
      { updateDimensionProperties: { range: { sheetId: sid, dimension: 'COLUMNS', startIndex: C['Endereço completo'], endIndex: C['Endereço completo'] + 1 }, properties: { pixelSize: 320 }, fields: 'pixelSize' } },
      { updateDimensionProperties: { range: { sheetId: sid, dimension: 'COLUMNS', startIndex: C['Situação do CIB'], endIndex: C['Contato com o gerador'] + 1 }, properties: { pixelSize: 200 }, fields: 'pixelSize' } },
      { updateDimensionProperties: { range: { sheetId: sid, dimension: 'COLUMNS', startIndex: C['Observação'], endIndex: C['Observação'] + 1 }, properties: { pixelSize: 300 }, fields: 'pixelSize' } },
      { updateDimensionProperties: { range: { sheetId: sid, dimension: 'COLUMNS', startIndex: C['Chave (não alterar)'], endIndex: C['Chave (não alterar)'] + 1 }, properties: { hiddenByUser: true }, fields: 'hiddenByUser' } },
      { updateDimensionProperties: { range: { sheetId: sid, dimension: 'ROWS', startIndex: 0, endIndex: 1 }, properties: { pixelSize: 46 }, fields: 'pixelSize' } },
      { setBasicFilter: { filter: { range: tudo } } }
    ];
  }
  async function criarPlanilha(dados, antigo) {
    var nlin = dados.usinas.length + 1, ncol = COLUNAS.length, h = linhasHerdadas(dados.usinas, antigo);
    var p = await api('POST', '', { properties: { title: 'CIB dos Geradores – ' + EMP[emp].nome, locale: 'pt_BR', timeZone: 'America/Sao_Paulo' },
      sheets: [{ properties: { title: ABA, gridProperties: { rowCount: nlin, columnCount: ncol, frozenRowCount: 1, frozenColumnCount: 1 } } }] });
    var id = p.spreadsheetId, sid = p.sheets[0].properties.sheetId;
    try { if (window.PLAT && PLAT.google && PLAT.google.abrirParaTodos) await PLAT.google.abrirParaTodos(id); } catch (e) { console.warn(e); }
    await api('PUT', '/' + id + '/values/' + intervalo('A1') + '?valueInputOption=RAW', { values: [COLUNAS].concat(h.linhas) });
    await api('POST', '/' + id + ':batchUpdate', { requests: pedidosFormato(sid, nlin) });
    return { id: id, sid: sid, link: 'https://docs.google.com/spreadsheets/d/' + id + '/edit', cont: h.cont };
  }
  // planilha Excel com as mesmas colunas e o mesmo formato (Arial 12, centralizado, bordas, cabeçalho colorido)
  function baixarExcel(valores) {
    var X = raiz.XLSX, ws = X.utils.aoa_to_sheet(valores), ref = X.utils.decode_range(ws['!ref']);
    var borda = { style: 'thin', color: { rgb: '9AA3B5' } }, bordas = { top: borda, bottom: borda, left: borda, right: borda };
    var cibIni = C['CIB'], cibFim = C['Observação'], CORES = { 'CIB preenchido': ['E3F4EA', '0F7A3D'], 'Sem CIB – rural': ['FDF0DC', 'A15C00'], 'Sem CIB – urbano': ['FDF0DC', 'A15C00'], 'A solicitar': ['FDE8E6', 'B42318'], 'Solicitado ao gerador': ['FFF4CC', '8A6100'], 'Gerador respondeu': ['E3F4EA', '0F7A3D'] };
    for (var r = ref.s.r; r <= ref.e.r; r++) for (var c = ref.s.c; c <= ref.e.c; c++) {
      var a = X.utils.encode_cell({ r: r, c: c }); if (!ws[a]) ws[a] = { t: 's', v: '' };
      var st = { font: { name: 'Arial', sz: 12 }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: bordas };
      if (r === 0) { st.font = { name: 'Arial', sz: 12, bold: true, color: { rgb: 'FFFFFF' } }; st.fill = { patternType: 'solid', fgColor: { rgb: c >= cibIni && c <= cibFim ? '2F6F4F' : '1F2A44' } }; }
      else if (CORES[ws[a].v]) { st.font = { name: 'Arial', sz: 12, bold: true, color: { rgb: CORES[ws[a].v][1] } }; st.fill = { patternType: 'solid', fgColor: { rgb: CORES[ws[a].v][0] } }; }
      ws[a].s = st;
    }
    ws['!cols'] = COLUNAS.map(function (n, i) { return { wch: i < 2 ? 38 : n === 'Endereço completo' || n === 'Observação' ? 44 : n === 'Situação do CIB' || n === 'Contato com o gerador' ? 26 : 20, hidden: n === 'Chave (não alterar)' }; });
    ws['!rows'] = [{ hpx: 40 }]; ws['!autofilter'] = { ref: ws['!ref'] }; ws['!freeze'] = { xSplit: 1, ySplit: 1 };
    var wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, ABA);
    var d = new Date(), nome = 'CIB dos Geradores – ' + EMP[emp].nome + ' – ' + p2(d.getDate()) + '-' + p2(d.getMonth() + 1) + '-' + d.getFullYear() + '.xlsx';
    X.writeFile(wb, nome);
    return nome;
  }
  async function lerValores(id) { var j = await api('GET', '/' + id + '/values/' + intervalo('A1:ZZ') + '?valueRenderOption=FORMATTED_VALUE'); return j.values || []; }
  // acrescenta as usinas novas no fim (nada do que já está é apagado) e atualiza o último período
  async function atualizarPlanilha(reg, dados) {
    var valores = await lerValores(reg.id), cab = (valores[0] || []).map(String);
    var ich = cab.indexOf('Chave (não alterar)'), iper = cab.indexOf('Último período'), ja = {}, linhas = [];
    valores.slice(1).forEach(function (l, i) { var k = dig(l[ich]); if (k) ja[k] = i + 2; });
    var novas = dados.usinas.filter(function (u) { return !ja[u.inst]; }), atual = [], cont = { inst: 0, ger: 0, varios: 0 };
    dados.usinas.forEach(function (u) { if (ja[u.inst] && iper >= 0 && u.periodo) atual.push({ range: "'" + ABA + "'!" + L(iper) + ja[u.inst], values: [[u.periodo]] }); });
    if (atual.length) await api('POST', '/' + reg.id + '/values:batchUpdate', { valueInputOption: 'RAW', data: atual });
    if (novas.length) {
      var ini = valores.length + 1, nlin = valores.length + novas.length;
      var meta = await api('GET', '/' + reg.id + '?fields=sheets.properties');
      var sh = meta.sheets.filter(function (s) { return s.properties.title === ABA; })[0] || meta.sheets[0], sid = sh.properties.sheetId;
      if (sh.properties.gridProperties.rowCount < nlin) await api('POST', '/' + reg.id + ':batchUpdate', { requests: [{ appendDimension: { sheetId: sid, dimension: 'ROWS', length: nlin - sh.properties.gridProperties.rowCount } }] });
      // usina nova de gerador que já tem CIB (nesta planilha ou numa anterior) já entra com o CIB dele
      var h = linhasHerdadas(novas, mapaAntigo([valores].concat(await valoresAnteriores(reg)))); cont = h.cont;
      await api('PUT', '/' + reg.id + '/values/' + intervalo('A' + ini) + '?valueInputOption=RAW', { values: h.linhas });
      // refaz a formatação para cobrir as linhas novas (regras antigas saem antes, para não acumular)
      var fmt = await api('GET', '/' + reg.id + '?fields=sheets(properties.sheetId,conditionalFormats)');
      var shf = fmt.sheets.filter(function (s) { return s.properties.sheetId === sid; })[0], n = (shf && shf.conditionalFormats || []).length, tira = [];
      for (var i = n - 1; i >= 0; i--) tira.push({ deleteConditionalFormatRule: { sheetId: sid, index: i } });
      await api('POST', '/' + reg.id + ':batchUpdate', { requests: tira.concat([{ clearBasicFilter: { sheetId: sid } }]).concat(pedidosFormato(sid, nlin)) });
    }
    return { novas: novas.length, total: valores.length - 1 + novas.length, cont: cont };
  }
  // valores das planilhas anteriores desta empresa (as que foram substituídas por uma planilha nova)
  async function valoresAnteriores(reg) {
    var out = [];
    for (var i = 0; i < ((reg && reg.anteriores) || []).length; i++) { try { out.push(await lerValores(reg.anteriores[i].id)); } catch (e) { console.warn('planilha anterior', e); } }
    return out;
  }
  function textoHerdado(c) {
    if (!c) return '';
    var p = [];
    if (c.inst) p.push(c.inst + ' com o CIB/dados da planilha anterior');
    if (c.ger) p.push(c.ger + ' com o CIB de outra usina do mesmo gerador');
    if (c.varios) p.push(c.varios + ' com mais de um CIB do gerador para escolher (ver Observação)');
    return p.length ? ' · ' + p.join(' · ') : '';
  }
  // acerta a coluna Contato com o gerador conforme a situação (Sem CIB → A solicitar; A buscar / CIB preenchido → Não é necessário)
  async function acertarContatos(reg) {
    var valores = await lerValores(reg.id), cab = (valores[0] || []).map(String), is = cab.indexOf('Situação do CIB'), ic = cab.indexOf('Contato com o gerador'), dados = [];
    if (is < 0 || ic < 0) return 0;
    valores.slice(1).forEach(function (l, i) { var novo = contatoCerto(l[is], l[ic]); if (novo !== (l[ic] || '')) dados.push({ range: "'" + ABA + "'!" + L(ic) + (i + 2), values: [[novo]] }); });
    if (dados.length) await api('POST', '/' + reg.id + '/values:batchUpdate', { valueInputOption: 'RAW', data: dados });
    return dados.length;
  }

  /* ---------- tela ---------- */
  function ondePegar() {
    if (emp === 'wattwise') return '<ol><li>No sistema da WattWise (<b>wattwise.app.br</b>), menu da esquerda: <b>Gerador → Ordem de pagamento</b>.</li><li>Desça até o fim da lista. Não precisa filtrar nada (todos os status, todos os geradores, datas em branco).</li><li>Clique em <b>Gerar relatório</b>. Baixa o arquivo <b>ordemPagamento_….xlsx</b>.</li><li>Envie aqui o arquivo como ele baixou. Entram as usinas que aparecem nos <b>2 meses mais recentes</b> da ordem de pagamento.</li></ol>';
    return '<ol><li>No <b>Origem</b> da ' + EMP[emp].nome + ', gere o relatório <b>completo de usinas</b> (baixa <b>RelatorioUsinas-completo<i>dd-mm-aaaa</i>.xls</b>).</li><li>Envie aqui o arquivo como ele baixou. Entram as usinas <b>Conectadas</b> e <b>Em processo de desconexão</b>.</li></ol>';
  }
  // explicação: o documento CIB_geradores.docx da Daniela, igual (mesmo texto e mesmos links), e depois como preencher a planilha
  var DOC_CIB = "<p><strong><span class=\"cib-mark\">DETALHES IMPORTANTES NA GERAÇÃO DA NOTA FISCAL DOS GERADORES</span></strong></p>\n<p>Na NFS-e Nacional, não basta um único código: o preenchimento exige a combinação de <strong>4 campos técnicos</strong> no XML (além do código CIB do imóvel):</p>\n<p><strong>1. Na nota do Gerador / Dono da Usina (contra a Cooperativa) 80% da nota fiscal será emitida da forma abaixo.</strong></p>\n<p>Quando o proprietário da usina (seja Lucro Presumido, Simples Nacional ou PF contribuinte) faturar os R$ 10.000,00 de aluguel para a cooperativa, ele deve emitir a NFS-e nacional com:</p>\n<ul>\n<li><p><strong>Código de Tributação Nacional (cTribNac):</strong> <strong>99.03.01</strong> (<em>Locação de bens imóveis</em>) ou <strong>99.03.03</strong> (<em>Arrendamento de bens imóveis</em>), conforme o título do contrato. Esse grupo garante que <strong>não incida ISS</strong> (tribISSQN = 4 - Não Incidência).</p></li>\n<li><p><strong>Código NBS (cNBS):</strong> <strong>1.1002.20.00</strong> (<em>Locação de imóveis não residenciais</em> — padrão oficial fixado pelo <a target=\"_blank\" rel=\"noopener\" href=\"https://www.nfse.gov.br/EmissorNacional/Acesso/PrimeiroAcesso\">Portal da NFS-e</a> para o item 99.03 em terrenos, imóveis comerciais ou rurais).</p></li>\n<li><p><strong>CST IBS/CBS:</strong> <strong>200</strong> (<em>Alíquota reduzida</em>).</p></li>\n<li><p><strong>Classificação Tributária (cClassTrib):</strong> <strong>200027</strong> (<em>Operações de locação, cessão onerosa e arrendamento de bens imóveis — redução de 70% na alíquota, art. 261 da LC 214/2025</em>).</p></li>\n<li><p><strong>Cadastro Imobiliário Brasileiro (CIB):</strong> O número único do imóvel (terreno/planta) no CIB precisa constar no grupo específico de imóveis da NFS-e. [<a target=\"_blank\" rel=\"noopener\" href=\"https://www.instagram.com/reel/DfrcIABTu8O/\">1</a>, <a target=\"_blank\" rel=\"noopener\" href=\"https://www.gov.br/nfse/pt-br/perguntas-frequentes\">2</a>, <a target=\"_blank\" rel=\"noopener\" href=\"https://plumascontabil.com.br/2026/11/10/reforma-tributaria-locacao-de-bens-moveis-e-imoveis-exige-adequacao-a-nfs-e-em-dezembro/\">3</a>, <a target=\"_blank\" rel=\"noopener\" href=\"https://www.waxi.com.br/reforma-tributaria/cclasstrib/200027\">4</a>, <a target=\"_blank\" rel=\"noopener\" href=\"https://osmgroup.com.br/reforma-tributaria-locacao-de-imoveis-tera-nfs-e-obrigatoria-a-partir-de-janeiro-de-2027/\">5</a>, <a target=\"_blank\" rel=\"noopener\" href=\"https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/participacao-social/audiencias-e-consultas-publicas/audiencias-e-consultas-publicas-anos-anteriores/arquivos-e-imagens/consulta-publica-rfb-no-01-2018.pdf\">6</a>]</p></li>\n</ul>\n<p><em>(Nota: Se o locador for Pessoa Física não contribuinte, ele não emite NFS-e; nesse caso, a cooperativa registra o contrato e o comprovante de pagamento vinculados ao mesmo <strong>CIB</strong> na escrituração fiscal para comprovar a dedução).</em></p>\n<p><strong><span class=\"cib-mark\">Cadastro do CIB</span></strong></p>\n<p>Você encontra o <strong>código CIB</strong> (formato AAAAAAA-D, com 7 caracteres alfanuméricos + dígito verificador) gratuitamente pela internet no <a target=\"_blank\" rel=\"noopener\" href=\"https://www.sinter.fazenda.gov.br/ecib\">Visualizador do Sinter</a>, gerido pela Receita Federal. [<a target=\"_blank\" rel=\"noopener\" href=\"https://apartamentolivre.com.br/cadastro-imobiliario-brasileiro-cib\">1</a>, <a target=\"_blank\" rel=\"noopener\" href=\"https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/acoes-e-programas/programas-e-atividades/sinter/cib\">2</a>]</p>\n<p>O caminho para localizar o número varia conforme o terreno da usina ser <strong>rural</strong> ou <strong>urbano</strong>: [<a target=\"_blank\" rel=\"noopener\" href=\"https://contabilizaprime.com.br/como-consultar-o-cib-do-seu-imovel/\">1</a>, <a target=\"_blank\" rel=\"noopener\" href=\"https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/acoes-e-programas/programas-e-atividades/sinter/cib\">2</a>]</p>\n<p><strong>1. Consulta unificada no Portal Sinter (Rurais e Urbanos)</strong></p>\n<ol type=\"1\">\n<li><p>Acesse o serviço oficial <a target=\"_blank\" rel=\"noopener\" href=\"https://www.gov.br/pt-br/servicos/consultar-imoveis-no-sinter\">Consultar imóveis no Sinter</a> e entre com uma conta <a target=\"_blank\" rel=\"noopener\" href=\"http://gov.br/\">Gov.br</a> <strong>(nível Prata ou Ouro)</strong>.</p></li>\n<li><p>Clique no ícone da <strong>lupa</strong> (no canto inferior direito do mapa) ou navegue pelo mapa usando a ferramenta de informação (<strong>\"i\"</strong>).</p></li>\n<li><p>Faça a busca utilizando o <strong>Código do INCRA</strong> (para usinas em área rural), a <strong>Inscrição Imobiliária Municipal/IPTU</strong> (para área urbana), o endereço ou as <strong>coordenadas geográficas</strong> da usina.</p></li>\n<li><p>Ao clicar sobre o lote/propriedade, o sistema exibirá a ficha do imóvel com o <strong>número do CIB</strong> e permitirá emitir o extrato <strong>e-CIB</strong>. [<a target=\"_blank\" rel=\"noopener\" href=\"https://www.gov.br/pt-br/servicos/consultar-imoveis-no-sinter\">1</a>, <a target=\"_blank\" rel=\"noopener\" href=\"https://www.youtube.com/watch?v=4OSYmKurVeo&amp;t=31\">2</a>, <a target=\"_blank\" rel=\"noopener\" href=\"https://contabilizaprime.com.br/como-consultar-o-cib-do-seu-imovel/\">3</a>, <a target=\"_blank\" rel=\"noopener\" href=\"https://www.serasa.com.br/blog/cib-imovel/\">4</a>]</p></li>\n</ol>\n<p><strong>2. Caminhos alternativos para Usinas em Área Rural (Mais rápido)</strong></p>\n<p>Como grande parte das usinas solares fica em zona rural, o CIB rural é o mesmo código que substituiu o antigo <strong>NIRF</strong> na Receita Federal: [<a target=\"_blank\" rel=\"noopener\" href=\"https://calculadorarural.com.br/blog/cib-imovel-rural-consultar-nirf\">1</a>]</p>\n<ul>\n<li><p><strong>Nos documentos do proprietário:</strong> Peça ao locador da usina o recibo da última declaração de <strong>ITR (DITR)</strong> ou o <strong>CCIR</strong>. O código de 8 posições que aparece no campo \"CIB/NIRF\" já é o número oficial.</p></li>\n<li><p><strong>Via CNIR:</strong> O proprietário também pode consultar diretamente no portal do <a target=\"_blank\" rel=\"noopener\" href=\"https://www.gov.br/pt-br/servicos/consultar-cadastro-nacional-de-imovel-rural\">Cadastro Nacional de Imóveis Rurais (CNIR)</a>, acessando o menu <em>Meus Imóveis</em> ou <em>Consultar CAFIR</em>. [<a target=\"_blank\" rel=\"noopener\" href=\"https://www.gov.br/pt-br/servicos/consultar-cadastro-nacional-de-imovel-rural\">1</a>, <a target=\"_blank\" rel=\"noopener\" href=\"https://ppn.sc.gov.br/dataset/35d8d871-a57b-4e14-b944-ef5d72465247/resource/de87563f-1665-42c1-a871-6abde643616f/download/tutorial_de_consulta_da_propriedade_do_cib_-_assinado.pdf\">2</a>, <a target=\"_blank\" rel=\"noopener\" href=\"https://apartamentolivre.com.br/cadastro-imobiliario-brasileiro-cib\">3</a>, <a target=\"_blank\" rel=\"noopener\" href=\"https://calculadorarural.com.br/blog/cib-imovel-rural-consultar-nirf\">4</a>]</p></li>\n</ul>\n<p><strong>O que fazer se o imóvel ainda não tiver CIB gerado?</strong></p>\n<ul>\n<li><p><strong>Se o imóvel for Rural:</strong> O proprietário deve acessar o <a target=\"_blank\" rel=\"noopener\" href=\"https://cnir.serpro.gov.br/\">portal do CNIR</a> (cnir.serpro.gov.br) e fazer a vinculação entre o cadastro do INCRA (SNCR) e a Receita Federal (CAFIR) — o sistema gera o CIB gratuitamente na hora. [<a target=\"_blank\" rel=\"noopener\" href=\"https://contabilizaprime.com.br/como-consultar-o-cib-do-seu-imovel/\">1</a>, <a target=\"_blank\" rel=\"noopener\" href=\"https://calculadorarural.com.br/blog/cib-imovel-rural-consultar-nirf\">2</a>]</p></li>\n<li><p><strong>Se o imóvel for Urbano:</strong> O CIB é gerado automaticamente a partir dos dados enviados pela Prefeitura ao Sinter (cujo prazo final de integração para todos os municípios brasileiros encerra-se agora em <strong>31 de dezembro de 2026</strong>). Se não aparecer no mapa do Sinter, o proprietário deve verificar se o cadastro do IPTU está regularizado na Prefeitura local. [<a target=\"_blank\" rel=\"noopener\" href=\"https://lokatell.com.br/blog/lokatell-explica/cib/\">1</a>, <a target=\"_blank\" rel=\"noopener\" href=\"https://contabilizaprime.com.br/como-consultar-o-cib-do-seu-imovel/\">2</a>]</p></li>\n</ul>\n<p><em>(Dica prática: peça para o locador da usina enviar o extrato <strong>e-CIB</strong> ou o comprovante do <strong>CAFIR</strong> no ato da assinatura ou aditivo do contrato de locação, garantindo que o código digitado na NFS-e da cooperativa seja exatamente o mesmo do proprietário).</em></p>\n";
  function tutorial() {
    return '<details class="cib-det card" style="padding:16px 18px"' + (registro[emp] ? '' : ' open') + '><summary>Como achar o CIB de cada gerador (passo a passo)</summary><div class="cib-tut cib-doc">' + DOC_CIB + '</div>' +
      '<div class="cib-tut"><h3>Como preencher a planilha</h3><div class="cib-sit">' +
        '<b>CIB</b><span>O código achado (formato AAAAAAA-D). Depois de colar, mude a <b>Situação do CIB</b> para <b>CIB preenchido</b>.</span>' +
        '<b>Situação do CIB</b><span><b>A buscar</b> (ninguém procurou ainda) · <b>CIB preenchido</b> · <b>Sem CIB – rural</b> (o gerador precisa vincular INCRA e CAFIR no CNIR) · <b>Sem CIB – urbano</b> (prefeitura / IPTU).</span>' +
        '<b>Contato com o gerador</b><span>Só para quem está <b>Sem CIB</b>: <b>A solicitar</b> → <b>Solicitado ao gerador</b> (com a <b>Data do contato</b>) → <b>Gerador respondeu</b>. Para <b>A buscar</b> e <b>CIB preenchido</b> fica <b>Não é necessário</b>.</span>' +
        '<b>Cores de aviso</b><span>Vermelho no CIB = fora do formato AAAAAAA-D. Rosa no CIB = o mesmo CIB em geradores diferentes. Vermelho no contato = está Sem CIB e ninguém marcou o contato. Amarelo na situação = tem CIB, mas a situação ainda está A buscar.</span></div></div>' +
      '</details>';
  }
  function desenhar() {
    document.documentElement.setAttribute('data-emp', emp);
    document.querySelectorAll('.vs-abas [data-emp]').forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.emp === emp)); });
    var reg = registro[emp], E = EMP[emp];
    painel.innerHTML =
      '<section class="card vs-passo"><span class="vs-num">1</span><div><h2>Planilha dos geradores da ' + esc(E.nome) + '</h2>' +
        '<p class="vs-dica">A mesma de Faturas e Contratos: a <b>' + esc(E.entrada) + '</b>. ' + (reg ? 'Enviar de novo só acrescenta as usinas novas; o que já foi preenchido não muda. Se gerar uma planilha nova, cada gerador que já tem CIB continua com o mesmo CIB (nunca um CIB novo para o mesmo gerador).' : 'Ela vira a planilha do Google “CIB dos Geradores – ' + esc(E.nome) + '” e também baixa em Excel.') + '</p>' +
        '<details class="cib-det"><summary>Onde pegar essa planilha?</summary><div class="vs-dica">' + ondePegar() + '</div></details>' +
        '<div class="vs-linha" style="margin-top:10px"><input type="file" id="cArq" accept=".xlsx,.xls,.csv"></div><div id="cLido"></div></div></section>' +
      '<section class="card vs-passo"><span class="vs-num">2</span><div><h2>Planilha (Google e Excel)</h2><div id="cPlan"></div></div></section>' +
      '<section class="card vs-passo"><span class="vs-num">3</span><div><h2>Mensagem para cada gerador</h2><p class="vs-dica">Uma mensagem padrão, já preenchida com os dados de cada gerador (nome, usinas, endereço e o documento certo para usina rural ou urbana). Copie ou abra no WhatsApp e, depois de enviar, marque como solicitado: a planilha registra o contato e a data.</p><div id="cMsgs"></div></div></section>' +
      tutorial();
    $('#cArq').onchange = function () { var f = this.files[0]; this.value = ''; if (f) lerArquivo(f); };
    desenharLido(); desenharPlanilha(); desenharMensagens();
  }
  async function lerArquivo(f) {
    try { lido = lerGeradores(new Uint8Array(await f.arrayBuffer()), f.name); }
    catch (e) { lido = null; toast(e.message); }
    desenharLido();
  }
  function desenharLido() {
    var el = $('#cLido'); if (!el) return;
    if (!lido) { el.innerHTML = ''; return; }
    var gers = {}; lido.usinas.forEach(function (u) { gers[N(u.gerador)] = 1; });
    var reg = registro[emp];
    el.innerHTML = '<p class="note" style="margin-top:10px">Lido: <b>' + esc(lido.arquivo) + '</b> — <b>' + lido.usinas.length + '</b> usina(s) de <b>' + Object.keys(gers).length + '</b> gerador(es)' +
      (lido.tipo === 'ordem' ? ' (meses mais recentes da ordem de pagamento)' : lido.tipo === 'usinas' ? ' (Conectadas e Em processo de desconexão)' : '') + '.' +
      (lido.temEndereco ? '' : ' Essa planilha não tem endereço: as colunas de endereço vêm em branco para vocês completarem.') + '</p>' +
      '<div class="vs-linha" style="margin-top:8px"><button class="btn" id="cGerar"' + (ocupado ? ' disabled' : '') + '>' + (reg ? 'Acrescentar as usinas novas (Google e Excel)' : 'Criar a planilha (Google e Excel)') + '</button>' +
      (reg ? '<button class="btn ghost" id="cNova"' + (ocupado ? ' disabled' : '') + ' title="Cria outra planilha do Google. O CIB de cada gerador vem da planilha atual, para não gerar um CIB novo para quem já tem.">Gerar uma planilha nova (traz os CIBs da atual)</button>' : '') +
      (googleOk() ? '' : '<span class="vs-dica">Precisa do Google conectado (botão no topo da página).</span>') + '<span class="vs-dica" id="cMsg"></span></div>';
    $('#cGerar').onclick = function () { gerar(false); };
    if ($('#cNova')) $('#cNova').onclick = function () { gerar(true); };
  }
  async function gerar(nova) {
    if (!googleOk()) { G() && G().entrarPelaPagina && G().entrarPelaPagina(); return; }
    var b = $(nova === true ? '#cNova' : '#cGerar'), msg = $('#cMsg'); ocupado = true; document.querySelectorAll('#cGerar,#cNova').forEach(function (x) { x.disabled = true; }); b.textContent = 'Trabalhando…';
    try {
      var reg = registro[emp], txt;
      if (!reg || nova === true) {
        // planilha nova: traz o CIB (e o que já foi preenchido) da planilha atual e das anteriores
        var antigo = reg ? mapaAntigo([await lerValores(reg.id)].concat(await valoresAnteriores(reg))) : null;
        var g = await criarPlanilha(lido, antigo);
        await salvarRegistro(function (r) {
          var velho = r[emp] || reg, ant = velho ? [{ id: velho.id, link: velho.link, criadoEm: velho.criadoEm, criadoPor: velho.criadoPor, substituidaEm: new Date().toISOString() }].concat(velho.anteriores || []) : [];
          r[emp] = { id: g.id, link: g.link, criadoEm: new Date().toISOString(), criadoPor: quem(), arquivo: lido.arquivo, usinas: lido.usinas.length };
          if (ant.length) r[emp].anteriores = ant;
          return r;
        }, 'CIB dos Geradores: planilha ' + (reg ? 'nova ' : '') + 'da ' + EMP[emp].nome);
        txt = 'Planilha ' + (reg ? 'nova ' : '') + 'criada com ' + lido.usinas.length + ' usina(s) ✓' + textoHerdado(g.cont);
      } else {
        var a = await atualizarPlanilha(reg, lido);
        await salvarRegistro(function (r) { r[emp] = Object.assign({}, r[emp] || reg, { atualizadoEm: new Date().toISOString(), atualizadoPor: quem(), arquivo: lido.arquivo, usinas: a.total }); return r; }, 'CIB dos Geradores: planilha da ' + EMP[emp].nome + ' atualizada');
        txt = (a.novas ? a.novas + ' usina(s) nova(s) acrescentada(s) ✓' : 'Nenhuma usina nova: a planilha já tinha todas ✓') + textoHerdado(a.cont);
      }
      try { baixarExcel(await lerValores(registro[emp].id)); txt += ' · Excel baixado'; } catch (e) { txt += ' · não consegui baixar o Excel: ' + e.message; }
      lido = null; toast(txt); desenhar(); carregarResumo();
    } catch (e) { msg.textContent = 'Não deu: ' + e.message; ocupado = false; desenharLido(); $('#cMsg').textContent = 'Não deu: ' + e.message; return; }
    ocupado = false;
  }
  function desenharPlanilha() {
    var el = $('#cPlan'); if (!el) return;
    var reg = registro[emp];
    if (!reg) { el.innerHTML = '<p class="vs-dica">Ainda não há planilha da ' + esc(EMP[emp].nome) + '. Envie a planilha dos geradores no passo 1.</p>'; return; }
    var r = res, sit = function (n) { return r && r.sit[n] || 0; };
    el.innerHTML = '<p class="vs-dica" style="margin-top:0"><b>CIB dos Geradores – ' + esc(EMP[emp].nome) + '</b> · criada por ' + esc(reg.criadoPor || '') + (reg.atualizadoEm ? ' · última atualização por ' + esc(reg.atualizadoPor || '') : '') + '</p>' +
      '<div class="vs-linha"><a class="btn" href="' + esc(reg.link) + '" target="_blank" rel="noopener">Abrir a planilha do Google</a><button class="btn ghost" id="cExcel">Baixar em Excel</button><button class="btn ghost" id="cContatos">Acertar a coluna Contato</button><button class="btn ghost peq" id="cRecarrega">Atualizar a contagem</button><span class="vs-dica" id="cMsg2"></span></div>' +
      (!googleOk() ? '<p class="note" style="margin-top:10px">Conecte o Google (botão no topo da página) para ver a contagem.</p>' : !r ? '<p class="vs-dica">Lendo a planilha…</p>' :
        '<div class="vs-resumo" style="margin-top:12px">' +
          '<div class="vs-cont"><b>' + r.total + '</b><small>Usinas na planilha</small></div>' +
          '<div class="vs-cont ok"><b>' + sit('CIB preenchido') + '</b><small>CIB preenchido</small></div>' +
          '<div class="vs-cont"><b>' + sit('A buscar') + '</b><small>A buscar</small></div>' +
          '<div class="vs-cont meio"><b>' + sit('Sem CIB – rural') + '</b><small>Sem CIB – rural</small></div>' +
          '<div class="vs-cont meio"><b>' + sit('Sem CIB – urbano') + '</b><small>Sem CIB – urbano</small></div>' +
          '<div class="vs-cont ruim"><b>' + (r.cont['A solicitar'] || 0) + '</b><small>Contato a solicitar</small></div>' +
          '<div class="vs-cont meio"><b>' + (r.cont['Solicitado ao gerador'] || 0) + '</b><small>Solicitado ao gerador</small></div>' +
        '</div>' +
        ((r.invalidos || r.repetidos || r.semEndereco) ? '<p class="vs-dica" style="margin-top:10px">⚠ ' + [r.invalidos ? r.invalidos + ' CIB fora do formato' : '', r.repetidos ? r.repetidos + ' CIB repetido em geradores diferentes' : '', r.semEndereco ? r.semEndereco + ' usina(s) sem endereço' : ''].filter(Boolean).join(' · ') + ' (marcados em cor na planilha).</p>' : ''));
    $('#cRecarrega').onclick = carregarResumo;
    $('#cExcel').onclick = async function () {
      var b = this; b.disabled = true;
      try { var n = baixarExcel(await lerValores(reg.id)); $('#cMsg2').textContent = 'Baixado: ' + n + ' (pasta Downloads) ✓'; }
      catch (e) { $('#cMsg2').textContent = 'Não deu: ' + e.message; }
      b.disabled = false;
    };
    $('#cContatos').onclick = async function () {
      var b = this; b.disabled = true;
      try { var n = await acertarContatos(reg); $('#cMsg2').textContent = n ? n + ' linha(s) acertada(s) ✓' : 'Já estava tudo certo ✓'; carregarResumo(); }
      catch (e) { $('#cMsg2').textContent = 'Não deu: ' + e.message; }
      b.disabled = false;
    };
  }
  async function carregarResumo() {
    var reg = registro[emp]; res = null; desenharPlanilha();
    if (!reg || !googleOk()) return;
    try { valsCache = await lerValores(reg.id); res = resumo(valsCache); } catch (e) { var m = $('#cMsg2'); if (m) m.textContent = 'Não consegui ler a planilha: ' + e.message; }
    desenharPlanilha(); desenharMensagens();
  }
  /* ---------- passo 3: mensagem padrão para cada gerador ---------- */
  // modelo único; só os dados de cada gerador mudam: {NOME}, {USINAS}, {DOCUMENTOS}, {PRAZO}
  var MODELO_PADRAO = {
    texto: 'Olá, {NOME}! Tudo bem?\n\nAqui é da WattWise / WiseCoop.\n\n*Por que estamos pedindo:* com a Reforma Tributária, a partir de 1º de janeiro de 2027 a nota fiscal (NFS-e) do aluguel da sua usina para a cooperativa passa a ter que informar o *CIB – Cadastro Imobiliário Brasileiro*, que é o “CPF do imóvel” onde a usina está instalada. Sem esse código a nota não pode ser emitida corretamente e o pagamento pode ficar travado.\n\n*Usina(s):*\n{USINAS}\n\n*O que precisamos:*\n{DOCUMENTOS}\n\nPode mandar foto ou PDF por aqui mesmo. Se o terreno não estiver no seu nome (arrendado), por favor nos passe o documento do proprietário ou o nome e o contato dele.\n\nPedimos o retorno até *{PRAZO}*. Qualquer dúvida, estamos à disposição para ajudar no passo a passo.\n\nObrigada!\nEquipe WattWise',
    rural: 'Para a usina em área rural, UM destes documentos do terreno:\n• Recibo da última declaração do ITR (o CIB aparece no campo “CIB/NIRF”); ou\n• CCIR – Certificado de Cadastro de Imóvel Rural (Incra); ou\n• Print do portal CNIR com o CIB.\n\n*Como tirar pelo CNIR (gratuito):* entre em cnir.serpro.gov.br com a conta gov.br do dono do terreno → menu *Meus Imóveis* ou *Consultar CAFIR* → aparece o imóvel com o CIB. Se aparecer sem CIB, no próprio CNIR dá para fazer a vinculação Incra/Receita e o CIB é gerado na hora.',
    urbana: 'Para a usina em área urbana, a *inscrição imobiliária do IPTU* do imóvel (vem impressa no carnê ou na guia do IPTU). Pode ser foto do carnê ou da guia.\n\n*Como tirar:* no site ou no app da prefeitura da cidade, emita a 2ª via do IPTU com o CPF/CNPJ do dono do imóvel; o número da inscrição aparece na guia.'
  };
  function modelo() { var m = (registro[emp] && registro[emp].modelo) || {}; return { texto: m.texto || MODELO_PADRAO.texto, rural: m.rural || MODELO_PADRAO.rural, urbana: m.urbana || MODELO_PADRAO.urbana, prazo: m.prazo || '' }; }
  function dataBR(iso) { var m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(iso || ''); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; }
  // geradores da planilha: um por CPF/CNPJ (ou nome), com todas as usinas dele
  function geradoresDaPlanilha(valores) {
    var cab = ((valores && valores[0]) || []).map(String), ix = function (n) { return cab.indexOf(n); };
    var I = { ger: ix('Gerador'), doc: ix('CPF/CNPJ'), inst: ix('Número da instalação'), end: ix('Endereço da usina (conta Cemig)'), endG: ix('Endereço completo'),
      cid: ix('Cidade da usina'), cidG: ix('Cidade'), cep: ix('CEP da usina'), area: ix('Área da usina'), cib: ix('CIB'), sit: ix('Situação do CIB'), cont: ix('Contato com o gerador'), data: ix('Data do contato') };
    var v = function (l, k) { return I[k] >= 0 && l[I[k]] != null ? String(l[I[k]]).trim() : ''; }, por = {}, ordem = [];
    (valores || []).slice(1).forEach(function (l, i) {
      if (!l || !dig(v(l, 'inst'))) return;
      var k = chaveGer(v(l, 'doc'), v(l, 'ger')) || ('l' + i);
      if (!por[k]) { por[k] = { nome: v(l, 'ger'), doc: v(l, 'doc'), usinas: [] }; ordem.push(k); }
      por[k].usinas.push({ linha: i + 2, inst: dig(v(l, 'inst')), end: v(l, 'end') || v(l, 'endG'), cid: v(l, 'cid') || v(l, 'cidG'), cep: v(l, 'cep'), area: v(l, 'area'), cib: v(l, 'cib'), sit: v(l, 'sit'), cont: v(l, 'cont'), data: v(l, 'data') });
    });
    return { lista: ordem.map(function (k) { return por[k]; }), I: I };
  }
  function titulo(s) { return String(s || '').toLowerCase().replace(/(^|[\s\/(-])([a-zà-ú])/g, function (m, a, b) { return a + b.toUpperCase(); }); }
  function mensagemDe(g, m) {
    var temR = g.usinas.some(function (u) { return /rural/i.test(u.area); }), temU = g.usinas.some(function (u) { return /urbana/i.test(u.area); });
    var docs = temR && temU ? m.rural + '\n\n' + m.urbana : temU ? m.urbana : temR ? m.rural : m.rural + '\n\n' + m.urbana;
    var usinas = g.usinas.filter(function (u) { return !u.cib; }).map(function (u) { return '• Instalação ' + u.inst + ' – ' + titulo(u.end) + (u.cid ? ' – ' + titulo(u.cid) + '/MG' : '') + (u.area ? ' (área ' + u.area.toLowerCase() + ')' : ''); }).join('\n');
    var nome = titulo(g.nome);
    return m.texto.replace(/\{NOME\}/g, nome).replace(/\{USINAS\}/g, usinas).replace(/\{DOCUMENTOS\}/g, docs).replace(/\{PRAZO\}/g, dataBR(m.prazo) || '[defina o prazo acima]');
  }
  function desenharMensagens() {
    var el = $('#cMsgs'); if (!el) return;
    var reg = registro[emp];
    if (!reg) { el.innerHTML = '<p class="vs-dica">Primeiro crie a planilha no passo 1.</p>'; return; }
    if (!googleOk()) { el.innerHTML = '<p class="note">Conecte o Google (botão no topo da página) para montar as mensagens.</p>'; return; }
    if (!valsCache) { el.innerHTML = '<p class="vs-dica">Lendo a planilha…</p>'; return; }
    var m = modelo(), G0 = geradoresDaPlanilha(valsCache), todos = G0.lista;
    var pend = function (g) { return g.usinas.some(function (u) { return !u.cib; }); };
    var solic = function (g) { return g.usinas.every(function (u) { return u.cib || /^(Solicitado ao gerador|Gerador respondeu)$/.test(u.cont); }); };
    var q = N(filtroMsg.q), lista = todos.filter(function (g) {
      if (q && N(g.nome + ' ' + g.doc + ' ' + g.usinas.map(function (u) { return u.inst + ' ' + u.cid; }).join(' ')).indexOf(q) < 0) return false;
      if (filtroMsg.so === 'pendentes') return pend(g) && !solic(g);
      if (filtroMsg.so === 'solicitados') return pend(g) && solic(g);
      return true;
    });
    var nPend = todos.filter(function (g) { return pend(g) && !solic(g); }).length, nSol = todos.filter(function (g) { return pend(g) && solic(g); }).length;
    el.innerHTML =
      '<details class="cib-det"' + (m.prazo ? '' : ' open') + '><summary>Mensagem padrão (editar o texto e o prazo)</summary>' +
        '<p class="vs-dica">Os campos entre chaves são trocados pelos dados de cada gerador: <b>{NOME}</b>, <b>{USINAS}</b> (instalação, endereço e cidade de cada usina sem CIB), <b>{DOCUMENTOS}</b> (o texto de rural, de urbana ou os dois, conforme as usinas do gerador) e <b>{PRAZO}</b>.</p>' +
        '<label class="vs-dica"><b>Prazo para o gerador responder</b> <input type="date" id="mPrazo" value="' + esc(m.prazo) + '"></label>' +
        '<label class="vs-dica" style="display:block;margin-top:8px"><b>Mensagem</b><textarea id="mTexto" rows="14" style="width:100%">' + esc(m.texto) + '</textarea></label>' +
        '<label class="vs-dica" style="display:block;margin-top:8px"><b>{DOCUMENTOS} – usina rural</b><textarea id="mRural" rows="7" style="width:100%">' + esc(m.rural) + '</textarea></label>' +
        '<label class="vs-dica" style="display:block;margin-top:8px"><b>{DOCUMENTOS} – usina urbana</b><textarea id="mUrbana" rows="5" style="width:100%">' + esc(m.urbana) + '</textarea></label>' +
        '<div class="vs-linha" style="margin-top:8px"><button class="btn" id="mSalvar">Salvar a mensagem padrão</button><button class="btn ghost" id="mPadrao">Voltar ao texto original</button><span class="vs-dica" id="mMsg"></span></div>' +
      '</details>' +
      '<div class="vs-linha" style="margin-top:12px"><input type="search" id="mBusca" placeholder="Procurar gerador, CNPJ, instalação ou cidade" value="' + esc(filtroMsg.q) + '" style="flex:1;min-width:220px">' +
        '<select id="mSo"><option value="pendentes"' + (filtroMsg.so === 'pendentes' ? ' selected' : '') + '>A enviar (' + nPend + ')</option><option value="solicitados"' + (filtroMsg.so === 'solicitados' ? ' selected' : '') + '>Já solicitados (' + nSol + ')</option><option value="todos"' + (filtroMsg.so === 'todos' ? ' selected' : '') + '>Todos (' + todos.length + ')</option></select></div>' +
      (lista.length ? '' : '<p class="vs-dica">Nenhum gerador neste filtro.</p>') +
      lista.map(function (g, i) {
        var txt = mensagemDe(g, m), feito = solic(g) && pend(g), datas = g.usinas.map(function (u) { return u.data; }).filter(Boolean);
        return '<div class="cib-quadro cib-ger" data-i="' + i + '"><div class="vs-linha" style="justify-content:space-between"><div><b>' + esc(titulo(g.nome)) + '</b> <span class="vs-dica">' + esc(g.doc) + ' · ' + g.usinas.length + ' usina(s)</span>' +
          (feito ? ' <span class="cib-tag ok">Solicitado' + (datas.length ? ' em ' + esc(datas[0]) : '') + '</span>' : !pend(g) ? ' <span class="cib-tag ok">CIB preenchido</span>' : ' <span class="cib-tag">A enviar</span>') + '</div>' +
          '<div class="vs-linha"><button class="btn peq" data-a="copiar">Copiar mensagem</button><a class="btn ghost peq" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(txt) + '">Abrir no WhatsApp</a>' +
          (pend(g) && !feito ? '<button class="btn ghost peq" data-a="marcar">Marcar como solicitado</button>' : '') + '</div></div>' +
          '<details class="cib-det"><summary>Ver a mensagem</summary><pre class="cib-msg">' + esc(txt) + '</pre></details></div>';
      }).join('');
    $('#mBusca').oninput = function () { filtroMsg.q = this.value; var p = this.selectionStart; desenharMensagens(); var b = $('#mBusca'); b.focus(); try { b.setSelectionRange(p, p); } catch (e) { /* */ } };
    $('#mSo').onchange = function () { filtroMsg.so = this.value; desenharMensagens(); };
    var salvar = async function (novo, aviso) {
      var b = $('#mSalvar'); b.disabled = true; $('#mMsg').textContent = 'Salvando…';
      try { await salvarRegistro(function (r) { r[emp] = Object.assign({}, r[emp], { modelo: novo }); return r; }, 'CIB dos Geradores: mensagem padrão da ' + EMP[emp].nome); toast(aviso); desenharMensagens(); }
      catch (e) { $('#mMsg').textContent = 'Não deu: ' + e.message; b.disabled = false; }
    };
    $('#mSalvar').onclick = function () { salvar({ texto: $('#mTexto').value, rural: $('#mRural').value, urbana: $('#mUrbana').value, prazo: $('#mPrazo').value }, 'Mensagem padrão salva ✓'); };
    $('#mPadrao').onclick = function () { salvar({ prazo: $('#mPrazo').value }, 'Voltou ao texto original ✓'); };
    el.querySelectorAll('.cib-ger').forEach(function (box) {
      var g = lista[Number(box.dataset.i)];
      box.querySelector('[data-a=copiar]').onclick = async function () {
        var t = mensagemDe(g, modelo());
        try { await navigator.clipboard.writeText(t); toast('Mensagem de ' + titulo(g.nome) + ' copiada ✓'); }
        catch (e) { var ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); toast('Mensagem copiada ✓'); }
      };
      var mk = box.querySelector('[data-a=marcar]');
      if (mk) mk.onclick = async function () {
        mk.disabled = true; mk.textContent = 'Marcando…';
        try {
          var I = geradoresDaPlanilha(valsCache).I, dados = [];
          g.usinas.forEach(function (u) { if (u.cib) return;
            if (I.cont >= 0) dados.push({ range: "'" + ABA + "'!" + L(I.cont) + u.linha, values: [['Solicitado ao gerador']] });
            if (I.data >= 0) dados.push({ range: "'" + ABA + "'!" + L(I.data) + u.linha, values: [[hojeBR()]] });
            if (I.sit >= 0 && (!u.sit || u.sit === 'A buscar')) dados.push({ range: "'" + ABA + "'!" + L(I.sit) + u.linha, values: [[/urbana/i.test(u.area) ? 'Sem CIB – urbano' : 'Sem CIB – rural']] });
          });
          await api('POST', '/' + reg.id + '/values:batchUpdate', { valueInputOption: 'USER_ENTERED', data: dados });
          toast(titulo(g.nome) + ': marcado como solicitado ✓'); await carregarResumo();
        } catch (e) { toast('Não deu: ' + e.message); mk.disabled = false; mk.textContent = 'Marcar como solicitado'; }
      };
    });
  }

  document.querySelectorAll('.vs-abas [data-emp]').forEach(function (b) { if (DO_LADO.indexOf(b.dataset.emp) < 0) b.remove(); });
  if (DO_LADO.length < 2) { var ab = $('.vs-abas'); if (ab) ab.hidden = true; }
  document.querySelectorAll('.vs-abas [data-emp]').forEach(function (b) {
    b.onclick = function () { if (ocupado) return; emp = b.dataset.emp; lido = null; res = null; history.replaceState(null, '', '#' + emp); desenhar(); carregarResumo(); };
  });
  if (raiz.PLAT && PLAT.marca) { try { PLAT.marca(LADO === 'ww' ? 'cib' : 'cib-ws', DO_LADO); } catch (e) { /* nada */ } }
  if (/[?&]teste=1/.test(location.search)) raiz.__cibExcel = baixarExcel;
  desenhar();
  if (!token()) { $('#cPlan').innerHTML = '<p class="note"><b>Sem acesso aos dados da plataforma.</b> Entre pelo portal.</p>'; return; }
  lerRegistro().then(function (a) { registro = a.valor || {}; desenhar(); carregarResumo(); })
    .catch(function (e) { $('#cPlan').innerHTML = '<p class="note"><b>Não deu:</b> ' + esc(e.message) + '</p>'; });
  // quando o Google conecta depois, mostra a contagem
  var tentativas = 0, vigia = setInterval(function () { if (googleOk() && registro[emp] && !res) { carregarResumo(); clearInterval(vigia); } if (++tentativas > 60) clearInterval(vigia); }, 2000);
})(this);
