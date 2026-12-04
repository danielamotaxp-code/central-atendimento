/*
 * Preenche um contrato .docx a partir do modelo: cada trecho em AMARELO (marca-texto) do modelo
 * é trocado pelo dado correspondente, mantendo a formatação do texto em volta, e perde o amarelo.
 * Trechos seguidos em amarelo no mesmo parágrafo (ex.: "XX.XXX.XXX/XXXX-XX") contam como um só.
 *  - lerTrechos(xml)            → [{ i, texto, antes, depois }] na ordem do documento
 *  - adivinharCampo(trecho, i)  → chave do campo pelo texto em volta (para o modelo da Wattcoop e modelos parecidos)
 *  - preencher(xml, valores por trecho) → xml novo
 * Funciona no navegador e no Node (sem DOM).
 */
(function (raiz) {
  'use strict';
  var RE_P = /<w:p[ >][\s\S]*?<\/w:p>/g, RE_R = /<w:r[ >][\s\S]*?<\/w:r>/g;
  function amarelo(run) { return /<w:highlight w:val="yellow"\s*\/>/.test(run); }
  function textoRun(run) { var t = '', m, re = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g; while ((m = re.exec(run))) t += m[1]; return des(t); }
  function des(s) { return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&'); }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  // grupos de runs em amarelo dentro de um parágrafo
  function grupos(p) {
    var runs = [], m; RE_R.lastIndex = 0;
    while ((m = RE_R.exec(p))) runs.push({ ini: m.index, fim: m.index + m[0].length, xml: m[0], am: amarelo(m[0]), tx: textoRun(m[0]) });
    var gs = [], atual = null;
    runs.forEach(function (r, k) {
      if (r.am) { if (!atual) { atual = { runs: [] }; gs.push(atual); } atual.runs.push(k); }
      else if (r.tx !== '' || /<w:(tab|br)\b/.test(r.xml)) atual = null; // run sem texto (só formatação) não separa
    });
    gs.forEach(function (g) {
      g.texto = g.runs.map(function (k) { return runs[k].tx; }).join('');
      g.antes = runs.slice(0, g.runs[0]).map(function (r) { return r.tx; }).join('');
      g.depois = runs.slice(g.runs[g.runs.length - 1] + 1).map(function (r) { return r.tx; }).join('');
    });
    return { runs: runs, gs: gs.filter(function (g) { return g.texto.trim() !== ''; }) };
  }

  function lerTrechos(xml) {
    var out = [], i = 0;
    (xml.match(RE_P) || []).forEach(function (p) {
      grupos(p).gs.forEach(function (g) { out.push({ i: i++, texto: g.texto, antes: g.antes.slice(-60), depois: g.depois.slice(0, 60) }); });
    });
    return out;
  }

  function preencher(xml, valores) {
    var i = 0;
    return xml.replace(RE_P, function (p) {
      var r = grupos(p); if (!r.gs.length) return p;
      var troca = {}; // índice do run → novo xml ('' = some)
      r.gs.forEach(function (g) {
        var v = valores[i++];
        if (v == null) return; // sem valor: fica como está (em amarelo) para a pessoa ver
        g.runs.forEach(function (k, n) {
          if (n > 0) { troca[k] = ''; return; }
          var run = r.runs[k].xml.replace(/<w:highlight w:val="yellow"\s*\/>/, '');
          var feito = false;
          run = run.replace(/<w:t(?:\s[^>]*)?>[^<]*<\/w:t>/g, function () { if (feito) return ''; feito = true; return '<w:t xml:space="preserve">' + esc(v) + '</w:t>'; });
          troca[k] = run;
        });
      });
      var out = '', pos = 0;
      r.runs.forEach(function (run, k) { if (k in troca) { out += p.slice(pos, run.ini) + troca[k]; pos = run.fim; } });
      return out + p.slice(pos);
    });
  }

  // qual dado vai em cada trecho amarelo (pelo texto que vem antes/depois dele)
  function adivinharCampo(t, ordem) {
    var a = t.antes.toLowerCase().replace(/\s+/g, ' ').trim(), d = t.depois.toLowerCase().replace(/\s+/g, ' ').trim(), x = t.texto.toLowerCase();
    if (/cnpj sob o( n[º°o]\.?)?$/.test(a) || /^x{2}\.x{3}\.x{3}\/x{4}-x{2}$/.test(x)) return 'cnpj';
    if (/endere[çc]o na$/.test(a)) return 'rua';
    if (/n[º°o]\.?$/.test(a)) return 'numero';
    if (/bairro$/.test(a)) return 'bairro';
    if (/munic[íi]pio de$/.test(a)) return 'municipio';
    if (/estado de$/.test(a)) return 'estado';
    if (/cep$/.test(a)) return 'cep';
    if (/^%/.test(d)) return 'percentual';
    if (/^por cento/.test(d)) return 'percentualExtenso';
    if (/telefone:?$/.test(a)) return 'contatoTelefone';
    if (/e-?mail:?$/.test(a)) return 'contatoEmail';
    if (/nome:?$/.test(a)) return 'contatoNome';
    if (/^dia\b/.test(x) || /\bm[êe]s\b/.test(x)) return 'data';
    if (ordem === 0 || /pessoa jur[íi]dica/.test(d)) return 'nome';
    return '';
  }

  /* ---- números por extenso (percentual) ---- */
  var UN = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
  var DZ = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
  function inteiroExtenso(n) {
    if (n < 20) return UN[n];
    if (n < 100) return DZ[Math.floor(n / 10)] + (n % 10 ? ' e ' + UN[n % 10] : '');
    if (n === 100) return 'cem';
    return String(n);
  }
  function extenso(v) {
    var s = String(v == null ? '' : v).trim().replace('.', ','); if (!/^\d+(,\d+)?$/.test(s)) return '';
    var p = s.split(','), i = +p[0]; if (i > 100) return '';
    if (!p[1] || +p[1] === 0) return inteiroExtenso(i);
    var dec = p[1].replace(/0+$/, '');
    return inteiroExtenso(i) + ' vírgula ' + (dec.charAt(0) === '0' ? dec.split('').map(function (c) { return UN[+c]; }).join(' ') : inteiroExtenso(+dec.slice(0, 2)));
  }

  raiz.DocxPreencher = { lerTrechos: lerTrechos, preencher: preencher, adivinharCampo: adivinharCampo, extenso: extenso };
})(typeof window !== 'undefined' ? window : globalThis);
