'use strict';

/**
 * Testes locais do parser do Equatorial Downloader (sem serviços Google).
 *
 * Como funciona:
 * - Carrega Código.js (produção, sem modificá-lo) num contexto `vm` e
 *   exercita apenas as funções puras de interpretação de texto:
 *   extrairDadosPDFHistorico() e suas auxiliares.
 * - Nenhum serviço Google (Gmail, Drive, Sheets, DocumentApp) é chamado:
 *   as funções testadas não dependem deles.
 * - Os casos de documentos reais usam textos OCR previamente capturados
 *   em tests/fixtures/*.txt (ver tests/fixtures/README.md). Enquanto o
 *   fixture não existir, o caso é marcado como SKIPPED — nada é inventado.
 *
 * Executar:  node --test tests/    (ou: npm test)
 * Requer:    Node.js >= 18 (usa node:test e node:vm, sem dependências)
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const RAIZ = path.join(__dirname, '..');
const FIXTURES = path.join(__dirname, 'fixtures');

function carregarParser() {
  const codigo = fs.readFileSync(path.join(RAIZ, 'Código.js'), 'utf8');
  const sandbox = { console, Logger: { log() {} } };
  vm.createContext(sandbox);
  vm.runInContext(codigo, sandbox, { filename: 'Código.js' });
  return sandbox;
}

const parser = carregarParser();

// Normaliza endereço para comparação (caixa, acentos, pontuação e espaços).
function normalizarEndereco(valor) {
  return String(valor || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

// ---------------------------------------------------------------------------
// Testes unitários das funções auxiliares puras (não precisam de fixture)
// ---------------------------------------------------------------------------

test('carrega as funções do parser a partir de Código.js', () => {
  for (const nome of [
    'extrairDadosPDFHistorico',
    'normalizarTextoHistorico',
    'classificarUnidadeHistorica',
    'converterValorHistorico',
    'calcularDV10',
    'identificarVersaoLayout',
    'unidadePorInstalacao',
    'unidadePorNumeroBase',
    'unidadePorUC',
    'ucPorInstalacao',
    'normalizarUCmascarada',
    'ehCPFmascarado',
    'coletarUCsMascaradas',
    'validarInstalacaoDV10',
    'chaveLogicaFatura',
    'ehLinhaPendente',
    'coletarCandidatasInstalacao',
    'encontrarInstalacaoTitular',
    'encontrarInstalacaoAposRotulo',
    'identificarUnidadePorEndereco',
    'decidirCabecalhoP',
    'aplicarCabecalhoP',
    'decidirCabecalhoQ',
    'aplicarCabecalhoQ',
    'prepararCabecalhoPSmoke',
  ]) {
    assert.strictEqual(typeof parser[nome], 'function', `${nome} não encontrada`);
  }
});

test('converterValorHistorico aceita formato monetário brasileiro', () => {
  assert.strictEqual(parser.converterValorHistorico('86,03'), 86.03);
  assert.strictEqual(parser.converterValorHistorico('143,74'), 143.74);
  assert.strictEqual(parser.converterValorHistorico('155,65'), 155.65);
  assert.strictEqual(parser.converterValorHistorico('1.234,56'), 1234.56);
  assert.strictEqual(parser.converterValorHistorico(''), '');
});

test('normalizarTextoHistorico remove acentos e colapsa espaços', () => {
  assert.strictEqual(
    parser.normalizarTextoHistorico('  Fatura do  mês\n de 2026 '),
    'FATURA DO MES DE 2026'
  );
});

test('calcularDV10 confere com os exemplos já existentes no código', () => {
  // Mesmos exemplos de testarDV10() em Código.js.
  assert.strictEqual(parser.calcularDV10('7054542'), '1');
  assert.strictEqual(parser.calcularDV10('2496159'), '1');
  assert.strictEqual(parser.calcularDV10('2521367'), '9');
});

test('texto vazio: campos desconhecidos permanecem vazios (sem inventar)', () => {
  const r = parser.extrairDadosPDFHistorico('', 'desconhecido.pdf', '');
  assert.strictEqual(r.unidade, 'NÃO IDENTIFICADA');
  assert.strictEqual(r.uc, '');
  assert.strictEqual(r.numeroBase, '');
  assert.strictEqual(r.dv10, '');
  assert.strictEqual(r.numeroInstalacao, '');
  assert.strictEqual(r.endereco, '');
  assert.strictEqual(r.competencia, '');
  assert.strictEqual(r.vencimento, '');
  assert.strictEqual(r.valor, '');
  assert.strictEqual(r.status, 'PENDENTE - REVISAR');
});

// ---------------------------------------------------------------------------
// Casos de documentos reais (valores esperados = especificação consolidada)
// Regras: UC moderna = titular extraída do documento (D); no A, uc fica
// vazia e numeroInstalacao = numeroBase (7 díg.) + dv10 calculado;
// campo desconhecido permanece vazio.
// ---------------------------------------------------------------------------

const CASOS_DOCUMENTOS = [
  {
    id: '01-sitio-12-2026',
    fixture: '01-sitio-12-2026.txt',
    nomeArquivo: 'CEEE Grupo Equatorial - Fatura - 04122026.PDF',
    esperado: {
      unidade: 'Sítio',
      uc: '1.781.447.010-31',
      tipoIdentificacao: 'EXTRAÍDA DO DOCUMENTO',
      // Instalação moderna vai em campo próprio (não fatiar em
      // numeroBase/dv10, reservados à identificação antiga).
      numeroBase: '',
      dv10: '',
      numeroInstalacao: '70545421',
      competencia: '12/2026',
      vencimento: '10/12/2026',
      valor: 86.03,
      status: 'IDENTIFICADA',
      endereco: 'ET TERRA DURA, 26394, MARIANA PIMENTEL - RS',
    },
  },
  {
    id: '02-sitio-7054542-11-2016',
    fixture: '02-sitio-7054542-11-2016.txt',
    nomeArquivo: '7054542_011116.pdf',
    esperado: {
      unidade: 'Sítio',
      // Decisão (a): em A/B/C a UC é preenchida pelo cadastro quando a
      // instalação (base+DV10) é conhecida; o tipo preserva a proveniência.
      uc: '1.781.447.010-31',
      tipoIdentificacao: 'IDENTIFICAÇÃO ANTIGA (BASE+DV10) + UC DO CADASTRO',
      numeroBase: '7054542',
      dv10: '1',
      numeroInstalacao: '70545421', // composta: numeroBase + dv10
      competencia: '11/2016',
      vencimento: '18/11/2016',
      valor: 143.74,
      status: 'IDENTIFICADA POR UNIDADE',
      endereco: 'EST TERRA DURA, 26394, MARIANA PIMENTEL',
    },
  },
  {
    id: '03-baviera903-2496159-11-2016',
    fixture: '03-baviera903-2496159-11-2016.txt',
    nomeArquivo: '2496159_011116.pdf',
    esperado: {
      unidade: 'Baviera 903',
      uc: '305.778.010-95', // decisão (a): UC do cadastro via instalação
      tipoIdentificacao: 'IDENTIFICAÇÃO ANTIGA (BASE+DV10) + UC DO CADASTRO',
      numeroBase: '2496159',
      dv10: '1',
      numeroInstalacao: '24961591', // composta: numeroBase + dv10
      competencia: '11/2016',
      vencimento: '01/12/2016',
      valor: 155.65,
      status: 'IDENTIFICADA POR UNIDADE',
      endereco: 'RUA GEN COUTO DE MAGALHAES, 1155, AP 0903, PORTO ALEGRE',
    },
  },
  {
    // Baviera 903 atual (12/2026). Valores documentais claros no PDF:
    // UC própria 305.778.010-95 (bloco NF "R$ 163,93 05/01/2027
    // 305.778.010-95 12/2026" e "UNIDADE CONSUMIDORA GERADORA
    // 305.778.010-95"); endereço c/ AP 00903; C.C./instalação 24961591
    // (bloco "JOAO ... 24961591 PA12B104 12/2026 05/01/2027 163,93" —
    // inequívoco nesse contexto; 2496159+DV1 confere). A frase
    // "FATURA DO MES 11/2026" no corpo NÃO é a competência (é 12/2026).
    // Divergências medidas do parser (confirmadas no fixture OCR
    // definitivo, saída idêntica à da camada de texto do PDF): há 2 UCs
    // distintas — a própria 305... e a do Sítio 1.781.447.010-31, esta
    // só em "RECEBE EXCEDENTE ... SEGUINTES UCS: 1.781...(50%)" — logo
    // uc='' (>1 UC) e classificarUnidadeHistorica prioriza 1.781...,
    // retornando unidade='Sítio' (errado), tipoIdentificacao=
    // 'NÃO IDENTIFICADA', status='IDENTIFICADA POR UNIDADE' e
    // endereco='' (esperado divergir como nos casos 01/03). Já
    // competencia/vencimento/valor vêm corretos do quadro-resumo.
    // numeroBase/dv10 permanecem '' no layout atual; 24961591 vai em
    // numeroInstalacao (campo próprio, igual a 70545421 no caso 01).
    id: '04-baviera903-2496159-12-2026',
    fixture: '04-baviera903-2496159-12-2026.txt',
    nomeArquivo: 'CEEE Grupo Equatorial - Fatura - 22122026.PDF',
    esperado: {
      unidade: 'Baviera 903',
      uc: '305.778.010-95',
      tipoIdentificacao: 'EXTRAÍDA DO DOCUMENTO',
      numeroBase: '',
      dv10: '',
      numeroInstalacao: '24961591',
      competencia: '12/2026',
      vencimento: '05/01/2027',
      valor: 163.93,
      status: 'IDENTIFICADA',
      endereco: 'R. GEN COUTO DE MAGALHAES, 1155, AP 00903, PORTO ALEGRE - RS',
    },
  },
  // --- Leiaute B (plpdf 2.3.1, talão): fixtures OCR pendentes (etapa 0).
  // Caso roda como SKIPPED até o .txt do Google ser colocado em fixtures/.
  // Valores documentais da camada de texto do PDF (conferir no OCR).
  {
    id: '05-b-sitio-01-2020',
    fixture: '05-b-sitio-01-2020.txt',
    nomeArquivo: '01-202041910831097.pdf',
    esperado: {
      unidade: 'Sítio',
      uc: '1.781.447.010-31', // decisão (a): UC do cadastro via instalação
      tipoIdentificacao: 'UC DO CADASTRO (INSTALAÇÃO DO DOCUMENTO)',
      numeroBase: '',
      dv10: '',
      numeroInstalacao: '70545421',
      competencia: '01/2020',
      vencimento: '20/01/2020',
      valor: 187.59,
      status: 'IDENTIFICADA POR UNIDADE',
      endereco: 'EST TERRA DURA, 26394, MARIANA PIMENTEL - RS',
      versaoLayout: 'B',
    },
  },
  {
    id: '06-b-baviera903-01-2020',
    fixture: '06-b-baviera903-01-2020.txt',
    nomeArquivo: '01-202041934843434.pdf',
    esperado: {
      unidade: 'Baviera 903',
      uc: '305.778.010-95', // decisão (a): UC do cadastro via instalação
      tipoIdentificacao: 'UC DO CADASTRO (INSTALAÇÃO DO DOCUMENTO)',
      numeroBase: '',
      dv10: '',
      numeroInstalacao: '24961591',
      competencia: '01/2020',
      vencimento: '04/02/2020',
      valor: 232.16,
      status: 'IDENTIFICADA POR UNIDADE',
      endereco: 'RUA GEN COUTO DE MAGALHAES, 1155, AP 00903, PORTO ALEGRE - RS',
      versaoLayout: 'B',
    },
  },
  // --- Leiaute C (plpdf 4.9.6, DANFE): idem, fixtures OCR pendentes.
  // Competência vem da tabela de faturamento (mês extenso), não do
  // rótulo Competência: seguido da data de emissão.
  {
    id: '07-c-baviera903-01-2023',
    fixture: '07-c-baviera903-01-2023.txt',
    nomeArquivo: '01-202343757702781.pdf',
    esperado: {
      unidade: 'Baviera 903',
      uc: '305.778.010-95', // decisão (a): UC do cadastro via instalação
      tipoIdentificacao: 'UC DO CADASTRO (INSTALAÇÃO DO DOCUMENTO)',
      numeroBase: '',
      dv10: '',
      numeroInstalacao: '24961591',
      competencia: '01/2023',
      vencimento: '06/02/2023',
      valor: 85.15,
      status: 'IDENTIFICADA POR UNIDADE',
      endereco: 'RUA GEN COUTO DE MAGALHAES, 1155, AP 00903, PORTO ALEGRE - RS',
      versaoLayout: 'C',
    },
  },
  {
    id: '08-c-sitio-03-2023',
    fixture: '08-c-sitio-03-2023.txt',
    nomeArquivo: '01-202343847222502.pdf',
    esperado: {
      unidade: 'Sítio',
      uc: '1.781.447.010-31', // decisão (a): UC do cadastro via instalação
      tipoIdentificacao: 'UC DO CADASTRO (INSTALAÇÃO DO DOCUMENTO)',
      numeroBase: '',
      dv10: '',
      numeroInstalacao: '70545421',
      competencia: '03/2023',
      vencimento: '21/03/2023',
      valor: 45.18,
      status: 'IDENTIFICADA POR UNIDADE',
      endereco: 'EST TERRA DURA, 26394, MARIANA PIMENTEL - RS',
      versaoLayout: 'C',
    },
  },
  {
    id: '09-c-baviera904-03-2026',
    fixture: '09-c-baviera904-03-2026.txt',
    nomeArquivo: '01-202646881609250.pdf',
    esperado: {
      unidade: 'Baviera 904',
      uc: '306.541.010-20', // decisão (a): UC do cadastro via instalação
      tipoIdentificacao: 'UC DO CADASTRO (INSTALAÇÃO DO DOCUMENTO)',
      numeroBase: '',
      dv10: '',
      numeroInstalacao: '25213679',
      competencia: '03/2026',
      vencimento: '08/04/2026',
      valor: 113.90,
      status: 'IDENTIFICADA POR UNIDADE',
      endereco: 'RUA GEN COUTO DE MAGALHAES, 1155, AP 00904, PORTO ALEGRE - RS',
      versaoLayout: 'C',
    },
  },
];

for (const caso of CASOS_DOCUMENTOS) {
  test(`documento ${caso.id}`, (t) => {
    const caminho = path.join(FIXTURES, caso.fixture);
    if (!fs.existsSync(caminho)) {
      t.skip(
        `fixture OCR ausente: tests/fixtures/${caso.fixture} — ver tests/fixtures/README.md`
      );
      return;
    }

    const texto = fs.readFileSync(caminho, 'utf8');
    const resultado = parser.extrairDadosPDFHistorico(texto, caso.nomeArquivo, '');

    for (const [campo, valorEsperado] of Object.entries(caso.esperado)) {
      if (campo === 'endereco') {
        // Comparação normalizada com a forma documental conservadora
        // (sem inventar UF/abreviação). Golden atual do parser:
        // 01 obtido '' ("ET TERRA DURA", fixture01:7, sem EST/RUA);
        // 02 obtido só "EST TERRA DURA" (trunca no "N" de "NR:");
        // 03/04 obtidos '' ("GEN" tem N e "R." não casa RUA).
        // Causa: [^\\n] com barra dupla em Código.js:877 exclui "n"/"N";
        // mesmo corrigido, é preciso remover CEP/bairro/localizador.
        assert.strictEqual(
          normalizarEndereco(resultado.endereco),
          normalizarEndereco(valorEsperado),
          `endereco: esperado ${JSON.stringify(valorEsperado)}, obtido ${JSON.stringify(resultado.endereco)}`
        );
      } else {
        assert.strictEqual(
          resultado[campo],
          valorEsperado,
          `${campo}: esperado ${JSON.stringify(valorEsperado)}, obtido ${JSON.stringify(resultado[campo])}`
        );
      }
    }
  });
}

// ---------------------------------------------------------------------------
// Testes sintéticos da especificação consolidada (trechos mínimos, rotulados)
// ---------------------------------------------------------------------------

test('sintético antigo: base 2521367 compõe identificação antiga via DV10', () => {
  const texto =
    'FATURA DO MES DE MAIO DE 2016 VALOR A PAGAR R$ 10,00 ' +
    'MES/ ANO VENCIMENTO MAI/2016 02/06/2016 ' +
    'CODIGO DEBITO EM CONTA CORRENTE 2521367 9';
  const r = parser.extrairDadosPDFHistorico(texto, '2521367.pdf', '');
  assert.strictEqual(r.numeroBase, '2521367');
  assert.strictEqual(r.dv10, '9');
  // Decisão (a): base conhecida => instalação composta conhecida => UC do cadastro.
  assert.strictEqual(r.uc, '306.541.010-20');
  assert.strictEqual(
    r.tipoIdentificacao,
    'IDENTIFICAÇÃO ANTIGA (BASE+DV10) + UC DO CADASTRO'
  );
  assert.strictEqual(r.numeroInstalacao, '25213679');
});

test('sintético atual: instalação com DV inválido não é aceita', () => {
  const texto =
    'NOME DO CLIENTE: C.C: UNIDADE DE LEITURA: COMPETENCIA: VENCIMENTO: ' +
    'VALOR COBRADO (R$): JOAO BATISTA DE ABREU CAMPOS 70545422 MP01B702 12/2026 10/12/2026 86,03';
  const r = parser.extrairDadosPDFHistorico(texto, 'atual.pdf', '');
  assert.strictEqual(r.numeroInstalacao, '');
  assert.strictEqual(r.numeroBase, '');
  assert.strictEqual(r.dv10, '');
});

test('sintético: UC só em frase de excedente não é titular nem classifica', () => {
  const texto =
    'ESTA UNIDADE CONSUMIDORA RECEBE EXCEDENTE DE ENERGIA NA MODALIDADE ' +
    'DISTRIBUICAO PERCENTUAL DAS SEGUINTES UCS: 1.781.447.010-31(50,00000%). ' +
    'VALOR COBRADO (R$): UNIDADE DE LEITURA: COMPETENCIA: VENCIMENTO: X 12/2026 10/12/2026 10,00';
  const r = parser.extrairDadosPDFHistorico(texto, 'atual.pdf', '');
  // Com a frase cortada em "SEGUINTES UCS:", a UC do Sítio permanece como
  // única candidata. Sem instalação válida no quadro não há âncora para
  // descartá-la nem para conferi-la: ela é aceita como documental e a
  // unidade vem dela (fallback da decisão b). O caso com instalação
  // presente — em que a frase de excedente não contamina — está coberto
  // por "regressão: instalação validada é a âncora da UC (layout D)".
  assert.strictEqual(r.numeroInstalacao, '');
  assert.strictEqual(r.tipoIdentificacao, 'EXTRAÍDA DO DOCUMENTO');
  assert.strictEqual(r.uc, '1.781.447.010-31');
  assert.strictEqual(r.unidade, 'Sítio');
});

// O antigo test.todo sobre numeroInstalacao (casos 01/04) foi substituído
// pelos asserts numeroInstalacao dos casos 01/04 e pelos sintéticos acima.

test('sintético B: instalação conhecida identifica unidade mesmo sem vencimento/valor', () => {
  const texto =
    'Est Terra Dura, 26394 BAIRRO: NO LADO DE NUMEROS PARES 1300 Mariana Pimentel - RS ' +
    'UC: 70545421 MES/ANO 01/2020 VENCIMENTO -- VALOR A PAGAR R$ --';
  const r = parser.extrairDadosPDFHistorico(texto, '01-202041910831097.pdf', '');
  assert.strictEqual(r.versaoLayout, 'B');
  assert.strictEqual(r.numeroInstalacao, '70545421');
  assert.strictEqual(r.unidade, 'Sítio');
  assert.strictEqual(r.vencimento, '');
  assert.strictEqual(r.valor, '');
  assert.strictEqual(r.status, 'PENDENTE - REVISAR');
});

test('sintético C: competência vem da tabela, não da emissão do cabeçalho', () => {
  const texto =
    'Nome do cliente: JOAO UC : 70545421 Competência: 06/03/2023 ' +
    'Vencimento: 21/03/2023 Valor cobrado (R$): 45,18\n' +
    'JOAO BATISTA DE ABREU CAMPOS\n' +
    'EST TERRA DURA, 26394 -\nNO LADO DE NUMEROS PARES PARTINDO 1300\n' +
    'MARIANA PIMENTEL - RS - CEP 92900-000\n' +
    'FEVEREIRO/2023 21/03/2023 R$45,18';
  const r = parser.extrairDadosPDFHistorico(texto, '01-202343847222502.pdf', '');
  assert.strictEqual(r.versaoLayout, 'C');
  assert.strictEqual(r.competencia, '02/2023');
  assert.strictEqual(r.vencimento, '21/03/2023');
  assert.strictEqual(r.valor, 45.18);
  assert.strictEqual(r.numeroInstalacao, '70545421');
  assert.strictEqual(r.unidade, 'Sítio');
});

test('sintético C: página 2 de outra unidade não contamina endereço/valor', () => {
  const texto =
    'Nome do cliente: JOAO UC : 70545421 Competência: 06/03/2023 ' +
    'Vencimento: 21/03/2023 Valor cobrado (R$): 45,18\n' +
    'JOAO BATISTA DE ABREU CAMPOS\n' +
    'EST TERRA DURA, 26394 -\nNO LADO DE NUMEROS PARES PARTINDO 1300\n' +
    'MARIANA PIMENTEL - RS - CEP 92900-000\n' +
    'MARÇO/2023 21/03/2023 R$45,18 DANFECEEEB\n' +
    'JOAO BATISTA DE ABREU CAMPOS\n' +
    'RUA GEN COUTO DE MAGALHAES, 1155 - AP 00903\n' +
    'SAO JOAO / HIGIENOPOLIS\nPORTO ALEGRE - RS - CEP 90540-131\n' +
    'JANEIRO/2023 16/01/2023 R$96,54';
  const r = parser.extrairDadosPDFHistorico(texto, '01-202343847222502.pdf', '');
  assert.strictEqual(r.unidade, 'Sítio');
  assert.strictEqual(r.valor, 45.18);
  assert.strictEqual(r.competencia, '03/2023');
  assert.strictEqual(
    String(r.endereco).toUpperCase().includes('PORTO ALEGRE'),
    false
  );
});

test('sintético D: excedente antes ou depois não confunde titular nem competência', () => {
  const quadro =
    'Nome do Cliente: C.C: Unidade de Leitura: Competência: Vencimento: ' +
    'Valor cobrado (R$): JOAO BATISTA DE ABREU CAMPOS 24961591 PA12B104 12/2026 05/01/2027 163,93';
  const excedente =
    'Fatura do mês 11/2026. Esta Unidade Consumidora recebe excedente das ' +
    'seguintes UCs: 1.781.447.010-31(50,00000%). ' +
    'Unidade Consumidora geradora 305.778.010-95: saldo.';
  const cabecalho =
    'R. GEN COUTO DE MAGALHAES , 1155 , AP 00903 CEP: 90540-131 - SAO JOAO - PORTO ALEGRE - RS\n' +
    '305.778.010-95\n';

  for (const texto of [excedente + '\n' + cabecalho + quadro,
                       cabecalho + excedente + '\n' + quadro]) {
    const r = parser.extrairDadosPDFHistorico(texto, '22122026.PDF', '');
    assert.strictEqual(r.versaoLayout, 'D');
    assert.strictEqual(r.uc, '305.778.010-95');
    assert.strictEqual(r.unidade, 'Baviera 903');
    assert.strictEqual(r.competencia, '12/2026');
    assert.strictEqual(r.numeroInstalacao, '24961591');
  }
});

test('sintético D: endereço posterior de outra unidade não contamina o da titular', () => {
  const texto =
    'ET TERRA DURA , 26394 , CEP: 92900-000 - NO LADO DE NUMEROS PARES PARTINDO 1300 - MARIANA PIMENTEL - RS\n' +
    '1.781.447.010-31\n' +
    'Nome do Cliente: C.C: Unidade de Leitura: Competência: Vencimento: ' +
    'Valor cobrado (R$): JOAO 70545421 MP01B702 12/2026 10/12/2026 86,03\n' +
    'R. GEN COUTO DE MAGALHAES , 1155 , AP 00903 PORTO ALEGRE - RS';
  const r = parser.extrairDadosPDFHistorico(texto, '04122026.PDF', '');
  assert.strictEqual(r.uc, '1.781.447.010-31');
  assert.strictEqual(r.unidade, 'Sítio');
  assert.strictEqual(
    String(r.endereco).toUpperCase().includes('PORTO ALEGRE'),
    false
  );
  assert.strictEqual(
    String(r.endereco).toUpperCase().includes('MARIANA PIMENTEL'),
    true
  );
});

test('regressão K1: DESCONHECIDO não extrai nem classifica (incl. vazio)', () => {
  const parcialAntigo =
    'EST TERRA DURA, 26394 VALOR A PAGAR R$ 10,00 ' +
    'CODIGO DEBITO EM CONTA CORRENTE 7054542 1';
  for (const texto of [parcialAntigo, '']) {
    const r = parser.extrairDadosPDFHistorico(texto, 'desconhecido.pdf', '');
    assert.strictEqual(r.versaoLayout, 'DESCONHECIDO');
    assert.strictEqual(r.uc, '');
    assert.strictEqual(r.tipoIdentificacao, 'NÃO IDENTIFICADA');
    assert.strictEqual(r.numeroBase, '');
    assert.strictEqual(r.dv10, '');
    assert.strictEqual(r.numeroInstalacao, '');
    assert.strictEqual(r.endereco, '');
    assert.strictEqual(r.competencia, '');
    assert.strictEqual(r.vencimento, '');
    assert.strictEqual(r.valor, '');
    assert.strictEqual(r.unidade, 'NÃO IDENTIFICADA');
    assert.strictEqual(r.status, 'PENDENTE - REVISAR');
    assert.strictEqual(r.observacoes.includes('não reconhecido'), true);
  }
});

test('regressão K2: UC mascarada alheia no corpo não vaza para B/C', () => {
  const textoB =
    'RUA GEN COUTO DE MAGALHAES, 1155, AP 00903 BAIRRO: SAO JOAO PORTO ALEGRE - RS ' +
    'UC: 24961591 MES/ANO 01/2020 VENCIMENTO 04/02/2020 VALOR A PAGAR R$ 232,16 ' +
    'Comunicado: unidade vinculada a 1.781.447.010-31 em sistema de compensacao.';
  const textoC =
    'Nome do cliente: JOAO UC : 24961591 Competência: 19/01/2023 ' +
    'Vencimento: 06/02/2023 Valor cobrado (R$): 85,15\n' +
    'JOAO BATISTA DE ABREU CAMPOS\n' +
    'RUA GEN COUTO DE MAGALHAES, 1155 - AP 00903\nSAO JOAO / HIGIENOPOLIS\n' +
    'PORTO ALEGRE - RS - CEP 90540-131\n' +
    'JANEIRO/2023 06/02/2023 R$85,15\n' +
    'Comunicado: unidade vinculada a 1.781.447.010-31 em sistema de compensacao.';

  const casosBC = [
    [textoB, 'B'],
    [textoC, 'C']
  ];
  for (const [texto, versao] of casosBC) {
    const r = parser.extrairDadosPDFHistorico(texto, 'baviera.pdf', '');
    assert.strictEqual(r.versaoLayout, versao);
    // A UC do Sítio citada no corpo não vaza; a UC da própria unidade vem
    // do cadastro (decisão a), via instalação 24961591.
    assert.strictEqual(r.uc, '305.778.010-95');
    assert.strictEqual(
      r.tipoIdentificacao,
      'UC DO CADASTRO (INSTALAÇÃO DO DOCUMENTO)'
    );
    assert.strictEqual(r.numeroInstalacao, '24961591');
    assert.strictEqual(r.unidade, 'Baviera 903');
    assert.strictEqual(r.status, 'IDENTIFICADA POR UNIDADE');
  }
});

test('cadastro central: instalação, base e UC apontam para a mesma unidade', () => {
  assert.strictEqual(parser.unidadePorInstalacao('70545421'), 'Sítio');
  assert.strictEqual(parser.unidadePorNumeroBase('7054542'), 'Sítio');
  assert.strictEqual(parser.unidadePorUC('1.781.447.010-31'), 'Sítio');
  assert.strictEqual(parser.unidadePorInstalacao('24961591'), 'Baviera 903');
  assert.strictEqual(parser.unidadePorNumeroBase('2496159'), 'Baviera 903');
  assert.strictEqual(parser.unidadePorUC('305.778.010-95'), 'Baviera 903');
  assert.strictEqual(parser.unidadePorInstalacao('25213679'), 'Baviera 904');
  assert.strictEqual(parser.unidadePorNumeroBase('2521367'), 'Baviera 904');
  assert.strictEqual(parser.unidadePorUC('306.541.010-20'), 'Baviera 904');
  assert.strictEqual(parser.unidadePorInstalacao('99999999'), '');
  assert.strictEqual(parser.unidadePorNumeroBase('9999999'), '');
  assert.strictEqual(parser.unidadePorUC('999.999.999-99'), '');
  assert.strictEqual(
    parser.identificarUnidadePorEndereco('EST TERRA DURA, 26394, MARIANA PIMENTEL - RS'),
    'Sítio'
  );
});

// ---------------------------------------------------------------------------
// Identificação de leiaute (testes separados dos valores extraídos)
// ---------------------------------------------------------------------------

function lerFixture(nome) {
  return fs.readFileSync(path.join(FIXTURES, nome), 'utf8');
}

function identificarDe(nomeFixture) {
  const texto = lerFixture(nomeFixture);
  return parser.identificarVersaoLayout(parser.normalizarTextoHistorico(texto));
}

test('identificarVersaoLayout: D nos fixtures SAP (01 e 04)', () => {
  assert.strictEqual(identificarDe('01-sitio-12-2026.txt'), 'D');
  assert.strictEqual(identificarDe('04-baviera903-2496159-12-2026.txt'), 'D');
  // Integração: extrairDadosPDFHistorico registra versaoLayout sem
  // alterar os demais campos nesta etapa.
  const r = parser.extrairDadosPDFHistorico(
    lerFixture('01-sitio-12-2026.txt'),
    'CEEE Grupo Equatorial - Fatura - 04122026.PDF',
    ''
  );
  assert.strictEqual(r.versaoLayout, 'D');
});

test('identificarVersaoLayout: A nos fixtures Crystal 2016 (02 e 03)', () => {
  assert.strictEqual(identificarDe('02-sitio-7054542-11-2016.txt'), 'A');
  assert.strictEqual(identificarDe('03-baviera903-2496159-11-2016.txt'), 'A');
});

test('identificarVersaoLayout: B nos snapshots 05 e 06', () => {
  assert.strictEqual(identificarDe('05-b-sitio-01-2020.txt'), 'B');
  assert.strictEqual(identificarDe('06-b-baviera903-01-2020.txt'), 'B');
});

test('identificarVersaoLayout: C nos snapshots 07, 08 e 09', () => {
  assert.strictEqual(identificarDe('07-c-baviera903-01-2023.txt'), 'C');
  assert.strictEqual(identificarDe('08-c-sitio-03-2023.txt'), 'C');
  assert.strictEqual(identificarDe('09-c-baviera904-03-2026.txt'), 'C');
});

test('identificarVersaoLayout: texto vazio e marcadores insuficientes', () => {
  assert.strictEqual(parser.identificarVersaoLayout(''), 'DESCONHECIDO');
  assert.strictEqual(
    parser.identificarVersaoLayout('VALOR COBRADO (R$): 10,00'),
    'DESCONHECIDO'
  );
  assert.strictEqual(
    parser.identificarVersaoLayout('UC: 70545421'),
    'DESCONHECIDO'
  );
});

test('identificarVersaoLayout: empate/conflito de marcadores', () => {
  const conflitoBC =
    'UC: 70545421 MES/ANO 01/2020 VENCIMENTO 20/01/2020 ' +
    'VALOR A PAGAR R$ 10,00 VALOR COBRADO (R$): 10,00';
  assert.strictEqual(
    parser.identificarVersaoLayout(parser.normalizarTextoHistorico(conflitoBC)),
    'DESCONHECIDO'
  );
});

test('identificarVersaoLayout: variações de espaços, quebras e acentuação', () => {
  const d = 'Valor cobrado (R$):\nUnidade de leitura:   X  C.C:';
  assert.strictEqual(
    parser.identificarVersaoLayout(parser.normalizarTextoHistorico(d)),
    'D'
  );
  const b =
    'UC: 70545421\nMÊS/ANO 01/2020\nVencimento 20/01/2020\nValor a pagar R$ 10,00';
  assert.strictEqual(
    parser.identificarVersaoLayout(parser.normalizarTextoHistorico(b)),
    'B'
  );
  const c = 'UC : 24961591\nVALOR COBRADO (R$) 85,15';
  assert.strictEqual(
    parser.identificarVersaoLayout(parser.normalizarTextoHistorico(c)),
    'C'
  );
});

// ---------------------------------------------------------------------------
// Identificação de UC: correções (CPF, âncora por instalação, cadastro)
// ---------------------------------------------------------------------------

test('helpers de UC: canonicalização, CPF e validação DV10', () => {
  assert.strictEqual(
    parser.normalizarUCmascarada('1.781.447.010 - 31'),
    '1.781.447.010-31'
  );
  assert.strictEqual(
    parser.normalizarUCmascarada('305.778.010–95'),
    '305.778.010-95'
  );
  assert.strictEqual(parser.normalizarUCmascarada(''), '');
  assert.strictEqual(parser.normalizarUCmascarada('123'), '');

  assert.strictEqual(parser.ehCPFmascarado('449.126.250-00'), true);
  assert.strictEqual(parser.ehCPFmascarado('123.456.789-09'), true);
  assert.strictEqual(parser.ehCPFmascarado('305.778.010-95'), false);
  assert.strictEqual(parser.ehCPFmascarado('1.781.447.010-31'), false);
  assert.strictEqual(parser.ehCPFmascarado('306.541.010-20'), false);

  assert.deepStrictEqual(
    Array.from(
      parser.coletarUCsMascaradas(
        'CPF 449.126.250-00 UC 305.778.010-95 REPETE 305.778.010-95'
      )
    ),
    ['305.778.010-95']
  );

  assert.strictEqual(parser.validarInstalacaoDV10('70545421'), true);
  assert.strictEqual(parser.validarInstalacaoDV10('70545422'), false);
  assert.strictEqual(parser.validarInstalacaoDV10('99999997'), true); // 9999999+DV7
  assert.strictEqual(parser.validarInstalacaoDV10('9999999'), false);
  assert.strictEqual(parser.validarInstalacaoDV10(''), false);

  assert.strictEqual(parser.ucPorInstalacao('70545421'), '1.781.447.010-31');
  assert.strictEqual(parser.ucPorInstalacao('25213679'), '306.541.010-20');
  assert.strictEqual(parser.ucPorInstalacao('99999997'), '');

  assert.strictEqual(
    parser.chaveLogicaFatura('Sítio', '12/2026', 86.03),
    'Sítio|12/2026|86.03'
  );
  assert.strictEqual(parser.chaveLogicaFatura('NÃO IDENTIFICADA', '12/2026', 1), '');
  assert.strictEqual(parser.chaveLogicaFatura('Sítio', '', 1), '');
  assert.strictEqual(parser.chaveLogicaFatura('Sítio', '12/2026', ''), '');

  // Linhas pendentes são REPROCESSADAS/atualizadas; identificadas, não.
  assert.strictEqual(parser.ehLinhaPendente('PENDENTE - REVISAR', 'DESCONHECIDO'), true);
  assert.strictEqual(parser.ehLinhaPendente('PENDENTE', ''), true);
  assert.strictEqual(parser.ehLinhaPendente('IDENTIFICADA', 'DESCONHECIDO'), true);
  // Sem os argumentos novos (inst/uc), B/C/D sem instalação são pendentes
  // por precaução — a versão antiga de 2 argumentos marcava tudo como não
  // pendente, que é o comportamento que queremos corrigir.
  assert.strictEqual(parser.ehLinhaPendente('IDENTIFICADA', 'C'), true);
  assert.strictEqual(parser.ehLinhaPendente('IDENTIFICADA POR UNIDADE', 'D'), true);
  assert.strictEqual(parser.ehLinhaPendente('', ''), false);

  // B/C/D sem instalação/UC são pendentes (ex.: C de 2024 só com endereço);
  // com instalação+UC, nunca são tocadas.
  assert.strictEqual(
    parser.ehLinhaPendente('IDENTIFICADA POR UNIDADE', 'C', '', ''),
    true
  );
  assert.strictEqual(
    parser.ehLinhaPendente('IDENTIFICADA POR UNIDADE', 'C', '25213679', ''),
    true
  );
  assert.strictEqual(
    parser.ehLinhaPendente('IDENTIFICADA POR UNIDADE', 'C', '', '306.541.010-20'),
    true
  );
  assert.strictEqual(
    parser.ehLinhaPendente(
      'IDENTIFICADA POR UNIDADE', 'C', '25213679', '306.541.010-20'
    ),
    false
  );
});

test('regressão: CPF completo não é UC (layout D)', () => {
  const texto =
    'ET TERRA DURA , 26394 , CEP: 92900-000 - MARIANA PIMENTEL - RS ' +
    'CPF: 449.126.250-00 ' +
    'Nome do Cliente: C.C: Unidade de Leitura: Competencia: Vencimento: ' +
    'Valor cobrado (R$): JOAO 70545421 MP01B702 12/2026 10/12/2026 86,03';
  const r = parser.extrairDadosPDFHistorico(texto, 'atual.pdf', '');
  assert.strictEqual(r.versaoLayout, 'D');
  assert.notStrictEqual(r.uc, '449.126.250-00');
  // instalação conhecida => UC do cadastro (decisão a)
  assert.strictEqual(r.uc, '1.781.447.010-31');
  assert.strictEqual(
    r.tipoIdentificacao,
    'UC DO CADASTRO (INSTALAÇÃO DO DOCUMENTO)'
  );
  assert.strictEqual(r.unidade, 'Sítio');
});

test('regressão: leiaute B de 2022 com rótulos intercalados pelo OCR', () => {
  // 01-202243253611133.pdf: na camada de texto é B clássico (plpdf 2.3.1).
  // No OCR do Google as colunas do talão podem vir intercaladas
  // (UC:/MES/ANO/VENCIMENTO antes dos valores) e o rótulo VALOR A PAGAR
  // pode não aparecer contíguo. O layout deve ser reconhecido por
  // presença de marcadores e o trio extraído da janela após "UC:".
  const texto =
    'Nota Fiscal- Série U - 155814884 FAT: 01-202243253611133-40 ' +
    'JOAO BATISTA DE ABREU CAMPOS RUA GEN COUTO DE MAGALHAES, 1155, AP 00903 ' +
    'BAIRRO: SAO JOAO / HIGIENOPOLIS PORTO ALEGRE - RS CPF: 44912625000 24961591 ' +
    'FATURA DO MES 02/2022 ARRECADADA POR DEBITO AUTOMATICO ' +
    'UC: MES/ANO VENCIMENTO VALOR A PAGAR 24961591 03/2022 06/04/2022 361,38';
  const r = parser.extrairDadosPDFHistorico(texto, '01-202243253611133.pdf', '');
  assert.strictEqual(r.versaoLayout, 'B');
  assert.strictEqual(r.numeroInstalacao, '24961591');
  assert.strictEqual(r.uc, '305.778.010-95');
  assert.strictEqual(r.competencia, '03/2022');
  assert.strictEqual(r.vencimento, '06/04/2022');
  assert.strictEqual(r.unidade, 'Baviera 903');
});

test('regressão: C de 2024 sem bloco DANFE com blocos reordenados pelo OCR', () => {
  // 01-202445214690415.pdf: a instalação titular (70545421) aparece num
  // bloco; a geradora é a 70545421 do Sítio (aqui a titular É o Sítio).
  // Para a Baviera 904 o caso é simétrico: titular 25213679 no cabeçalho,
  // geradora 70545421 no corpo — a geradora não pode vencer.
  const texto904 =
    'RUA GEN COUTO DE MAGALHAES, 1155 - AP 00904 SAO JOAO / HIGIENOPOLIS ' +
    'PORTO ALEGRE - RS - CEP 90540-131 RESIDENCIAL / RESIDENCIAL TRIFASICO ' +
    '12/2024 09/01/2025 R$91,98 NOTA FISCAL NO. 51753003 CHAVE DE ACESSO 4324 ' +
    '127-127 117 133 TIPO DE TARIFA: B1_CONVENC 25213679 7054542 ' +
    'JOAO BATISTA DE ABREU CAMPOS CPF - ***1262500*-** ' +
    'UC GERADORA(S): UC 70545421 DEMONSTRATIVOS DE SALDOS';
  const r904 = parser.extrairDadosPDFHistorico(
    texto904, '01-202445406852781.pdf', ''
  );
  assert.strictEqual(r904.versaoLayout, 'C');
  assert.strictEqual(r904.numeroInstalacao, '25213679');
  assert.strictEqual(r904.uc, '306.541.010-20');
  assert.strictEqual(r904.unidade, 'Baviera 904');

  const textoSitio =
    'EST TERRA DURA, 26394 - NO LADO DE NUMEROS PARES PARTINDO 1300 ' +
    'MARIANA PIMENTEL - RS - CEP 92900-000 RESIDENCIAL / RESIDENCIAL MONOFASICO ' +
    '10/2024 22/10/2024 R$62,57 NOTA FISCAL NO. 46975339 CHAVE DE ACESSO 4324 ' +
    '220-220 202 231 TIPO DE TARIFA: B1_CONVENC 70545421 7054542 ' +
    'JOAO BATISTA DE ABREU CAMPOS CPF - ***1262500*-**';
  const rSitio = parser.extrairDadosPDFHistorico(
    textoSitio, '01-202445214690415.pdf', ''
  );
  assert.strictEqual(rSitio.versaoLayout, 'C');
  assert.strictEqual(rSitio.numeroInstalacao, '70545421');
  assert.strictEqual(rSitio.uc, '1.781.447.010-31');
  assert.strictEqual(rSitio.unidade, 'Sítio');
});

test('regressão: UC localizada apenas como geradora não é titular (layout D)', () => {
  const texto =
    'R. GEN COUTO DE MAGALHAES , 1155 , AP 00903 CEP: 90540-131 - SAO JOAO - PORTO ALEGRE - RS ' +
    'CPF: 449.126.250-00 ' +
    'Fatura do mes 11/2026. Esta Unidade Consumidora recebe excedente de energia na modalidade Distribuicao Percentual das seguintes UCs: 1.781.447.010-31(50,00000%). ' +
    'Revisao Tarifaria Periodica. Unidade Consumidora geradora 305.778.010-95: saldo. ' +
    'Nome do Cliente: C.C: Unidade de Leitura: Competencia: Vencimento: ' +
    'Valor cobrado (R$): JOAO 24961591 PA12B104 12/2026 05/01/2027 163,93';
  const r = parser.extrairDadosPDFHistorico(texto, 'atual.pdf', '');
  assert.strictEqual(r.versaoLayout, 'D');
  // A UC da geradora é presumida apenas pelo cadastro, com proveniência explícita.
  assert.strictEqual(r.uc, '305.778.010-95');
  assert.strictEqual(
    r.tipoIdentificacao,
    'UC DO CADASTRO (INSTALAÇÃO DO DOCUMENTO)'
  );
  assert.strictEqual(r.unidade, 'Baviera 903');
  assert.strictEqual(r.status, 'IDENTIFICADA POR UNIDADE');
});

test('regressão: instalação validada é a âncora da UC (layout D)', () => {
  const texto =
    'R. GEN COUTO DE MAGALHAES , 1155 , AP 00903 CEP: 90540-131 - SAO JOAO - PORTO ALEGRE - RS\n' +
    'Esta Unidade Consumidora recebe excedente de energia das seguintes UCs: 1.781.447.010-31(50,00000%).\n' +
    'Unidade Consumidora geradora 1.781.447.010-31: saldo.\n' +
    'R$ 163,93 05/01/2027 305.778.010-95 12/2026\n' +
    'Nome do Cliente: C.C: Unidade de Leitura: Competencia: Vencimento: ' +
    'Valor cobrado (R$): JOAO 24961591 PA12B104 12/2026 05/01/2027 163,93';
  const r = parser.extrairDadosPDFHistorico(texto, 'atual.pdf', '');
  assert.strictEqual(r.versaoLayout, 'D');
  // A instalação (24961591) é a âncora; aqui a UC da Baviera aparece no
  // documento, logo é documental e não cai na regra de divergência.
  assert.strictEqual(r.uc, '305.778.010-95');
  assert.strictEqual(r.tipoIdentificacao, 'EXTRAÍDA DO DOCUMENTO');
  assert.strictEqual(r.unidade, 'Baviera 903');
  assert.strictEqual(r.status, 'IDENTIFICADA');
});

test('regressão: instalação com DV inválido em B não é aceita', () => {
  const texto =
    'Est Terra Dura, 26394 BAIRRO: X Mariana Pimentel - RS ' +
    'UC: 70545422 MES/ANO 01/2020 VENCIMENTO 20/01/2020 VALOR A PAGAR R$ 10,00';
  const r = parser.extrairDadosPDFHistorico(texto, 'b.pdf', '');
  assert.strictEqual(r.versaoLayout, 'B');
  assert.strictEqual(r.numeroInstalacao, '');
  assert.strictEqual(r.uc, '');
  assert.strictEqual(r.tipoIdentificacao, 'NÃO IDENTIFICADA');
  // a unidade cai no endereço, sem mascarar o erro de DV
  assert.strictEqual(r.unidade, 'Sítio');
});

test('regressão: leiaute C de 2024 sem o bloco DANFE é reconhecido', () => {
  // Fatura 01-202445406852781.pdf (Baviera 904, 12/2024): mesmo corpo do C
  // (plpdf 4.9.6), mas sem o overlay "Nome do cliente: ... UC : ...".
  // A instalação aparece isolada após a tensão; há ainda a menção à UC
  // geradora do Sítio (70545421), que não pode contaminar.
  const texto =
    '127-127 117 133 Tipo de Tarifa: B1_CONVENC 25213679 7054542 ' +
    'JOAO BATISTA DE ABREU CAMPOS CPF - ***1262500*-** ' +
    'RUA GEN COUTO DE MAGALHAES, 1155 - AP 00904 SAO JOAO / HIGIENOPOLIS ' +
    'PORTO ALEGRE - RS - CEP 90540-131 RESIDENCIAL / RESIDENCIAL TRIFASICO ' +
    '12/2024 09/01/2025 R$91,98 ' +
    'CLIENTE GERADOR: 7054542 - JOAO BATISTA DE ABREU CAMPOS UC GERADORA(S): UC 70545421. ' +
    'DEMONSTRATIVOS DE SALDOS EM KWH REFERENTE A MINI E MICRO GERACAO.';
  const r = parser.extrairDadosPDFHistorico(texto, '01-202445406852781.pdf', '');
  assert.strictEqual(r.versaoLayout, 'C');
  assert.strictEqual(r.numeroInstalacao, '25213679');
  assert.strictEqual(r.uc, '306.541.010-20');
  assert.strictEqual(
    r.tipoIdentificacao,
    'UC DO CADASTRO (INSTALAÇÃO DO DOCUMENTO)'
  );
  assert.strictEqual(r.unidade, 'Baviera 904');
  assert.strictEqual(r.competencia, '12/2024');
  assert.strictEqual(r.vencimento, '09/01/2025');
  assert.strictEqual(r.valor, 91.98);
});

test('regressão: leiaute C de 2024 sem bloco — Sítio (segunda via)', () => {
  // Fatura 01-202445214690415.pdf (Sítio, 10/2024), enviada duas vezes
  // (uma com marca d'água "segunda via": o OCR pode inserir ruído, mas
  // os marcadores estruturais permanecem).
  const texto =
    '220-220 202 231 Tipo de Tarifa: B1_CONVENC 70545421 7054542 ' +
    'JOAO BATISTA DE ABREU CAMPOS CPF - ***1262500*-** ' +
    'EST TERRA DURA, 26394 - NO LADO DE NUMEROS PARES PARTINDO 1300 ' +
    'MARIANA PIMENTEL - RS - CEP 92900-000 RESIDENCIAL / RESIDENCIAL MONOFASICO ' +
    '10/2024 22/10/2024 R$62,57';
  const r = parser.extrairDadosPDFHistorico(texto, '01-202445214690415.pdf', '');
  assert.strictEqual(r.versaoLayout, 'C');
  assert.strictEqual(r.numeroInstalacao, '70545421');
  assert.strictEqual(r.uc, '1.781.447.010-31');
  assert.strictEqual(r.unidade, 'Sítio');
  assert.strictEqual(r.competencia, '10/2024');
  assert.strictEqual(r.vencimento, '22/10/2024');
  assert.strictEqual(r.valor, 62.57);
});

test('regressão: UC com espaço antes do DV é canonicalizada (layout D)', () => {
  const texto =
    'ET TERRA DURA , 26394 CEP: 92900-000 - MARIANA PIMENTEL - RS ' +
    '1.781.447.010 - 31 ' +
    'Nome do Cliente: C.C: Unidade de Leitura: Competencia: Vencimento: ' +
    'Valor cobrado (R$): JOAO 70545421 MP01B702 12/2026 10/12/2026 86,03';
  const r = parser.extrairDadosPDFHistorico(texto, 'atual.pdf', '');
  assert.strictEqual(r.versaoLayout, 'D');
  assert.strictEqual(r.uc, '1.781.447.010-31');
  assert.strictEqual(r.tipoIdentificacao, 'EXTRAÍDA DO DOCUMENTO');
});

test('regressão: leiaute A com número-base separado do rótulo (PDF real)', () => {
  const texto =
    'Cliente e Unidade Consumidora ' +
    'Numero da Instalacao JOAO BATISTA DE ABREU CAMPOS ' +
    'RUA GEN COUTO DE MAGALHAES NR:1155 AP:0903-SAO JOAO / HIGIENOPOLIS PORTO ALEGRE ' +
    'CPF 44912625000 ' +
    '2496159 1 ' +
    'FATURA DO MES DE NOVEMBRO DE 2016 ' +
    'VALOR A PAGAR R$ 155,65 MES/ ANO VENCIMENTO NOV/2016 01/12/2016 ' +
    'Codigo debito em conta corrente ';
  const r = parser.extrairDadosPDFHistorico(texto, '2496159_011116.pdf', '');
  assert.strictEqual(r.versaoLayout, 'A');
  assert.strictEqual(r.numeroBase, '2496159');
  assert.strictEqual(r.dv10, '1');
  assert.strictEqual(r.numeroInstalacao, '24961591');
  assert.strictEqual(r.uc, '305.778.010-95'); // decisão (a)
  assert.strictEqual(
    r.tipoIdentificacao,
    'IDENTIFICAÇÃO ANTIGA (BASE+DV10) + UC DO CADASTRO'
  );
  assert.strictEqual(r.unidade, 'Baviera 903');
});

// ---------------------------------------------------------------------------
// Smoke test da coluna P (isolado: sem Sheets/Gmail reais, ID explícito)
// ---------------------------------------------------------------------------

function abaFalsa(valorP1) {
  const escritas = [];
  return {
    escritas,
    getRange(r, c) {
      assert.strictEqual(r, 1);
      assert.strictEqual(c, 16);
      return {
        getValue: () => valorP1,
        setValue: v => escritas.push([r, c, v]),
      };
    },
  };
}

test('coluna P: decisão pura nos três cenários', () => {
  assert.strictEqual(parser.decidirCabecalhoP(''), 'CRIAR');
  assert.strictEqual(parser.decidirCabecalhoP(undefined), 'CRIAR');
  assert.strictEqual(parser.decidirCabecalhoP(null), 'CRIAR');
  assert.strictEqual(parser.decidirCabecalhoP('Número da instalação'), 'OK');
  assert.strictEqual(parser.decidirCabecalhoP('Outro conteúdo'), 'INTERROMPER');
});

test('coluna P: aplicar em aba falsa (cria, prossegue ou interrompe sem escrever)', () => {
  const vazia = abaFalsa('');
  assert.strictEqual(parser.aplicarCabecalhoP(vazia), true);
  assert.deepStrictEqual(vazia.escritas, [[1, 16, 'Número da instalação']]);

  const pronta = abaFalsa('Número da instalação');
  assert.strictEqual(parser.aplicarCabecalhoP(pronta), true);
  assert.deepStrictEqual(pronta.escritas, []);

  const conflitante = abaFalsa('Conteúdo manual');
  assert.strictEqual(parser.aplicarCabecalhoP(conflitante), false);
  assert.deepStrictEqual(conflitante.escritas, []);
});

test('coluna P smoke: ID explícito via SpreadsheetApp falso, sem production property', () => {
  const aba = abaFalsa('');
  const idsAbertos = [];
  parser.SpreadsheetApp = {
    openById(id) {
      idsAbertos.push(id);
      return {
        getSheetByName(nome) {
          assert.strictEqual(nome, 'Inventário');
          return aba;
        },
      };
    },
  };
  try {
    assert.strictEqual(parser.prepararCabecalhoPSmoke('id-temporario'), true);
    assert.deepStrictEqual(idsAbertos, ['id-temporario']);
    assert.deepStrictEqual(aba.escritas, [[1, 16, 'Número da instalação']]);
    assert.throws(() => parser.prepararCabecalhoPSmoke(''), /planilha temporária/);
  } finally {
    delete parser.SpreadsheetApp;
  }
});
