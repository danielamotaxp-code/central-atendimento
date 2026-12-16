/*
 * Distratos de Geradores (WattWise) — tela. Pedido da Daniela em 14/12/2026.
 * Dois tipos, cada um com a sua página: sem pendências ('sem') e 60 dias úteis ('d60').
 * Em cada um: Novo distrato (anexar o contrato do gerador para tirar os dados, ou digitar; pessoa jurídica ou física),
 * Planilha (uma planilha do Google por tipo, para gerar vários de uma vez) e Distratos gerados (Word, PDF, editar, excluir).
 * Arquivos em central-atendimento-dados/distratos-geradores/:
 *   modelo-sem-pendencias.docx · modelo-60-dias.docx · registro.json { planilhas: { sem, d60 }, gerados: [...] }
 *   gerados/<tipo>/<AAAA-MM>/<arquivo>.docx (+ .pdf, feito pela automação do repositório) e o contrato original anexado.
 */
(function (raiz) {
  'use strict';
  var D = raiz.DistratoGeradores;
  var REPO = 'danielamotaxp-code/central-atendimento-dados', PASTA = 'distratos-geradores';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var p2 = function (n) { return ('0' + n).slice(-2); };
  function hojeBR() { var d = new Date(); return p2(d.getDate()) + '/' + p2(d.getMonth() + 1) + '/' + d.getFullYear(); }
  function isoDe(br) { var p = D.partes(br); return p ? p.a + '-' + p2(p.m) + '-' + p2(p.d) : ''; }
  function toast(m) { var t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 5200); }
  function quem() { return (raiz.PLAT && PLAT.usuario && PLAT.usuario.nome) || 'equipe'; }

  /* ---------- GitHub ---------- */
  function token() { return raiz.PLAT && PLAT.token; }
  function url(arq) { return 'https://api.github.com/repos/' + REPO + '/contents/' + (PASTA + '/' + arq).split('/').map(encodeURIComponent).join('/'); }
  async function gh(metodo, arq, corpo, raw) {
    return fetch(url(arq) + (metodo === 'GET' ? '?t=' + Date.now() : ''), { method: metodo, cache: 'no-store',
      headers: Object.assign({ Authorization: 'Bearer ' + token(), Accept: raw ? 'application/vnd.github.raw' : 'application/vnd.github+json' }, corpo ? { 'Content-Type': 'application/json' } : {}),
      body: corpo ? JSON.stringify(corpo) : undefined });
  }
  function b64(bytes) { var s = ''; for (var i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); }
  function b64Texto(t) { return b64(new TextEncoder().encode(t)); }
  async function lerJson(arq, padrao) {
    var r = await gh('GET', arq); if (r.status === 404) return { valor: padrao, sha: null };
    if (!r.ok) throw new Error('Não consegui ler ' + arq + ' (' + r.status + ').');
    var j = await r.json(), txt = new TextDecoder().decode(Uint8Array.from(atob(j.content.replace(/\n/g, '')), function (c) { return c.charCodeAt(0); }));
    return { valor: txt ? JSON.parse(txt) : padrao, sha: j.sha };
  }
  async function lerBytes(arq) { var r = await gh('GET', arq, null, true); if (!r.ok) throw new Error('Não consegui baixar ' + arq + ' (' + r.status + ').'); return new Uint8Array(await r.arrayBuffer()); }
  async function existe(arq) { var r = await gh('GET', arq); return r.ok; }
  async function gravar(arq, bytes, msg) {
    for (var t = 0; t < 4; t++) {
      var a = await gh('GET', arq), sha = a.ok ? (await a.json()).sha : undefined;
      var r = await gh('PUT', arq, { message: msg + ' (' + quem() + ')', content: b64(bytes), sha: sha });
      if (r.ok) return;
      if ((r.status === 409 || r.status === 422) && t < 3) { await new Promise(function (ok) { setTimeout(ok, 600 * (t + 1)); }); continue; }
      throw new Error('Não consegui salvar ' + arq + ' (' + r.status + ').');
    }
  }
  async function apagar(arq, msg) {
    var a = await gh('GET', arq); if (!a.ok) return;
    var r = await gh('DELETE', arq, { message: msg + ' (' + quem() + ')', sha: (await a.json()).sha });
    if (!r.ok && r.status !== 404) throw new Error('Não consegui apagar ' + arq + ' (' + r.status + ').');
  }
  async function alterarRegistro(fn, msg) {
    for (var t = 0; t < 4; t++) {
      var a = await lerJson('registro.json', { planilhas: {}, gerados: [] }), novo = fn(a.valor || { planilhas: {}, gerados: [] });
      var r = await gh('PUT', 'registro.json', { message: msg + ' (' + quem() + ')', content: b64Texto(JSON.stringify(novo, null, 1) + '\n'), sha: a.sha || undefined });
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
  var ABA = 'Distratos';
  // campos do distrato (chave → título), na ordem das colunas
  function camposDados(tipo) {
    return [['pessoa', 'Tipo de pessoa'], ['nome', 'Gerador (nome ou razão social)'], ['documento', 'CNPJ / CPF'],
      ['rg', 'RG (pessoa física)'], ['nacionalidade', 'Nacionalidade (pessoa física)'], ['estadoCivil', 'Estado civil (pessoa física)'], ['profissao', 'Profissão (pessoa física)'], ['genero', 'Gênero (pessoa física)'],
      ['cep', 'CEP'], ['rua', 'Rua'], ['numero', 'Número'], ['complemento', 'Complemento'], ['bairro', 'Bairro'], ['municipio', 'Município'], ['uf', 'UF'],
      ['instalacao', 'Número da instalação'], ['dataContrato', 'Data do contrato original'],
      tipo === 'sem' ? ['enderecoUsina', 'Endereço da usina'] : ['dataSolicitacao', 'Data da solicitação de encerramento'],
      ['dataDistrato', 'Data do distrato']];
  }
  // planilha para completar (vários de uma vez): uma por planilha enviada
  function colunas(tipo) { return [['situacao', 'Situação']].concat(camposDados(tipo)).concat([['falta', 'O que falta'], ['geradoEm', 'Gerado em'], ['arquivo', 'Arquivo'], ['obs', 'Observação'], ['id', 'Id (não alterar)']]); }
  // planilha de distratos gerados (registro, como a dos Contratos): uma por tipo
  function colunasReg(tipo) { return [['dataGeracao', 'Data de geração'], ['por', 'Gerado por']].concat(camposDados(tipo)).concat([['arquivo', 'Arquivo'], ['origem', 'Origem'], ['id', 'Id (não alterar)']]); }
  var SITUACOES = ['Gerar', 'Gerado', 'Falta dado', 'Não gerar'];
  function L(i) { var s = ''; i++; while (i > 0) { var r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; }
  function cor(h) { return { red: parseInt(h.slice(0, 2), 16) / 255, green: parseInt(h.slice(2, 4), 16) / 255, blue: parseInt(h.slice(4, 6), 16) / 255 }; }
  function pedidosBase(cols, sid, nlin) {
    var nc = cols.length, ix = function (k) { return cols.findIndex(function (c) { return c[0] === k; }); };
    var tudo = { sheetId: sid, startRowIndex: 0, endRowIndex: nlin, startColumnIndex: 0, endColumnIndex: nc }, borda = { style: 'SOLID', color: cor('9aa3b5') };
    var larg = function (k, px) { var i = ix(k); return i < 0 ? null : { updateDimensionProperties: { range: { sheetId: sid, dimension: 'COLUMNS', startIndex: i, endIndex: i + 1 }, properties: { pixelSize: px }, fields: 'pixelSize' } }; };
    var pf = ix('rg'), pfFim = ix('genero');
    return [
      { repeatCell: { range: { sheetId: sid, startRowIndex: 1, endRowIndex: nlin, startColumnIndex: 0, endColumnIndex: nc }, cell: { userEnteredFormat: { numberFormat: { type: 'TEXT' } } }, fields: 'userEnteredFormat.numberFormat' } },
      { repeatCell: { range: tudo, cell: { userEnteredFormat: { textFormat: { fontFamily: 'Arial', fontSize: 12 }, horizontalAlignment: 'CENTER', verticalAlignment: 'MIDDLE', wrapStrategy: 'WRAP' } }, fields: 'userEnteredFormat.textFormat.fontFamily,userEnteredFormat.textFormat.fontSize,userEnteredFormat.horizontalAlignment,userEnteredFormat.verticalAlignment,userEnteredFormat.wrapStrategy' } },
      { repeatCell: { range: { sheetId: sid, startRowIndex: 1, endRowIndex: nlin, startColumnIndex: 0, endColumnIndex: nc }, cell: { userEnteredFormat: { backgroundColor: cor('ffffff'), textFormat: { fontFamily: 'Arial', fontSize: 12, bold: false, foregroundColor: cor('222222') } } }, fields: 'userEnteredFormat.backgroundColor,userEnteredFormat.textFormat' } }, // linhas brancas (as linhas acrescentadas não herdam o cabeçalho)
      { repeatCell: { range: { sheetId: sid, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: nc }, cell: { userEnteredFormat: { backgroundColor: cor('e8eef7'), textFormat: { fontFamily: 'Arial', fontSize: 12, bold: true, foregroundColor: cor('1f2a44') } } }, fields: 'userEnteredFormat.backgroundColor,userEnteredFormat.textFormat' } },
      { repeatCell: { range: { sheetId: sid, startRowIndex: 0, endRowIndex: 1, startColumnIndex: pf, endColumnIndex: pfFim + 1 }, cell: { userEnteredFormat: { backgroundColor: cor('efe7f7') } }, fields: 'userEnteredFormat.backgroundColor' } },
      { updateBorders: { range: tudo, top: borda, bottom: borda, left: borda, right: borda, innerHorizontal: borda, innerVertical: borda } },
      { updateDimensionProperties: { range: { sheetId: sid, dimension: 'COLUMNS', startIndex: 0, endIndex: nc }, properties: { pixelSize: 160 }, fields: 'pixelSize' } },
      larg('nome', 320), larg('rua', 260), larg('falta', 300), larg('arquivo', 300), larg('obs', 300), larg('enderecoUsina', 340),
      { updateDimensionProperties: { range: { sheetId: sid, dimension: 'COLUMNS', startIndex: ix('id'), endIndex: ix('id') + 1 }, properties: { hiddenByUser: true }, fields: 'hiddenByUser' } },
      { updateDimensionProperties: { range: { sheetId: sid, dimension: 'ROWS', startIndex: 0, endIndex: 1 }, properties: { pixelSize: 52 }, fields: 'pixelSize' } },
      { setBasicFilter: { filter: { range: tudo } } }
    ].filter(Boolean);
  }
  function pedidosFormato(tipo, sid, nlin) {
    var cols = colunas(tipo), ix = function (k) { return cols.findIndex(function (c) { return c[0] === k; }); };
    var col = function (k) { var i = ix(k); return { sheetId: sid, startRowIndex: 1, endRowIndex: Math.max(nlin, 2), startColumnIndex: i, endColumnIndex: i + 1 }; };
    var lista = function (k, vals) { return { setDataValidation: { range: col(k), rule: { condition: { type: 'ONE_OF_LIST', values: vals.map(function (v) { return { userEnteredValue: v }; }) }, showCustomUi: true, strict: false } } }; };
    var regra = function (k, texto, fundo, letra) { return { addConditionalFormatRule: { index: 0, rule: { ranges: [col(k)], booleanRule: { condition: { type: 'TEXT_EQ', values: [{ userEnteredValue: texto }] }, format: { backgroundColor: cor(fundo), textFormat: { foregroundColor: cor(letra), bold: true } } } } } }; };
    var pf = ix('rg'), pfFim = ix('genero'), S = L(ix('pessoa'));
    return pedidosBase(cols, sid, nlin).concat([
      lista('situacao', SITUACOES), lista('pessoa', ['Pessoa jurídica', 'Pessoa física']), lista('genero', ['Masculino', 'Feminino']),
      lista('estadoCivil', ['solteiro', 'solteira', 'casado', 'casada', 'divorciado', 'divorciada', 'viúvo', 'viúva', 'em união estável']), lista('uf', Object.keys(D.UFS)),
      regra('situacao', 'Gerado', 'e3f4ea', '0f7a3d'), regra('situacao', 'Falta dado', 'fde8e6', 'b42318'), regra('situacao', 'Gerar', 'fff4cc', '8a6100'), regra('situacao', 'Não gerar', 'eceef4', '5d6580'),
      { addConditionalFormatRule: { index: 0, rule: { ranges: [{ sheetId: sid, startRowIndex: 1, endRowIndex: Math.max(nlin, 2), startColumnIndex: pf, endColumnIndex: pfFim + 1 }], booleanRule: { condition: { type: 'CUSTOM_FORMULA', values: [{ userEnteredValue: '=FALSE' }] }, format: { backgroundColor: cor('fff4cc') } } } } }
    ]);
  }
  function linhaCom(cols, d) { return cols.map(function (c) { return d[c[0]] == null ? '' : String(d[c[0]]); }); }
  function linhaDe(tipo, d) { return linhaCom(colunas(tipo), d); }
  async function lerAba(id, cols) {
    var j = await api('GET', '/' + id + '/values/' + encodeURIComponent("'" + ABA + "'!A1:ZZ") + '?valueRenderOption=FORMATTED_VALUE');
    var v = j.values || [], cab = (v[0] || []).map(String), pos = {};
    cols.forEach(function (c) { pos[c[0]] = cab.indexOf(c[1]); });
    return { id: id, pos: pos, linhas: v.slice(1).map(function (l, i) { var d = { _linha: i + 2 }; cols.forEach(function (c) { d[c[0]] = pos[c[0]] >= 0 ? String(l[pos[c[0]]] == null ? '' : l[pos[c[0]]]).trim() : ''; }); return d; }) };
  }
  async function escreverCelulas(id, dados) { if (dados.length) await api('POST', '/' + id + '/values:batchUpdate', { valueInputOption: 'RAW', data: dados }); }
  function nomeTipo(tipo) { return D.TIPOS[tipo].nome.replace(/^Distrato (com )?/, ''); }
  async function criarAba(titulo, cols, linhas, pedidos) {
    var nlin = Math.max(linhas.length + 1, 100);
    var p = await api('POST', '', { properties: { title: titulo, locale: 'pt_BR', timeZone: 'America/Sao_Paulo' },
      sheets: [{ properties: { title: ABA, gridProperties: { rowCount: nlin, columnCount: cols.length, frozenRowCount: 1, frozenColumnCount: 3 } } }] });
    var id = p.spreadsheetId, sid = p.sheets[0].properties.sheetId;
    await api('POST', '/' + id + ':batchUpdate', { requests: pedidos(sid, nlin) });
    await abrirParaTodos(id);
    await api('PUT', '/' + id + '/values/' + encodeURIComponent("'" + ABA + "'!A1") + '?valueInputOption=RAW', { values: [cols.map(function (c) { return c[1]; })].concat(linhas.map(function (d) { return linhaCom(cols, d); })) });
    return { id: id, link: 'https://docs.google.com/spreadsheets/d/' + id + '/edit' };
  }

  async function abrirParaTodos(id) { try { await G().abrirParaTodos(id); } catch (e) { toast(e.message); } }

  /* ---------- planilha de distratos gerados (registro): todo distrato gerado vira uma linha; editar atualiza; excluir tira ---------- */
  async function garantirRegistro(tipo) {
    if (registro.planilhas && registro.planilhas[tipo]) return registro.planilhas[tipo];
    var cols = colunasReg(tipo), g = await criarAba('Distratos de Geradores – ' + nomeTipo(tipo) + ' – gerados (WattWise)', cols, [], function (sid, n) { return pedidosBase(cols, sid, n); });
    await alterarRegistro(function (r) { r.planilhas = r.planilhas || {}; if (!r.planilhas[tipo]) r.planilhas[tipo] = { id: g.id, link: g.link, criadoEm: new Date().toISOString(), criadoPor: quem() }; return r; }, 'Planilha de distratos gerados');
    return registro.planilhas[tipo];
  }
  async function registrarNaPlanilha(tipo, it) {
    if (!googleOk()) return false;
    try {
      var reg = await garantirRegistro(tipo), cols = colunasReg(tipo), pl = await lerAba(reg.id, cols);
      var l = pl.linhas.filter(function (x) { return x.id === it.id; })[0];
      var vals = linhaCom(cols, Object.assign({}, it.dados, { dataGeracao: new Date(it.em).toLocaleDateString('pt-BR'), por: it.por || '', arquivo: it.arquivo, origem: it.loteId ? 'Planilha (vários de uma vez)' : 'Plataforma', id: it.id }));
      if (l) await escreverCelulas(reg.id, cols.map(function (c, i) { return pl.pos[c[0]] >= 0 ? { range: "'" + ABA + "'!" + L(pl.pos[c[0]]) + l._linha, values: [[vals[i]]] } : null; }).filter(Boolean));
      else await api('POST', '/' + reg.id + '/values/' + encodeURIComponent("'" + ABA + "'!A1") + ':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS', { values: [vals] });
      if (!it.naPlanilha) await alterarRegistro(function (r) { (r.gerados || []).forEach(function (x) { if (x.id === it.id) x.naPlanilha = true; }); return r; }, 'Registro: na planilha');
      it.naPlanilha = true; return true;
    } catch (e) { toast('Planilha: ' + e.message); return false; }
  }
  async function tirarDaPlanilha(tipo, it) {
    if (!googleOk() || !(registro.planilhas && registro.planilhas[tipo])) return false;
    var reg = registro.planilhas[tipo], pl = await lerAba(reg.id, colunasReg(tipo)), l = pl.linhas.filter(function (x) { return x.id === it.id; })[0];
    if (!l) return true;
    var meta = await api('GET', '/' + reg.id + '?fields=sheets.properties'), sh = meta.sheets.filter(function (x) { return x.properties.title === ABA; })[0] || meta.sheets[0];
    await api('POST', '/' + reg.id + ':batchUpdate', { requests: [{ deleteDimension: { range: { sheetId: sh.properties.sheetId, dimension: 'ROWS', startIndex: l._linha - 1, endIndex: l._linha } } }] });
    return true;
  }
  async function atualizarPlanilha(tipo, manual) {
    if (!googleOk()) { if (manual) toast('Conecte o Google no topo da página e clique de novo em Atualizar planilha.'); return; }
    var faltam = (registro.gerados || []).filter(function (x) { return x.tipo === tipo && !x.naPlanilha; }), n = 0;
    for (var i = 0; i < faltam.length; i++) if (await registrarNaPlanilha(tipo, faltam[i])) n++;
    if (manual || n) toast(n ? n + ' distrato(s) colocado(s) na planilha ✓' : 'A planilha já está com todos os distratos ✓');
  }
  function baixarExcelGerados(tipo) {
    var lista = (registro.gerados || []).filter(function (x) { return x.tipo === tipo; });
    if (!lista.length) { toast('Nenhum distrato gerado ainda.'); return; }
    var cols = colunasReg(tipo).filter(function (c) { return c[0] !== 'id'; }), cab = cols.map(function (c) { return c[1]; });
    var linhas = lista.slice().sort(function (a, b) { return String(b.em).localeCompare(String(a.em)); }).map(function (x) { return linhaCom(cols, Object.assign({}, x.dados, { dataGeracao: new Date(x.em).toLocaleDateString('pt-BR'), por: x.por || '', arquivo: x.arquivo, origem: x.loteId ? 'Planilha (vários de uma vez)' : 'Plataforma' })); });
    var X = raiz.XLSX, ws = X.utils.aoa_to_sheet([cab].concat(linhas)), borda = { style: 'thin', color: { rgb: '9AA3B5' } }, b4 = { top: borda, bottom: borda, left: borda, right: borda };
    Object.keys(ws).forEach(function (k) { if (k[0] === '!') return; var r = X.utils.decode_cell(k).r; ws[k].t = 's'; ws[k].s = { font: { name: 'Arial', sz: 12, bold: !r, color: { rgb: r ? '000000' : 'FFFFFF' } }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: b4, fill: r ? undefined : { patternType: 'solid', fgColor: { rgb: '1F2A44' } } }; });
    ws['!cols'] = cab.map(function (c) { return { wch: /Gerador|Rua|Endereço|Arquivo/.test(c) ? 40 : 20 }; }); ws['!autofilter'] = { ref: 'A1:' + L(cab.length - 1) + (linhas.length + 1) };
    var wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, 'Distratos');
    baixar(X.write(wb, { type: 'array', bookType: 'xlsx' }), 'Distratos de Geradores - ' + D.TIPOS[tipo].nome + ' - gerados - ' + hojeBR().replace(/\//g, '-') + '.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }

  /* ---------- planilha enviada (relatório de usinas ou qualquer lista) → linhas para completar ---------- */
  var APELIDOS = { nome: /^gerador|^nome|razao social|^locador/, documento: /^cnpj|^cpf|documento/, instalacao: /instala/, dataContrato: /data de assinatura|data do contrato/, obs: /^observa/, pessoa: /tipo de pessoa/, cep: /^cep$/, rua: /^rua|logradouro|^endereco$/, numero: /^numero$|^n[ºo°]$/, bairro: /^bairro/, municipio: /^municipio|^cidade/, uf: /^uf$|^estado$/, enderecoUsina: /endereco da usina/, dataSolicitacao: /solicita/, rg: /^rg/, estadoCivil: /estado civil/, profissao: /profiss/, nacionalidade: /nacionalidade/, genero: /^genero|^sexo/, complemento: /complemento/ };
  function lerListaEnviada(tipo, bytes) {
    var wb = raiz.XLSX.read(bytes, { type: 'array', cellDates: true }), m = raiz.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
    var N = function (s) { return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim(); };
    var cab = (m[0] || []).map(N), pos = {};
    Object.keys(APELIDOS).forEach(function (k) { var i = cab.findIndex(function (c) { return APELIDOS[k].test(c) && !(k === 'nome' && /responsavel/.test(c)); }); if (i >= 0) pos[k] = i; });
    var iR = cab.findIndex(function (c) { return /^responsavel/.test(c); }), iU = cab.findIndex(function (c) { return /unidade consumidora/.test(c); }), iId = cab.findIndex(function (c) { return c === 'id'; });
    if (pos.nome == null) throw new Error('Não achei a coluna do gerador (ex.: "Gerador" ou "Nome"). Confira o cabeçalho da planilha.');
    var txt = function (v) { return Object.prototype.toString.call(v) === '[object Date]' ? D.dataBR(new Date(v.getTime())) : String(v == null ? '' : v).trim(); };
    return m.slice(1).filter(function (l) { return txt(l[pos.nome]); }).map(function (l, n) {
      var d = {}; Object.keys(pos).forEach(function (k) { d[k] = txt(l[pos[k]]); });
      var doc = D.dig(d.documento), inst = D.dig(d.instalacao);
      d.pessoa = /f[íi]sica/i.test(d.pessoa) || doc.length === 11 ? 'Pessoa física' : 'Pessoa jurídica';
      if (doc.length === 11) d.documento = D.fmtCpf(doc); else if (doc.length === 14) d.documento = D.fmtCnpj(doc);
      d.instalacao = inst.length >= 9 ? inst : '';
      ['dataContrato', 'dataSolicitacao'].forEach(function (k) { if (d[k]) d[k] = D.dataBR(d[k].slice(0, 10)) || d[k]; });
      d.obs = [inst.length < 9 ? 'Sem número de instalação na planilha' + (iU >= 0 && l[iU] ? ' (UC ' + l[iU] + ')' : '') : '', d.obs || '', iR >= 0 && l[iR] ? 'Responsável: ' + txt(l[iR]) : ''].filter(Boolean).join(' · ');
      d.id = inst.length >= 9 ? 'g' + inst : 'r' + (iId >= 0 && l[iId] ? l[iId] : (doc || n + 2));
      var f = D.faltando(tipo, Object.assign({ dataDistrato: hojeBR() }, d)); d.falta = f.join(', '); d.situacao = f.length ? 'Falta dado' : 'Gerar';
      return d;
    });
  }

  /* ---------- PDF do contrato → texto ---------- */
  var pdfLib = null;
  async function textoDoPdf(file) {
    if (!pdfLib) { pdfLib = await import(new URL('vendor/pdfjs/pdf.min.mjs', location.href).href); pdfLib.GlobalWorkerOptions.workerSrc = new URL('vendor/pdfjs/pdf.worker.min.mjs', location.href).href; }
    var doc = await pdfLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise, txt = '';
    for (var i = 1; i <= doc.numPages; i++) {
      var pg = await doc.getPage(i), c = await pg.getTextContent(), t = c.items.map(function (x) { return x.str; }).join(' ');
      // página sem texto (o PDF tem a página como desenho/imagem): lê pela imagem; só nas primeiras páginas, onde ficam os dados do gerador
      if (i <= 3 && t.replace(/\s/g, '').length < 80) { try { toast('Lendo a página ' + i + ' do contrato pela imagem (leva alguns segundos)…'); t = await ocrPagina(pg); } catch (e) { /* segue sem essa página */ } }
      txt += t + '\n';
    }
    return txt;
  }
  function carregarScript(src) { return new Promise(function (ok, erro) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { erro(new Error('Não carregou ' + src)); }; document.head.appendChild(s); }); }
  async function ocrPagina(pg) {
    if (!window.Tesseract) await carregarScript('https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js');
    var vp = pg.getViewport({ scale: 2.5 }), cv = document.createElement('canvas'); cv.width = vp.width; cv.height = vp.height;
    await pg.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
    var r = await window.Tesseract.recognize(cv, 'por'); return (r && r.data && r.data.text) || '';
  }

  /* ---------- gerar o Word ---------- */
  var modelos = {};
  async function modelo(tipo) { if (!modelos[tipo]) modelos[tipo] = await lerBytes(D.TIPOS[tipo].arquivo); return modelos[tipo]; }
  async function gerarWord(tipo, d) {
    var z = await raiz.JSZip.loadAsync(await modelo(tipo)), x = await z.file('word/document.xml').async('string'), r = D.preencher(tipo, x, d);
    z.file('word/document.xml', r.xml);
    return { bytes: await z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }), avisos: r.avisos };
  }
  function baixar(bytes, nome, tipoMime) {
    var a = document.createElement('a'), u = URL.createObjectURL(new Blob([bytes], { type: tipoMime || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
    a.href = u; a.download = nome; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 60000);
  }
  // gera, guarda no repositório e registra; 'antigo' = registro que está sendo editado (os arquivos dele saem se o nome mudou)
  async function gerarEGuardar(tipo, d, contratoPdf, antigo, extra) {
    d = Object.assign({}, d); if (!d.dataDistrato) d.dataDistrato = hojeBR();
    var f = D.faltando(tipo, d); if (f.length) throw new Error('Falta: ' + f.join(', '));
    var w = await gerarWord(tipo, d), nome = D.nomeArquivo(tipo, d), p = D.partes(d.dataDistrato), dir = 'gerados/' + tipo + '/' + p.a + '-' + p2(p.m) + '/';
    var caminho = dir + nome, base = caminho.replace(/\.docx$/, '');
    if (!antigo) antigo = (registro.gerados || []).filter(function (x) { return x.caminho === caminho; })[0] || null; // gerar de novo o mesmo distrato troca o anterior
    await gravar(caminho, w.bytes, 'Distrato de gerador: ' + d.nome);
    var contrato = antigo && antigo.contrato || null;
    if (contratoPdf) { contrato = base + ' - contrato original.pdf'; await gravar(contrato, new Uint8Array(await contratoPdf.arrayBuffer()), 'Contrato original: ' + d.nome); }
    if (antigo && antigo.caminho && antigo.caminho !== caminho) {
      await apagar(antigo.caminho, 'Distrato editado'); await apagar(antigo.caminho.replace(/\.docx$/, '.pdf'), 'Distrato editado');
      if (antigo.contrato && antigo.contrato !== contrato) { var novoC = base + ' - contrato original.pdf'; try { await gravar(novoC, await lerBytes(antigo.contrato), 'Contrato original: ' + d.nome); await apagar(antigo.contrato, 'Distrato editado'); contrato = novoC; } catch (e) { /* fica onde estava */ } }
    } else if (antigo && antigo.caminho === caminho) await apagar(caminho.replace(/\.docx$/, '.pdf'), 'PDF refeito'); // o PDF é refeito pela automação
    var item = { id: antigo ? antigo.id : 'd' + Date.now().toString(36), tipo: tipo, dados: limparDados(d), arquivo: nome, caminho: caminho, contrato: contrato,
      em: new Date().toISOString(), por: quem(), criadoEm: antigo ? antigo.criadoEm || antigo.em : new Date().toISOString(), criadoPor: antigo ? antigo.criadoPor || antigo.por : quem() };
    ['planilhaId', 'loteId'].forEach(function (k) { if (antigo && antigo[k]) item[k] = antigo[k]; }); if (extra) Object.assign(item, extra);
    await alterarRegistro(function (r) { r.gerados = (r.gerados || []).filter(function (x) { return x.id !== item.id; }).concat([item]); return r; }, (antigo ? 'Distrato editado: ' : 'Distrato gerado: ') + d.nome);
    return { item: item, bytes: w.bytes, avisos: w.avisos };
  }
  function limparDados(d) { var o = {}; ['pessoa', 'nome', 'documento', 'rg', 'nacionalidade', 'estadoCivil', 'profissao', 'genero', 'cep', 'rua', 'numero', 'complemento', 'bairro', 'municipio', 'uf', 'instalacao', 'dataContrato', 'dataSolicitacao', 'enderecoUsina', 'dataDistrato'].forEach(function (k) { if (d[k] != null && String(d[k]).trim() !== '') o[k] = String(d[k]).trim(); }); return o; }

  /* ---------- CEP ---------- */
  async function viaCep(cep) {
    var d = D.dig(cep); if (d.length !== 8) return null;
    try { var j = await (await fetch('https://viacep.com.br/ws/' + d + '/json/')).json(); return j && !j.erro ? { rua: j.logradouro, bairro: j.bairro, municipio: j.localidade, uf: j.uf } : null; } catch (e) { return null; }
  }

  /* =================== tela de cada tipo =================== */
  var registro = { planilhas: {}, gerados: [] }, estado = {};
  function st(tipo) { if (!estado[tipo]) estado[tipo] = { aba: 'novo', d: { pessoa: 'Pessoa jurídica', dataDistrato: hojeBR() }, pdf: null, lido: null, editando: null, busca: '' }; return estado[tipo]; }
  var CAMPOS_PF = [['rg', 'RG (opcional)', 'Ex.: MG-12.345.678'], ['nacionalidade', 'Nacionalidade (opcional)', 'brasileiro / brasileira'], ['estadoCivil', 'Estado civil (opcional)', 'casado, solteira…'], ['profissao', 'Profissão (opcional)', 'Ex.: empresário']];

  function montar(tipo) {
    var sec = $('#tipo-' + tipo), s = st(tipo), T = D.TIPOS[tipo];
    sec.innerHTML = '<button type="button" class="voltar" data-voltar>← Tipos de distrato</button>' +
      '<div><h2 class="tit-tipo">' + esc(T.nome) + '</h2><p class="muted pc-lead">' + (tipo === 'sem'
        ? 'Encerra o contrato de locação da usina na assinatura, com quitação total, e o gerador pede a troca de titularidade na Cemig na hora.'
        : 'Para quando o gerador pediu o encerramento: 60 dias úteis de transição; depois o gerador tem 5 dias úteis para pedir a troca de titularidade.') +
      ' O distrato sai em <b>Word</b> e em <b>PDF</b> e fica registrado na planilha de distratos gerados.</p>' +
      (registro.planilhas && registro.planilhas[tipo] ? '<p style="margin:6px 0 0"><a class="btn ghost" target="_blank" rel="noopener" href="' + esc(registro.planilhas[tipo].link) + '">📊 Planilha de distratos gerados</a></p>' : '') + '</div>' +
      '<div class="pc-abas" role="tablist">' + [['novo', s.editando ? 'Editar distrato' : 'Novo distrato'], ['planilha', 'Planilha (vários de uma vez)'], ['gerados', 'Distratos gerados <span class="dg-qtd"></span>']].map(function (a) {
        return '<button type="button" role="tab" data-aba="' + a[0] + '" aria-selected="' + (s.aba === a[0]) + '">' + a[1] + '</button>'; }).join('') + '</div><div class="dg-corpo"></div>';
    sec.querySelectorAll('[data-aba]').forEach(function (b) { b.onclick = function () { s.aba = b.dataset.aba; montar(tipo); }; });
    var qt = (registro.gerados || []).filter(function (x) { return x.tipo === tipo; }).length; sec.querySelector('.dg-qtd').textContent = qt ? '(' + qt + ')' : '';
    var corpo = sec.querySelector('.dg-corpo');
    if (s.aba === 'novo') telaNovo(tipo, corpo); else if (s.aba === 'planilha') telaPlanilha(tipo, corpo); else telaGerados(tipo, corpo);
  }

  /* ---------- Novo / editar distrato ---------- */
  function campo(k, rot, val, ph, extra) {
    return '<div class="field"><label for="dg_' + k + '">' + rot + '</label><input id="dg_' + k + '" data-k="' + k + '" value="' + esc(val || '') + '" placeholder="' + esc(ph || '') + '" autocomplete="off"' + (extra || '') + '></div>';
  }
  function telaNovo(tipo, corpo) {
    var s = st(tipo), d = s.d, pf = /f[íi]sica/i.test(d.pessoa || '');
    corpo.innerHTML = '<div class="pc-layout"><div class="pc-form card" style="padding:18px">' +
      (s.editando ? '<p class="note">Editando o distrato de <b>' + esc(s.editando.dados.nome) + '</b>. Ao gerar de novo, o Word e o PDF antigos são trocados. <button type="button" class="btn ghost peq" id="dgCancelaEd">Cancelar edição</button></p>' : '') +
      '<fieldset class="pc-grupo"><legend>1. Contrato do gerador (opcional)</legend>' +
        '<div class="dg-anexo' + (s.pdf ? ' cheio' : '') + '"><input type="file" id="dgPdf" accept="application/pdf,.pdf" hidden><button type="button" class="btn ghost" id="dgPdfBtn">' + (s.pdf ? 'Trocar o contrato' : 'Anexar o contrato (PDF)') + '</button>' +
        '<span class="muted">' + (s.pdf ? '📄 <b>' + esc(s.pdf.name) + '</b> — os dados encontrados já foram colocados abaixo. Confira tudo antes de gerar.' : 'A plataforma lê o contrato de locação da usina e preenche os dados do gerador. O contrato fica guardado junto com o distrato.') + '</span></div>' +
        (s.lido ? '<p class="dg-lido muted">Encontrado no contrato: ' + (Object.keys(s.lido).length ? Object.keys(s.lido).map(function (k) { return '<b>' + esc(k) + '</b>'; }).join(', ') : 'nada (preencha à mão)') + '.</p>' : '') +
      '</fieldset>' +
      '<fieldset class="pc-grupo"><legend>2. Gerador</legend><div class="dg-pessoa">' +
        ['Pessoa jurídica', 'Pessoa física'].map(function (p) { return '<label><input type="radio" name="dgPessoa" value="' + p + '"' + ((d.pessoa || 'Pessoa jurídica') === p ? ' checked' : '') + '> ' + p + '</label>'; }).join('') + '</div>' +
        '<div class="pc-grade">' + campo('nome', pf ? 'Nome completo' : 'Razão social', d.nome, pf ? 'Como no documento' : 'Como no cartão CNPJ') + campo('documento', pf ? 'CPF' : 'CNPJ', d.documento, pf ? '000.000.000-00' : '00.000.000/0000-00', ' inputmode="numeric"') + '</div>' +
        (pf ? '<div class="pc-grade">' + CAMPOS_PF.map(function (c) { return campo(c[0], c[1], d[c[0]], c[2]); }).join('') +
          '<div class="field"><label for="dg_genero">Gênero (opcional)</label><select id="dg_genero" data-k="genero"><option value="">Escolha…</option>' + ['Masculino', 'Feminino'].map(function (g) { return '<option' + (d.genero === g ? ' selected' : '') + '>' + g + '</option>'; }).join('') + '</select></div></div>' : '') +
      '</fieldset>' +
      '<fieldset class="pc-grupo"><legend>3. Endereço do gerador (' + (pf ? 'residência' : 'sede') + ')</legend><div class="pc-grade">' +
        campo('cep', 'CEP', d.cep, '00000-000', ' inputmode="numeric"') + campo('rua', 'Rua / avenida', d.rua) + campo('numero', 'Número', d.numero) + campo('complemento', 'Complemento', d.complemento, 'Sala, apto… (se houver)') +
        campo('bairro', 'Bairro', d.bairro) + campo('municipio', 'Município', d.municipio) +
        '<div class="field"><label for="dg_uf">Estado</label><select id="dg_uf" data-k="uf"><option value="">Escolha…</option>' + Object.keys(D.UFS).map(function (u) { return '<option value="' + u + '"' + (d.uf === u ? ' selected' : '') + '>' + D.UFS[u] + '</option>'; }).join('') + '</select></div></div></fieldset>' +
      '<fieldset class="pc-grupo"><legend>4. Contrato e distrato</legend><div class="pc-grade">' +
        campo('instalacao', 'Número da instalação da usina', d.instalacao, '30xxxxxxxx', ' inputmode="numeric"') +
        campo('dataContrato', 'Data do contrato original', isoDe(d.dataContrato), '', ' type="date"') +
        (tipo === 'd60' ? campo('dataSolicitacao', 'Data da solicitação de encerramento', isoDe(d.dataSolicitacao), '', ' type="date"') : '') +
        campo('dataDistrato', 'Data do distrato', isoDe(d.dataDistrato), '', ' type="date"') +
        (tipo === 'sem' ? '<div class="field" style="grid-column:1/-1"><label for="dg_enderecoUsina">Endereço da usina (como vai no distrato)</label><input id="dg_enderecoUsina" data-k="enderecoUsina" value="' + esc(d.enderecoUsina || '') + '" placeholder="Ex.: FAZENDA SANTA HIPOLITO, S/N, ÁREA RURAL, PATIS/MG – CEP 39378-000"></div>' : '') +
      '</div></fieldset>' +
      '<div class="pc-acoes"><button type="button" class="btn" id="dgGerar">' + (s.editando ? 'Gerar de novo (Word e PDF)' : 'Gerar distrato (Word e PDF)') + '</button><button type="button" class="btn ghost" id="dgLimpar">Limpar</button></div><div id="dgMsg"></div>' +
      '</div><aside class="pc-previa card" style="padding:18px" id="dgPrevia"></aside></div>';
    previa(tipo);
    $('#dgPdfBtn').onclick = function () { $('#dgPdf').click(); };
    $('#dgPdf').onchange = async function () {
      var f = this.files[0]; this.value = ''; if (!f) return;
      try {
        toast('Lendo o contrato…'); var lido = D.lerContrato(await textoDoPdf(f));
        s.pdf = f; s.lido = {}; var ROT = { nome: 'nome', documento: 'CNPJ/CPF', pessoa: 'tipo de pessoa', rg: 'RG', estadoCivil: 'estado civil', nacionalidade: 'nacionalidade', profissao: 'profissão', genero: 'gênero', cep: 'CEP', rua: 'rua', numero: 'número', bairro: 'bairro', municipio: 'município', uf: 'estado', instalacao: 'instalação', enderecoUsina: 'endereço da usina', dataContrato: 'data do contrato' };
        Object.keys(lido).forEach(function (k) { if (tipo !== 'sem' && k === 'enderecoUsina') return; d[k] = lido[k]; s.lido[ROT[k] || k] = 1; });
        if (d.cep && (!d.rua || !d.municipio)) { var c = await viaCep(d.cep); if (c) ['rua', 'bairro', 'municipio', 'uf'].forEach(function (k) { if (!d[k] && c[k]) d[k] = c[k]; }); }
        montar(tipo);
      } catch (e) { toast('Não consegui ler o PDF: ' + e.message); }
    };
    document.querySelectorAll('[name=dgPessoa]').forEach(function (r) { r.onchange = function () { lerForm(tipo); d.pessoa = r.value; montar(tipo); }; });
    document.querySelectorAll('#tipo-' + tipo + ' [data-k]').forEach(function (el) { el.oninput = el.onchange = function () { lerForm(tipo); previa(tipo); }; });
    $('#dg_cep').onblur = async function () { lerForm(tipo); var c = await viaCep(d.cep); if (c) { ['rua', 'bairro', 'municipio', 'uf'].forEach(function (k) { if (c[k]) d[k] = c[k]; }); d.cep = D.fmtCep(d.cep).replace(/^(\d{2})\.(\d{3})/, '$1$2'); montar(tipo); setTimeout(function () { var n = $('#dg_numero'); if (n) n.focus(); }, 0); } };
    $('#dgLimpar').onclick = function () { estado[tipo] = null; montar(tipo); };
    if ($('#dgCancelaEd')) $('#dgCancelaEd').onclick = function () { estado[tipo] = null; montar(tipo); };
    $('#dgGerar').onclick = async function () {
      lerForm(tipo); var b = this, msg = $('#dgMsg'), f = D.faltando(tipo, d);
      if (f.length) { msg.className = 'pc-msg erro'; msg.innerHTML = '<b>Falta preencher:</b> ' + esc(f.join(', ')) + '.'; return; }
      if (!token()) { msg.className = 'pc-msg erro'; msg.innerHTML = '<b>Sem acesso aos dados da plataforma.</b> Entre pelo portal.'; return; }
      b.disabled = true; b.textContent = 'Gerando…';
      try {
        var r = await gerarEGuardar(tipo, d, s.pdf, s.editando);
        var naPl = await registrarNaPlanilha(tipo, r.item);
        estado[tipo] = null; st(tipo).aba = 'gerados'; montar(tipo);
        toast('Distrato ' + (r.avisos.length ? 'gerado com avisos: ' + r.avisos.join(' · ') : 'gerado ✓ Está em Distratos gerados para baixar em Word e PDF (o PDF fica pronto em cerca de 1 minuto).') + (naPl ? ' Registrado na planilha.' : ' A planilha não foi atualizada: conecte o Google e clique em “Atualizar planilha”.'));
      } catch (e) { msg.className = 'pc-msg erro'; msg.innerHTML = '<b>Não deu:</b> ' + esc(e.message); b.disabled = false; b.textContent = 'Gerar distrato (Word e PDF)'; }
    };
  }
  function lerForm(tipo) {
    var d = st(tipo).d;
    document.querySelectorAll('#tipo-' + tipo + ' [data-k]').forEach(function (el) { var v = el.value; if (el.type === 'date') v = v ? D.dataBR(v) : ''; d[el.dataset.k] = v; });
    var r = document.querySelector('[name=dgPessoa]:checked'); if (r) d.pessoa = r.value;
  }
  function previa(tipo) {
    var el = $('#dgPrevia'); if (!el) return;
    var d = Object.assign({}, st(tipo).d), f = D.faltando(tipo, d), m = function (v) { return v ? '<mark>' + esc(v) + '</mark>' : '<span class="pc-falta">…</span>'; };
    el.innerHTML = '<h3>Como fica no distrato</h3>' +
      '<p><b>' + (tipo === 'sem' ? 'LOCADOR: ' : '') + '</b>' + m(D.qualificacao(tipo, d)) + '</p>' +
      (tipo === 'sem'
        ? '<p>… Contrato de Locação de Unidade de Geração Fotovoltaica e Outras Avenças, firmado em ' + m(D.dataBR(d.dataContrato)) + ', referente a unidade consumidora ' + m(d.instalacao) + ', cujo endereço é ' + m(d.enderecoUsina) + ' …</p>'
        : '<p>(i) As Partes celebraram, em ' + m(D.dataExtenso(d.dataContrato)) + ', o "Contrato de Locação…", unidade de geração com o número de instalação ' + m(d.instalacao) + ';</p><p>(ii) … solicitação formal de encerramento manifestada em ' + m(D.dataExtenso(d.dataSolicitacao)) + ';</p>') +
      '<p>Belo Horizonte/MG, ' + m(D.dataExtenso(d.dataDistrato || hojeBR(), tipo === 'sem')) + '</p>' +
      (f.length ? '<p class="muted">Falta: ' + esc(f.join(', ')) + '</p>' : '<p class="dg-tag ok">Tudo preenchido</p>');
  }

  /* ---------- Planilha (vários de uma vez): envia a lista → a plataforma cria uma planilha nova para completar → gera ---------- */
  function lotes(tipo) { return ((registro.lotes || {})[tipo] || []).slice().sort(function (a, b) { return String(b.criadoEm).localeCompare(String(a.criadoEm)); }); }
  function telaPlanilha(tipo, corpo) {
    var ls = lotes(tipo);
    corpo.innerHTML = '<div class="card" style="padding:18px">' +
      '<p class="muted" style="margin-top:0">Para gerar vários <b>' + esc(D.TIPOS[tipo].nome.toLowerCase()) + '</b> de uma vez:</p>' +
      '<ol class="dg-passos"><li>Envie a planilha com todos os geradores que vamos distratar (pode ser o relatório de usinas do sistema).</li>' +
      '<li>A plataforma cria uma <b>planilha Google nova</b> com esses geradores, já com o que deu para aproveitar, e mostra na coluna <b>O que falta</b> o que precisa completar. Pessoa física sai como no contrato original (nome, CPF e endereço); as colunas roxas (RG, nacionalidade, estado civil, profissão e gênero) são opcionais e só entram no distrato se forem preenchidas.</li>' +
      '<li>Complete os dados (datas em dd/mm/aaaa; se a Data do distrato ficar vazia, vale o dia em que gerar) e clique em <b>Gerar os distratos</b> da planilha. Cada linha gerada fica “Gerado”; as que ainda tiverem dado faltando ficam “Falta dado”. “Não gerar” pula a linha.</li>' +
      '<li>Todo distrato gerado entra em <b>Distratos gerados</b> e na planilha de distratos gerados.</li></ol>' +
      '<div class="pc-acoes" style="margin-top:12px"><label class="btn" style="cursor:pointer">Enviar planilha (.xlsx, .xls ou .csv)<input type="file" id="dgRel" accept=".xlsx,.xls,.csv" hidden></label></div>' +
      (googleOk() ? '' : '<p class="note" style="margin-top:10px">Conecte o Google (botão no topo da página) para usar as planilhas.</p>') +
      '<div id="dgPMsg" style="margin-top:12px"></div>' +
      (ls.length ? '<h3 style="margin:18px 0 8px">Planilhas para completar</h3><div class="pc-tabela-rolagem"><table class="pc-tabela"><thead><tr><th>Planilha</th><th>Geradores</th><th>Criada</th><th></th></tr></thead><tbody>' +
        ls.map(function (x) { return '<tr><td><b>' + esc(x.nome || 'Planilha') + '</b></td><td>' + esc(x.qtd || '') + '</td><td><small>' + esc(new Date(x.criadoEm).toLocaleDateString('pt-BR')) + ' · ' + esc(x.criadoPor || '') + '</small></td><td><div class="pc-acoes-linha">' +
          '<a class="btn ghost" target="_blank" rel="noopener" href="' + esc(x.link) + '">Abrir</a><button class="btn ghost" data-cep="' + esc(x.id) + '">Completar endereços pelo CEP</button><button class="btn" data-gerar="' + esc(x.id) + '">Gerar os distratos</button><button class="btn ghost" data-exclote="' + esc(x.id) + '" title="Tira a planilha da plataforma e manda para a lixeira do Google Drive. Os distratos já gerados por ela continuam em Distratos gerados.">Excluir</button></div></td></tr>'; }).join('') +
        '</tbody></table></div>' : '') +
      '<div id="dgPLog"></div></div>';
    var msg = function (h, cls) { var m = $('#dgPMsg'); m.className = 'pc-msg ' + (cls || ''); m.innerHTML = h; };
    var precisaG = function () { if (googleOk()) return true; if (G() && G().entrarPelaPagina) G().entrarPelaPagina(); return false; };
    var achar = function (id) { return ls.filter(function (x) { return x.id === id; })[0]; };
    $('#dgRel').onchange = async function () {
      var f = this.files[0]; this.value = ''; if (!f || !precisaG()) return;
      try {
        msg('Lendo a planilha e criando a planilha para completar…');
        var linhas = lerListaEnviada(tipo, new Uint8Array(await f.arrayBuffer()));
        if (!linhas.length) { msg('Não achei nenhum gerador na planilha enviada.', 'erro'); return; }
        var nome = 'Distratos de Geradores – ' + nomeTipo(tipo) + ' – para completar – ' + hojeBR();
        var g = await criarAba(nome, colunas(tipo), linhas, function (sid, n) { return pedidosFormato(tipo, sid, n); });
        await alterarRegistro(function (r) { r.lotes = r.lotes || {}; r.lotes[tipo] = (r.lotes[tipo] || []).concat([{ id: g.id, link: g.link, nome: nome, origem: f.name, qtd: linhas.length, criadoEm: new Date().toISOString(), criadoPor: quem() }]); return r; }, 'Planilha para completar: ' + f.name);
        montar(tipo); window.open(g.link, '_blank', 'noopener');
        var falta = linhas.filter(function (l) { return l.situacao === 'Falta dado'; }).length;
        toast('Planilha criada com ' + linhas.length + ' gerador(es)' + (falta ? '; ' + falta + ' com dado para completar' : '') + ' ✓');
      } catch (e) { msg('<b>Não deu:</b> ' + esc(e.message), 'erro'); }
    };
    corpo.querySelectorAll('[data-exclote]').forEach(function (b) { b.onclick = async function () {
      var x = achar(b.dataset.exclote);
      if (b.dataset.c !== '1') { b.dataset.c = '1'; b.textContent = 'Clique de novo para excluir'; setTimeout(function () { if (b.isConnected) { b.dataset.c = ''; b.textContent = 'Excluir'; } }, 4000); return; }
      b.disabled = true; b.textContent = 'Excluindo…';
      try {
        await alterarRegistro(function (r) { r.lotes = r.lotes || {}; r.lotes[tipo] = (r.lotes[tipo] || []).filter(function (y) { return y.id !== x.id; }); return r; }, 'Planilha para completar excluída: ' + (x.nome || x.id));
        var lixo = false; try { if (G() && G().lixeiraDrive) { await G().lixeiraDrive(x.id); lixo = true; } } catch (e) { /* aviso abaixo */ }
        montar(tipo); toast('Planilha excluída da plataforma' + (lixo ? ' e enviada para a lixeira do Google Drive (dá para recuperar por 30 dias).' : '. Não consegui mandar para a lixeira do Google Drive; apague lá se quiser.') + ' Os distratos já gerados continuam em Distratos gerados.');
      } catch (e) { toast('Não deu: ' + e.message); b.disabled = false; b.textContent = 'Excluir'; }
    }; });
    corpo.querySelectorAll('[data-cep]').forEach(function (b) { b.onclick = async function () {
      if (!precisaG()) return; b.disabled = true;
      try {
        var x = achar(b.dataset.cep), pl = await lerAba(x.id, colunas(tipo)), dados = [], n = 0;
        for (var i = 0; i < pl.linhas.length; i++) {
          var l = pl.linhas[i]; if (D.dig(l.cep).length !== 8 || (l.rua && l.bairro && l.municipio && l.uf)) continue;
          var c = await viaCep(l.cep); if (!c) continue; n++;
          ['rua', 'bairro', 'municipio', 'uf'].forEach(function (k) { if (!l[k] && c[k] && pl.pos[k] >= 0) dados.push({ range: "'" + ABA + "'!" + L(pl.pos[k]) + l._linha, values: [[c[k]]] }); });
        }
        await escreverCelulas(x.id, dados); msg(n ? n + ' endereço(s) completado(s) pelo CEP ✓' : 'Nenhuma linha com CEP e endereço incompleto.', 'ok');
      } catch (e) { msg('<b>Não deu:</b> ' + esc(e.message), 'erro'); }
      b.disabled = false;
    }; });
    corpo.querySelectorAll('[data-gerar]').forEach(function (b) { b.onclick = async function () {
      if (!precisaG()) return; b.disabled = true;
      try {
        var lote = achar(b.dataset.gerar), pl = await lerAba(lote.id, colunas(tipo));
        var fila = pl.linhas.filter(function (l) { return l.nome && /^(gerar|falta dado)$/i.test(l.situacao || 'gerar'); }), zip = new raiz.JSZip(), feitos = 0, faltas = 0, log = [], dadosP = [];
        if (!fila.length) { msg('Nenhuma linha com Situação “Gerar” ou “Falta dado” nessa planilha.', 'erro'); b.disabled = false; return; }
        var escrever = function (l, k, v) { if (pl.pos[k] >= 0) dadosP.push({ range: "'" + ABA + "'!" + L(pl.pos[k]) + l._linha, values: [[v]] }); };
        for (var i = 0; i < fila.length; i++) {
          var l = fila[i]; msg('Gerando ' + (i + 1) + ' de ' + fila.length + ': ' + esc(l.nome) + '…');
          if (!l.pessoa) l.pessoa = D.dig(l.documento).length === 11 ? 'Pessoa física' : 'Pessoa jurídica';
          if (!l.dataDistrato) l.dataDistrato = hojeBR();
          var f = D.faltando(tipo, l), lid = l.id || ('L' + l._linha);
          if (f.length) { faltas++; escrever(l, 'situacao', 'Falta dado'); escrever(l, 'falta', f.join(', ')); log.push([l.nome, 'Falta: ' + f.join(', '), 'ruim']); continue; }
          try {
            var antigo = (registro.gerados || []).filter(function (x) { return x.tipo === tipo && x.loteId === lote.id && x.planilhaId === lid; })[0] || null;
            var r = await gerarEGuardar(tipo, l, null, antigo, { loteId: lote.id, planilhaId: lid });
            await registrarNaPlanilha(tipo, r.item);
            feitos++;
            escrever(l, 'situacao', 'Gerado'); escrever(l, 'falta', r.avisos.join(' · ')); escrever(l, 'geradoEm', hojeBR() + ' (' + quem() + ')'); escrever(l, 'arquivo', r.item.arquivo); if (!l.id) escrever(l, 'id', lid);
            log.push([l.nome, 'Gerado' + (r.avisos.length ? ' com aviso: ' + r.avisos.join(' · ') : ''), r.avisos.length ? 'meio' : 'ok']);
          } catch (e) { escrever(l, 'falta', e.message); log.push([l.nome, 'Erro: ' + e.message, 'ruim']); }
        }
        await escreverCelulas(lote.id, dadosP);
        msg('<b>' + feitos + '</b> distrato(s) gerado(s)' + (feitos ? ' (estão em Distratos gerados para baixar em Word e PDF, e na planilha de distratos gerados; os PDFs ficam prontos em alguns minutos)' : '') + (faltas ? ' · <b>' + faltas + '</b> com dado faltando (veja “O que falta” na planilha)' : '') + '.', feitos ? 'ok' : 'erro');
        $('#dgPLog').innerHTML = '<div class="pc-tabela-rolagem"><table class="pc-tabela"><thead><tr><th>Gerador</th><th>Resultado</th></tr></thead><tbody>' + log.map(function (x) { return '<tr' + (x[2] === 'ruim' ? ' class="pc-sem"' : '') + '><td>' + esc(x[0]) + '</td><td>' + esc(x[1]) + '</td></tr>'; }).join('') + '</tbody></table></div>';
        var q = document.querySelector('#tipo-' + tipo + ' .dg-qtd'); if (q) q.textContent = '(' + (registro.gerados || []).filter(function (x) { return x.tipo === tipo; }).length + ')';
      } catch (e) { msg('<b>Não deu:</b> ' + esc(e.message), 'erro'); }
      b.disabled = false;
    }; });
  }

  /* ---------- Distratos gerados ---------- */
  var pdfs = {};
  async function conferirPdfs(tipo) {
    var lista = (registro.gerados || []).filter(function (x) { return x.tipo === tipo && !pdfs[x.caminho]; });
    for (var i = 0; i < lista.length; i++) { var c = lista[i].caminho.replace(/\.docx$/, '.pdf'); if (await existe(c)) pdfs[lista[i].caminho] = c; }
  }
  function telaGerados(tipo, corpo) {
    var s = st(tipo), lista = (registro.gerados || []).filter(function (x) { return x.tipo === tipo; }).sort(function (a, b) { return String(b.em).localeCompare(String(a.em)); });
    var q = s.busca.toLowerCase(), vis = lista.filter(function (x) { return !q || (x.dados.nome + ' ' + x.dados.instalacao + ' ' + x.dados.documento).toLowerCase().indexOf(q) >= 0; });
    corpo.innerHTML = '<div class="card" style="padding:18px"><div class="pc-topo-lista"><input id="dgBusca" placeholder="Buscar por gerador, instalação ou CNPJ/CPF" value="' + esc(s.busca) + '"><button class="btn ghost" id="dgAtualiza">Atualizar lista</button>' +
      (registro.planilhas && registro.planilhas[tipo] ? '<a class="btn ghost" target="_blank" rel="noopener" href="' + esc(registro.planilhas[tipo].link) + '">Abrir planilha de distratos gerados</a>' : '') +
      '<button class="btn ghost" id="dgExcel">Baixar em Excel</button><button class="btn ghost" id="dgAtuPl" title="Coloca na planilha os distratos que ainda não estão lá">Atualizar planilha</button></div>' +
      (vis.length ? '<div class="pc-tabela-rolagem"><table class="pc-tabela"><thead><tr><th>Gerador</th><th>Instalação</th><th>Pessoa</th><th>Data do distrato</th><th>Gerado</th><th></th></tr></thead><tbody>' +
        vis.map(function (x) {
          var pdf = pdfs[x.caminho];
          return '<tr><td><b>' + esc(x.dados.nome) + '</b><br><small class="muted">' + esc(x.dados.documento || '') + '</small></td><td>' + esc(x.dados.instalacao) + '</td><td>' + esc(/f[íi]sica/i.test(x.dados.pessoa || '') ? 'Física' : 'Jurídica') + '</td><td>' + esc(x.dados.dataDistrato || '') + '</td>' +
            '<td><small>' + esc(new Date(x.em).toLocaleDateString('pt-BR')) + ' · ' + esc(x.por || '') + '</small></td><td><div class="pc-acoes-linha">' +
            '<button class="btn ghost" data-word="' + esc(x.id) + '">Word</button>' + '<button class="btn ghost" data-pdf="' + esc(x.id) + '">PDF</button>' +
            (x.contrato ? '<button class="btn ghost" data-contrato="' + esc(x.id) + '">Contrato</button>' : '') +
            (x.naPlanilha ? '' : '<button class="btn ghost" data-plan="' + esc(x.id) + '">Registrar na planilha</button>') + '<button class="btn ghost" data-editar="' + esc(x.id) + '">Editar</button><button class="btn ghost" data-excluir="' + esc(x.id) + '">Excluir</button></div></td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="muted">' + (lista.length ? 'Nada com essa busca.' : 'Nenhum distrato gerado ainda.') + '</p>') + '</div>';
    var achar = function (id) { return lista.filter(function (x) { return x.id === id; })[0]; };
    $('#dgBusca').oninput = function () { s.busca = this.value; var p = this.selectionStart; telaGerados(tipo, corpo); var n = $('#dgBusca'); n.focus(); n.setSelectionRange(p, p); };
    $('#dgExcel').onclick = function () { baixarExcelGerados(tipo); };
    $('#dgAtuPl').onclick = async function () { this.disabled = true; await atualizarPlanilha(tipo, true); montar(tipo); };
    corpo.querySelectorAll('[data-plan]').forEach(function (b) { b.onclick = async function () { b.disabled = true; if (await registrarNaPlanilha(tipo, achar(b.dataset.plan))) { toast('Registrado na planilha ✓'); montar(tipo); } else { toast('Conecte o Google no topo da página e tente de novo.'); b.disabled = false; } }; });
    $('#dgAtualiza').onclick = async function () { await carregar(); conferirPdfs(tipo).then(function () { if (st(tipo).aba === 'gerados') montar(tipo); }); };
    corpo.querySelectorAll('[data-word]').forEach(function (b) { b.onclick = async function () { var x = achar(b.dataset.word); try { baixar(await lerBytes(x.caminho), x.arquivo); } catch (e) { toast(e.message); } }; });
    corpo.querySelectorAll('[data-pdf]').forEach(function (b) { b.onclick = async function () { var x = achar(b.dataset.pdf), c = x.caminho.replace(/\.docx$/, '.pdf'); b.disabled = true; try { var r = await gh('GET', c, null, true); if (r.status === 404) toast('O PDF ainda está sendo feito (leva cerca de 1 minuto depois de gerar). Tente de novo daqui a pouco.'); else if (!r.ok) throw new Error('Não consegui baixar o PDF (' + r.status + ').'); else baixar(new Uint8Array(await r.arrayBuffer()), x.arquivo.replace(/\.docx$/, '.pdf'), 'application/pdf'); } catch (e) { toast(e.message); } b.disabled = false; }; });
    corpo.querySelectorAll('[data-contrato]').forEach(function (b) { b.onclick = async function () { var x = achar(b.dataset.contrato); try { baixar(await lerBytes(x.contrato), x.contrato.split('/').pop(), 'application/pdf'); } catch (e) { toast(e.message); } }; });
    corpo.querySelectorAll('[data-editar]').forEach(function (b) { b.onclick = function () { var x = achar(b.dataset.editar); estado[tipo] = { aba: 'novo', d: Object.assign({}, x.dados), pdf: null, lido: null, editando: x, busca: s.busca }; montar(tipo); }; });
    corpo.querySelectorAll('[data-excluir]').forEach(function (b) {
      b.onclick = async function () {
        var x = achar(b.dataset.excluir);
        if (b.dataset.c !== '1') { b.dataset.c = '1'; b.textContent = 'Clique de novo para excluir'; setTimeout(function () { if (b.isConnected) { b.dataset.c = ''; b.textContent = 'Excluir'; } }, 4000); return; }
        b.disabled = true; b.textContent = 'Excluindo…';
        try {
          await apagar(x.caminho, 'Distrato excluído'); await apagar(x.caminho.replace(/\.docx$/, '.pdf'), 'Distrato excluído'); if (x.contrato) await apagar(x.contrato, 'Distrato excluído');
          await alterarRegistro(function (r) { r.gerados = (r.gerados || []).filter(function (y) { return y.id !== x.id; }); return r; }, 'Distrato excluído: ' + x.dados.nome);
          var fora = false; try { fora = await tirarDaPlanilha(tipo, x); } catch (e) { /* aviso abaixo */ }
          montar(tipo); toast('Distrato de ' + x.dados.nome + ' excluído da plataforma' + (fora ? ' e da planilha.' : '. Conecte o Google para tirar a linha da planilha também (ou apague lá).'));
        } catch (e) { toast('Não deu: ' + e.message); b.disabled = false; b.textContent = 'Excluir'; }
      };
    });
  }

  /* ---------- navegação ---------- */
  function abrir(t) {
    var sec = t && $('#tipo-' + t);
    $('#inicio').hidden = !!sec;
    document.querySelectorAll('section.tipo').forEach(function (x) { x.hidden = x !== sec; });
    if (sec) { montar(t); if (st(t).aba === 'gerados') conferirPdfs(t).then(function () { if (!sec.hidden && st(t).aba === 'gerados') montar(t); }); }
    var h = sec ? '#' + t : ''; if (location.hash !== h) history.replaceState(null, '', h || location.pathname + location.search);
  }
  async function carregar() { if (!token()) return; try { registro = (await lerJson('registro.json', { planilhas: {}, gerados: [] })).valor || { planilhas: {}, gerados: [] }; } catch (e) { toast(e.message); } }
  $('.tipos').addEventListener('click', function (e) { var b = e.target.closest('[data-tipo]'); if (b) abrir(b.dataset.tipo); });
  document.addEventListener('click', function (e) { if (e.target.closest('[data-voltar]')) abrir(''); });
  window.addEventListener('hashchange', function () { abrir(location.hash.slice(1)); });
  if (raiz.PLAT && PLAT.marca) { try { PLAT.marca('distratos-geradores', ['wattwise']); } catch (e) { /* nada */ } }
  // os PDFs aparecem sozinhos quando a automação termina (confere a cada 30 s na lista)
  setInterval(function () { var t = location.hash.slice(1); if (D.TIPOS[t] && st(t).aba === 'gerados' && (registro.gerados || []).some(function (x) { return x.tipo === t && !pdfs[x.caminho]; })) conferirPdfs(t).then(function () { if (st(t).aba === 'gerados') montar(t); }); }, 30000);
  carregar().then(function () { abrir(location.hash.slice(1)); Object.keys(D.TIPOS).forEach(function (t) { if (googleOk()) atualizarPlanilha(t, false); }); });
})(this);
