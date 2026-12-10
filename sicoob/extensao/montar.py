"""Monta as duas extensões (Duplicados e Cancelados) a partir dos mesmos arquivos.
Uso: python3 montar.py  →  gera ../extensao-sicoob-duplicados.zip e ../extensao-sicoob-cancelados.zip
"""
import json, os, zipfile, io
from PIL import Image, ImageDraw, ImageFont

AQUI = os.path.dirname(os.path.abspath(__file__))
VERSAO = '1.0.1'
VARIANTES = [
    ('duplicados', 'Wisecoop – Sicoob Duplicados', 'Confere no Sicoob (já logado) se os boletos da planilha estão em duplicidade, a pedido da plataforma (Verificação Sicoob).', (210, 60, 128), 'D'),
    ('cancelados', 'Wisecoop – Sicoob Cancelados', 'Confere no Sicoob (já logado) se os boletos abaixo de R$ 20,00 foram cancelados, a pedido da plataforma (Verificação Sicoob).', (194, 65, 12), 'C'),
]


def icone(cor, letra):
    im = Image.new('RGBA', (128, 128), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((4, 4, 124, 124), 26, fill=(8, 22, 49))
    d.rounded_rectangle((18, 30, 110, 98), 12, fill=cor)
    try:
        f = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 54)
    except OSError:
        f = ImageFont.load_default()
    d.text((64, 64), letra, font=f, fill='white', anchor='mm')
    b = io.BytesIO(); im.save(b, 'PNG'); return b.getvalue()


for chave, nome, desc, cor, letra in VARIANTES:
    manifest = {
        'manifest_version': 3, 'name': nome, 'version': VERSAO, 'description': desc,
        'permissions': ['scripting', 'tabs'],
        'host_permissions': ['https://*.sicoob.com.br/*'],
        'background': {'service_worker': 'background.js'},
        'content_scripts': [
            {'matches': ['https://danielamotaxp-code.github.io/central-atendimento/*'], 'js': ['ponte.js'], 'run_at': 'document_start', 'all_frames': True},
            {'matches': ['https://*.sicoob.com.br/*'], 'js': ['captura.js'], 'run_at': 'document_start', 'all_frames': True, 'world': 'MAIN'},
        ],
        'icons': {'128': 'icone.png'},
    }
    destino = os.path.join(AQUI, '..', 'extensao-sicoob-%s.zip' % chave)
    with zipfile.ZipFile(destino, 'w', zipfile.ZIP_DEFLATED) as z:
        pasta = 'extensao-sicoob-%s/' % chave
        z.writestr(pasta + 'manifest.json', json.dumps(manifest, ensure_ascii=False, indent=2))
        z.writestr(pasta + 'icone.png', icone(cor, letra))
        for arq in ('background.js', 'ponte.js', 'captura.js'):
            z.write(os.path.join(AQUI, arq), pasta + arq)
    print('ok', destino)
