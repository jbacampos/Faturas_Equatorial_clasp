
function inventariarFaturas() {
  const CONSULTA =
    'label:Faturas from:(ContaPorEmail@ceee.com.br) has:attachment filename:pdf';

  const TAMANHO_PAGINA = 100;

  // Formatos de UC encontrados até agora:
  // 1.781.447.010-31
  // 305.778.010-95
  // NOTA: diagnóstico legado (não grava planilha). O filtro de CPF e a
  // canonicalização vivem em coletarUCsMascaradas()/ehCPFmascarado() abaixo;
  // aqui o regex é apenas para varredura rápida do assunto.
  const REGEX_UC = /\b\d{1,3}(?:\.\d{3}){2,3}-\d{2}\b/g;

  const REGEX_COMPETENCIA = /\b(0[1-9]|1[0-2])\/(20\d{2})\b/g;

  let inicio = 0;
  let totalConversas = 0;
  let totalMensagens = 0;
  let totalPDFs = 0;
  let totalDuplicados = 0;

  const ucs = {};
  const hashes = {};
  const pendentes = [];

  Logger.log('========================================');
  Logger.log('EQUATORIAL DOWNLOADER - INVENTÁRIO');
  Logger.log('========================================');
  Logger.log('Consulta: ' + CONSULTA);

  while (true) {
    const conversas = GmailApp.search(
      CONSULTA,
      inicio,
      TAMANHO_PAGINA
    );

    if (conversas.length === 0) {
      break;
    }

    totalConversas += conversas.length;

    Logger.log(
      'Página: início ' + inicio +
      ' | conversas: ' + conversas.length
    );

    for (const conversa of conversas) {
      const mensagens = conversa.getMessages();

      for (const mensagem of mensagens) {
        totalMensagens++;

        const assunto = mensagem.getSubject() || '';
        const data = mensagem.getDate();
        const remetente = mensagem.getFrom();

        const ucsEncontradas = [
          ...new Set(assunto.match(REGEX_UC) || [])
        ];

        const competenciasEncontradas = [
          ...new Set(
            [...assunto.matchAll(REGEX_COMPETENCIA)]
              .map(m => m[1] + '/' + m[2])
          )
        ];

        const anexos = mensagem.getAttachments({
          includeInlineImages: false,
          includeAttachments: true
        });

        for (const anexo of anexos) {
          const nome = anexo.getName() || '';
          const tipo = anexo.getContentType() || '';

          const ehPDF =
            nome.toLowerCase().endsWith('.pdf') ||
            tipo.toLowerCase().includes('pdf');

          if (!ehPDF) continue;

          totalPDFs++;

          // Identificação de duplicados pelo conteúdo do arquivo.
          const hashBytes = Utilities.computeDigest(
            Utilities.DigestAlgorithm.SHA_256,
            anexo.getBytes()
          );

          const hash = Utilities.base64Encode(hashBytes);
          const duplicado = hashes[hash] !== undefined;

          if (duplicado) {
            totalDuplicados++;
          } else {
            hashes[hash] = {
              nome: nome,
              data: data
            };
          }

          const ucTexto = ucsEncontradas.length
            ? ucsEncontradas.join(', ')
            : 'NÃO IDENTIFICADA';

          const competenciaTexto =
            competenciasEncontradas.length
              ? competenciasEncontradas.join(', ')
              : 'NÃO IDENTIFICADA';

          Logger.log('----------------------------------------');
          Logger.log('Data: ' + data);
          Logger.log('Remetente: ' + remetente);
          Logger.log('Assunto: ' + assunto);
          Logger.log('PDF: ' + nome);
          Logger.log('Tamanho: ' + anexo.getSize() + ' bytes');
          Logger.log('UC: ' + ucTexto);
          Logger.log('Competência: ' + competenciaTexto);
          Logger.log('Duplicado: ' + (duplicado ? 'SIM' : 'NÃO'));

          if (ucsEncontradas.length === 0) {
            pendentes.push({
              data: data,
              assunto: assunto,
              arquivo: nome,
              competencia: competenciaTexto
            });
          }

          // Agrupamento por UC.
          const chaves = ucsEncontradas.length
            ? ucsEncontradas
            : ['UC NÃO IDENTIFICADA'];

          for (const uc of chaves) {
            if (!ucs[uc]) {
              ucs[uc] = {
                quantidade: 0,
                competencias: {},
                arquivos: 0
              };
            }

            ucs[uc].quantidade++;

            if (competenciasEncontradas.length === 0) {
              ucs[uc].competencias['NÃO IDENTIFICADA'] = true;
            } else {
              for (const competencia of competenciasEncontradas) {
                ucs[uc].competencias[competencia] = true;
              }
            }

            if (!duplicado) {
              ucs[uc].arquivos++;
            }
          }
        }
      }
    }

    inicio += conversas.length;

    if (conversas.length < TAMANHO_PAGINA) {
      break;
    }
  }

  Logger.log('');
  Logger.log('========================================');
  Logger.log('RESUMO GERAL');
  Logger.log('========================================');
  Logger.log('Conversas examinadas: ' + totalConversas);
  Logger.log('Mensagens examinadas: ' + totalMensagens);
  Logger.log('PDFs encontrados: ' + totalPDFs);
  Logger.log('PDFs duplicados: ' + totalDuplicados);
  Logger.log('PDFs únicos: ' + (totalPDFs - totalDuplicados));

  Logger.log('');
  Logger.log('========================================');
  Logger.log('RESUMO POR UC');
  Logger.log('========================================');

  for (const uc of Object.keys(ucs).sort()) {
    const dados = ucs[uc];

    const competencias = Object.keys(
      dados.competencias
    ).sort();

    Logger.log('UC: ' + uc);
    Logger.log('  PDFs: ' + dados.quantidade);
    Logger.log('  PDFs únicos: ' + dados.arquivos);
    Logger.log(
      '  Competências: ' + competencias.join(', ')
    );
  }

  Logger.log('');
  Logger.log('========================================');
  Logger.log('PDFs SEM UC IDENTIFICADA NO ASSUNTO');
  Logger.log('========================================');

  Logger.log('Quantidade: ' + pendentes.length);

  for (const item of pendentes) {
    Logger.log(
      item.data + ' | ' +
      item.arquivo + ' | ' +
      item.competencia + ' | ' +
      item.assunto
    );
  }

  Logger.log('');
  Logger.log('INVENTÁRIO CONCLUÍDO - NENHUM ARQUIVO FOI SALVO.');
}


/**
 * EQUATORIAL DOWNLOADER
 * Teste de extração de texto de PDFs antigos.
 *
 * - Examina no máximo 5 PDFs anteriores a 2017.
 * - Não altera mensagens nem anexos do Gmail.
 * - Cria documentos temporários no Drive.
 * - Envia os documentos temporários para a lixeira após a leitura.
 * - Não arquiva nem modifica os PDFs originais.
 */


function testarExtracaoPDFEspecifico() {
  const NOME_PDF = '2496159_011116.pdf';

  const CONSULTA =
    'label:Faturas from:(ContaPorEmail@ceee.com.br) ' +
    'has:attachment filename:pdf before:2017/01/01';


  let documentoId = null;

  try {
    const threads = GmailApp.search(CONSULTA, 0, 100);
    let anexoEncontrado = null;

    for (const thread of threads) {
      for (const mensagem of thread.getMessages()) {
        const anexos = mensagem.getAttachments({
          includeInlineImages: false
        });

        for (const anexo of anexos) {
          const nome = anexo.getName() || '';

          if (nome.trim() === NOME_PDF) {
            anexoEncontrado = anexo;
            Logger.log('Anexo localizado.');
            Logger.log('Nome: ' + nome);
            Logger.log('MIME: ' + anexo.getContentType());
            Logger.log('Data: ' + mensagem.getDate());
            break;
          }
        }

        if (anexoEncontrado) break;
      }

      if (anexoEncontrado) break;
    }

    if (!anexoEncontrado) {
      throw new Error('Anexo não localizado: ' + NOME_PDF);
    }

    const convertido = Drive.Files.create(
      {
        name: 'TEMP_Equatorial_Analise',
        mimeType: 'application/vnd.google-apps.document'
      },
      anexoEncontrado.copyBlob(),
      {
        ocrLanguage: 'pt'
      }
    );

    documentoId = convertido.id;

    Utilities.sleep(1500);

    const texto = DocumentApp
      .openById(documentoId)
      .getBody()
      .getText();

    Logger.log('========== TEXTO EXTRAÍDO ==========');
    Logger.log('Caracteres: ' + texto.length);

    const TAMANHO_BLOCO = 7000;

    for (let i = 0; i < texto.length; i += TAMANHO_BLOCO) {
      Logger.log(
        'BLOCO ' + (Math.floor(i / TAMANHO_BLOCO) + 1) +
        ':\n' + texto.substring(i, i + TAMANHO_BLOCO)
      );
    }

    Logger.log('========== FIM DO TEXTO ==========');

  } finally {
    if (documentoId) {
      try {
        Drive.Files.remove(documentoId);
        Logger.log('Documento temporário removido.');
      } catch (erro) {
        Logger.log('Falha ao remover documento temporário: ' + erro.message);
      }
    }
  }
}


function localizarPDFEquatorial() {
  const CONSULTA =
    'label:Faturas from:(ContaPorEmail@ceee.com.br) ' +
    'has:attachment filename:pdf before:2017/01/01';

  const threads = GmailApp.search(CONSULTA, 0, 100);

  Logger.log('Conversas encontradas: ' + threads.length);

  let totalPDFs = 0;
  let correspondencias = 0;

  for (const thread of threads) {
    for (const mensagem of thread.getMessages()) {
      for (const anexo of mensagem.getAttachments()) {
        const nome = anexo.getName() || '';

        if (
          nome.toLowerCase().endsWith('.pdf') ||
          anexo.getContentType().toLowerCase().includes('pdf')
        ) {
          totalPDFs++;

          if (nome.includes('2496159')) {
            correspondencias++;

            Logger.log('========== CORRESPONDÊNCIA ==========');
            Logger.log('Nome: ' + nome);
            Logger.log('Data: ' + mensagem.getDate());
            Logger.log('Assunto: ' + mensagem.getSubject());
          }
        }
      }
    }
  }

  Logger.log('Total de PDFs examinados: ' + totalPDFs);
  Logger.log('Correspondências: ' + correspondencias);
}


/**
 * Calcula o dígito verificador pelo algoritmo DV10 (Luhn).
 *
 * Recebe o número-base, sem o DV.
 * Retorna o dígito verificador como string.
 */
