/*
 * Contratos de Parceiros (Wattcoop) — demanda da Gabriela (04/12/2026).
 * Preenche os dados (os trechos em amarelo do contrato modelo), gera o .docx pronto a partir do modelo,
 * guarda o contrato gerado no repositório privado e registra uma linha na planilha do Google (para auditar).
 * Arquivos em central-atendimento-dados/contratos-parceiros/:
 *   modelo.docx · modelo.json (qual dado vai em cada trecho amarelo) · config.json (link da planilha)
 *   registro.json (todos os contratos gerados) · gerados/AAAA-MM/<data> - <parceiro>.docx
 */
(function () {
  'use strict';
  var REPO = 'danielamotaxp-code/central-atendimento-dados', PASTA = 'contratos-parceiros';
  var PLANILHA_PADRAO = 'https://docs.google.com/spreadsheets/d/12JG5vR8_CARoGXJwwuDJ_noPBbUuL_oFHU6CcfaqgLc/edit';
  var D = window.DocxPreencher;
  var CAMPOS = [
    { k: 'nome', rot: 'Nome do parceiro (razão social)', grupo: 'p', ph: 'Como no cartão CNPJ' },
    { k: 'cnpj', rot: 'CNPJ', grupo: 'p', ph: '00.000.000/0000-00', modo: 'numeric' },
    { k: 'cep', rot: 'CEP', grupo: 'e', ph: '00000-000', modo: 'numeric', ajuda: 'Digite o CEP para preencher o endereço sozinho.' },
    { k: 'rua', rot: 'Rua / avenida', grupo: 'e' },
    { k: 'numero', rot: 'Número', grupo: 'e', ph: 'Nº (e complemento, se houver)' },
    { k: 'bairro', rot: 'Bairro', grupo: 'e' },
    { k: 'municipio', rot: 'Município', grupo: 'e' },
    { k: 'uf', rot: 'Estado', grupo: 'e', tipo: 'uf' },
    { k: 'percentual', rot: 'Remuneração (%)', grupo: 'r', ph: 'Ex.: 5', modo: 'decimal', ajuda: 'Vai na fórmula e por extenso no contrato.' },
    { k: 'contatoNome', rot: 'Nome', grupo: 'c' },
    { k: 'contatoTelefone', rot: 'Telefone', grupo: 'c', ph: '(31) 90000-0000', modo: 'tel' },
    { k: 'contatoEmail', rot: 'E-mail', grupo: 'c', ph: 'nome@empresa.com', modo: 'email' },
    { k: 'data', rot: 'Data do contrato', grupo: 'd', tipo: 'date' }
  ];
  // o que pode ir em cada trecho amarelo do modelo
  var DESTINOS = { nome: 'Nome do parceiro', cnpj: 'CNPJ', rua: 'Rua', numero: 'Número', bairro: 'Bairro', municipio: 'Município', estado: 'Estado (por extenso)', cep: 'CEP',
    percentual: 'Remuneração (%)', percentualExtenso: 'Remuneração por extenso', contatoNome: 'Contato – nome', contatoTelefone: 'Contato – telefone', contatoEmail: 'Contato – e-mail', data: 'Data por extenso' };
  var UFS = { AC: 'Acre', AL: 'Alagoas', AP: 'Amapá', AM: 'Amazonas', BA: 'Bahia', CE: 'Ceará', DF: 'Distrito Federal', ES: 'Espírito Santo', GO: 'Goiás', MA: 'Maranhão', MT: 'Mato Grosso', MS: 'Mato Grosso do Sul',
    MG: 'Minas Gerais', PA: 'Pará', PB: 'Paraíba', PR: 'Paraná', PE: 'Pernambuco', PI: 'Piauí', RJ: 'Rio de Janeiro', RN: 'Rio Grande do Norte', RS: 'Rio Grande do Sul', RO: 'Rondônia', RR: 'Roraima',
    SC: 'Santa Catarina', SP: 'São Paulo', SE: 'Sergipe', TO: 'Tocantins' };
  var MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

  var raiz = document.getElementById('tipo-parceiros'); if (!raiz) return;
  var $ = function (s, r) { return (r || raiz).querySelector(s); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var CHAVE_RASCUNHO = 'parceiros_rascunho';
  var v = {}, modelo = null, registro = [], config = {}, busca = '', trocaModelo = null;
  try { v = JSON.parse(localStorage.getItem(CHAVE_RASCUNHO) || '{}') || {}; } catch (e) { v = {}; }
  if (!v.data) v.data = hojeISO();
  if (!v.uf) v.uf = 'MG';

  /* ---------------- utilidades ---------------- */
  function hojeISO() { var d = new Date(Date.now() - 3 * 3600e3); return d.toISOString().slice(0, 10); }
  function dig(s) { return String(s || '').replace(/\D/g, ''); }
  function fmtCnpj(s) { var d = dig(s).slice(0, 14); return d.length < 14 ? d : d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5'); }
  function cnpjOk(c) { c = dig(c); if (c.length !== 14 || /^(\d)\1+$/.test(c)) return false; var calc = function (n) { var s = 0, p = n - 7; for (var i = 0; i < n; i++) { s += +c[i] * p--; if (p < 2) p = 9; } var r = s % 11; return r < 2 ? 0 : 11 - r; }; return calc(12) === +c[12] && calc(13) === +c[13]; }
  function fmtCep(s) { var d = dig(s).slice(0, 8); return d.length === 8 ? d.slice(0, 5) + '-' + d.slice(5) : d; }
  function fmtTel(s) { var d = dig(s); if (d.length === 11) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 7) + '-' + d.slice(7); if (d.length === 10) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 6) + '-' + d.slice(6); return s; }
  function dataExtenso(iso) { var p = String(iso || '').split('-'); return p.length === 3 ? (+p[2]) + ' de ' + MESES[+p[1] - 1] + ' de ' + p[0] : ''; }
  function fmtData(iso) { var p = String(iso || '').slice(0, 10).split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : ''; }
  function pct(s) { return String(s || '').trim().replace('.', ','); }
  function salvarRascunho() { try { localStorage.setItem(CHAVE_RASCUNHO, JSON.stringify(v)); } catch (e) { /* nada */ } }
  function toast(m) { var t = document.getElementById('toastParc'); t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 4200); }
  function quem() { return (window.PLAT && PLAT.usuario && PLAT.usuario.nome) || 'equipe'; }
  // valor de cada destino no contrato
  function valorDe(dest) {
    switch (dest) {
      case 'nome': return String(v.nome || '').trim();
      case 'cnpj': return fmtCnpj(v.cnpj);
      case 'estado': return UFS[v.uf] || v.uf || '';
      case 'cep': return fmtCep(v.cep);
      case 'percentual': return pct(v.percentual);
      case 'percentualExtenso': return D.extenso(v.percentual);
      case 'contatoTelefone': return fmtTel(v.contatoTelefone || '');
      case 'data': return dataExtenso(v.data);
      default: return String(v[dest] || '').trim();
    }
  }
  function faltando() {
    var f = [];
    CAMPOS.forEach(function (c) { if (!String(v[c.k] || '').trim()) f.push(c.rot); });
    if (v.cnpj && !cnpjOk(v.cnpj)) f.push('CNPJ válido (confira os números)');
    if (v.percentual && !D.extenso(v.percentual)) f.push('Remuneração entre 0 e 100 (ex.: 5 ou 2,5)');
    if (v.contatoEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.contatoEmail.trim())) f.push('E-mail do contato válido');
    if (v.cep && dig(v.cep).length !== 8) f.push('CEP com 8 números');
    return f;
  }

  /* ---------------- GitHub (repositório privado de dados) ---------------- */
  function token() { return window.PLAT && PLAT.token; }
  function url(arq) { return 'https://api.github.com/repos/' + REPO + '/contents/' + (PASTA + '/' + arq).split('/').map(encodeURIComponent).join('/'); }
  async function gh(metodo, arq, corpo, raw) {
    var r = await fetch(url(arq) + (metodo === 'GET' ? '?t=' + Date.now() : ''), { method: metodo, cache: 'no-store',
      headers: Object.assign({ Authorization: 'Bearer ' + token(), Accept: raw ? 'application/vnd.github.raw' : 'application/vnd.github+json' }, corpo ? { 'Content-Type': 'application/json' } : {}),
      body: corpo ? JSON.stringify(corpo) : undefined });
    return r;
  }
  function b64(bytes) { var s = '', c = 0x8000; for (var i = 0; i < bytes.length; i += c) s += String.fromCharCode.apply(null, bytes.subarray(i, i + c)); return btoa(s); }
  function b64Texto(t) { return b64(new TextEncoder().encode(t)); }
  async function lerJson(arq, padrao) {
    var r = await gh('GET', arq); if (r.status === 404) return { valor: padrao, sha: null };
    if (!r.ok) throw new Error('Não consegui ler ' + arq + ' (' + r.status + ').');
    var j = await r.json(), txt = j.content ? new TextDecoder().decode(Uint8Array.from(atob(j.content.replace(/\n/g, '')), function (c) { return c.charCodeAt(0); })) : '';
    return { valor: txt ? JSON.parse(txt) : padrao, sha: j.sha };
  }
  async function lerBytes(arq) {
    var r = await gh('GET', arq, null, true); if (!r.ok) throw new Error('Não consegui baixar ' + arq + ' (' + r.status + ').');
    return new Uint8Array(await r.arrayBuffer());
  }
  async function gravar(arq, conteudoB64, mensagem) {
    for (var t = 0; t < 4; t++) {
      var atual = await gh('GET', arq), sha = atual.ok ? (await atual.json()).sha : undefined;
      var r = await gh('PUT', arq, { message: mensagem + ' (' + quem() + ')', content: conteudoB64, sha: sha });
      if (r.ok) return;
      if ((r.status === 409 || r.status === 422) && t < 3) { await new Promise(function (ok) { setTimeout(ok, 500 + 500 * t); }); continue; }
      throw new Error('Não consegui salvar ' + arq + ' (' + r.status + ').');
    }
  }
  // altera um JSON relendo antes (duas pessoas ao mesmo tempo não se apagam)
  async function alterarJson(arq, fn, padrao, mensagem) {
    for (var t = 0; t < 4; t++) {
      var a = await lerJson(arq, padrao), novo = fn(a.valor);
      var r = await gh('PUT', arq, { message: mensagem + ' (' + quem() + ')', content: b64Texto(JSON.stringify(novo, null, 1) + '\n'), sha: a.sha || undefined });
      if (r.ok) return novo;
      if ((r.status === 409 || r.status === 422) && t < 3) { await new Promise(function (ok) { setTimeout(ok, 500 + 500 * t); }); continue; }
      throw new Error('Não consegui salvar ' + arq + ' (' + r.status + ').');
    }
  }

  /* ---------------- telas ---------------- */
  function campoHtml(c) {
    var val = v[c.k] || '';
    if (c.tipo === 'uf') return '<div class="field"><label for="pc_' + c.k + '">' + c.rot + '</label><select id="pc_' + c.k + '" data-pc="' + c.k + '">' +
      Object.keys(UFS).map(function (u) { return '<option value="' + u + '"' + (u === val ? ' selected' : '') + '>' + UFS[u] + '</option>'; }).join('') + '</select></div>';
    return '<div class="field' + (c.k === 'cep' ? ' pc-cep' : '') + '"><label for="pc_' + c.k + '">' + c.rot + '</label><input id="pc_' + c.k + '" data-pc="' + c.k + '" type="' + (c.tipo || 'text') + '"' +
      (c.modo ? ' inputmode="' + c.modo + '"' : '') + ' placeholder="' + esc(c.ph || '') + '" value="' + esc(val) + '" autocomplete="off">' +
      (c.ajuda ? '<small class="pc-ajuda" id="pc_ajuda_' + c.k + '">' + c.ajuda + '</small>' : '') + '</div>';
  }
  function grupoHtml(g, titulo) { return '<fieldset class="pc-grupo"><legend>' + titulo + '</legend><div class="pc-grade">' + CAMPOS.filter(function (c) { return c.grupo === g; }).map(campoHtml).join('') + '</div></fieldset>'; }

  function montar() {
    raiz.innerHTML =
      '<button type="button" class="voltar" data-voltar>← Tipos de contrato</button>' +
      '<div><h2 class="tit-tipo">Contratos de Parceiros (Wattcoop)</h2><p class="muted pc-lead">Preencha os dados do parceiro e clique em <b>Gerar contrato</b>: o Termo de Parceria sai pronto no Word, a partir do contrato modelo, e fica registrado na planilha.</p></div>' +
      '<div class="pc-abas" role="tablist"><button type="button" role="tab" data-pcaba="novo" aria-selected="true">Novo contrato</button><button type="button" role="tab" data-pcaba="gerados" aria-selected="false">Contratos gerados <span id="pcQtd"></span></button><button type="button" role="tab" data-pcaba="modelo" aria-selected="false">Contrato modelo</button></div>' +
      // novo contrato
      '<div class="pc-painel" data-pcpainel="novo"><div class="pc-layout"><form class="card pc-form" id="pcForm" novalidate>' +
        grupoHtml('p', 'Parceiro') + grupoHtml('e', 'Endereço do parceiro') + grupoHtml('r', 'Remuneração') + grupoHtml('c', 'Contato de faturamento / pagamento') + grupoHtml('d', 'Assinatura') +
        '<div class="pc-acoes"><button class="btn" type="submit" id="pcGerar">Gerar contrato</button><button class="btn ghost" type="button" id="pcLimpar">Limpar</button></div>' +
        '<div id="pcMsg" class="pc-msg" role="status"></div></form>' +
        '<aside class="card pc-previa" aria-label="Como fica no contrato"><h3>Como fica no contrato</h3><div id="pcPrevia"></div></aside></div></div>' +
      // gerados
      '<div class="pc-painel" data-pcpainel="gerados" hidden><div class="card"><div class="pc-topo-lista"><input type="search" id="pcBusca" placeholder="Buscar por parceiro, CNPJ ou quem gerou"><a class="btn ghost" id="pcPlanilha" target="_blank" rel="noopener">Abrir planilha Google</a><button class="btn ghost" type="button" id="pcExcel">Baixar em Excel</button><button class="btn ghost" type="button" id="pcAtualizar" title="Coloca na planilha Google os contratos que ainda não estão lá">Atualizar planilha</button></div><div id="pcLista"></div></div></div>' +
      // modelo
      '<div class="pc-painel" data-pcpainel="modelo" hidden><div class="card" id="pcModelo"></div></div>' +
      '<div class="toast" id="toastParc" hidden></div>';
    raiz.querySelectorAll('[data-pcaba]').forEach(function (b) { b.onclick = function () { aba(b.dataset.pcaba); }; });
    raiz.querySelectorAll('[data-pc]').forEach(function (el) {
      el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', function () { v[el.dataset.pc] = el.value; salvarRascunho(); previa(); if (el.dataset.pc === 'cep') buscarCep(el); });
      el.addEventListener('blur', function () {
        var k = el.dataset.pc, n = k === 'cnpj' ? fmtCnpj(el.value) : k === 'cep' ? fmtCep(el.value) : k === 'contatoTelefone' ? fmtTel(el.value) : el.value;
        if (n !== el.value) { el.value = n; v[k] = n; salvarRascunho(); previa(); }
      });
    });
    $('#pcForm').onsubmit = function (e) { e.preventDefault(); gerar(); };
    $('#pcLimpar').onclick = function () { v = { data: hojeISO(), uf: 'MG' }; salvarRascunho(); montar(); desenharTudo(); };
    $('#pcBusca').oninput = function () { busca = this.value; desenharLista(); };
    $('#pcExcel').onclick = baixarExcel;
    $('#pcAtualizar').onclick = function () { atualizarPlanilha(true); };
    previa();
  }
  function aba(id) {
    raiz.querySelectorAll('[data-pcaba]').forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.pcaba === id)); });
    raiz.querySelectorAll('[data-pcpainel]').forEach(function (p) { p.hidden = p.dataset.pcpainel !== id; });
  }
  function m(dest, vazio) { var x = valorDe(dest); return x ? '<mark>' + esc(x) + '</mark>' : '<span class="pc-falta">' + vazio + '</span>'; }
  function previa() {
    var el = $('#pcPrevia'); if (!el) return;
    el.innerHTML =
      '<p><b>' + m('nome', 'NOME DO PARCEIRO') + '</b>, pessoa jurídica de direito privado, inscrita no CNPJ sob o ' + m('cnpj', 'CNPJ') + ', com endereço na ' + m('rua', 'rua') + ', nº ' + m('numero', 'nº') +
      ', Bairro ' + m('bairro', 'bairro') + ', Município de ' + m('municipio', 'município') + ', Estado de ' + m('estado', 'estado') + ', CEP ' + m('cep', 'CEP') + ', adiante denominada apenas “PARCEIRO WATTCOOP”.</p>' +
      '<p>Remuneração UCx = [' + m('percentual', '%') + '%*boletos pagos pelos clientes a WATTCOOP] − [valor pago ao ASSOCIADO vinculado ao PARCEIRO WATTCOOP]<br>' + m('percentual', '%') + '% = ' + m('percentualExtenso', 'por extenso') + ' por cento</p>' +
      '<p><b>Faturamento/pagamento</b><br>Nome: ' + m('contatoNome', 'nome') + '<br>Telefone: ' + m('contatoTelefone', 'telefone') + '<br>E-mail: ' + m('contatoEmail', 'e-mail') + '</p>' +
      '<p>Belo Horizonte/MG, ' + m('data', 'data') + '.</p>';
  }
  var cepUltimo = '';
  async function buscarCep(inp) {
    var d = dig(inp.value), info = $('#pc_ajuda_cep');
    if (d.length !== 8 || d === cepUltimo) return; cepUltimo = d;
    info.textContent = 'Buscando o CEP…';
    try {
      var r = await fetch('https://viacep.com.br/ws/' + d + '/json/'), j = await r.json();
      if (j.erro) { info.textContent = 'CEP não encontrado. Preencha o endereço à mão.'; return; }
      [['rua', j.logradouro], ['bairro', j.bairro], ['municipio', j.localidade], ['uf', j.uf]].forEach(function (p) {
        if (!p[1]) return; v[p[0]] = p[1]; var el = $('#pc_' + p[0]); if (el) el.value = p[1];
      });
      v.cep = fmtCep(d); inp.value = v.cep; salvarRascunho(); previa();
      info.textContent = 'Endereço preenchido pelo CEP. Confira e coloque o número.';
      var n = $('#pc_numero'); if (n && !n.value) n.focus();
    } catch (e) { info.textContent = 'Não consegui buscar o CEP agora. Preencha o endereço à mão.'; }
  }

  /* ---------------- gerar ---------------- */
  var carregandoJszip = null;
  function jszip() {
    if (window.JSZip) return Promise.resolve(window.JSZip);
    return carregandoJszip || (carregandoJszip = new Promise(function (ok, falha) {
      var s = document.createElement('script'); s.src = 'vendor/jszip.min.js'; s.onload = function () { ok(window.JSZip); }; s.onerror = function () { falha(new Error('Não consegui carregar o leitor de Word.')); }; document.head.appendChild(s);
    }));
  }
  function nomeArquivo(nome, iso) { return 'Termo de Parceria Wattcoop - ' + String(nome || 'Parceiro').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90) + ' - ' + fmtData(iso).replace(/\//g, '-') + '.docx'; }
  function baixar(bytes, nome) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
    a.download = nome; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }
  async function montarDocx(dados) {
    var Z = await jszip(), z = await Z.loadAsync(await lerBytes('modelo.docx'));
    var xml = await z.file('word/document.xml').async('string');
    var trechos = D.lerTrechos(xml), mapa = (modelo && modelo.mapa) || [];
    var vals = trechos.map(function (t, i) { var dest = mapa[i] != null ? mapa[i] : D.adivinharCampo(t, i); return dest ? dados[dest] : null; });
    var faltam = trechos.filter(function (t, i) { return vals[i] == null; });
    z.file('word/document.xml', D.preencher(xml, vals));
    return { bytes: await z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }), semDado: faltam };
  }
  async function gerar() {
    var f = faltando(), msg = $('#pcMsg');
    if (f.length) { msg.className = 'pc-msg erro'; msg.innerHTML = 'Falta preencher: <b>' + f.map(esc).join(', ') + '</b>.'; return; }
    var b = $('#pcGerar'); b.disabled = true; msg.className = 'pc-msg'; msg.textContent = 'Gerando o contrato…';
    try {
      var dados = {}; Object.keys(DESTINOS).forEach(function (k) { dados[k] = valorDe(k); });
      var r = await montarDocx(dados), id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      var nome = nomeArquivo(dados.nome, v.data), caminho = 'gerados/' + hojeISO().slice(0, 7) + '/' + nome.replace(/\.docx$/, '') + ' (' + id + ').docx';
      baixar(r.bytes, nome);
      msg.textContent = 'Contrato baixado. Guardando e registrando na planilha…';
      await gravar(caminho, b64(r.bytes), 'Contrato de parceiro: ' + dados.nome);
      var item = { id: id, criadoEm: new Date().toISOString(), por: quem(), arquivo: caminho, nomeArquivo: nome,
        dados: { nome: dados.nome, cnpj: dados.cnpj, rua: dados.rua, numero: dados.numero, bairro: dados.bairro, municipio: dados.municipio, uf: v.uf, estado: dados.estado, cep: dados.cep,
          percentual: dados.percentual, contatoNome: dados.contatoNome, contatoTelefone: dados.contatoTelefone, contatoEmail: dados.contatoEmail, data: v.data } };
      var reg = await alterarJson('registro.json', function (o) { o = o || {}; o.contratos = (o.contratos || []).concat([item]); return o; }, { contratos: [] }, 'Registro: contrato de ' + dados.nome);
      registro = reg.contratos;
      var naPlanilha = await registrarNaPlanilha(item);
      msg.className = 'pc-msg ok';
      msg.innerHTML = '✓ Contrato de <b>' + esc(dados.nome) + '</b> gerado e baixado em Word (' + esc(nome) + '). Guardado em <b>Contratos gerados</b>' + (naPlanilha ? ' e registrado na planilha.' : '. <b>A planilha não foi atualizada</b>: conecte o Google no topo da página e clique em "Registrar na planilha" na lista.') +
        (r.semDado.length ? '<br>Atenção: ' + r.semDado.length + ' trecho(s) amarelo(s) do modelo ficaram sem dado — confira em Contrato modelo.' : '') + '<div id="pcPdfPronto" class="pc-pdf"></div>';
      esperarPdf(item);
      desenharLista();
    } catch (e) { msg.className = 'pc-msg erro'; msg.textContent = e.message || String(e); }
    finally { b.disabled = false; }
  }

  /* ---------------- planilha de registro ---------------- */
  function linkPlanilha() { return config.planilha || PLANILHA_PADRAO; }
  function linhaPlanilha(it) {
    var d = it.dados || {};
    return [fmtData(it.criadoEm.slice(0, 10)), it.por || '', d.nome || '', d.cnpj || '', d.rua || '', d.numero || '', d.bairro || '', d.municipio || '', d.estado || '', d.cep || '',
      (d.percentual || '') + '%', d.contatoNome || '', d.contatoTelefone || '', d.contatoEmail || '', fmtData(d.data), it.nomeArquivo || '', it.id];
  }
  async function registrarNaPlanilha(it) {
    var g = window.PLAT && PLAT.google; if (!g || !g.conectado || !g.conectado()) return false;
    try {
      var id = g.idDoLink(linkPlanilha()), meta = await g.planilha(id), aba = meta.sheets[0].properties.title;
      var ids = (await g.ler(id, "'" + aba.replace(/'/g, "''") + "'!Q2:Q")).map(function (l) { return l[0]; });
      if (ids.indexOf(it.id) >= 0) return true;
      var resp = await g.acrescentar(id, "'" + aba.replace(/'/g, "''") + "'!A1", [linhaPlanilha(it).map(String)]);
      // a linha nova herda o verde do cabeçalho: deixa em branco, letra preta, com bordas
      var faixa = ((resp && resp.updates && resp.updates.updatedRange) || '').match(/![A-Z]+(\d+)/), lin = faixa ? +faixa[1] - 1 : -1, sid = meta.sheets[0].properties.sheetId;
      if (lin > 0) await g.lote(id, [
        { repeatCell: { range: { sheetId: sid, startRowIndex: lin, endRowIndex: lin + 1, startColumnIndex: 0, endColumnIndex: 17 }, cell: { userEnteredFormat: { backgroundColor: { red: 1, green: 1, blue: 1 }, textFormat: { bold: false, foregroundColor: { red: 0, green: 0, blue: 0 }, fontFamily: 'Arial', fontSize: 11 }, horizontalAlignment: 'LEFT', verticalAlignment: 'MIDDLE', wrapStrategy: 'WRAP' } }, fields: 'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment,wrapStrategy)' } },
        { updateBorders: { range: { sheetId: sid, startRowIndex: lin, endRowIndex: lin + 1, startColumnIndex: 0, endColumnIndex: 16 }, top: { style: 'SOLID', width: 1 }, bottom: { style: 'SOLID', width: 1 }, left: { style: 'SOLID', width: 1 }, right: { style: 'SOLID', width: 1 }, innerVertical: { style: 'SOLID', width: 1 } } }]);
      await alterarJson('registro.json', function (o) { (o.contratos || []).forEach(function (x) { if (x.id === it.id) x.naPlanilha = true; }); return o; }, { contratos: [] }, 'Registro: na planilha');
      it.naPlanilha = true; return true;
    } catch (e) { toast('Planilha: ' + (e.message || e)); return false; }
  }

  /* ---------------- Excel com todos os gerados ---------------- */
  var CAB_PLAN = ['Data de geração', 'Gerado por', 'Parceiro', 'CNPJ', 'Endereço', 'Nº', 'Bairro', 'Município', 'Estado', 'CEP', 'Remuneração (%)', 'Contato faturamento – Nome', 'Contato faturamento – Telefone', 'Contato faturamento – E-mail', 'Data do contrato', 'Arquivo'];
  function xmlEsc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ''); }
  function col(n) { var s = ''; n++; while (n) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
  async function baixarExcel() {
    if (!registro.length) { toast('Nenhum contrato gerado ainda.'); return; }
    var Z = await jszip(), z = new Z();
    var linhas = [CAB_PLAN].concat(registro.slice().reverse().map(function (it) { return linhaPlanilha(it).slice(0, CAB_PLAN.length); }));
    var larg = CAB_PLAN.map(function (c, i) { return Math.min(45, Math.max.apply(null, linhas.map(function (l) { return String(l[i] || '').length; })) + 2); });
    var sheet = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
      '<cols>' + larg.map(function (w, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'; }).join('') + '</cols><sheetData>' +
      linhas.map(function (l, r) { return '<row r="' + (r + 1) + '">' + l.map(function (v, c) { return '<c r="' + col(c) + (r + 1) + '" t="inlineStr" s="' + (r ? 2 : 1) + '"><is><t xml:space="preserve">' + xmlEsc(v) + '</t></is></c>'; }).join('') + '</row>'; }).join('') +
      '</sheetData><autoFilter ref="A1:' + col(CAB_PLAN.length - 1) + linhas.length + '"/></worksheet>';
    z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>');
    z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
    z.file('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Contratos" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">Contratos!$A$1:$' + col(CAB_PLAN.length - 1) + '$' + linhas.length + '</definedName></definedNames></workbook>');
    z.file('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
    z.file('xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font></fonts>' +
      '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0F7A54"/><bgColor indexed="64"/></patternFill></fill></fills>' +
      '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFBFBFBF"/></left><right style="thin"><color rgb="FFBFBFBF"/></right><top style="thin"><color rgb="FFBFBFBF"/></top><bottom style="thin"><color rgb="FFBFBFBF"/></bottom><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
      '<xf numFmtId="49" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
    z.file('xl/worksheets/sheet1.xml', sheet);
    var bytes = await z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = 'Contratos de Parceiros Wattcoop - ' + fmtData(hojeISO()).replace(/\//g, '-') + '.xlsx'; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }

  // coloca na planilha os contratos que ficaram de fora (gerados sem o Google conectado)
  async function atualizarPlanilha(manual) {
    var g = window.PLAT && PLAT.google;
    if (!g || !g.conectado || !g.conectado()) { if (manual) toast('Conecte o Google no topo da página e clique de novo em Atualizar planilha.'); return; }
    var faltam = registro.filter(function (it) { return !it.naPlanilha; }), n = 0;
    for (var i = 0; i < faltam.length; i++) if (await registrarNaPlanilha(faltam[i])) n++;
    if (n) desenharLista();
    if (manual || n) toast(n ? n + ' contrato(s) colocado(s) na planilha ✓' : 'A planilha já está com todos os contratos ✓');
  }

  /* ---------------- lista dos gerados ---------------- */
  function semAcento(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
  function desenharLista() {
    var q = semAcento(busca).trim(), el = $('#pcLista'); $('#pcQtd').textContent = registro.length ? '(' + registro.length + ')' : '';
    $('#pcPlanilha').href = linkPlanilha();
    var itens = registro.slice().reverse().filter(function (it) { var d = it.dados || {}; return !q || semAcento([d.nome, d.cnpj, dig(d.cnpj), it.por].join(' ')).indexOf(q) >= 0; });
    el.innerHTML = !registro.length ? '<p class="muted">Nenhum contrato gerado ainda. Os que forem gerados aparecem aqui e na planilha de registro.</p>' : !itens.length ? '<p class="muted">Nada encontrado.</p>' :
      '<div class="pc-tabela-rolagem"><table class="pc-tabela"><thead><tr><th>Gerado em</th><th>Parceiro</th><th>CNPJ</th><th>Remuneração</th><th>Contato</th><th>Por</th><th></th></tr></thead><tbody>' +
      itens.map(function (it) {
        var d = it.dados || {};
        return '<tr><td>' + esc(fmtData(it.criadoEm)) + '</td><td><b>' + esc(d.nome) + '</b><br><small class="muted">' + esc([d.municipio, d.uf].filter(Boolean).join('/')) + '</small></td><td>' + esc(d.cnpj) + '</td><td>' + esc(d.percentual) + '%</td>' +
          '<td>' + esc(d.contatoNome) + '<br><small class="muted">' + esc(d.contatoEmail) + '</small></td><td>' + esc(it.por) + '</td><td class="pc-acoes-linha">' +
          '<button class="btn ghost" type="button" data-pcbaixar="' + esc(it.id) + '">Word</button><button class="btn ghost" type="button" data-pcpdf="' + esc(it.id) + '">PDF</button><button class="btn ghost" type="button" data-pcusar="' + esc(it.id) + '" title="Abre os dados em Novo contrato (para fazer outro parecido)">Usar dados</button>' +
          (it.naPlanilha ? '' : '<button class="btn ghost" type="button" data-pcplan="' + esc(it.id) + '">Registrar na planilha</button>') +
          '<button class="btn ghost pc-excluir" type="button" data-pcexcluir="' + esc(it.id) + '">Excluir</button></td></tr>';
      }).join('') + '</tbody></table></div>';
    el.querySelectorAll('[data-pcbaixar]').forEach(function (b) { b.onclick = async function () { var it = registro.find(function (x) { return x.id === b.dataset.pcbaixar; }); b.disabled = true; try { baixar(await lerBytes(it.arquivo), it.nomeArquivo); } catch (e) { toast(e.message); } b.disabled = false; }; });
    el.querySelectorAll('[data-pcpdf]').forEach(function (b) { b.onclick = async function () { var it = registro.find(function (x) { return x.id === b.dataset.pcpdf; }); b.disabled = true; try { await baixarPdf(it); } catch (e) { toast(e.message); } b.disabled = false; }; });
    el.querySelectorAll('[data-pcusar]').forEach(function (b) { b.onclick = function () { var it = registro.find(function (x) { return x.id === b.dataset.pcusar; }); v = Object.assign({}, it.dados, { data: hojeISO() }); salvarRascunho(); montar(); desenharTudo(); aba('novo'); toast('Dados de ' + it.dados.nome + ' carregados. Confira e gere de novo.'); }; });
    el.querySelectorAll('[data-pcexcluir]').forEach(function (b) {
      b.onclick = async function () {
        if (!b.dataset.confirma) { b.dataset.confirma = '1'; b.textContent = 'Confirmar exclusão'; b.classList.add('pc-confirma'); setTimeout(function () { if (b.isConnected && !b.disabled) { delete b.dataset.confirma; b.textContent = 'Excluir'; b.classList.remove('pc-confirma'); } }, 5000); return; }
        var it = registro.find(function (x) { return x.id === b.dataset.pcexcluir; }); if (!it) return;
        b.disabled = true; b.textContent = 'Excluindo…';
        try { await excluir(it); toast('Contrato de ' + ((it.dados && it.dados.nome) || 'parceiro') + ' excluído.'); }
        catch (e) { toast(e.message || String(e)); b.disabled = false; b.textContent = 'Excluir'; delete b.dataset.confirma; }
      };
    });
    el.querySelectorAll('[data-pcplan]').forEach(function (b) { b.onclick = async function () { var it = registro.find(function (x) { return x.id === b.dataset.pcplan; }); b.disabled = true; if (await registrarNaPlanilha(it)) { toast('Registrado na planilha ✓'); desenharLista(); } else { toast('Conecte o Google no topo da página e tente de novo.'); b.disabled = false; } }; });
  }

  /* ---------------- PDF (feito no GitHub pelo LibreOffice, 1–2 min depois de gerar) ---------------- */
  function pdfDe(it) { return String(it.arquivo || '').replace(/\.docx$/i, '.pdf'); }
  async function baixarPdf(it, silencioso) {
    var r = await gh('GET', pdfDe(it), null, true);
    if (r.status === 404) { if (!silencioso) toast('O PDF ainda está sendo preparado (leva 1 a 2 minutos depois de gerar). Tente de novo daqui a pouco.'); return false; }
    if (!r.ok) throw new Error('Não consegui baixar o PDF (' + r.status + ').');
    var bytes = new Uint8Array(await r.arrayBuffer()), a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })); a.download = String(it.nomeArquivo || 'contrato').replace(/\.docx$/i, '.pdf');
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000); return true;
  }
  // depois de gerar: espera o PDF ficar pronto e mostra o botão
  function esperarPdf(it) {
    var alvo = $('#pcPdfPronto'), tentativas = 0; if (!alvo) return;
    alvo.innerHTML = '<span class="muted">Preparando o PDF (1 a 2 minutos)…</span>';
    (async function vez() {
      tentativas++;
      var r = await gh('GET', pdfDe(it)).catch(function () { return { ok: false }; });
      if (!$('#pcPdfPronto')) return;
      if (r.ok) { alvo.innerHTML = '<button class="btn" type="button" id="pcPdfBaixar">Baixar PDF</button>'; $('#pcPdfBaixar').onclick = function () { baixarPdf(it); }; return; }
      if (tentativas < 24) setTimeout(vez, 10000); else alvo.innerHTML = '<span class="muted">O PDF está demorando. Baixe depois em Contratos gerados → PDF.</span>';
    })();
  }

  // exclui: tira do registro, apaga o Word guardado e a linha da planilha Google (pelo ID na coluna Q)
  async function excluir(it) {
    var reg = await alterarJson('registro.json', function (o) { o = o || {}; o.contratos = (o.contratos || []).filter(function (x) { return x.id !== it.id; }); return o; }, { contratos: [] }, 'Registro: excluído o contrato de ' + ((it.dados && it.dados.nome) || ''));
    registro = reg.contratos; desenharLista();
    for (var arq of [it.arquivo, pdfDe(it)]) {
      try { var a = await gh('GET', arq); if (a.ok) { var sha = (await a.json()).sha; await gh('DELETE', arq, { message: 'Exclui contrato de parceiro (' + quem() + ')', sha: sha }); } } catch (e) { /* o registro já saiu */ }
    }
    var g = window.PLAT && PLAT.google;
    if (g && g.conectado && g.conectado()) {
      try {
        var id = g.idDoLink(linkPlanilha()), meta = await g.planilha(id), f = meta.sheets[0].properties, nome = "'" + f.title.replace(/'/g, "''") + "'";
        var ids = await g.ler(id, nome + '!Q1:Q'), lin = ids.findIndex(function (l) { return l[0] === it.id; });
        if (lin > 0) await g.lote(id, [{ deleteDimension: { range: { sheetId: f.sheetId, dimension: 'ROWS', startIndex: lin, endIndex: lin + 1 } } }]);
      } catch (e) { toast('Excluído da plataforma, mas não consegui tirar da planilha Google: ' + (e.message || e)); }
    } else if (it.naPlanilha) toast('Excluído da plataforma. Conecte o Google para tirar a linha da planilha também (ou apague lá).');
  }

  /* ---------------- contrato modelo ---------------- */
  async function desenharModelo() {
    var el = $('#pcModelo');
    el.innerHTML = '<p class="muted">Lendo o contrato modelo…</p>';
    try {
      var Z = await jszip(), bytes = await lerBytes('modelo.docx'), z = await Z.loadAsync(bytes), trechos = D.lerTrechos(await z.file('word/document.xml').async('string'));
      var mapa = (modelo && modelo.mapa) || [];
      el.innerHTML = '<h3>Contrato modelo</h3><p>' + esc((modelo && modelo.nome) || 'Termo de Parceria Wattcoop') + (modelo && modelo.atualizadoEm ? ' <small class="muted">· atualizado em ' + esc(fmtData(modelo.atualizadoEm)) + (modelo.por ? ' por ' + esc(modelo.por) : '') + '</small>' : '') + '</p>' +
        '<p class="muted">Os trechos em <mark>amarelo</mark> no modelo são os que a plataforma preenche. Para mudar o texto do contrato, baixe o modelo, edite no Word (mantendo em amarelo o que é preenchido) e envie de novo.</p>' +
        '<div class="pc-acoes"><button class="btn ghost" type="button" id="pcBaixarModelo">Baixar modelo</button><label class="btn ghost pc-enviar">Trocar modelo (.docx)<input type="file" id="pcNovoModelo" accept=".docx" hidden></label></div>' +
        trechosHtml(trechos, mapa, false);
      $('#pcBaixarModelo').onclick = function () { baixar(bytes, ((modelo && modelo.nome) || 'Termo de Parceria Wattcoop - modelo') + '.docx'); };
      $('#pcNovoModelo').onchange = function () { if (this.files[0]) prepararTroca(this.files[0]); };
    } catch (e) { el.innerHTML = '<p class="pc-msg erro">' + esc(e.message || e) + '</p>'; }
  }
  function trechosHtml(trechos, mapa, editar) {
    return '<h4>O que vai em cada trecho amarelo (' + trechos.length + ')</h4><div class="pc-tabela-rolagem"><table class="pc-tabela"><thead><tr><th>Trecho no modelo</th><th>Texto em volta</th><th>Recebe</th></tr></thead><tbody>' +
      trechos.map(function (t, i) {
        var dest = mapa[i] != null ? mapa[i] : D.adivinharCampo(t, i);
        var sel = '<select data-pcmapa="' + i + '"><option value="">— não preencher —</option>' + Object.keys(DESTINOS).map(function (k) { return '<option value="' + k + '"' + (k === dest ? ' selected' : '') + '>' + DESTINOS[k] + '</option>'; }).join('') + '</select>';
        return '<tr' + (dest ? '' : ' class="pc-sem"') + '><td><mark>' + esc(t.texto) + '</mark></td><td><small class="muted">…' + esc(t.antes.slice(-35)) + '<b>[aqui]</b>' + esc(t.depois.slice(0, 30)) + '…</small></td><td>' + (editar ? sel : esc(DESTINOS[dest] || '— não preenchido —')) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  async function prepararTroca(arq) {
    var el = $('#pcModelo');
    try {
      var Z = await jszip(), bytes = new Uint8Array(await arq.arrayBuffer()), z = await Z.loadAsync(bytes), f = z.file('word/document.xml');
      if (!f) throw new Error('Esse arquivo não é um Word (.docx).');
      var trechos = D.lerTrechos(await f.async('string'));
      if (!trechos.length) throw new Error('Não achei nenhum trecho em amarelo nesse arquivo. Marque em amarelo (marca-texto) os dados que a plataforma deve preencher.');
      trocaModelo = { bytes: bytes, nome: arq.name.replace(/\.docx$/i, ''), trechos: trechos };
      el.innerHTML = '<h3>Novo modelo: ' + esc(arq.name) + '</h3><p>Confira o que vai em cada trecho amarelo e clique em <b>Usar este modelo</b>.</p>' + trechosHtml(trechos, [], true) +
        '<div class="pc-acoes"><button class="btn" type="button" id="pcSalvarModelo">Usar este modelo</button><button class="btn ghost" type="button" id="pcCancelarModelo">Cancelar</button></div><div id="pcMsgModelo" class="pc-msg"></div>';
      $('#pcCancelarModelo').onclick = function () { trocaModelo = null; desenharModelo(); };
      $('#pcSalvarModelo').onclick = salvarModelo;
    } catch (e) { toast(e.message || String(e)); }
  }
  async function salvarModelo() {
    var b = $('#pcSalvarModelo'), msg = $('#pcMsgModelo'); b.disabled = true; msg.textContent = 'Salvando o modelo…';
    try {
      var mapa = trocaModelo.trechos.map(function (t, i) { var s = raiz.querySelector('[data-pcmapa="' + i + '"]'); return s ? s.value : ''; });
      await gravar('modelo.docx', b64(trocaModelo.bytes), 'Contrato modelo de parceiros trocado');
      modelo = { nome: trocaModelo.nome, mapa: mapa, atualizadoEm: new Date().toISOString(), por: quem() };
      await gravar('modelo.json', b64Texto(JSON.stringify(modelo, null, 1) + '\n'), 'Contrato modelo: campos');
      trocaModelo = null; toast('Modelo novo salvo para toda a equipe ✓'); desenharModelo();
    } catch (e) { msg.className = 'pc-msg erro'; msg.textContent = e.message || String(e); b.disabled = false; }
  }

  /* ---------------- partida ---------------- */
  function desenharTudo() { desenharLista(); }
  async function carregar() {
    if (!token()) { raiz.innerHTML = '<p class="pc-msg erro">Abra pela plataforma para usar os contratos.</p>'; return; }
    try {
      var r = await Promise.all([lerJson('registro.json', { contratos: [] }), lerJson('modelo.json', null), lerJson('config.json', {})]);
      registro = (r[0].valor && r[0].valor.contratos) || []; modelo = r[1].valor; config = r[2].valor || {};
      desenharLista(); desenharModelo();
      atualizarPlanilha(false); // ao abrir, com o Google conectado, completa a planilha sozinho
    } catch (e) { toast(e.message || String(e)); }
  }
  montar(); carregar();
})();
