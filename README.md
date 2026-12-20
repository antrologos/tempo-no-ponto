# Tempo no Ponto

[Mapa](https://antrologos.github.io/tempo-no-ponto/) · [Instalar no Android](https://antrologos.github.io/tempo-no-ponto/android.html)

Esta pasta contém o aplicativo, as dependências de código e os testes. Edite `src/` e execute os comandos na raiz do repositório com Python 3, Node.js e npm. A primeira execução precisa de um Chromium local em `CHROMIUM_PATH`, `/usr/bin/chromium` ou instalado com `npx playwright install chromium` depois de `npm ci`.

```sh
npm ci
npm run build
npm test
```

O build grava somente os 12 arquivos do aplicativo em `docs/`. O GitHub Pages publica essa pasta da branch `main`. Para validar uma alteração sem atualizar a pasta publicada, use uma saída temporária.

```sh
destino=$(mktemp -d)
python3 build.py "$destino"
PONTO_DOCS="$destino" npm test
```

No Linux, `node test/ponto-pwa.js --install` também instala, abre e remove o aplicativo em um perfil temporário do Chromium. O teste em computador não verifica o encaminhamento de links pelo Android.

Preserve o endereço e o identificador `/tempo-no-ponto/`. O navegador pode compartilhar a permissão de localização e a chave do Google com outras páginas da mesma origem. O cache do aplicativo usa o prefixo `tnp-v`.

O código inicial e os [catálogos](src/data/ORIGEM.md) vieram do [Tempo no Caminho](https://github.com/antrologos/tempo-no-caminho/tree/58b75da778cdaa747463f56e5e99070fe897d453/src). A compilação é local e independente. Consulte as licenças do [código](LICENSE), dos [fusos](src/vendor/tz-LICENSE), da [fonte](src/fonts/LICENSE-Overpass.txt) e do [MapLibre](docs/LICENSE.txt).