function calcularDV10(numeroBase) {
  const numero = String(numeroBase).replace(/\D/g, '');

  if (!numero) {
    throw new Error('Número-base vazio ou inválido.');
  }

  let soma = 0;
  let multiplicarPorDois = true;

  for (let i = numero.length - 1; i >= 0; i--) {
    let digito = Number(numero[i]);

    if (multiplicarPorDois) {
      digito *= 2;

      if (digito > 9) {
        digito -= 9;
      }
    }

    soma += digito;
    multiplicarPorDois = !multiplicarPorDois;
  }

  return String((10 - (soma % 10)) % 10);
}

// NOTA (31/08/2026): montarUC_DV10() foi removida em favor de
// validarInstalacaoDV10()/ucPorInstalacao(); a composição base+DV10 vive
// em extrairLeiauteA/cadastro. Mantida apenas a checagem em testarDV10.



function testarDV10() {
  const exemplos = [
    { base: '7054542', esperado: '70545421' },
    { base: '2496159', esperado: '24961591' },
    { base: '2521367', esperado: '25213679' }
  ];

  let aprovados = 0;

  for (const exemplo of exemplos) {
    const resultado = exemplo.base + calcularDV10(exemplo.base);
    const passou = resultado === exemplo.esperado;

    if (passou) aprovados++;

    Logger.log(
      exemplo.base +
      ' -> ' + resultado +
      ' | Esperado: ' + exemplo.esperado +
      ' | ' + (passou ? 'OK' : 'FALHOU')
    );
  }

  Logger.log(
    'Resultado: ' + aprovados + '/' + exemplos.length +
    ' testes aprovados.'
  );
}


/**
 * EQUATORIAL DOWNLOADER
 * Inventário histórico com extração de PDFs.
 *
 * Processa até 8 PDFs novos por execução.
 * Registra resultados em uma planilha Google.
 * Não arquiva nem modifica os PDFs originais.
 */

const HIST_CONFIG = {
  CONSULTA:
    'label:Faturas from:(ContaPorEmail@ceee.com.br) ' +
    'has:attachment filename:pdf',

  LIMITE_POR_EXECUCAO: 20,
  NOME_PLANILHA: 'Equatorial Downloader - Inventário Histórico',
  PROPRIEDADE_PLANILHA: 'EQUATORIAL_HIST_SPREADSHEET_ID',
  TAMANHO_PAGINA: 100
};


/**
 * Cria ou recupera a planilha de inventário.
 */
function obterPlanilhaHistorica() {
  const propriedades = PropertiesService.getScriptProperties();
  let id = propriedades.getProperty(
    HIST_CONFIG.PROPRIEDADE_PLANILHA
  );

  if (id) {
    return obterPlanilhaHistoricaPorId(id);
  }

  const planilha = SpreadsheetApp.create(
    HIST_CONFIG.NOME_PLANILHA
  );

  const aba = planilha.getSheets()[0];
  aba.setName('Inventário');

  aba.appendRow([
    'SHA-256',
    'Data do e-mail',
    'Arquivo',
    'Assunto',
    'UC identificada',
    'Tipo de identificação',
    'Número-base',
    'DV10',
    'Endereço',
    'Competência',
    'Vencimento',
    'Valor',
    'Status',
    'Observações',
    'Unidade',
    'Número da instalação',
    'Layout'
  ]);

  aba.setFrozenRows(1);

  propriedades.setProperty(
    HIST_CONFIG.PROPRIEDADE_PLANILHA,
    planilha.getId()
  );

  Logger.log('Planilha criada: ' + planilha.getUrl());

  return planilha;
}


/**
 * Abre uma planilha por ID explícito, sem acessar Script Properties.
 * É o caminho usado pelo smoke test da coluna P (planilha temporária).
 */
function obterPlanilhaHistoricaPorId(idPlanilha) {
  return SpreadsheetApp.openById(idPlanilha);
}

function obterAbaHistoricaPorId(idPlanilha) {
  const planilha = obterPlanilhaHistoricaPorId(idPlanilha);
  const aba = planilha.getSheetByName('Inventário');

  if (!aba) {
    throw new Error('A aba Inventário não foi encontrada na planilha informada.');
  }

  return aba;
}

// Decisão pura sobre P1 (testável localmente, sem Sheets):
// vazia -> CRIAR; cabeçalho exato -> OK; qualquer outro -> INTERROMPER.
function decidirCabecalhoP(valorP1) {
  if (!valorP1) {
    return 'CRIAR';
  }
  return String(valorP1) === 'Número da instalação' ? 'OK' : 'INTERROMPER';
}

// Coluna Q ("Layout"): registra versaoLayout de cada fatura.
// Mesma disciplina da coluna P: vazia -> CRIAR; exato -> OK; outro -> parar.
function decidirCabecalhoQ(valorQ1) {
  if (!valorQ1) {
    return 'CRIAR';
  }
  return String(valorQ1) === 'Layout' ? 'OK' : 'INTERROMPER';
}

function aplicarCabecalhoQ(aba) {
  const q1 = aba.getRange(1, 17).getValue();
  const decisao = decidirCabecalhoQ(q1);

  if (decisao === 'CRIAR') {
    aba.getRange(1, 17).setValue('Layout');
  } else if (decisao === 'INTERROMPER') {
    Logger.log(
      'ATENÇÃO: Q1 contém "' + q1 + '" em vez de "Layout"; ' +
      'gravação de novos registros interrompida nesta execução.'
    );
    return false;
  }

  return true;
}

// Aplica a decisão da coluna P numa aba já resolvida. Retorna false
// (sem escrever nada) quando P1 tem conteúdo divergente.
function aplicarCabecalhoP(aba) {
  const p1 = aba.getRange(1, 16).getValue();
  const decisao = decidirCabecalhoP(p1);

  if (decisao === 'CRIAR') {
    aba.getRange(1, 16).setValue('Número da instalação');
  } else if (decisao === 'INTERROMPER') {
    Logger.log(
      'ATENÇÃO: P1 contém "' + p1 + '" em vez de "Número da instalação"; ' +
      'gravação de novos registros interrompida nesta execução.'
    );
    return false;
  }

  return true;
}

/**
 * Smoke test da coluna P numa planilha temporária informada pelo ID:
 * não lê/escreve Script Properties, não chama Gmail nem processa PDFs.
 * Retorna true se o processamento na planilha informada pode prosseguir.
 */
function prepararCabecalhoPSmoke(idPlanilha) {
  if (!idPlanilha || !String(idPlanilha).trim()) {
    throw new Error('Informe o ID da planilha temporária.');
  }
  return aplicarCabecalhoP(obterAbaHistoricaPorId(idPlanilha));
}

// NOTA (31/08/2026): a segunda definição de calcularDV10() e
// extrairCompetenciaHistorica() (sem chamadores) foram removidas;
// calcularDV10() segue definida uma única vez (linha ~371).


/**
 * Extrai dados auxiliares do texto.
 */


/**
 * EQUATORIAL DOWNLOADER
 * Classificação das três unidades e extração por layout.
 *
 * Não converte código de débito em UC.
 * Não presume UC quando não há evidência suficiente.
 */

function normalizarTextoHistorico(texto) {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}


/**
 * Identifica a versão do leiaute por marcadores estruturais do texto
 * normalizado. Retorna 'A', 'B', 'C', 'D' ou 'DESCONHECIDO' (vazio,
 * evidências insuficientes ou empate/conflito entre versões).
 * Evidência complementar do D: "C.C:" (não decisiva isoladamente).
 */
function identificarVersaoLayout(textoNormalizado) {
  const t = normalizarTextoHistorico(textoNormalizado || '');

  if (!t) {
    return 'DESCONHECIDO';
  }

  const valorCobrado = /VALOR COBRADO\s*\(R\$\)/.test(t);
  const unidadeLeitura = /UNIDADE DE LEITURA/.test(t);
  const uc8digitos = /\bUC\s*:\s*\d{8}\b/.test(t);

  // Leiaute B (talão): o OCR pode intercalar rótulos/valores das colunas
  // ("UC: MES/ANO VENCIMENTO 24961591 03/2022 06/04/2022 ..."), então os
  // marcadores são testados por presença (com janelas), não por adjacência.
  // Sinais do talão que NÃO estão no C: MES/ANO, VALOR A PAGAR, e a tríade
  // UC + três datas seguidas. O C tem NOTA FISCAL+CHAVE DE ACESSO e/ou
  // VALOR COBRADO; o B, não.
  const temMesAno = /MES\/ANO/.test(t);
  const temValorAPagar = /VALOR A PAGAR/.test(t);
  const temBlocoTalao =
    /UC\s*:?[\s\S]{0,40}?\d{8}[\s\S]{0,140}?\d{2}\/\d{4}[\s\S]{0,60}?\d{2}\/\d{2}\/\d{4}/.test(t);
  const ehTalaoB =
    temMesAno &&
    temValorAPagar &&
    !unidadeLeitura &&
    (uc8digitos || temBlocoTalao);

  // Leiaute C sem o bloco DANFE (overlay "Nome do cliente: ... UC : ..."):
  // algumas faturas C de 2024 saíram sem esse bloco (ex.:
  // 01-202445406852781.pdf, 01-202445214690415.pdf). O corpo é o mesmo do
  // C (plpdf 4.9.6): a instalação aparece isolada após o número da tensão
  // ("127-127 117 133 <instalação>") e competência/vencimento/valor vêm da
  // linha "mm/aaaa dd/mm/aaaa R$valor" logo após o endereço. O marcador
  // isolado (tensão + 8 dígitos) é o que distingue esse caso do B/talão.
  // Marcador estrutural do corpo DANFE (C), independente do bloco
  // sobreposto: "NOTA FISCAL ... CHAVE DE ACESSO". É a assinatura que
  // aparece em todos os PDFs C reais (inclusive os de 2024 sem o bloco),
  // mas não no B (talão) nem no A (Crystal).
  const ehCorpoNF =
    /\bNOTA FISCAL\b/.test(t) && /\bCHAVE DE ACESSO\b/.test(t);
  const instalacaoIsolada =
    /\b\d{3}-?\d{3}\s+\d{3}\s+\d{3}\s+TIPO DE TARIFA:[A-Z_0-9 ]*?\s+\d{8}\b/.test(t);
  const linhaResumoC =
    /\b(?:0[1-9]|1[0-2])\/20\d{2}\s+\d{2}\/\d{2}\/\d{4}\s+R\$\s*[\d.]+,\d{2}/.test(t);
  const ehCSemBloco =
    !valorCobrado &&
    !unidadeLeitura &&
    !ehTalaoB &&
    (instalacaoIsolada || ehCorpoNF) &&
    linhaResumoC;

  const ehD = valorCobrado && unidadeLeitura;
  const ehC = uc8digitos && valorCobrado && !unidadeLeitura;
  const ehB = ehTalaoB && !(ehCorpoNF && valorCobrado);
  const ehA = /FATURA DO MES DE\s+[A-Z]{3,9}\s+DE\s+20\d{2}/.test(t) &&
    /CODIGO DEBITO EM CONTA CORRENTE/.test(t);

  const candidatos = [
    ehA ? 'A' : '',
    ehB ? 'B' : '',
    (ehC || ehCSemBloco) ? 'C' : '',
    ehD ? 'D' : ''
  ].filter(v => v !== '');

  return candidatos.length === 1 ? candidatos[0] : 'DESCONHECIDO';
}


