
function inventariarFaturas() {
  const CONSULTA =
    'label:Faturas from:(ContaPorEmail@ceee.com.br) has:attachment filename:pdf';

  const TAMANHO_PAGINA = 100;

  // Formatos de UC encontrados até agora:
  // 1.781.447.010-31
  // 305.778.010-95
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

/**
 * Monta a identificação completa da instalação.
 */
function montarUC_DV10(numeroBase) {
  const base = String(numeroBase).replace(/\D/g, '');

  return base + calcularDV10(base);
}



function testarDV10() {
  const exemplos = [
    { base: '7054542', esperado: '70545421' },
    { base: '2496159', esperado: '24961591' },
    { base: '2521367', esperado: '25213679' }
  ];

  let aprovados = 0;

  for (const exemplo of exemplos) {
    const resultado = montarUC_DV10(exemplo.base);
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

  LIMITE_POR_EXECUCAO: 8,
  NOME_PLANILHA: 'Equatorial Downloader - Inventário Histórico',
  PROPRIEDADE_PLANILHA: 'EQUATORIAL_HIST_SPREADSHEET_ID'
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
    return SpreadsheetApp.openById(id);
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
    'Observações'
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
 * Calcula DV10 (Luhn).
 */
function calcularDV10(numeroBase) {
  const numero = String(numeroBase).replace(/\D/g, '');

  if (!numero) {
    throw new Error('Número-base inválido.');
  }

  let soma = 0;
  let dobrar = true;

  for (let i = numero.length - 1; i >= 0; i--) {
    let digito = Number(numero[i]);

    if (dobrar) {
      digito *= 2;
      if (digito > 9) digito -= 9;
    }

    soma += digito;
    dobrar = !dobrar;
  }

  return String((10 - (soma % 10)) % 10);
}


/**
 * Extrai competência em formatos antigos e recentes.
 */
function extrairCompetenciaHistorica(texto) {
  const t = texto.toUpperCase();

  const meses = {
    JAN: '01', FEV: '02', MAR: '03',
    ABR: '04', MAI: '05', JUN: '06',
    JUL: '07', AGO: '08', SET: '09',
    OUT: '10', NOV: '11', DEZ: '12'
  };

  let m = t.match(
    /\b(JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ)[A-Z]*\/(20\d{2})\b/
  );

  if (m) return meses[m[1]] + '/' + m[2];

  m = t.match(/\b(0[1-9]|1[0-2])\/(20\d{2})\b/);

  if (m) return m[1] + '/' + m[2];

  m = t.match(
    /FATURA DO MÊS DE (JANEIRO|FEVEREIRO|MARÇO|ABRIL|MAIO|JUNHO|JULHO|AGOSTO|SETEMBRO|OUTUBRO|NOVEMBRO|DEZEMBRO) DE (20\d{2})/
  );

  if (m) {
    const nomes = {
      JANEIRO:'01', FEVEREIRO:'02', MARÇO:'03',
      ABRIL:'04', MAIO:'05', JUNHO:'06',
      JULHO:'07', AGOSTO:'08', SETEMBRO:'09',
      OUTUBRO:'10', NOVEMBRO:'11', DEZEMBRO:'12'
    };

    return nomes[m[1]] + '/' + m[2];
  }

  return '';
}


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


function classificarUnidadeHistorica(texto, nomeArquivo, assunto) {
  const t = normalizarTextoHistorico(
    [texto, nomeArquivo, assunto].join(' ')
  );

  // Identificadores modernos conhecidos.
  if (t.includes('1.781.447.010-31')) {
    return 'Sítio';
  }

  if (t.includes('305.778.010-95')) {
    return 'Baviera 903';
  }

  if (t.includes('306.541.010-20')) {
    return 'Baviera 904';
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

  // Códigos de débito antigos: referências auxiliares.
  const nome = String(nomeArquivo || '');

  if (/^7054542(?:_|\.|$)/i.test(nome)) {
    return 'Sítio';
  }

  if (/^2496159(?:_|\.|$)/i.test(nome)) {
    return 'Baviera 903';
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


function extrairDadosPDFHistorico(texto, nomeArquivo, assunto) {
  const original = String(texto || '');
  const t = normalizarTextoHistorico(original);

  const resultado = {
    uc: '',
    tipoIdentificacao: 'NÃO IDENTIFICADA',
    numeroBase: '',
    dv10: '',
    endereco: '',
    competencia: '',
    vencimento: '',
    valor: '',
    unidade: 'NÃO IDENTIFICADA',
    status: 'PENDENTE',
    observacoes: ''
  };

  // --------------------------------------------------
  // 1. Classificação da unidade
  // --------------------------------------------------

  resultado.unidade = classificarUnidadeHistorica(
    original,
    nomeArquivo,
    assunto
  );

  // --------------------------------------------------
  // 2. UC moderna
  // --------------------------------------------------

  const regexUC = /\b\d{1,3}(?:\.\d{3}){2,3}-\d{2}\b/g;
  const ucs = [...new Set(t.match(regexUC) || [])];

  if (ucs.length === 1) {
    resultado.uc = ucs[0];
    resultado.tipoIdentificacao = 'EXTRAÍDA DO DOCUMENTO';
  } else if (ucs.length > 1) {
    resultado.observacoes +=
      'Mais de uma UC encontrada; identificação principal pendente. ';
  }

  // --------------------------------------------------
  // 3. Layout atual: quadro de resumo
  // --------------------------------------------------

  const layoutAtual =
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

  if (!layoutAtual) {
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

    // Código de débito: manter separado da UC.
    const debito = t.match(
      /CODIGO DEBITO EM CONTA CORRENTE\s+(\d{7})\s+\d/
    );

    if (debito) {
      resultado.numeroBase = debito[1];
      resultado.tipoIdentificacao =
        'CÓDIGO DE DÉBITO HISTÓRICO';
    }

    resultado.observacoes +=
      'Layout antigo; código de débito não equivale automaticamente à UC. ';
  }

  // --------------------------------------------------
  // 5. Endereço: preservar o texto encontrado
  // --------------------------------------------------

  const endereco = original.match(
    /((?:EST(?:RADA)?|RUA)\s+[^\\n]{5,180})/i
  );

  if (endereco) {
    resultado.endereco = endereco[1]
      .replace(/\s+/g, ' ')
      .trim();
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

  if (resultado.uc && camposCompletos) {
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

  const ultimaLinha = aba.getLastRow();
  const hashesExistentes = new Set();

  if (ultimaLinha > 1) {
    const valores = aba
      .getRange(2, 1, ultimaLinha - 1, 1)
      .getValues();

    valores.forEach(linha => {
      if (linha[0]) hashesExistentes.add(linha[0]);
    });
  }

  const threads = GmailApp.search(
    HIST_CONFIG.CONSULTA,
    0,
    500
  );

  let processados = 0;
  let duplicados = 0;
  let erros = 0;

  const novasLinhas = [];

  Logger.log('Conversas encontradas: ' + threads.length);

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

        if (hashesExistentes.has(hash)) {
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

          novasLinhas.push([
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
            dados.unidade || 'NÃO IDENTIFICADA'
          ]);

          hashesExistentes.add(hash);
          processados++;

          Logger.log(
            'Resultado: ' + (dados.unidade || 'NÃO IDENTIFICADA') +
            ' | UC: ' + (dados.uc || 'NÃO IDENTIFICADA') +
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
  }

  if (novasLinhas.length) {
    aba.getRange(
      aba.getLastRow() + 1,
      1,
      novasLinhas.length,
      15
    ).setValues(novasLinhas);
  }

  Logger.log('--------------------------------');
  Logger.log('PDFs processados nesta execução: ' + processados);
  Logger.log('Duplicados ignorados: ' + duplicados);
  Logger.log('Erros: ' + erros);
  Logger.log('Total registrado: ' + (aba.getLastRow() - 1));
  Logger.log('Planilha: ' + planilha.getUrl());

  if (processados === 0 && erros === 0) {
    Logger.log('INVENTÁRIO HISTÓRICO CONCLUÍDO.');
  } else {
    Logger.log('Execute novamente para processar o próximo lote.');
  }
}
