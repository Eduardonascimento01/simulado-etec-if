"""Monta todas as provas de uma vez: tira as questões, junta o gabarito e grava dados/provas.json.

Uso: python montar_tudo.py   (as provas e os gabaritos ficam em D:/Nova pasta/)
"""
import json
import pathlib
import subprocess
import sys

AQUI = pathlib.Path(__file__).resolve().parent
DADOS = AQUI.parent / 'dados'
BASE = pathlib.Path('D:/Nova pasta')
ETEC = 'https://vestibulinho.etec.sp.gov.br/provas-gabaritos/'
IF = 'https://processoseletivo.ifsp.edu.br/'

# codigo, tipo, prova, gabarito, título, período, data do exame, minutos, página oficial
PROVAS = [
    ('etec-2026-2', 'etec', 'ETEC Provas/provaVestibulinho2-2026.pdf', 'ETEC Gabaritos/gabarito-2026-2sem.pdf', 'Vestibulinho ETEC', '2º semestre de 2026', '2026-06-21', 240, ETEC),
    ('etec-2026-1', 'etec', 'ETEC Provas/prova1-2026.pdf', 'ETEC Gabaritos/gabarito-2026-1sem.pdf', 'Vestibulinho ETEC', '1º semestre de 2026', '2025-11-30', 240, ETEC),
    ('etec-2025-1', 'etec', 'ETEC Provas/Prova1-2025.pdf', 'ETEC Gabaritos/gabarito-2025-1sem.pdf', 'Vestibulinho ETEC', '1º semestre de 2025', '2024-12-15', 240, ETEC),
    ('etec-2024-2', 'etec', 'ETEC Provas/Prova2-2024.pdf', 'ETEC Gabaritos/gabarito-2024-2sem-retificado.pdf', 'Vestibulinho ETEC', '2º semestre de 2024', '2024-06-09', 240, ETEC),
    ('etec-2024-1', 'etec', 'ETEC Provas/Prova1-2024.pdf', 'ETEC Gabaritos/gabarito-2024-1sem.pdf', 'Vestibulinho ETEC', '1º semestre de 2024', '2023-12-10', 240, ETEC),
    ('etec-2023-2', 'etec', 'ETEC Provas/Prova2-2023.pdf', 'ETEC Gabaritos/gabarito-2023-2sem.pdf', 'Vestibulinho ETEC', '2º semestre de 2023', '2023-06-04', 240, ETEC),
    ('etec-2023-1', 'etec', 'ETEC Provas/Prova1-2023.pdf', 'ETEC Gabaritos/gabarito-2023-1sem.pdf', 'Vestibulinho ETEC', '1º semestre de 2023', '2022-12-18', 240, ETEC),
    ('ifsp-2027-1', 'ifsp', 'IF SP Oficial/2027-1-integrado-prova.pdf', 'IF SP Oficial/2027-1-integrado-gabarito-PRELIMINAR.pdf', 'IFSP Técnico Integrado', '1º semestre de 2027 (gabarito preliminar)', '2026-11-22', 240, IF + 'cursos-tecnicos-2027-1/'),
    ('ifsp-2025-2', 'ifsp', 'IF SP Oficial/2025-2-concomitante-prova.pdf', 'IF SP Oficial/2025-2-concomitante-gabarito.pdf', 'IFSP Concomitante/Subsequente', '2º semestre de 2025', '2025-06-15', 180, IF + 'cursos-tecnicos-2025-02/'),
    ('ifsp-2025-1-a', 'ifsp', 'IF SP Oficial/2025-1-prova-A.pdf', 'IF SP Oficial/2025-1-gabarito-A.pdf', 'IFSP Técnicos · Prova A', '1º semestre de 2025', '2024-10-20', 180, IF + 'cursos-tecnicos-2025-1/'),
    ('ifsp-2025-1-b', 'ifsp', 'IF SP Oficial/2025-1-prova-B.pdf', 'IF SP Oficial/2025-1-gabarito-B.pdf', 'IFSP Técnicos · Prova B', '1º semestre de 2025', '2024-10-20', 180, IF + 'cursos-tecnicos-2025-1/'),
    ('ifsp-2024-2', 'ifsp', 'IF SP Oficial/2024-2-concomitante-prova-A.pdf', 'IF SP Oficial/2024-2-concomitante-gabarito-A.pdf', 'IFSP Concomitante/Subsequente', '2º semestre de 2024', '2024-06-16', 180, IF + 'cursos-tecnicos-2024-2/'),
    ('ifsp-2024-1-a', 'ifsp', 'IF SP Oficial/2024-1-prova-A.pdf', 'IF SP Oficial/2024-1-gabarito-A.pdf', 'IFSP Técnicos · Prova A', '1º semestre de 2024', '2023-10-22', 180, IF + 'cursos-tecnicos-2024-1/'),
    ('ifsp-2024-1-b', 'ifsp', 'IF SP Oficial/2024-1-prova-B.pdf', 'IF SP Oficial/2024-1-gabarito-B.pdf', 'IFSP Técnicos · Prova B', '1º semestre de 2024', '2023-10-22', 180, IF + 'cursos-tecnicos-2024-1/'),
    ('ifsp-2023-2', 'ifsp', 'IF SP Oficial/2023-2-concomitante-prova.pdf', 'IF SP Oficial/2023-2-concomitante-gabarito.pdf', 'IFSP Concomitante/Subsequente', '2º semestre de 2023', '2023-06-18', 180, IF + 'cursos-tecnicos-2023-2/'),
    ('ifsp-2023-1-a', 'ifsp', 'IF SP Oficial/2023-1-integrado-prova-A.pdf', 'IF SP Oficial/2023-1-integrado-gabarito-A.pdf', 'IFSP Técnicos · Prova A', '1º semestre de 2023', '2022-12-04', 180, IF + 'tecnico-integrado-2023-1/'),
    ('ifsp-2023-1-b', 'ifsp', 'IF SP Oficial/2023-1-integrado-prova-B.pdf', 'IF SP Oficial/2023-1-integrado-gabarito-B.pdf', 'IFSP Técnicos · Prova B', '1º semestre de 2023', '2022-12-04', 180, IF + 'tecnico-integrado-2023-1/'),
]