// Cadastro central de unidades conhecidas — fonte única para instalações,
// bases históricas, DV10 correspondente e UCs modernas mascaradas.
// enderecoReferencia é registro cadastral (não usado na extração, que é
// sempre documental e específica por leiaute).
const CADASTRO_INSTALACOES = {
  '70545421': {
    numeroBase: '7054542', dv10: '1', unidade: 'Sítio', uc: '1.781.447.010-31',
    enderecoReferencia: 'Estrada Terra Dura, 26394, Mariana Pimentel - RS'
  },
  '24961591': {
    numeroBase: '2496159', dv10: '1', unidade: 'Baviera 903', uc: '305.778.010-95',
    enderecoReferencia: 'Rua Gen. Couto de Magalhães, 1155, apartamento 0903, Porto Alegre - RS'
  },
  '25213679': {
    numeroBase: '2521367', dv10: '9', unidade: 'Baviera 904', uc: '306.541.010-20',
    enderecoReferencia: 'Rua Gen. Couto de Magalhães, 1155, apartamento 0904, Porto Alegre - RS'
  }
};

// Mapa inverso UC mascarada -> unidade, derivado do cadastro central.
const CADASTRO_UCS_MODERNAS = {};
for (const instalacao of Object.keys(CADASTRO_INSTALACOES)) {
  const registro = CADASTRO_INSTALACOES[instalacao];
  CADASTRO_UCS_MODERNAS[registro.uc] = registro.unidade;
}

function unidadePorInstalacao(numeroInstalacao) {
  const reg = CADASTRO_INSTALACOES[String(numeroInstalacao || '')];
  return reg ? reg.unidade : '';
}

function unidadePorNumeroBase(numeroBase) {
  const base = String(numeroBase || '');
  for (const instalacao of Object.keys(CADASTRO_INSTALACOES)) {
    if (CADASTRO_INSTALACOES[instalacao].numeroBase === base) {
      return CADASTRO_INSTALACOES[instalacao].unidade;
    }
  }
  return '';
}

function unidadePorUC(uc) {
  return CADASTRO_UCS_MODERNAS[normalizarUCmascarada(uc)] || '';
}

function ucPorInstalacao(numeroInstalacao) {
  const reg = CADASTRO_INSTALACOES[String(numeroInstalacao || '')];
  return reg ? reg.uc : '';
}


// UC mascarada: aceita espaços ao redor do hífen e travessão (frequentes
// no OCR); a canonicalização produz sempre a forma "1.781.447.010-31".
const REGEX_UC_MASCARADA = /\b\d{1,3}(?:\.\d{3}){2,3}\s*[-–—]\s*\d{2}\b/g;

// Remove espaços e padroniza separadores da UC mascarada para a forma
// canônica. Retorna '' para entrada vazia ou fora do formato.
function normalizarUCmascarada(uc) {
  const limpo = String(uc || '')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, '')
    .trim();
  return /^\d{1,3}(?:\.\d{3}){2,3}-\d{2}$/.test(limpo) ? limpo : '';
}

// Dígitos verificadores de CPF: distingue um CPF completo impresso
// (ex.: 449.126.250-00) de uma UC mascarada, que tem o mesmo desenho mas
// NÃO satisfaz os dois dígitos verificadores do CPF.
function ehCPFmascarado(uc) {
  const d = String(uc || '').replace(/\D/g, '');
  if (d.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(d)) return true;

  let soma = 0;
  for (let i = 0; i < 9; i++) soma += Number(d[i]) * (10 - i);
  const resto1 = soma % 11;
  const dv1 = resto1 < 2 ? 0 : 11 - resto1;
  if (dv1 !== Number(d[9])) return false;

  soma = 0;
  for (let i = 0; i < 10; i++) soma += Number(d[i]) * (11 - i);
  const resto2 = soma % 11;
  const dv2 = resto2 < 2 ? 0 : 11 - resto2;
  return dv2 === Number(d[10]);
}

// Lista as UCs mascaradas candidatas de um texto já normalizado, na forma
// canônica e sem duplicidades. CPF completo é rejeitado (nunca é UC).
function coletarUCsMascaradas(textoNormalizado) {
  const brutas = String(textoNormalizado || '').match(REGEX_UC_MASCARADA) || [];
  const canonicas = [];
  for (const bruta of brutas) {
    const uc = normalizarUCmascarada(bruta);
    if (!uc || ehCPFmascarado(uc)) continue;
    if (canonicas.indexOf(uc) === -1) canonicas.push(uc);
  }
  return canonicas;
}

// Validação de uma instalação de 8 dígitos pelo DV10 (base de 7 + DV).
// Aceita apenas o formato exato de 8 dígitos com DV conferindo.
function validarInstalacaoDV10(instalacao) {
  const numero = String(instalacao || '').replace(/\D/g, '');
  if (!/^\d{8}$/.test(numero)) return false;
  return calcularDV10(numero.slice(0, 7)) === numero.charAt(7);
}

// ---------------------------------------------------------------------------
// Localização tolerante da instalação titular (8 dígitos + DV10).
//
// O OCR do Google ordena os blocos por leitura visual (colunas), então os
// rótulos e valores de um talão/cabeçalho podem vir intercalados
// ("UC: MES/ANO VENCIMENTO 24961591 03/2022 ...") em vez de adjacentes
// como na camada de texto do PDF. Por isso a busca usa candidatos com
// DV10 válido + pontuação de contexto, em vez de uma única string longa.
// ---------------------------------------------------------------------------

// Todos os tokens de 8 dígitos (contíguos ou em grupos com espaço) de um
// texto já normalizado que satisfazem o DV10.
function coletarCandidatasInstalacao(textoNormalizado) {
  const texto = String(textoNormalizado || '');
  const re = /\b\d{8}\b|\b\d{4}\s\d{4}\b|\b\d{2}\s\d{3}\s\d{3}\b|\b\d{5}\s\d{3}\b|\b\d{3}\s\d{5}\b/g;
  const candidatas = [];
  let m;
  while ((m = re.exec(texto)) !== null) {
    const digitos = m[0].replace(/\D/g, '');
    if (digitos.length !== 8 || !validarInstalacaoDV10(digitos)) continue;
    candidatas.push({ digitos: digitos, indice: m.index, trecho: m[0] });
  }
  return candidatas;
}

// Pontuação de contexto de uma candidata (-999 = exclusão: geradora de
// outra unidade, medidor, nº de NF, sequência da chave de acesso/barcode).
function pontuarCandidatoInstalacao(t, candidato) {
  const texto = String(t || '');
  const antes = texto.slice(Math.max(0, candidato.indice - 160), candidato.indice);
  const depois = texto.slice(
    candidato.indice + candidato.trecho.length,
    candidato.indice + candidato.trecho.length + 180
  );

  const ultimosGerador = antes.slice(antes.lastIndexOf('GERADOR'));
  if (
    antes.slice(-90).indexOf('GERADOR') !== -1 &&
    ultimosGerador.indexOf('CPF') === -1 &&
    !/\b(?:RUA|EST|ET)\b/.test(ultimosGerador)
  ) {
    return -999; // menção à UC geradora: não é a titular
  }
  if (/MEDIDOR\s*:?\s*$/.test(antes.slice(-45))) return -999;
  if (/NOTA FISCAL[^.]{0,45}$/.test(antes.slice(-70))) return -999;

  let pontos = 0;
  if (CADASTRO_INSTALACOES[candidato.digitos]) pontos += 60;
  if (/\bUC\s*:?\s*$/.test(antes.slice(-30))) {
    pontos += 50;
  } else if (/\bUC\b/.test(antes.slice(-90))) {
    pontos += 20;
  }
  if (/TIPO DE TARIFA:[A-Z_0-9 ]{0,50}$/.test(antes.slice(-100))) pontos += 35;

  const idxCpf = depois.indexOf(' CPF');
  if (idxCpf >= 0 && idxCpf <= 170) pontos += 25;

  const idxPrimeiroCpf = texto.indexOf(' CPF');
  if (idxPrimeiroCpf > 0 && candidato.indice < idxPrimeiroCpf) pontos += 10;

  if (candidato.indice < 600) pontos += 10;
  if (/\b\d{4}(?:\s\d{4})+\s*$/.test(antes.slice(-40))) pontos -= 60;
  if (/DANFE/.test(antes.slice(-120))) pontos -= 40;

  return pontos;
}

// Melhor candidata à instalação titular, se atingir a pontuação mínima.
function encontrarInstalacaoTitular(t, minimoPontos) {
  const texto = String(t || '');
  let melhor = null;
  let melhorPontos = -999;

  for (const candidata of coletarCandidatasInstalacao(texto)) {
    const pontos = pontuarCandidatoInstalacao(texto, candidata);
    if (pontos > melhorPontos) {
      melhorPontos = pontos;
      melhor = candidata;
    }
  }

  return melhor && melhorPontos >= (minimoPontos || 50) ? melhor.digitos : '';
}

// Primeira instalação válida numa janela após um rótulo (ex.: "UC:" do
// talão, cujos valores podem vir intercalados com outros rótulos).
function encontrarInstalacaoAposRotulo(t, rotuloRe, janela) {
  const texto = String(t || '');
  const re = new RegExp(rotuloRe.source, 'g');
  let m;
  while ((m = re.exec(texto)) !== null) {
    const inicio = m.index + m[0].length;
    const trecho = texto.slice(inicio, inicio + (janela || 260));
    for (const candidata of coletarCandidatasInstalacao(trecho)) {
      const global = {
        digitos: candidata.digitos,
        indice: inicio + candidata.indice,
        trecho: candidata.trecho
      };
      if (pontuarCandidatoInstalacao(texto, global) > -100) {
        return candidata.digitos;
      }
    }
    if (m[0].length === 0) re.lastIndex++;
  }
  return '';
}

