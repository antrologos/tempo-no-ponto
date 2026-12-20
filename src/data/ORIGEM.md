# Sedes municipais do Brasil

O índice reúne os 5.571 códigos da divisão municipal usada pelo IBGE, inclusive Brasília, Fernando de Noronha e Boa Esperança do Norte (MT). Há 5.569 registros de sede municipal, a capital federal e o distrito estadual de Fernando de Noronha. As capitais dos estados também constam como sedes e entram uma única vez.

Cada linha contém nome, sigla da UF, latitude, longitude e código IBGE. A versão com população acrescenta o número estimado de habitantes em 2025. As linhas seguem a ordem decrescente de população, com desempate por código. A população é do município inteiro. Os pontos indicam o centro de referência da localidade, arredondado a quatro casas decimais. Para chegar a um endereço específico, informe a rua e o número.

## Fontes e atribuição

- IBGE, [Localidades do Brasil, edição 2022](https://www.ibge.gov.br/geociencias/organizacao-do-territorio/estrutura-territorial/27385-localidades.html). [Arquivo GeoPackage nacional](https://geoftp.ibge.gov.br/organizacao_do_territorio/estrutura_territorial/localidades/Localidades_do_Brasil/2022/Localidades_Brasil_gpkg.zip), campos LAT_LOCALIDADE e LONG_LOCALIDADE em graus SIRGAS 2000, EPSG 4674, e SIGLA_UF.
- IBGE, [API de Localidades](https://servicodados.ibge.gov.br/api/v1/localidades/municipios?orderBy=nome), nomes e códigos municipais.
- IBGE, [Estimativas da População, SIDRA, tabela 6579](https://sidra.ibge.gov.br/tabela/6579), variável 9324, ano de 2025. [Valores municipais](https://apisidra.ibge.gov.br/values/t/6579/n6/all/v/9324/p/2025).
- O Tempo no Caminho selecionou e cruzou campos pelo código IBGE, arredondou as coordenadas e reordenou os registros para a busca local. O IBGE não elaborou esta classificação de sugestões.

São dados públicos federais. Consulte a [Política de Dados Abertos do IBGE](https://www.ibge.gov.br/acesso-informacao/dados-abertos.html) e o [Decreto nº 8.777/2016](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2016/decreto/d8777.htm). Conserve a atribuição ao IBGE e a indicação dos tratamentos efetuados. As fontes acima não indicam uma licença Creative Commons específica para esses três arquivos. A licença do código do aplicativo não substitui as condições das bases de origem.

## Reprodução

Execute `python3 gerar_municipios.py --pop -o municipios-pop.json` ou `python3 gerar_municipios.py -o municipios.json`. A opção `--cache PASTA` permite usar cópias locais dos três arquivos listados em SOURCES. O script confere os hashes SHA-256 antes de ler os dados, cruza os códigos, valida o total por conjunto e as 27 UFs, verifica limites de coordenadas e confere Nova Friburgo. Se uma fonte for atualizada, examine as diferenças e atualize os hashes e os controles correspondentes.

# Índice de siglas universitárias

A lista contém 195 universidades de 124 municípios nas 27 unidades da Federação. Cada linha traz sigla, nome da instituição e código do município no IBGE. A sigla UVA corresponde a duas instituições, a Universidade Estadual Vale do Acaraú (Sobral, CE) e a Universidade Veiga de Almeida (Rio de Janeiro, RJ).

A cobertura é parcial. O índice só inclui universidades identificadas nas duas bases abaixo. O município cadastrado da instituição orienta a busca pelo nome. Uma instituição pode ter vários endereços e campi, inclusive em outras cidades. O ponto de referência do município não indica a entrada da universidade.

## Atribuição e termos

Fonte dos nomes e siglas de instituições brasileiras, Coordenação de Aperfeiçoamento de Pessoal de Nível Superior (CAPES). Os dois catálogos de dados abertos indicam licença **Creative Commons Atribuição** (CC BY, sem versão explícita nos metadados), conforme [referência da CAPES à licença](https://www.opendefinition.org/licenses/cc-by).

- [CAPES, Programas da Pós-Graduação Stricto Sensu no Brasil, 2021 a 2024](https://dadosabertos.capes.gov.br/dataset/2021-a-2024-programas-da-pos-graduacao-stricto-sensu-no-brasil). [CSV de 2024, versão de 1º de dezembro de 2025](https://dadosabertos.capes.gov.br/dataset/414275c0-2056-4a12-b1a6-b525b74850d5/resource/76ccbd76-7f3a-40c3-a4dc-7d6f65858db8/download/br-capes-colsucup-prog-2024-2025-12-01.csv).
- [CAPES, Concessão de Bolsas a Instituições de Ensino Superior apoiadas pela Capes, 2022 a 2025](https://dadosabertos.capes.gov.br/dataset/2022-a-2025-concessao-de-bolsas-a-instituicoes-de-ensino-superior-apoiadas-pela-capes). [CSV de 2025, versão de 1º de abril de 2026](https://dadosabertos.capes.gov.br/dataset/5746bb2c-0e27-4667-9896-972aaa6dc466/resource/2ded324a-a816-4047-a18d-75095eca4c2a/download/br-capes-concessao-bolsas-ies-2025-2026-04-01.csv).
- [IBGE, API de Localidades](https://servicodados.ibge.gov.br/api/v1/localidades/municipios?orderBy=nome), códigos municipais.

O Tempo no Caminho selecionou a categoria UNIVERSIDADE da primeira base, excluiu registros de unidades subordinadas e cruzou os códigos da CAPES com a segunda base. A UFPB aparece separada por campus na primeira base e tem um registro da instituição principal na segunda. O nome da Universidade Senai Cimatec vem da segunda base. Em todos os casos, o município da instituição é o informado nas colunas NM_MUNICIPIO_IES_CAPES e SG_UF_IES_CAPES, que são distintas do município do programa de pós-graduação. Os nomes e as UFs foram associados aos códigos do IBGE. A apresentação usa maiúsculas e minúsculas e agrupa registros repetidos.

## Reprodução

Execute `python3 gerar_universidades.py CAMINHO_DO_JSON_DE_MUNICIPIOS -o universidades.json` com uma das variantes do índice IBGE do projeto. Use `--cache DIRETORIO` para ler os arquivos locais ies1.csv (programas) e ies0.csv (bolsas). O script confere os hashes das duas fontes antes da leitura.

# Referências de acesso

Duas referências públicas complementam as siglas. Para localizar outra unidade, inclua o nome do campus, bairro ou cidade. A ordem das sugestões considera também o texto, a posição de referência disponível e os lugares já usados em consultas confirmadas.

- USP, Cidade Universitária Armando de Salles Oliveira, São Paulo. Entrada pela Avenida Afrânio Peixoto até a [Portaria 1](https://www.openstreetmap.org/node/1661684534), próxima ao [nó de entrada](https://www.openstreetmap.org/node/12922681938). O acesso de veículos pode estar sujeito a horários e restrições.
- Instituto de Estudos Sociais e Políticos da UERJ, [contato institucional](https://iesp.uerj.br/o-instituto/contato-iesp/), Rua da Matriz, 82, Botafogo. O [ponto do prédio](https://www.openstreetmap.org/way/997261962) é uma referência aproximada para o roteador.

Coordenadas e dados de mapa © [colaboradores do OpenStreetMap](https://www.openstreetmap.org/copyright), sob a [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Referências verificadas em 19/12/2026.
