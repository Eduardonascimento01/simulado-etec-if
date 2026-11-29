"""Procura sujeira nos dados já montados: rodapé, letra de alternativa grudada, título de questão, enunciado curto.

Uso: python conferir_dados.py
"""
import glob
import json
import pathlib
import re

DADOS = pathlib.Path(__file__).resolve().parent.parent / 'dados'
SUSPEITO = re.compile(r'VESTIBULINHO|PROCESSO SELETIVO|Instituto Federal de|Rascunho|\(\s*[A-E]\s*\)|Quest[ãa]o \d|questÃo|�')


def mostrar(nome, onde, t, m):
    i = m.start()
    print(f'{nome} {onde} | ...{t[max(0, i - 50):i + 60]}...'.replace('\n', ' '))


def main():
    total = 0
    for arq in sorted(DADOS.glob('*-*.json')):
        d = json.loads(arq.read_text(encoding='utf-8'))
        nome = arq.stem
        for q in d['questoes']:
            if q.get('modo') == 'imagem':
                continue
            for onde, t in [('enunciado', q['enunciado'])] + list(q['alternativas'].items()):
                m = SUSPEITO.search(t)
                if m:
                    total += 1
                    if total <= 40:
                        mostrar(nome, f"q{q['numero']} {onde}", t, m)
            if len(q['enunciado']) < 25 and not q['figuras'] and not q['apoio']:
                total += 1
                print(f"{nome} q{q['numero']} ENUNCIADO CURTO: {q['enunciado']!r}")
        for a in d['textos']:
            m = SUSPEITO.search(a['texto'])
            if m:
                total += 1
                mostrar(nome, a['id'], a['texto'], m)
    print('total de suspeitos:', total)


if __name__ == '__main__':
    main()