// Fallback comum por endereço já extraído (regra compartilhada pelos
// extratores; a extração do endereço em si continua específica por leiaute).
function identificarUnidadePorEndereco(endereco) {
  const e = String(endereco || '');
  if (/TERRA DURA|MARIANA PIMENTEL/i.test(e)) return 'Sítio';
  if (/GEN.*COUTO/i.test(e) && /AP.*0?903\b/i.test(e)) return 'Baviera 903';
  if (/GEN.*COUTO/i.test(e) && /AP.*0?904\b/i.test(e)) return 'Baviera 904';
  return '';
}


function classificarUnidadeHistorica(texto, nomeArquivo, assunto) {
  const t = normalizarTextoHistorico(
    [texto, nomeArquivo, assunto].join(' ')
  );

  // Identificadores modernos conhecidos (cadastro central).
  for (const uc of Object.keys(CADASTRO_UCS_MODERNAS)) {
    if (t.includes(uc)) {
      return CADASTRO_UCS_MODERNAS[uc];
    }
  }

  // Endereços.
  if (
    /EST(?:RADA)?\s+TERRA\s+DURA/.test(t) ||
    /MARIANA\s+PIMENTEL/.test(t)
  ) {
    return 'Sítio';
  }

  if (
    /RUA\s+GEN(?:ERAL)?\s+COUTO\s+DE\s+MAGALHAES/.test(t) &&
    /AP(?:ARTAMENTO)?[:\s-]*0?903\b/.test(t)
  ) {
    return 'Baviera 903';
  }

  if (
    /RUA\s+GEN(?:ERAL)?\s+COUTO\s+DE\s+MAGALHAES/.test(t) &&
    /AP(?:ARTAMENTO)?[:\s-]*0?904\b/.test(t)
  ) {
    return 'Baviera 904';
  }

  // Códigos de débito antigos: referências auxiliares (bases do cadastro).
  const nome = String(nomeArquivo || '');

  for (const instalacao of Object.keys(CADASTRO_INSTALACOES)) {
    const base = CADASTRO_INSTALACOES[instalacao].numeroBase;
    if (new RegExp('^' + base + '(?:_|\\.|$)').test(nome)) {
      return CADASTRO_INSTALACOES[instalacao].unidade;
    }
  }

  return 'NÃO IDENTIFICADA';
}


/**
 * Extrai valor monetário brasileiro.
 * Aceita, por exemplo, 143,74 ou 1.234,56.
 */
function converterValorHistorico(valor) {
  if (!valor) return '';

  const limpo = String(valor)
    .replace(/[^\d,.]/g, '')
    .replace(/\./g, '')
    .replace(',', '.');

  const numero = Number(limpo);

  return Number.isFinite(numero) ? numero : '';
}


/**
 * Extrator do leiaute B (plpdf 2.3.1): talão com UC:/MES/ANO/VENCIMENTO/
 * VALOR A PAGAR na primeira página. O campo "UC:" aqui é o número da
 * instalação (8 dígitos), não uma UC moderna mascarada. Preenche o
 * objeto resultado; uc/numeroBase/dv10 permanecem vazios neste leiaute.
 */
function extrairLeiauteB(original, t, resultado) {
  // Instalação: adjacente a "UC:" OU primeira válida numa janela após o
  // rótulo (OCR intercala rótulos/valores das colunas do talão).
  let instalacao = t.match(/\bUC\s*:\s*(\d{8})\b/);
  if (!instalacao || !validarInstalacaoDV10(instalacao[1])) {
    const pelaJanela = encontrarInstalacaoAposRotulo(t, /\bUC\s*:?/, 320);
    if (pelaJanela) instalacao = [pelaJanela, pelaJanela];
  }
  if (instalacao) {
    if (validarInstalacaoDV10(instalacao[1])) {
      resultado.numeroInstalacao = instalacao[1];
      if (ucPorInstalacao(resultado.numeroInstalacao)) {
        resultado.uc = ucPorInstalacao(resultado.numeroInstalacao);
        resultado.tipoIdentificacao = 'UC DO CADASTRO (INSTALAÇÃO DO DOCUMENTO)';
      } else {
        resultado.tipoIdentificacao = 'INSTALAÇÃO DO DOCUMENTO';
      }
    } else {
      resultado.observacoes +=
        'Instalação após "UC:" rejeitada (DV10 inválido). ';
    }
  }

  // Trio do talão: tenta as formas adjacentes; se o OCR intercalou os
  // rótulos, usa a janela após "UC:" (instalação, competência, vencimento,
  // valor aparecem como sequência de tokens).
  let competencia = t.match(
    /\bMES\/ANO\s+((?:0[1-9]|1[0-2])\/(?:20\d{2}))\b/
  );
  let vencimento = t.match(/\bVENCIMENTO\s+(\d{2}\/\d{2}\/\d{4})\b/);
  let valor = t.match(/\bVALOR A PAGAR\s+R\$\s*([\d.]+,\d{2})/);

  if (!competencia || !vencimento || !valor) {
    const rotuloUC = /\bUC\s*:?/.exec(t) || /\bUC\b/.exec(t);
    if (rotuloUC) {
      const janela = t.slice(rotuloUC.index, rotuloUC.index + 420);

      if (!competencia) {
        const m = janela.match(/\b((?:0[1-9]|1[0-2])\/(?:20\d{2}))\b/);
        if (m) competencia = m;
      }
      if (!vencimento) {
        const m = janela.match(/\b(\d{2}\/\d{2}\/\d{4})\b/);
        if (m) vencimento = m;
      }
      if (!valor) {
        const m = janela.match(/\bR\$\s*([\d.]+,\d{2})/);
        if (m) valor = m;
      }
    }
  }

  if (competencia) {
    resultado.competencia = competencia[1];
  }
  if (vencimento) {
    resultado.vencimento = vencimento[1];
  }
  if (valor) {
    resultado.valor = converterValorHistorico(valor[1]);
  }

  // Endereço da primeira unidade: primeira linha de logradouro, sem o
  // trecho BAIRRO: (linha própria ou no meio da linha) e sem a página 2.
  const linhas = String(original || '').split(/\r?\n/);
  let idxRua = -1;
  for (let i = 0; i < linhas.length; i++) {
    if (/^\s*(?:EST(?:RADA)?|ET|RUA)\s+/i.test(linhas[i])) {
      idxRua = i;
      break;
    }
  }

  if (idxRua >= 0) {
    let rua = linhas[idxRua].trim();
    let cidade = '';

    const cidadeNaRua = rua.match(/([A-ZÀ-Þ][A-Za-zÀ-ÿ ]+-\s*[A-Z]{2})\s*$/);
    if (cidadeNaRua && /BAIRRO\s*:/i.test(rua)) {
      cidade = cidadeNaRua[1].trim();
    }

    rua = rua.split(/\s*BAIRRO\s*:/i)[0].trim().replace(/[-,]\s*$/, '').trim();

    if (!cidade) {
      for (let j = idxRua + 1; j < Math.min(idxRua + 4, linhas.length); j++) {
        const linha = linhas[j].trim();
        if (/BAIRRO\s*:/i.test(linha)) continue;
        if (/-\s*[A-Z]{2}\s*$/.test(linha)) {
          cidade = linha;
          break;
        }
      }
    }

    resultado.endereco = (cidade ? rua + ', ' + cidade : rua)
      .replace(/\s+/g, ' ')
      .trim();
  }

  // Unidade (decisão b): instalação validada/cadastrada é a âncora;
  // endereço é apenas fallback. A ausência de um também não mascara erro.
  if (unidadePorInstalacao(resultado.numeroInstalacao)) {
    resultado.unidade = unidadePorInstalacao(resultado.numeroInstalacao);
  } else if (identificarUnidadePorEndereco(resultado.endereco)) {
    resultado.unidade = identificarUnidadePorEndereco(resultado.endereco);
  }

  if (!/VALOR A PAGAR/.test(t)) {
    resultado.observacoes +=
      'Talão sem o rótulo "VALOR A PAGAR" no OCR; ';
  }

  resultado.observacoes +=
    'Leiaute B (plpdf 2.3.1): extraído pelo extrator específico. ';
}


/**
 * Extrator do leiaute C (plpdf 4.9.6): cabeçalho com UC:/Competência:/
 * Vencimento:/Valor cobrado (R$) e tabela de faturamento na primeira
 * página. O token após "UC:" é a instalação (8 dígitos), não UC moderna.
 * Competência/vencimento/valor vêm exclusivamente da linha da tabela
 * (<mês>/<ano> <vencimento> R$<valor>); a data após o rótulo
 * "Competência:" do cabeçalho é a emissão e nunca é usada como tal.
 */
