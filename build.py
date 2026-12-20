#!/usr/bin/env python3
"""Gera os arquivos do Tempo no Ponto usando apenas este projeto e o MapLibre local."""
import argparse
import base64
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / 'src'
APP = SRC / 'ponto'
MAP = ROOT / 'node_modules' / 'maplibre-gl'
SCRIPTS = (
    'ponto/install.js', 'vendor/tz.js', 'solar.js', 'places-br.js', 'rain-guide.js',
    'weathernext.js', 'ponto/time.js', 'ponto/weather.js', 'ponto/observations.js',
    'ponto/layers.js', 'ponto/climate.js', 'ponto/charts.js', 'ponto/recent.js',
    'ponto/cache.js', 'ponto/week.js', 'ponto/keys.js', 'ponto/main.js',
)


def text(file):
    return file.read_text(encoding='utf-8')


def build():
    if not (MAP / 'dist' / 'maplibre-gl.js').is_file():
        raise SystemExit('Instale as dependências com npm ci na raiz do repositório.')
    files = {name: (APP / name).read_bytes() for name in (
        'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'maskable.png'
    )}
    files['instalar.webmanifest'] = files['manifest.webmanifest']
    files['instalar.html'] = files['android.html'] = text(APP / 'instalar.html').replace(
        '/*__INSTALL__*/', text(APP / 'install.js')
    ).encode()
    files['LICENSE.txt'] = (MAP / 'LICENSE.txt').read_bytes()
    for name in ('maplibre-gl.css', 'maplibre-gl.js'):
        files[name] = (MAP / 'dist' / name).read_bytes()

    js = '\n'.join(text(SRC / part) for part in SCRIPTS)
    for table in ('municipios', 'universidades'):
        marker = '/*__' + table.upper() + '__*/[]'
        if js.count(marker) != 1:
            raise ValueError(f'Marcador inválido para o catálogo {table}.')
        data = json.loads((SRC / 'data' / f'{table}.json').read_bytes())
        js = js.replace(marker, json.dumps(data, ensure_ascii=False, separators=(',', ':')))
    if '</script' in js.lower():
        raise ValueError('Marca de fechamento de script no JavaScript.')
    font = base64.b64encode((SRC / 'fonts' / 'overpass-latin-wght-normal.woff2').read_bytes()).decode()
    css = text(APP / 'style.css').replace('__FONT__', font)
    html = text(APP / 'index.html').replace('/*__CSS__*/', css).replace('/*__JS__*/', js.lstrip())
    files['index.html'] = html.encode()

    # Manter a ordem do instalador anterior para conservar a versão do cache
    # quando o conteúdo do aplicativo não mudar.
    digest = hashlib.sha256()
    for name in ('index.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png',
                 'maskable.png', 'maplibre-gl.css', 'maplibre-gl.js'):
        digest.update(files[name])
    sw = text(APP / 'sw.js')
    digest.update(sw.encode())
    files['sw.js'] = sw.replace('__VERSION__', digest.hexdigest()[:16]).encode()
    return files


def write(out, files):
    # Nunca sobrescrever a raiz do site ou a pasta de outro aplicativo.
    if out.exists() and any(out.iterdir()):
        manifest = out / 'manifest.webmanifest'
        if not manifest.is_file() or json.loads(manifest.read_bytes()).get('id') != '/tempo-no-ponto/':
            raise SystemExit(f'{out} precisa ser uma pasta vazia ou uma versão do Tempo no Ponto.')
    if any((out / name).is_symlink() for name in files):
        raise SystemExit('A saída contém um link simbólico para um arquivo do aplicativo.')
    out.mkdir(parents=True, exist_ok=True)
    for name, data in files.items():
        (out / name).write_bytes(data)
    print(f'Tempo no Ponto · {len(files)} arquivos em {out}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('destino', nargs='?', type=Path, default=ROOT / 'docs',
                        help='Diretório de saída. O padrão é docs/.')
    write(parser.parse_args().destino.resolve(), build())
