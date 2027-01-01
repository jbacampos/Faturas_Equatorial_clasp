# Fixtures OCR — arquivos que você precisa fornecer

Os testes de documentos em `tests/parser.test.js` **não inventam texto**:
eles esperam o texto OCR integral de cada fatura, exatamente como o parser
o recebe em produção (saída de `DocumentApp...getBody().getText()` após a
conversão do PDF com `ocrLanguage: 'pt'` em `extrairTextoPDFTemporario()`).

## Arquivos necessários (9)

> **05–09 são snapshots da camada de texto do PDF, NÃO OCR do Google**
> (etapa 0B). Proveniência: extração local com **Python + pypdf 7.4.2** em
> **2026-12-30**, páginas 1+2 concatenadas em ordem, a partir dos PDFs da
> tabela (`PDFs/01-202041910831097.pdf`, `01-202041934843434.pdf`,
> `01-202343757702781.pdf`, `01-202343847222502.pdf`,
> `01-202646881609250.pdf`). Servem ao desenvolvimento dos extratores
> B/C; a validação contra o OCR real fica p/ captura futura (`test:ocr`).
> Os fixtures 01–04 são OCR do Google (processo abaixo).

| Fixture esperado | Documento de origem (em `PDFs/`) |
|---|---|
| `01-sitio-12-2026.txt` | `CEEE Grupo Equatorial - Fatura - 04122026.PDF` |
| `02-sitio-7054542-11-2016.txt` | `7054542_011116.pdf` |
| `03-baviera903-2496159-11-2016.txt` | `2496159_011116.pdf` |
| `04-baviera903-2496159-12-2026.txt` | `CEEE Grupo Equatorial - Fatura - 22122026.PDF` |
| `05-b-sitio-01-2020.txt` | `01-202041910831097.pdf` (leiaute B) |
| `06-b-baviera903-01-2020.txt` | `01-202041934843434.pdf` (leiaute B) |
| `07-c-baviera903-01-2023.txt` | `01-202343757702781.pdf` (leiaute C) |
| `08-c-sitio-03-2023.txt` | `01-202343847222502.pdf` (leiaute C) |
| `09-c-baviera904-03-2026.txt` | `01-202646881609250.pdf` (leiaute C) |

Golden da saída atual do parser (4 fixtures existentes): `tests/golden-atual.json`.

## Formato

- Texto puro, UTF-8, **sem edição** (não corrigir acentos, quebras de linha
  ou erros de OCR — é justamente esse texto "imperfeito" que o parser lê).
- O nome do arquivo PDF é informado ao parser pelo próprio teste
  (`nomeArquivo`), então não é preciso incluí-lo no conteúdo.
- O assunto do e-mail é passado como `''` nestes casos.

## Como capturar (uma vez, no Apps Script)

1. No projeto do Apps Script, rode uma função temporária baseada em
   `testarExtracaoPDFEspecifico()` / `extrairTextoPDFTemporario()` que, em
   vez de apenas logar, grave o texto extraído em um arquivo `.txt` no Drive.
2. Baixe o `.txt` e salve-o nesta pasta com o nome da tabela acima.

> Não use extração de texto feita por ferramentas locais de PDF como
> substituto do OCR (fixtures 01–04): a ordem das linhas e as quebras
> diferem da saída do OCR do Google, e o teste deixaria de representar a
> entrada real do parser. Exceção documentada: snapshots 05–09 acima.

## Observações

- Estes `.txt` foram adicionados ao `.gitignore` (são dados de fatura
  pessoal). Ficam apenas nesta máquina; se um dia quiser versioná-los,
  remova a linha correspondente do `.gitignore`.
- Enquanto um fixture não existir, o caso correspondente roda como
  **SKIPPED** no `node --test`.