function extrairLeiauteC(original, t, resultado) {
  // Instalação: primariamente após "UC:" (overlay DANFE). Sem esse bloco
  // (faturas C de 2024 sem o overlay — ver identificarVersaoLayout), a
  // instalação aparece como número isolado de 8 dígitos logo após o
  // número da tensão ("127-127 117 133"), no cabeçalho da titular.
  let instalacao = t.match(/\bUC\s*:\s*(\d{8})\b/);
  if (!instalacao || !validarInstalacaoDV10(instalacao[1])) {
    // Sem o bloco DANFE, a instalação é o número isolado de 8 dígitos
    // logo após a tensão/“Tipo de Tarifa” no cabeçalho do corpo.
    const pelaTensao = t.match(/\b\d{3}-?\d{3}\s+\d{3}\s+\d{3}\s+TIPO DE TARIFA:[A-Z_0-9 ]*?\s+(\d{8})\b/);
    if (pelaTensao) instalacao = pelaTensao;
  }
  if (!instalacao || !validarInstalacaoDV10(instalacao[1])) {
    // Último recurso: melhor candidata por DV10+contexto (tolera qualquer
    // ordenação de blocos do OCR; exclui geradora/medidor/NF/chave).
    const titular = encontrarInstalacaoTitular(t, 50);
    if (titular) instalacao = [titular, titular];
  }
  if (instalacao) {
    if (validarInstalacaoDV10(instalacao[1])) {
      resultado.numeroInstalacao = instalacao[1];
      if (ucPorInstalacao(resultado.numeroInstalacao)) {
        resultado.uc = ucPorInstalacao(resultado.numeroInstalacao);
        resultado.tipoIdentificacao = 'UC DO CADASTRO (INSTALAÇÃO DO DOCUMENTO)';
      } else {
        resultado.tipoIdentificacao = 'INSTALAÇÃO DO DOCUMENTO';
      }
    } else {
      resultado.observacoes +=
        'Instalação após "UC:" rejeitada (DV10 inválido). ';
    }
  }

  const meses = {
    JANEIRO: '01', FEVEREIRO: '02', MARCO: '03', ABRIL: '04',
    MAIO: '05', JUNHO: '06', JULHO: '07', AGOSTO: '08',
    SETEMBRO: '09', OUTUBRO: '10', NOVEMBRO: '11', DEZEMBRO: '12'
  };
  const linhaTabela = t.match(
    /\b(?:(JANEIRO|FEVEREIRO|MARCO|ABRIL|MAIO|JUNHO|JULHO|AGOSTO|SETEMBRO|OUTUBRO|NOVEMBRO|DEZEMBRO)|(0[1-9]|1[0-2]))\/(20\d{2})\s+(\d{2}\/\d{2}\/\d{4})\s+R\$\s*([\d.]+,\d{2})/
  );

  if (linhaTabela) {
    resultado.competencia = linhaTabela[1]
      ? meses[linhaTabela[1]] + '/' + linhaTabela[3]
      : linhaTabela[2] + '/' + linhaTabela[3];
    resultado.vencimento = linhaTabela[4];
    resultado.valor = converterValorHistorico(linhaTabela[5]);
  } else {
    // Sem o bloco DANFE, a competência/vencimento/valor vêm da linha
    // "mm/aaaa dd/mm/aaaa R$valor" logo após o endereço da titular
    // (o token anterior ao valor pode estar colado, ex.: "R$62,57").
    const linhaResumo = t.match(
      /\b(0[1-9]|1[0-2])\/(20\d{2})\s+(\d{2}\/\d{2}\/\d{4})\s+R\$\s*([\d.]+,\d{2})/
    );
    if (linhaResumo) {
      resultado.competencia = linhaResumo[1] + '/' + linhaResumo[2];
      resultado.vencimento = linhaResumo[3];
      resultado.valor = converterValorHistorico(linhaResumo[4]);
    }
  }

  // Endereço da primeira unidade (pág. 1): primeira linha de logradouro
  // seguida, em até 3 linhas, da cidade-UF; linhas intermediárias
  // (bairro/localizador) são ignoradas, assim como a segunda página.
  const linhas = String(original || '').split(/\r?\n/);
  let idxRua = -1;
  for (let i = 0; i < linhas.length; i++) {
    if (/^\s*(?:EST(?:RADA)?|ET|RUA)\s+/i.test(linhas[i])) {
      idxRua = i;
      break;
    }
  }

  if (idxRua >= 0) {
    const rua = linhas[idxRua].trim().replace(/[-,]\s*$/, '').trim();
    let cidade = '';

    for (let j = idxRua + 1; j < Math.min(idxRua + 4, linhas.length); j++) {
      const mCidade = linhas[j].trim().match(
        /^([A-ZÀ-Þ][A-Za-zÀ-ÿ ]+-\s*[A-Z]{2})(?:\s+-.*)?$/
      );
      if (mCidade) {
        cidade = mCidade[1].trim();
        break;
      }
    }

    resultado.endereco = (cidade ? rua + ', ' + cidade : rua)
      .replace(/\s+/g, ' ')
      .trim();
  }

  // Unidade: instalação conhecida (cabeçalho) tem prioridade sobre
  // menções posteriores (ex.: UC geradora de outra unidade no corpo).
  if (unidadePorInstalacao(resultado.numeroInstalacao)) {
    resultado.unidade = unidadePorInstalacao(resultado.numeroInstalacao);
  } else if (identificarUnidadePorEndereco(resultado.endereco)) {
    resultado.unidade = identificarUnidadePorEndereco(resultado.endereco);
  }

  // Sem bloco DANFE e sem instalação no OCR: a unidade pode vir do
  // endereço, mas a UC do cadastro NÃO é presumida (sem instalação não
  // há como saber a UC). A linha fica marcada como incompleta em
  // observacoes e será reprocessada (ehLinhaPendente) até ter instalação.
  if (
    !/VALOR COBRADO/.test(t) &&
    !resultado.numeroInstalacao &&
    resultado.unidade !== 'NÃO IDENTIFICADA'
  ) {
    resultado.observacoes +=
      'Sem bloco DANFE e sem instalação no OCR; unidade pelo endereço, ' +
      'UC/instalação pendentes. ';
  }

  resultado.observacoes +=
    'Leiaute C (plpdf 4.9.6): extraído pelo extrator específico. ' +
    (!/VALOR COBRADO/.test(t) ? '(sem bloco DANFE) ' : '');
}


/**
 * Extrator do leiaute D (SAP): UC titular identificada pelo contexto do
 * consumidor (nunca pela frase de excedente/compensação), instalação do
 * quadro-resumo validada por DV10 e endereço do bloco da titular.
 * Competência/vencimento/valor do quadro-resumo são preenchidos pelas
 * regras existentes do ramo layoutAtual, antes desta função.
 */
function extrairLeiauteD(original, t, resultado) {
  const linhasOrig = String(original || '').split(/\r?\n/);

  // (1) Instalação do quadro-resumo primeiro: é a âncora (decisão b),
  // validada por DV10. A UC só é aceita se for coerente com ela quando
  // ambas são conhecidas no cadastro.
  const quadroResumoD = t.match(/VALOR COBRADO\s*\(R\$\)\s*:?\s*[\s\S]{0,250}/);
  if (quadroResumoD) {
    const tokenD = quadroResumoD[0].match(
      /\b(\d{8})\s+[A-Z]{2}\d{2}[A-Z]\d{3}\s+\d{2}\/\d{4}\b/
    );
    if (tokenD) {
      const candidatoD = tokenD[1];
      if (validarInstalacaoDV10(candidatoD)) {
        resultado.numeroInstalacao = candidatoD;
      } else {
        resultado.observacoes +=
          'Instalação do quadro-resumo rejeitada (DV10 inválido). ';
      }
    }
  }

  // UC titular: candidatas fora dos trechos de excedente/compensação.
  const textoSemExcedente = t.replace(
    /RECEBE EXCEDENTE[\s\S]*?SEGUINTES UCS\s*:?/g,
    ' '
  );
  const candidatas = coletarUCsMascaradas(textoSemExcedente);

  // UC que só aparece como "geradora" (e em nenhum outro contexto) não é
  // titular: a frase de geradora NÃO é evidência positiva de titularidade.
  const soGeradora = uc => {
    const escapada = uc.replace(/\./g, '\\.');
    const reGeradora = new RegExp(
      'UNIDADE CONSUMIDORA GERADORA\\s*:?\\s*' + escapada
    );
    if (!reGeradora.test(t)) return false;
    const foraDaFrase = t.replace(
      new RegExp('UNIDADE CONSUMIDORA GERADORA\\s*:?\\s*' + escapada, 'g'),
      ' '
    );
    return coletarUCsMascaradas(foraDaFrase).indexOf(uc) === -1;
  };

  const linhaEhLogradouro = linha =>
    /^\s*(?:EST(?:RADA)?|ET|RUA|R\.)\s+/i.test(linha);

  const evidenciaPosicional = uc => {
    for (let i = 0; i < linhasOrig.length; i++) {
      if (!linhasOrig[i].includes(uc)) continue;
      if (linhasOrig[i].trim() === uc) return true;
      if (i > 0 && linhaEhLogradouro(linhasOrig[i - 1])) return true;
    }
    return false;
  };

  const unidadeInstalacao = unidadePorInstalacao(resultado.numeroInstalacao);
  const ucDoCadastro = ucPorInstalacao(resultado.numeroInstalacao);

  let titular = '';
  if (candidatas.length === 1) {
    titular = candidatas[0];
  } else if (candidatas.length > 1) {
    const compativeis = candidatas.filter(
      uc => unidadeInstalacao !== '' && unidadePorUC(uc) === unidadeInstalacao
    );
    const comEvidencia = candidatas.filter(evidenciaPosicional);

    if (compativeis.length === 1) {
      titular = compativeis[0];
    } else if (comEvidencia.length === 1) {
      titular = comEvidencia[0];
    } else {
      resultado.observacoes +=
        'Mais de uma UC titular candidata; identificação principal pendente. ';
    }
  }

  // Coerência UC x instalação (âncora = instalação validada): se a UC
  // documental aponta para outra unidade conhecida, ela é descartada e
  // vale a UC do cadastro; se só aparece como geradora, não é presumida.
  if (titular && soGeradora(titular)) {
    resultado.observacoes +=
      'UC localizada apenas como geradora; titularidade não presumida. ';
    titular = '';
  } else if (
    titular &&
    unidadeInstalacao !== '' &&
    unidadePorUC(titular) !== '' &&
    unidadePorUC(titular) !== unidadeInstalacao
  ) {
    resultado.observacoes +=
      'UC documental diverge da instalação validada; UC do cadastro adotada. ';
    titular = '';
  }

  if (titular) {
    resultado.uc = titular;
    resultado.tipoIdentificacao = 'EXTRAÍDA DO DOCUMENTO';
  } else if (ucDoCadastro) {
    resultado.uc = ucDoCadastro;
    resultado.tipoIdentificacao = 'UC DO CADASTRO (INSTALAÇÃO DO DOCUMENTO)';
  }

  // Endereço da titular: logradouro imediatamente antes da linha da UC
  // titular (ou primeira ocorrência), sem CEP/localizador/bairro.
  let idxRua = -1;
  if (titular) {
    for (let i = 0; i < linhasOrig.length && idxRua < 0; i++) {
      if (!linhasOrig[i].includes(titular)) continue;
      for (let j = i - 1; j >= Math.max(0, i - 3) && idxRua < 0; j--) {
        if (/^\s*(?:EST(?:RADA)?|ET|RUA|R\.)\s+/i.test(linhasOrig[j])) {
          idxRua = j;
        }
      }
    }
  }
  if (idxRua < 0) {
    for (let i = 0; i < linhasOrig.length; i++) {
      if (/^\s*(?:EST(?:RADA)?|ET|RUA|R\.)\s+/i.test(linhasOrig[i])) {
        idxRua = i;
        break;
      }
    }
  }

  if (idxRua >= 0) {
    const linhaRua = linhasOrig[idxRua].trim();
    const cidadeMatch = linhaRua.match(
      /([A-ZÀ-Þ][A-Za-zÀ-ÿ ]+-\s*[A-Z]{2})\s*$/
    );
    let nucleo = linhaRua.split(/\s+CEP\s*:/i)[0]
      .replace(/\s*-\s*NO LADO DE NUMEROS PARES PARTINDO \d+/i, '')
      .trim()
      .replace(/[-,]\s*$/, '')
      .trim();
    if (cidadeMatch && nucleo.includes(cidadeMatch[1])) {
      nucleo = nucleo.slice(0, nucleo.indexOf(cidadeMatch[1]))
        .replace(/(\bAP\s*\d+)\s+-.*$/i, '$1')
        .replace(/[-,]\s*$/, '')
        .trim();
    } else if (cidadeMatch) {
      nucleo = nucleo.replace(/(\bAP\s*\d+)\s+-.*$/i, '$1').trim();
    }
    resultado.endereco = (
      cidadeMatch ? nucleo + ', ' + cidadeMatch[1].trim() : nucleo
    ).replace(/\s+/g, ' ').trim();
  }

  // Unidade (decisão b): instalação validada é a âncora; UC conhecida só
  // vale se não há instalação; endereço é apenas fallback.
  if (unidadePorInstalacao(resultado.numeroInstalacao)) {
    resultado.unidade = unidadePorInstalacao(resultado.numeroInstalacao);
  } else if (unidadePorUC(resultado.uc)) {
    resultado.unidade = unidadePorUC(resultado.uc);
  } else if (identificarUnidadePorEndereco(resultado.endereco)) {
    resultado.unidade = identificarUnidadePorEndereco(resultado.endereco);
  }

  resultado.observacoes +=
    'Leiaute D (SAP): extraído pelo extrator específico. ';
}