GABARITO_MANUAL = AQUI / 'gabaritos-manuais'   # <codigo>.txt quando o PDF do gabarito não dá para ler


def rodar(*args):
    r = subprocess.run([sys.executable, '-X', 'utf8', *args], capture_output=True, text=True, encoding='utf-8')
    linhas = [l for l in (r.stdout + r.stderr).splitlines() if 'warn' not in l.lower() and 'cropbox' not in l.lower()]
    print('\n'.join(linhas))
    if r.returncode != 0:                      # não seguir em silêncio se o extrator quebrar
        raise SystemExit(f'ERRO ao rodar {args[0]} (código {r.returncode}): pare e conserte antes de continuar')


def main():
    so = sys.argv[1:]  # dá para rodar só algumas: python montar_tudo.py etec-2026-1
    catalogo = []
    for codigo, tipo, prova, gab, titulo, periodo, data, minutos, fonte in PROVAS:
        if so and codigo not in so:
            pass
        else:
            rodar(str(AQUI / 'tirar_questoes.py'), tipo, str(BASE / prova), codigo)
            manual = GABARITO_MANUAL / f'{codigo}.txt'
            if manual.exists():
                rodar(str(AQUI / 'juntar_gabarito.py'), codigo, 'manual', str(manual))
            else:
                rodar(str(AQUI / 'juntar_gabarito.py'), codigo, str(BASE / gab))
        arq = DADOS / f'{codigo}.json'
        if not arq.exists():
            continue
        d = json.loads(arq.read_text(encoding='utf-8'))
        alts = max((len(q['alternativas']) for q in d['questoes']), default=0)
        catalogo.append({'codigo': codigo, 'instituicao': tipo, 'titulo': titulo, 'periodo': periodo, 'data': data,
                         'questoes': len(d['questoes']), 'alternativas': alts, 'minutos': minutos, 'fonte': fonte, 'arquivo': f'{codigo}.json'})
    (DADOS / 'provas.json').write_text(json.dumps({'versao': 1, 'provas': catalogo}, ensure_ascii=False, indent=1), encoding='utf-8')
    print('catálogo:', len(catalogo), 'provas')


if __name__ == '__main__':
    main()
