/*
 * Distratos de Geradores (WattWise) — preenchimento dos dois modelos de distrato (pedido da Daniela, 14/12/2026).
 *   'sem' → Distrato Usina Sem Pendências (modelo-sem-pendencias.docx)
 *   'd60' → Minuta de Distrato com 60 dias úteis (modelo-60-dias.docx)
 * O texto é trocado dentro de cada parágrafo, mesmo quando o trecho está dividido em vários pedaços de formatação
 * (negrito, amarelo…): cada pedaço mantém a sua formatação e o amarelo sai no fim.
 * Pessoa jurídica e pessoa física têm qualificações diferentes (CNPJ/sede × CPF, RG, estado civil, profissão, residência).
 * Também lê o contrato original (texto do PDF) para sugerir os dados.
 * Funciona no navegador e no Node (sem DOM).
 */
(function (raiz) {
  'use strict';
  var RE_P = /<w:p[ >][\s\S]*?<\/w:p>/g;
  function des(s) { return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&'); }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  var UFS = { AC: 'Acre', AL: 'Alagoas', AP: 'Amapá', AM: 'Amazonas', BA: 'Bahia', CE: 'Ceará', DF: 'Distrito Federal', ES: 'Espírito Santo', GO: 'Goiás', MA: 'Maranhão', MT: 'Mato Grosso', MS: 'Mato Grosso do Sul',
    MG: 'Minas Gerais', PA: 'Pará', PB: 'Paraíba', PR: 'Paraná', PE: 'Pernambuco', PI: 'Piauí', RJ: 'Rio de Janeiro', RN: 'Rio Grande do Norte', RS: 'Rio Grande do Sul', RO: 'Rondônia', RR: 'Roraima',
    SC: 'Santa Catarina', SP: 'São Paulo', SE: 'Sergipe', TO: 'Tocantins' };
  var MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

  /* ---------- utilidades de dados ---------- */
  function dig(s) { return String(s == null ? '' : s).replace(/\D/g, ''); }
  function fmtCnpj(s) { var d = dig(s); return d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : String(s || '').trim(); }
  function fmtCpf(s) { var d = dig(s); return d.length === 11 ? d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') : String(s || '').trim(); }
  function fmtCep(s) { var d = dig(s); return d.length === 8 ? d.slice(0, 2) + '.' + d.slice(2, 5) + '-' + d.slice(5) : String(s || '').trim(); }
  function cnpjOk(c) { c = dig(c); if (c.length !== 14 || /^(\d)\1+$/.test(c)) return false; var calc = function (n) { var s = 0, p = n - 7; for (var i = 0; i < n; i++) { s += +c[i] * p--; if (p < 2) p = 9; } var r = s % 11; return r < 2 ? 0 : 11 - r; }; return calc(12) === +c[12] && calc(13) === +c[13]; }
  function cpfOk(c) { c = dig(c); if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false; for (var t = 9; t < 11; t++) { var s = 0; for (var i = 0; i < t; i++) s += +c[i] * (t + 1 - i); var r = (s * 10) % 11 % 10; if (r !== +c[t]) return false; } return true; }
  // datas: aceita dd/mm/aaaa, aaaa-mm-dd ou Date; devolve {d,m,a}
  function partes(v) {
    if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v)) return { d: v.getDate(), m: v.getMonth() + 1, a: v.getFullYear() };
    var s = String(v == null ? '' : v).trim(), m;
    if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s))) return { d: +m[3], m: +m[2], a: +m[1] };
    if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s))) return { d: +m[1], m: +m[2], a: +m[3] };
    if ((m = /^(\d{1,2})\s+de\s+([a-zç]+)\s+de\s+(\d{4})/i.exec(s))) { var k = MESES.indexOf(m[2].toLowerCase()); if (k >= 0) return { d: +m[1], m: k + 1, a: +m[3] }; }
    return null;
  }
  function p2(n) { return ('0' + n).slice(-2); }
  function dataBR(v) { var p = partes(v); return p ? p2(p.d) + '/' + p2(p.m) + '/' + p.a : ''; }
  function dataExtenso(v, maiuscula) { var p = partes(v); if (!p) return ''; var mes = MESES[p.m - 1]; if (maiuscula) mes = mes.charAt(0).toUpperCase() + mes.slice(1); return p2(p.d) + ' de ' + mes + ' de ' + p.a; }
  function ehPF(d) { return /f[íi]sica/i.test(d.pessoa || '') || (!d.pessoa && dig(d.documento).length === 11); }
  function fem(d) { return /^f/i.test(d.genero || ''); }
  function endCompleto(d) { // "Rua X, nº 10, sala 2, bairro Y, Cidade/UF, CEP 30.000-000"
    return [String(d.rua || '').trim(), d.numero ? 'nº ' + String(d.numero).trim() : '', String(d.complemento || '').trim(), d.bairro ? 'bairro ' + String(d.bairro).trim() : '',
      [String(d.municipio || '').trim(), String(d.uf || '').trim().toUpperCase()].filter(Boolean).join('/'), d.cep ? 'CEP ' + fmtCep(d.cep) : ''].filter(Boolean).join(', ');
  }
  // endereço da usina no formato do modelo: "FAZENDA SANTA HIPOLITO, 99999, FZ, AREA RURAL, PATIS/MG – CEP 39378-000"
  function fmtEndUsina(v) {
    var s = String(v || '').replace(/\s+/g, ' ').trim(); if (!s) return '';
    var cep = ''; s = s.replace(/[,–-]?\s*\bc\s?ep\s*:?\s*(\d{2})\.?\s?(\d{3})-?(\d{3})\b/i, function (x, a, b, c) { cep = a + b + '-' + c; return ''; });
    s = s.replace(/\s+n\s?(?:[º°∫]|o\.)\s*/gi, ', ').replace(/,\s*bairro\s+/gi, ', ').replace(/\bbairro\s+/gi, '')
      .replace(/,\s*munic[íi]pio\s+de\s+([^,]+?)\s*,\s*estado\s+de\s+Minas Gerais\b/i, ', $1/MG').replace(/,\s*cidade\s+([^,]+?)\s*,\s*estado\s+([A-Za-z]{2})\b/i, ', $1/$2').replace(/,\s*cidade\s+/gi, ', ').replace(/,\s*estado\s+([A-Za-z]{2})\b/i, '/$1')
      .replace(/\s*\/\s*/g, '/').replace(/,\s*Minas Gerais\b/i, '/MG').replace(/\s*,\s*/g, ', ').replace(/(,\s*)+/g, ', ').replace(/^[,\s]+|[,\s–-]+$/g, '');
    return (s + (cep ? ' – CEP ' + cep : '')).toUpperCase().replace(/ – CEP/, ' – CEP');
  }
  function endSede(d) { // "na cidade de X, Estado de Y, na Rua Z, nº 1, bairro B, CEP ..."
    var uf = String(d.uf || '').trim().toUpperCase();
    return 'na cidade de ' + String(d.municipio || '').trim() + ', Estado de ' + (UFS[uf] || uf) + ', na ' + [String(d.rua || '').trim(), d.numero ? 'nº ' + String(d.numero).trim() : '', String(d.complemento || '').trim(), d.bairro ? 'bairro ' + String(d.bairro).trim() : '', d.cep ? 'CEP ' + fmtCep(d.cep) : ''].filter(Boolean).join(', ');
  }
  // pessoa física no mesmo formato do contrato original: "NOME, pessoa física, inscrita no CPF sob o nº …, com sede na cidade de …"
  // (nacionalidade, estado civil, profissão e RG são opcionais: só entram se forem preenchidos)
  function pfQualif(d, endereco) {
    var extras = [String(d.nacionalidade || '').trim(), String(d.estadoCivil || '').trim(), String(d.profissao || '').trim()].filter(Boolean);
    return (extras.length ? extras.join(', ') + ', ' : '') + 'pessoa física, inscrita no CPF sob o nº ' + fmtCpf(d.documento) +
      (String(d.rg || '').trim() ? ', portadora da cédula de identidade RG nº ' + String(d.rg).trim() : '') + ', com sede ' + endereco;
  }

  /* ---------- campos de cada tipo ---------- */
  var TIPOS = {
    sem: { nome: 'Distrato sem pendências', arquivo: 'modelo-sem-pendencias.docx', prefixo: 'Distrato Usina - Watt Wise' },
    d60: { nome: 'Distrato com 60 dias úteis', arquivo: 'modelo-60-dias.docx', prefixo: 'Distrato Usina - Watt Wise' }
  };
  // o que falta para gerar (lista de nomes de campos)
  function faltando(tipo, d) {
    var f = [], pf = ehPF(d), req = function (k, rot) { if (!String(d[k] == null ? '' : d[k]).trim()) f.push(rot); };
    req('nome', pf ? 'Nome do gerador' : 'Razão social');
    if (!dig(d.documento)) f.push(pf ? 'CPF' : 'CNPJ'); else if (pf ? !cpfOk(d.documento) : !cnpjOk(d.documento)) f.push((pf ? 'CPF' : 'CNPJ') + ' válido');
    req('cep', 'CEP'); req('rua', 'Rua'); req('bairro', 'Bairro'); // número não é obrigatório: há contratos com endereço sem número req('municipio', 'Município'); req('uf', 'UF');
    if (d.cep && dig(d.cep).length !== 8) f.push('CEP com 8 números');
    req('instalacao', 'Número da instalação');
    if (!partes(d.dataContrato)) f.push('Data do contrato original');
    if (tipo === 'd60' && !partes(d.dataSolicitacao)) f.push('Data da solicitação de encerramento');
    if (tipo === 'sem') req('enderecoUsina', 'Endereço da usina');
    if (!partes(d.dataDistrato)) f.push('Data do distrato');
    return f;
  }
  // texto da qualificação do gerador, como vai sair no distrato (para a prévia)
  function qualificacao(tipo, d) {
    var nome = String(d.nome || '').trim();
    if (ehPF(d)) return nome + ', ' + pfQualif(d, (tipo === 'sem' ? endSede(d) : 'na ' + endCompleto(d)));
    return tipo === 'sem' ? nome + ', pessoa jurídica, inscrita no CNPJ ' + fmtCnpj(d.documento) + ', com sede ' + endSede(d) + ', neste ato representada na forma dos seus atos societários'
      : nome + ', pessoa jurídica de direito privado, inscrita no CNPJ/ME sob o nº ' + fmtCnpj(d.documento) + ', com sede na ' + endCompleto(d) + ', neste ato representada na forma de seus atos societários por seus representantes legais ao final qualificados';
  }

  /* ---------- troca de texto dentro dos parágrafos (atravessa os pedaços de formatação) ---------- */
  function trocarNoParagrafo(p, achar, novo) {
    var ts = [], re = /(<w:t(?:\s[^>]*)?>)([^<]*)(<\/w:t>)/g, m, pos = 0;
    while ((m = re.exec(p))) { var tx = des(m[2]); ts.push({ ini: m.index, fim: m.index + m[0].length, tx: tx, a: pos, b: pos + tx.length }); pos += tx.length; }
    if (!ts.length) return null;
    var r = achar(ts.map(function (t) { return t.tx; }).join('')); if (!r) return null;
    var novos = ts.map(function (t) { return t.tx; }), posto = false;
    ts.forEach(function (t, i) {
      if (t.b <= r.ini || t.a >= r.fim) return;
      var s = Math.max(r.ini, t.a) - t.a, e = Math.min(r.fim, t.b) - t.a;
      novos[i] = t.tx.slice(0, s) + (posto ? '' : novo) + t.tx.slice(e); posto = true;
    });
    if (!posto) return null;
    var out = '', ult = 0;
    ts.forEach(function (t, i) { out += p.slice(ult, t.ini) + '<w:t xml:space="preserve">' + esc(novos[i]) + '</w:t>'; ult = t.fim; });
    return out + p.slice(ult);
  }
  // troca no documento: alvo = texto ou RegExp; todos = todas as ocorrências
  function trocar(xml, alvo, novo, todos) {
    var feito = 0;
    var achar = function (txt) {
      if (alvo instanceof RegExp) { var m = new RegExp(alvo.source, alvo.flags.replace('g', '')).exec(txt); return m ? { ini: m.index, fim: m.index + m[0].length } : null; }
      var i = txt.indexOf(alvo); return i < 0 ? null : { ini: i, fim: i + alvo.length };
    };
    return { xml: xml.replace(RE_P, function (p) {
      if (feito && !todos) return p;
      for (var n = 0; n < 50; n++) { var q = trocarNoParagrafo(p, achar, novo); if (q == null) break; p = q; feito++; if (!todos) break; }
      return p;
    }), n: feito };
  }
  // troca o trecho que vai de 'ini' (incluído ou não) até 'fim' (excluído; null = até o fim do parágrafo), na primeira ocorrência
  function trocarIntervalo(xml, ini, fim, novo, incluiIni) {
    return trocar(xml, new RegExp(escRe(ini) + '[\\s\\S]*?' + (fim == null ? '$' : '(?=' + escRe(fim) + ')')), (incluiIni ? '' : ini) + novo, false);
  }
  function escRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  // preenche o document.xml do modelo; devolve { xml, avisos }
  function preencher(tipo, xml, d) {
    var avisos = [], pf = ehPF(d), nome = String(d.nome || '').trim(), r, conta = function (rot, res) { if (!res.n) avisos.push('Não achei no modelo: ' + rot); return res.xml; };
    if (tipo === 'd60') {
      if (pf) {
        xml = conta('qualificação da Locadora', trocarIntervalo(xml, ', pessoa jurídica de direito privado', ', doravante denominada', ', ' + pfQualif(d, 'na ' + endCompleto(d)), true));
        if (d.genero) xml = conta('“doravante denominada”', trocar(xml, ', doravante denominada simplesmente "Locadora"', ', doravante denominad' + (fem(d) ? 'a' : 'o') + ' simplesmente "Locadora"', false));
      } else {
        xml = conta('[Inserir CNPJ]', trocar(xml, '[Inserir CNPJ]', fmtCnpj(d.documento), false));
        xml = conta('[ENDEREÇO COMPLETO]', trocar(xml, '[ENDEREÇO COMPLETO]', endCompleto(d), false));
      }
      xml = conta('[RAZÃO SOCIAL DA LOCADORA]', trocar(xml, '[RAZÃO SOCIAL DA LOCADORA]', nome, true));
      xml = conta('data do contrato original', trocar(xml, '[Inserir data de assinatura do contrato original]', dataExtenso(d.dataContrato), false));
      xml = conta('número da instalação', trocar(xml, '[Inserir número da instalação/UC]', String(d.instalacao).trim(), false));
      xml = conta('data da solicitação', trocar(xml, '[Inserir data da notificação/solicitação]', dataExtenso(d.dataSolicitacao), false));
      xml = conta('data do distrato', trocar(xml, 'XX de XXX de 2026', dataExtenso(d.dataDistrato), false));
    } else {
      if (pf) xml = conta('qualificação do LOCADOR', trocarIntervalo(xml, ', pessoa jurídica', ', doravante denominado', ', ' + pfQualif(d, endSede(d)), true));
      else xml = conta('qualificação do LOCADOR', trocarIntervalo(xml, ', pessoa jurídica', ', neste ato representada', ', pessoa jurídica, inscrita no CNPJ ' + fmtCnpj(d.documento) + ', com sede ' + endSede(d), true));
      xml = conta('nome do LOCADOR', trocar(xml, 'UFV CARDOTEC ENERGIA LIMPA SPE LTDA', nome, true));
      xml = conta('data do contrato original', trocar(xml, 'XX/XX/XXXX', dataBR(d.dataContrato), false));
      xml = conta('número da instalação', trocar(xml, '3005985478', String(d.instalacao).trim(), true));
      xml = conta('endereço da usina', trocarIntervalo(xml, 'cujo endereço é ', ' mediante', fmtEndUsina(d.enderecoUsina) + ',', false));
      xml = conta('data do distrato', trocar(xml, /\d{1,2} de [A-Za-zçÇ]+ de \d{4}$/, dataExtenso(d.dataDistrato, true), false));
    }
    xml = xml.replace(/<w:highlight w:val="yellow"\s*\/>/g, '');
    // sobrou algo do modelo?
    var texto = (xml.match(/<w:t(?:\s[^>]*)?>[^<]*<\/w:t>/g) || []).map(function (t) { return des(t.replace(/<[^>]+>/g, '')); }).join('');
    [/\[Inserir/, /\[RAZÃO SOCIAL/, /\[ENDEREÇO COMPLETO/, /XX\/XX\/XXXX/, /XX de XXX/, /SANTA HIPOLITO/, /OLHOS D.AGUA/].forEach(function (re) { if (re.test(texto)) avisos.push('Ficou um trecho do modelo sem trocar: ' + re.source.replace(/\\/g, '')); });
    if (tipo === 'sem' && !/CARDOTEC/i.test(nome) && /CARDOTEC/.test(texto)) avisos.push('Ficou o nome do exemplo (CARDOTEC) no distrato.');
    return { xml: xml, avisos: avisos };
  }
  function nomeArquivo(tipo, d) {
    var limpo = function (s) { return String(s || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim(); };
    return TIPOS[tipo].prefixo + ' - ' + limpo(d.nome) + ' - ' + dig(d.instalacao) + '.docx';
  }

  /* ---------- leitura do contrato original (texto do PDF) ---------- */
  // PDFs cujo texto sai com os acentos trocados (Á„o = ção, ·rio = ário, n∫ = nº, < … = = “ … ”): desfaz a troca
  var TROCA = {"„": "ã", "·": "á", "Ì": "í", "Û": "ó", "˙": "ú", "È": "é", "‚": "â", "Ù": "ô", "ı": "õ", "‡": "à", "¸": "ü", "«": "Ç", "√": "Ã", "¡": "Á", "⁄": "Ú", "¬": "Â", "¿": "À", "‹": "Ü", "∫": "º", "™": "ª", "∞": "°"};
  function consertarAcentos(t) {
    if (!/[a-z](?:Á„o|Áıes|·ri[oa]|Ìdica)|\bn∫|AVEN«AS/.test(t)) return t;
    t = t.replace(/([a-zà-ú])Á/g, '$1ç').replace(/([a-zà-ú])Í/g, '$1ê').replace(/[^\x00-\x7f]/g, function (c) { return TROCA[c] || c; });
    return t.replace(/<\s*/g, '“').replace(/\s*=/g, '”');
  }
  function lerContrato(texto) {
    var t = consertarAcentos(String(texto || '')).replace(/\s+/g, ' ').replace(/ ([,.;:)])/g, '$1').replace(/\b(\d) (\d{2}\.\d{3}\.\d{3}\/)/g, '$1$2').replace(/\/(\d) ?(\d) ?(\d) ?(\d) ?-/g, '/$1$2$3$4-').replace(/(\d) ?- ?(\d)/g, '$1-$2').replace(/(\d) ?\. ?(\d)/g, '$1.$2')
      .replace(/\b((?:[a-zçãé] ){3,}[a-zçãé])\b/gi, function (x) { return x.replace(/ /g, ''); }), d = {}, m;
    // bloco do gerador (padrão dos contratos WattWise): "NOME, pessoa jurídica/física …, doravante denominad(a) (“Locadora”)"
    var bloco = '';
    if ((m = /(?:qualificadas:|AVENÇAS(?: P[áa]gina \d+ de \d+)?)?\s*([^;:]{3,160}?,\s*pessoa\s+(?:jur[íi]dica|f[íi]sica)[^;]{10,700}?)(?:,?\s*doravante denominad[oa]\s*\(?[“"]?\s*Locador)/i.exec(t))) bloco = m[1];
    if (!bloco) { // modelo antigo: "LOCADOR(A): …"
      var ini = t.search(/\bLOCADOR(A)?\s*[:\-–]\s*(?!Nome respons)/i), resto = ini >= 0 ? t.slice(ini) : '', fim = resto.search(/LOCAT[ÁA]RI[AO]\s*[:\-–]|COOPERATIVA DE SERVI[ÇC]OS WISECOOP/i);
      bloco = (fim > 0 ? resto.slice(0, fim) : resto.slice(0, 900)).replace(/^\s*LOCADOR(A)?\s*[:\-–]?\s*/i, '');
    }
    bloco = bloco.replace(/^.*?(?:P[áa]gina \d+ de \d+|qualificadas:)\s*/i, '').replace(/^.*\bClicksign\s+[0-9a-f\-]{30,40}\s*/i, '').replace(/^.*?OUTRAS AVEN[ÇC]AS\s*/i, '');
    if ((m = /CNPJ[^\d]{0,25}(\d{2,3}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2})/i.exec(bloco)) || (m = /(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})/.exec(bloco))) { d.pessoa = 'Pessoa jurídica'; d.documento = fmtCnpj(m[1]); }
    else if ((m = /CPF[^\d]{0,25}(\d{3}\.?\d{3}\.?\d{3}-?\d{2})/i.exec(bloco))) { d.pessoa = 'Pessoa física'; d.documento = fmtCpf(m[1]); }
    if (/pessoa\s+f[íi]sica/i.test(bloco)) d.pessoa = 'Pessoa física';
    d.nome = (bloco.split(/,\s*(?:pessoa|inscrit|portador|brasileir)/i)[0] || '').replace(/^[^A-Za-zÀ-ú0-9]+/, '').replace(/^(o|a)\s+/, '').trim();
    if ((m = /(?:\bRG\b|identidade)(?:\s*\(?RG\)?)?\s*(?:n[º°o]\.?)?\s*:?\s*((?:[A-Z]{2}[\s\-]?)?[\dxX][\dxX.\-\/]{4,16})/i.exec(bloco))) d.rg = m[1].trim();
    if ((m = /\b(solteir[oa]|casad[oa]|divorciad[oa]|vi[úu]v[oa]|separad[oa](?: judicialmente)?|em uni[ãa]o est[áa]vel)\b/i.exec(bloco))) { d.estadoCivil = m[1].toLowerCase(); d.genero = /a$/.test(m[1]) ? 'Feminino' : 'Masculino'; }
    if ((m = /\b(brasileir[oa]|estrangeir[oa])\b/i.exec(bloco))) d.nacionalidade = m[1].toLowerCase();
    if (d.estadoCivil && (m = new RegExp(escRe(d.estadoCivil) + '\\s*,\\s*([^,]{3,40}),', 'i').exec(bloco)) && !/inscrit|portador|cpf|rg/i.test(m[1])) d.profissao = m[1].trim().toLowerCase();
    if ((m = /CEP[:\s]*(\d{2}\.?\d{3}-?\d{2,3})\b/i.exec(bloco))) d.cep = fmtCep(m[1]); // com 7 dígitos fica como está no contrato
    // "com sede na cidade de X, Estado de Y, na RUA Z Nº 10, Ap 2, bairro B, CEP …"
    if ((m = /cidade de\s+([^,]+?)\s*,\s*Estado d[eo]\s+([^,]+?)\s*,\s*(?:na|no|à)\s+([^;]+?)(?:,|\s)\s*(?:\bn[º°]\.?|\bno\.)\s*([\w\/\-]+)\s*,?\s*(.*?)(?:,\s*)?bairro\s+([^,]+?)\s*,\s*CEP/i.exec(bloco)) ||
        (m = /cidade de\s+([^,]+?)\s*,\s*Estado d[eo]\s+([^,]+?)\s*,\s*(?:na|no|à)\s+([^;]+?)()()\s*,\s*bairro\s+([^,]+?)\s*,\s*CEP/i.exec(bloco))) { // o 2º formato é o endereço sem número
      d.municipio = m[1].replace(/ - /g, '-').trim(); var u = m[2].trim(), k = Object.keys(UFS).filter(function (x) { return x === u.toUpperCase() || UFS[x].toLowerCase() === u.toLowerCase(); })[0]; if (k) d.uf = k;
      d.rua = m[3].trim(); if (m[4]) d.numero = m[4].trim(); if (m[5] && m[5].trim().replace(/,$/, '')) d.complemento = m[5].trim().replace(/,$/, ''); d.bairro = m[6].trim();
    } else {
      var end = (/(?:com sede|residente e domiciliad[oa]|com endere[çc]o)\s+(?:na|no|à|em)\s+([^]*?)(?:,?\s*CEP|,\s*neste ato|,\s*doravante|$)/i.exec(bloco) || [])[1] || '';
      if ((m = /(?:\bn[º°]\.?|\bno\.)\s*([\w\/\-]+)/i.exec(end))) d.numero = m[1];
      if ((m = /bairro\s+([^,]+)/i.exec(end))) d.bairro = m[1].trim();
      if ((m = /cidade de\s+([^,\/]+)/i.exec(end))) d.municipio = m[1].trim();
      if ((m = /\/\s*([A-Z]{2})\b/.exec(end)) || (m = /Estado d[eo]\s+([A-Za-zÀ-ú ]+)/.exec(end))) { var u2 = m[1].trim(), k2 = Object.keys(UFS).filter(function (x) { return x === u2.toUpperCase() || UFS[x].toLowerCase() === u2.toLowerCase(); })[0]; if (k2) d.uf = k2; }
    }
    // endereço da usina: "Local de Instalação” significa o imóvel localizado na …"
    if ((m = /Local de Instala[çc][ãa]o\s*[”"]?\s*significa o im[óo]vel localizad[oa] n[ao]\s+(.{10,300}?)(?:\s+de acordo com|,\s*conforme|,?\s*instala[çc][ãa]o\s*:|\.\s)/i.exec(t)) || (m = /(?:localizad[ao]|situad[ao])\s+(?:na|no|em|à)\s+([^;]{10,200}?)(?:;|\.\s|\s\(|,\s*(?:doravante|registrad|de acordo))/i.exec(t))) d.enderecoUsina = fmtEndUsina(m[1].replace(/\s+,/g, ',').trim());
    // espaço no meio do nome da cidade ("Jaboti catubas", "Sã o José"): usa a grafia da cidade da usina quando é a mesma cidade
    if (d.municipio && /\s/.test(d.municipio) && t) {
      var junto = d.municipio.replace(/\s+/g, '').toLowerCase(), cands = t.match(/cidade\s+(?:de\s+)?([A-Za-zÀ-ú' \-]{3,40}?)\s*,\s*estado/gi) || [];
      cands.forEach(function (c) { var n = c.replace(/^cidade\s+(?:de\s+)?/i, '').replace(/\s*,\s*estado$/i, '').trim(); if (n.replace(/\s+/g, '').toLowerCase() === junto) d.municipio = n; });
    }
    // número da instalação: o que vem depois de "número de instalação" no Local de Instalação do contrato (senão, um 30xxxxxxxx)
    if ((m = /n[úu]mero de instala[çc][ãa]o\s*(?:n[º°o]\.?\s*)?(\d{8,14})/i.exec(t)) || (m = /\b(30\d{8})\b/.exec(t))) d.instalacao = m[1];
    else if ((m = /n[úu]mero da unidade consumidora (?:é o |é |:)?\s*([\d.\-]{9,20})/i.exec(t))) d.instalacao = dig(m[1]); // "cujo o número da unidade consumidora é o 11.557.270.018-72"
    // data de assinatura: "Belo Horizonte/MG, 15 de setembro de 2026" (a última data por extenso antes do registro de assinaturas)
    var corpo = t.split(/Documento n[úu]mero #|Hash do documento original|\bAssinaturas [A-ZÁÉÍÓÚ]{3}/)[0];
    var datas = [], re = /(\d{1,2})\s*de\s+(janeiro|fevereiro|mar[çc]o|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s+de\s+(\d{4})/gi;
    while ((m = re.exec(corpo))) datas.push(p2(+m[1]) + '/' + p2(MESES.indexOf(m[2].toLowerCase().replace('marco', 'março')) + 1) + '/' + m[3]);
    if (datas.length) d.dataContrato = datas[datas.length - 1];
    else { // sem data no texto: a última assinatura do registro da Clicksign ("Assinou o documento … em 20 mai 2025")
      var ab = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'], ult = null, ra = /Assinou o documento[^]{0,80}?\bem (\d{1,2}) (jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\w* (\d{4})/gi;
      while ((m = ra.exec(t))) { var v = +m[3] * 10000 + (ab.indexOf(m[2].toLowerCase()) + 1) * 100 + +m[1]; if (!ult || v > ult.v) ult = { v: v, s: p2(+m[1]) + '/' + p2(ab.indexOf(m[2].toLowerCase()) + 1) + '/' + m[3] }; }
      if (ult) d.dataContrato = ult.s;
      else if ((m = /assin\w*[^\d]{0,40}(\d{2}\/\d{2}\/\d{4})/i.exec(t))) d.dataContrato = m[1];
    }
    Object.keys(d).forEach(function (k) { if (d[k] === '' || d[k] == null) delete d[k]; });
    return d;
  }


  raiz.DistratoGeradores = { TIPOS: TIPOS, fmtEndUsina: fmtEndUsina, UFS: UFS, MESES: MESES, preencher: preencher, faltando: faltando, qualificacao: qualificacao, nomeArquivo: nomeArquivo, lerContrato: lerContrato,
    ehPF: ehPF, dig: dig, fmtCnpj: fmtCnpj, fmtCpf: fmtCpf, fmtCep: fmtCep, cnpjOk: cnpjOk, cpfOk: cpfOk, dataBR: dataBR, dataExtenso: dataExtenso, partes: partes, endCompleto: endCompleto };
})(typeof window !== 'undefined' ? window : globalThis);