/**
 * Complemento específico do leiaute A (Crystal Reports), executado
 * após o ramo histórico existente (que já extraiu número-base,
 * competência, vencimento e valor dos marcadores próprios de 2016).
 * Compõe numeroInstalacao = numeroBase + DV10 calculado; uc permanece
 * vazia (não é UC moderna mascarada). Sem base segura, DV/instalação
 * ficam vazios e a pendência é registrada.
 */
function extrairLeiauteA(original, resultado) {
  // Endereço da primeira unidade: primeira linha de logradouro, sem
  // "NR:", sem localizador "NO LADO..." e sem o bairro após o AP.
  const linhas = String(original || '').split(/\r?\n/);
  let idxRua = -1;
  for (let i = 0; i < linhas.length; i++) {
    if (/^\s*(?:EST(?:RADA)?|RUA)\s+/i.test(linhas[i])) {
      idxRua = i;
      break;
    }
  }

  if (idxRua >= 0) {
    let linha = linhas[idxRua].trim();
    const cidadeMatch = linha.match(
      /(MARIANA PIMENTEL|PORTO ALEGRE)\s*$/i
    );

    linha = linha
      .replace(/\bNR\s*:\s*/i, ' ')
      .replace(/\bAP\s*:\s*/i, 'AP ')
      .replace(/\s*-\s*NO LADO DE NUMEROS PARES PARTINDO \d+/i, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (cidadeMatch) {
      let nucleo = linha.slice(0, linha.toUpperCase().indexOf(cidadeMatch[1].toUpperCase()))
        .replace(/(\bAP\s*\d+)\s*-.*$/i, '$1')
        .replace(/[-,]\s*$/, '')
        .trim();
      resultado.endereco = (nucleo + ', ' + cidadeMatch[1].trim())
        .replace(/\s+/g, ' ')
        .trim();
    } else {
      resultado.endereco = linha;
    }
  }

  if (!resultado.numeroBase) {
    // Estado consistente (ver item 12 da análise): sem base segura, a UC
    // mascarada encontrada no corpo NÃO é presumida titular no leiaute A.
    resultado.uc = '';
    resultado.observacoes +=
      'Leiaute A (Crystal Reports): número-base não determinado; ' +
      'DV10/instalação pendentes. ';
    return;
  }

  resultado.dv10 = calcularDV10(resultado.numeroBase);
  resultado.numeroInstalacao = resultado.numeroBase + resultado.dv10;
  resultado.uc = '';
  resultado.tipoIdentificacao = 'IDENTIFICAÇÃO ANTIGA (BASE+DV10)';

  resultado.observacoes = resultado.observacoes.replace(
    'Layout antigo; código de débito não equivale automaticamente à UC. ',
    'Leiaute A (Crystal Reports): identificação histórica base+DV10; ' +
    'numeroInstalacao não é UC moderna. '
  );

  // Unidade apenas por evidência deste documento: base conhecida ou
  // endereço extraído (nunca por menção a UC de outra unidade).
  if (unidadePorNumeroBase(resultado.numeroBase)) {
    resultado.unidade = unidadePorNumeroBase(resultado.numeroBase);
  } else if (identificarUnidadePorEndereco(resultado.endereco)) {
    resultado.unidade = identificarUnidadePorEndereco(resultado.endereco);
  } else {
    resultado.unidade = 'NÃO IDENTIFICADA';
  }

  // Decisão (a): em A/B/C a UC pode vir do cadastro quando a instalação
  // composta (base+DV10) é conhecida. O tipo preserva a proveniência
  // histórica; o status final continua exigindo UC documental.
  const ucCadastro = ucPorInstalacao(resultado.numeroInstalacao);
  if (ucCadastro) {
    resultado.uc = ucCadastro;
    resultado.tipoIdentificacao =
      'IDENTIFICAÇÃO ANTIGA (BASE+DV10) + UC DO CADASTRO';
  }
}


function extrairDadosPDFHistorico(texto, nomeArquivo, assunto) {
  const original = String(texto || '');
  const t = normalizarTextoHistorico(original);

  const resultado = {
    uc: '',
    tipoIdentificacao: 'NÃO IDENTIFICADA',
    numeroBase: '',
    dv10: '',
    numeroInstalacao: '',
    endereco: '',
    competencia: '',
    vencimento: '',
    valor: '',
    unidade: 'NÃO IDENTIFICADA',
    status: 'PENDENTE',
    versaoLayout: '',
    observacoes: ''
  };

  resultado.versaoLayout = identificarVersaoLayout(t);

  // --------------------------------------------------
  // 1. Classificação da unidade
  // --------------------------------------------------

  // Classificação/UC globais só no leiaute A (complementados depois por
  // extrairLeiauteA). Em B/C/D vêm dos extratores específicos e, no
  // DESCONHECIDO, nenhuma regra global pode classificar/extrair.
  if (resultado.versaoLayout === 'A') {
    resultado.unidade = classificarUnidadeHistorica(
      original,
      nomeArquivo,
      assunto
    );

    // --------------------------------------------------
    // 2. UC moderna
    // --------------------------------------------------

    // coletarUCsMascaradas já rejeita CPF completo e canonicaliza a UC.
    const ucs = coletarUCsMascaradas(t);

    if (ucs.length === 1) {
      resultado.uc = ucs[0];
      resultado.tipoIdentificacao = 'EXTRAÍDA DO DOCUMENTO';
    } else if (ucs.length > 1) {
      resultado.observacoes +=
        'Mais de uma UC encontrada; identificação principal pendente. ';
    }
  }

  // --------------------------------------------------
  // 3. Layout atual: quadro de resumo
  // --------------------------------------------------

  const layoutAtual =
    resultado.versaoLayout === 'D' &&
    /VALOR COBRADO\s*\(R\$\)/.test(t) &&
    /UNIDADE DE LEITURA/.test(t);

  if (layoutAtual) {
    // Competência e vencimento aparecem no quadro final.
    const quadro = t.match(
      /VALOR COBRADO\s*\(R\$\)\s*:?\s*[\s\S]{0,250}/
    );

    if (quadro) {
      const trecho = quadro[0];

      const competencia = trecho.match(
        /\b(0[1-9]|1[0-2])\/(20\d{2})\b/
      );

      const vencimento = trecho.match(
        /\b(\d{2}\/\d{2}\/\d{4})\b/
      );

      const valores = trecho.match(
        /\b\d{1,3}(?:\.\d{3})*,\d{2}\b/g
      );

      if (competencia) {
        resultado.competencia =
          competencia[1] + '/' + competencia[2];
      }

      if (vencimento) {
        resultado.vencimento = vencimento[1];
      }

      if (valores && valores.length) {
        resultado.valor = converterValorHistorico(
          valores[valores.length - 1]
        );
      }
    }

    // O C.C. é preservado como observação.
    // Não o confundimos com a UC.
    if (/C\.C:/.test(t)) {
      resultado.observacoes +=
        'Layout atual: quadro de resumo reconhecido. ';
    }
  }

  // --------------------------------------------------
  // 4. Layout antigo
  // --------------------------------------------------

  if (resultado.versaoLayout === 'B') {
    extrairLeiauteB(original, t, resultado);
  } else if (resultado.versaoLayout === 'C') {
    extrairLeiauteC(original, t, resultado);
  } else if (resultado.versaoLayout === 'D') {
    extrairLeiauteD(original, t, resultado);
  } else if (resultado.versaoLayout === 'A') {
    // Competência: preferir "Fatura do Mês".
    const compAntiga = t.match(
      /FATURA DO MES DE\s+([A-Z]{3,9})\s+DE\s+(20\d{2})/
    );

    if (compAntiga) {
      const meses = {
        JANEIRO: '01', FEVEREIRO: '02',
        MARCO: '03', ABRIL: '04',
        MAIO: '05', JUNHO: '06',
        JULHO: '07', AGOSTO: '08',
        SETEMBRO: '09', OUTUBRO: '10',
        NOVEMBRO: '11', DEZEMBRO: '12'
      };

      const mes = meses[compAntiga[1]];

      if (mes) {
        resultado.competencia =
          mes + '/' + compAntiga[2];
      }
    }

    // Alternativa: NOV/2016, DEZ/2016 etc.
    if (!resultado.competencia) {
      const comp = t.match(
        /FATURAMENTO\s+VENCIMENTO\s+TOTAL[\s\S]{0,180}?\b(JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ)\/(20\d{2})\b/
      );

      if (comp) {
        const meses = {
          JAN:'01', FEV:'02', MAR:'03', ABR:'04',
          MAI:'05', JUN:'06', JUL:'07', AGO:'08',
          SET:'09', OUT:'10', NOV:'11', DEZ:'12'
        };

        resultado.competencia =
          meses[comp[1]] + '/' + comp[2];
      }
    }

    // Vencimento: priorizar o bloco final.
    const venc = t.match(
      /MES\/\s*ANO\s+VENCIMENTO[\s\S]{0,100}?\b(JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ)\/20\d{2}\s+(\d{2}\/\d{2}\/\d{4})/
    );

    if (venc) {
      resultado.vencimento = venc[2];
    } else {
      // Alternativa: linha de faturamento.
      const venc2 = t.match(
        /FATURAMENTO\s+VENCIMENTO\s+TOTAL[\s\S]{0,180}?\b(?:JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ)\/20\d{2}\s+(\d{2}\/\d{2}\/\d{4})/
      );

      if (venc2) {
        resultado.vencimento = venc2[1];
      }
    }

    // Valor: preferir "Valor a pagar" no rodapé.
    const valor = t.match(
      /VALOR A PAGAR\s+R\$[\s*]*([\d.]+,\d{2})/
    );

    if (valor) {
      resultado.valor =
        converterValorHistorico(valor[1]);
    } else {
      // Alternativa: total da linha de faturamento.
      const valor2 = t.match(
        /FATURAMENTO\s+VENCIMENTO\s+TOTAL[\s\S]{0,180}?R\$[\s*]*([\d.]+,\d{2})/
      );

      if (valor2) {
        resultado.valor =
          converterValorHistorico(valor2[1]);
      }
    }

    // Número-base (código de débito): manter separado da UC. A ordem das
    // linhas nas faturas reais do leiaute A coloca o número logo após
    // "Número da Instalação" e o rótulo "Código débito..." dezenas de
    // linhas depois; por isso há âncoras além da adjacência ao rótulo.
    // O DV impresso, quando legível, é conferido.
    const ancorasBase = [
      /CODIGO DEBITO EM CONTA CORRENTE\s+(\d{7})(\s+\d)?/,
      /NUMERO DA INSTALACAO[\s\S]{0,250}?\b(\d{7})\s+(\d)\b/,
      /FATURA DO MES DE\s+[A-Z]{3,9}\s+DE\s+20\d{2}\s+(\d{7})\b/
    ];

    for (const ancora of ancorasBase) {
      const m = t.match(ancora);
      if (!m) continue;
      const base = m[1];
      const dvImpresso = m[2] ? m[2].replace(/\D/g, '') : '';
      if (dvImpresso && calcularDV10(base) !== dvImpresso) {
        resultado.observacoes +=
          'Número-base rejeitado (DV impresso não confere). ';
        continue;
      }
      resultado.numeroBase = base;
      resultado.tipoIdentificacao =
        'CÓDIGO DE DÉBITO HISTÓRICO';
      break;
    }

    resultado.observacoes +=
      'Layout antigo; código de débito não equivale automaticamente à UC. ';
  }

  if (resultado.versaoLayout === 'DESCONHECIDO') {
    resultado.observacoes +=
      'Leiaute não reconhecido: nenhuma extração realizada. ';
  }

  if (resultado.versaoLayout === 'A') {
    extrairLeiauteA(original, resultado);
  }

  // --------------------------------------------------
  // 5. Endereço: preservar o texto encontrado
  // --------------------------------------------------

  // (Removido em 31/08/2026: o fallback global era inalcançável, pois a
  // condição exigia versaoLayout diferente de A/B/C/D/DESCONHECIDO.)
  // Nos leiautes B/C/D/A o endereço já foi extraído por extrator específico;
  // no DESCONHECIDO nenhuma extração global é permitida.
  if (resultado.versaoLayout !== 'B' &&
      resultado.versaoLayout !== 'C' &&
      resultado.versaoLayout !== 'D' &&
      resultado.versaoLayout !== 'A' &&
      resultado.versaoLayout !== 'DESCONHECIDO') {
    const endereco = original.match(
      /((?:EST(?:RADA)?|RUA)\s+[^\\n]{5,180})/i
    );

    if (endereco) {
      resultado.endereco = endereco[1]
        .replace(/\s+/g, ' ')
        .trim();
    }
  }

  // --------------------------------------------------
  // 6. Status final
  // --------------------------------------------------

  const camposEssenciais = [
    resultado.competencia,
    resultado.vencimento,
    resultado.valor
  ];

  const camposCompletos =
    camposEssenciais.every(v => v !== '');

  // "IDENTIFICADA" exige UC extraída do documento; UC vinda do cadastro
  // (A/B/C) nunca eleva o status sozinha.
  const ucDocumental =
    resultado.tipoIdentificacao === 'EXTRAÍDA DO DOCUMENTO';

  if (ucDocumental && resultado.uc && camposCompletos) {
    resultado.status = 'IDENTIFICADA';
  } else if (resultado.unidade !== 'NÃO IDENTIFICADA' &&
             camposCompletos) {
    resultado.status = 'IDENTIFICADA POR UNIDADE';
  } else {
    resultado.status = 'PENDENTE - REVISAR';
  }

  return resultado;
}


/**
 * Diagnóstico rápido (planilha temporária, sem Gmail): verifica se o
 * código executado é o atual e como um PDF específico é interpretado
 * pelo OCR do Google. Rode pelo editor e leia o log.
 * NÃO altera a planilha de inventário.
 */
function diagnosticoRapido() {
  Logger.log('=== DIAGNÓSTICO RÁPIDO ===');
  Logger.log('Código carregado: identificarVersaoLayout presente = ' +
    (typeof identificarVersaoLayout === 'function'));

  const textoTeste =
    '127-127 117 133 Tipo de Tarifa: B1_CONVENC 25213679 7054542 ' +
    'JOAO BATISTA DE ABREU CAMPOS CPF - ***1262500*-** ' +
    'RUA GEN COUTO DE MAGALHAES, 1155 - AP 00904 SAO JOAO / HIGIENOPOLIS ' +
    'PORTO ALEGRE - RS - CEP 90540-131 RESIDENCIAL / RESIDENCIAL TRIFASICO ' +
    '12/2024 09/01/2025 R$91,98 NOTA FISCAL NO. 51753003 - SERIE 0 ' +
    'CONSULTE CHAVE DE ACESSO EM: HTTPS://DFE-PORTAL.SVRS.RS.GOV.BR';
  Logger.log('Layout do texto de teste (esperado C): ' +
    identificarVersaoLayout(textoTeste));

  const r = extrairDadosPDFHistorico(textoTeste, '01-202445406852781.pdf', '');
  Logger.log('Extração do teste: layout=' + r.versaoLayout +
    ' | unidade=' + r.unidade +
    ' | instalação=' + (r.numeroInstalacao || '-') +
    ' | UC=' + (r.uc || '-') +
    ' | competência=' + (r.competencia || '-') +
    ' | valor=' + (r.valor === '' ? '-' : r.valor));

  Logger.log('=== FIM DO DIAGNÓSTICO ===');
}

/**
 * Diagnóstico de UM pdf: converte com OCR do Google, imprime o início do
 * texto e os contadores de marcadores, e o resultado do parser. Use em
 * vez de adivinhar: é isso que distingue "variante de layout" de "OCR
 * intercalou/lê errado". NÃO altera a planilha de inventário.
 *
 * Como usar: edite NOME_PDF_PARA_DIAGNOSTICO abaixo (ou rode
 * diagnosticoPDF('01-202445406852781.pdf') pelo console do editor,
 * se disponível) e execute.
 */
const NOME_PDF_PARA_DIAGNOSTICO = '01-202445214690415.pdf';

function diagnosticoPDF(nomePdf) {
  const alvo = String(nomePdf || NOME_PDF_PARA_DIAGNOSTICO).trim();
  const consulta =
    'label:Faturas from:(ContaPorEmail@ceee.com.br) has:attachment filename:pdf';

  Logger.log('=== DIAGNÓSTICO PDF: ' + alvo + ' ===');

  let anexoEncontrado = null;
  let assuntoEncontrado = '';

  let inicio = 0;
  while (!anexoEncontrado && inicio < 2000) {
    const conversas = GmailApp.search(consulta, inicio, 100);
    if (!conversas || conversas.length === 0) break;
    inicio += conversas.length;

    for (const conversa of conversas) {
      for (const mensagem of conversa.getMessages()) {
        for (const anexo of mensagem.getAttachments({
          includeInlineImages: false,
          includeAttachments: true
        })) {
          if (String(anexo.getName() || '') === alvo) {
            anexoEncontrado = anexo;
            assuntoEncontrado = mensagem.getSubject() || '';
            break;
          }
        }
        if (anexoEncontrado) break;
      }
      if (anexoEncontrado) break;
    }
  }

  if (!anexoEncontrado) {
    Logger.log('PDF não localizado no Gmail: ' + alvo);
    return;
  }

  const texto = extrairTextoPDFTemporario(anexoEncontrado);
  const t = normalizarTextoHistorico(texto);
  const parcial = t.substring(0, 900);

  Logger.log('Assunto: ' + assuntoEncontrado);
  Logger.log('Chars (bruto/normalizado): ' + String(texto || '').length +
    ' / ' + t.length);
  Logger.log('Layout calculado: ' + identificarVersaoLayout(t));
  Logger.log('Início normalizado: ' + parcial);

  const contadores = {
    'UC:': (t.match(/\bUC\s*:/g) || []).length,
    'MES/ANO': (t.match(/MES\/ANO/g) || []).length,
    'VALOR A PAGAR': (t.match(/VALOR A PAGAR/g) || []).length,
    'VALOR COBRADO': (t.match(/VALOR COBRADO/g) || []).length,
    'NOTA FISCAL': (t.match(/NOTA FISCAL/g) || []).length,
    'CHAVE DE ACESSO': (t.match(/CHAVE DE ACESSO/g) || []).length,
    'TIPO DE TARIFA': (t.match(/TIPO DE TARIFA/g) || []).length,
    '8dig_validos': coletarCandidatasInstalacao(t).length
  };
  Logger.log('Marcadores: ' + JSON.stringify(contadores));

  const r = extrairDadosPDFHistorico(texto, alvo, assuntoEncontrado);
  Logger.log('Resultado: layout=' + r.versaoLayout +
    ' | unidade=' + r.unidade +
    ' | instalação=' + (r.numeroInstalacao || '-') +
    ' | UC=' + (r.uc || '-') +
    ' | competência=' + (r.competencia || '-') +
    ' | vencimento=' + (r.vencimento || '-') +
    ' | valor=' + (r.valor === '' ? '-' : r.valor) +
    ' | status=' + r.status);
  Logger.log('=== FIM DO DIAGNÓSTICO PDF ===');
}

/**
 * Converte temporariamente o PDF e extrai seu texto.
 */
function extrairTextoPDFTemporario(anexo) {
  let documentoId = null;

  try {
    const convertido = Drive.Files.create(
      {
        name: 'TEMP_Equatorial_' + Date.now(),
        mimeType: 'application/vnd.google-apps.document'
      },
      anexo.copyBlob(),
      {
        ocrLanguage: 'pt'
      }
    );

    documentoId = convertido.id;

    Utilities.sleep(1200);

    return DocumentApp
      .openById(documentoId)
      .getBody()
      .getText();

  } finally {
    if (documentoId) {
      try {
        Drive.Files.remove(documentoId);
      } catch (erro) {
        Logger.log(
          'ATENÇÃO: falha ao remover temporário: ' +
          erro.message
        );
      }
    }
  }
}



function processarInventarioHistorico() {
  const planilha = obterPlanilhaHistorica();
  const aba = planilha.getSheetByName('Inventário');

  if (!aba) {
    throw new Error('A aba Inventário não foi encontrada.');
  }

  // Acrescenta a coluna Unidade sem alterar as existentes.
  if (aba.getLastColumn() < 15) {
    aba.getRange(1, 15).setValue('Unidade');
  }

  // Coluna P (numeroInstalacao): ver aplicarCabecalhoP().
  if (!aplicarCabecalhoP(aba)) {
    return;
  }

  // Coluna Q (versaoLayout): auditoria de qual regra produziu cada linha.
  if (!aplicarCabecalhoQ(aba)) {
    return;
  }

  const ultimaLinha = aba.getLastRow();
  const hashesExistentes = new Set();
  // Linhas pendentes por hash: hash -> linha da planilha (2-based).
  // Uma linha PENDENTE/DESCONHECIDO é REPROCESSADA e atualizada no lugar
  // (sem apagar nada na mão); uma linha já identificada continua sendo
  // apenas deduplicada por hash, sem tocar nela.
  const pendentesPorHash = {};
  // Chave lógica (Unidade|Competência|Valor): impede que a mesma fatura
  // reenviada/reconvertida gere uma segunda linha com UC divergente.
  const chavesExistentes = new Set();

  if (ultimaLinha > 1) {
    // Uma única leitura (colunas A..Q): evita depender de getLastColumn()
    // para a coluna Q e de leituras separadas que podem dessincronizar.
    const todas = aba
      .getRange(2, 1, ultimaLinha - 1, 17)
      .getValues();

    todas.forEach((linha, i) => {
      const hash = linha[0];
      if (!hash) return;
      hashesExistentes.add(hash);
      const status = String(linha[12] || '');
      const layout = String(linha[16] || '');
      if (ehLinhaPendente(status, layout, linha[15], linha[4])) {
        pendentesPorHash[hash] = i + 2;
      }
      const chave = chaveLogicaFatura(linha[14], linha[9], linha[11]);
      if (chave) chavesExistentes.add(chave);
    });

    Logger.log(
      'Linhas existentes: ' + hashesExistentes.size +
      ' | pendentes para reprocessar: ' +
      Object.keys(pendentesPorHash).length
    );
  }

  let processados = 0;
  let atualizados = 0;
  let duplicados = 0;
  let duplicadosLogicos = 0;
  let erros = 0;
  let inicioPagina = 0;
  let totalConversas = 0;

  const novasLinhas = [];
  const atualizacoes = []; // {linha, valores[17]}

  // Paginação real: sem o teto de 500 conversas da primeira versão, que
  // deixava as threads mais antigas fora do inventário.
  let fimDePaginas = false;
  while (!fimDePaginas && processados < HIST_CONFIG.LIMITE_POR_EXECUCAO) {
    const threads = GmailApp.search(
      HIST_CONFIG.CONSULTA,
      inicioPagina,
      HIST_CONFIG.TAMANHO_PAGINA
    );

    if (threads.length === 0) {
      fimDePaginas = true;
      break;
    }

    totalConversas += threads.length;
    inicioPagina += threads.length;

    if (threads.length < HIST_CONFIG.TAMANHO_PAGINA) {
      fimDePaginas = true;
    }

    for (const thread of threads) {
    for (const mensagem of thread.getMessages()) {
      const anexos = mensagem.getAttachments({
        includeInlineImages: false,
        includeAttachments: true
      });

      for (const anexo of anexos) {
        const nome = anexo.getName() || '';
        const tipo = (anexo.getContentType() || '').toLowerCase();

        const ehPDF =
          nome.toLowerCase().endsWith('.pdf') ||
          tipo.includes('pdf');

        if (!ehPDF) continue;

        const hashBytes = Utilities.computeDigest(
          Utilities.DigestAlgorithm.SHA_256,
          anexo.getBytes()
        );

        const hash = Utilities.base64Encode(hashBytes);

        // Linha já existente e identificada: duplicado, não toca.
        // Linha pendente/DESCONHECIDO com o mesmo hash: reprocessa e
        // atualiza no lugar (é o que corrige, sem apagar nada na mão,
        // faturas que ficaram DESCONHECIDO por layout não reconhecido).
        const linhaPendente = pendentesPorHash[hash] || 0;
        if (hashesExistentes.has(hash) && !linhaPendente) {
          duplicados++;
          continue;
        }

        if (processados >= HIST_CONFIG.LIMITE_POR_EXECUCAO) {
          break;
        }

        try {
          Logger.log('Processando: ' + nome);

          const texto = extrairTextoPDFTemporario(anexo);

          const dados = extrairDadosPDFHistorico(
            texto,
            nome,
            mensagem.getSubject() || ''
          );

          // Deduplicação lógica (unidade|competência|valor): a mesma
          // fatura reenviada/reconvertida não gera segunda linha.
          // (Uma reatualização de linha pendente não cai aqui: a própria
          // linha dela ainda não está em chavesExistentes.)
          const chaveLogica = chaveLogicaFatura(
            dados.unidade, dados.competencia, dados.valor
          );
          if (!linhaPendente && chaveLogica && chavesExistentes.has(chaveLogica)) {
            duplicadosLogicos++;
            hashesExistentes.add(hash);
            continue;
          }

          const linhaValores = [
            hash,
            mensagem.getDate(),
            nome,
            mensagem.getSubject() || '',
            dados.uc || '',
            dados.tipoIdentificacao || 'NÃO IDENTIFICADA',
            dados.numeroBase || '',
            dados.dv10 || '',
            dados.endereco || '',
            dados.competencia || '',
            dados.vencimento || '',
            dados.valor === '' ? '' : dados.valor,
            dados.status || 'PENDENTE',
            dados.observacoes || '',
            dados.unidade || 'NÃO IDENTIFICADA',
            dados.numeroInstalacao || '',
            dados.versaoLayout || ''
          ];

          if (linhaPendente) {
            // Atualiza a linha pendente no lugar (sem apagar nada na mão)
            // e grava IMEDIATAMENTE: se a execução atingir o limite de
            // tempo do Apps Script no meio do lote, o que já foi corrigido
            // não se perde (antes as atualizações só eram gravadas no fim).
            atualizacoes.push({ linha: linhaPendente, valores: linhaValores });
            aba.getRange(linhaPendente, 1, 1, 17)
              .setValues([linhaValores]);
            Logger.log('Linha ' + linhaPendente + ' atualizada: ' + nome);
          } else {
            novasLinhas.push(linhaValores);
          }

          hashesExistentes.add(hash);
          if (chaveLogica) chavesExistentes.add(chaveLogica);
          if (linhaPendente) atualizados++;
          processados++;

          Logger.log(
            'Resultado: ' + (dados.unidade || 'NÃO IDENTIFICADA') +
            ' | UC: ' + (dados.uc || 'NÃO IDENTIFICADA') +
            ' | Instalação: ' + (dados.numeroInstalacao || '-') +
            ' | Layout: ' + (dados.versaoLayout || '-') +
            ' | Competência: ' + (dados.competencia || '-') +
            ' | Status: ' + (dados.status || 'PENDENTE')
          );

        } catch (erro) {
          erros++;

          Logger.log(
            'ERRO em ' + nome + ': ' + erro.message
          );
        }
      }

      if (processados >= HIST_CONFIG.LIMITE_POR_EXECUCAO) {
        break;
      }
    }

    if (processados >= HIST_CONFIG.LIMITE_POR_EXECUCAO) {
      break;
    }
    } // for (const thread of threads)
  } // while (paginação)

  if (novasLinhas.length) {
    aba.getRange(
      aba.getLastRow() + 1,
      1,
      novasLinhas.length,
      17
    ).setValues(novasLinhas);
  }

  // (As linhas pendentes já foram gravadas no lugar, uma a uma, durante
  // o processamento — ver logo acima; aqui nada mais precisa ser feito.)

  Logger.log('--------------------------------');
  Logger.log('Conversas examinadas: ' + totalConversas);
  Logger.log('PDFs processados nesta execução: ' + processados);
  Logger.log('Linhas pendentes atualizadas: ' + atualizados);
  Logger.log('Duplicados por hash ignorados: ' + duplicados);
  Logger.log('Duplicados lógicos ignorados: ' + duplicadosLogicos);
  Logger.log('Erros: ' + erros);
  Logger.log('Total registrado: ' + (aba.getLastRow() - 1));
  Logger.log('Planilha: ' + planilha.getUrl());

  if (processados === 0 && erros === 0) {
    Logger.log('INVENTÁRIO HISTÓRICO CONCLUÍDO.');
  } else {
    Logger.log('Execute novamente para processar o próximo lote.');
  }
}

// Uma linha é "pendente" quando deve ser reprocessada na próxima execução
// em vez de apenas deduplicada por hash:
//   - status PENDENTE (incl. o legado "PENDENTE") ou layout DESCONHECIDO;
//   - layout B/C/D com instalação/UC ausentes (ex.: C de 2024 sem o bloco
//     DANFE, em que o OCR não isolou a instalação — a unidade veio só do
//     endereço). Sem a instalação, o reprocessamento é a única chance de
//     corrigir; linhas completas nunca são tocadas.
// Assinatura (status, layout, instalacao, uc) mantém compatibilidade com
// as chamadas antigas de 2 argumentos. Função pura (testável localmente).
function ehLinhaPendente(status, layout, instalacao, uc) {
  const s = String(status || '').toUpperCase();
  const l = String(layout || '').toUpperCase().trim();
  if (s.indexOf('PENDENTE') !== -1 || l === 'DESCONHECIDO') return true;

  const inst = String(instalacao || '').replace(/\D/g, '');
  const ucLimpa = String(uc || '').trim();
  if ((l === 'B' || l === 'C' || l === 'D') && (!inst || !ucLimpa)) {
    return true;
  }
  return false;
}

// Chave lógica de deduplicação: unidade|competência|valor (valor com 2
// casas). Retorna '' quando algum componente essencial está ausente
// (nesse caso a deduplicação lógica não se aplica).
function chaveLogicaFatura(unidade, competencia, valor) {
  const u = String(unidade || '').trim();
  const c = String(competencia || '').trim();
  if (!u || u === 'NÃO IDENTIFICADA' || !c || valor === '' || valor == null) {
    return '';
  }
  const v = Number(valor);
  if (!Number.isFinite(v)) return '';
  return u + '|' + c + '|' + v.toFixed(2);
}
