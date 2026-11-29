# Treino · Ricardo

App web instalável no iPhone (PWA) para o plano de treino do vault *Treino PT*.

- **Treino**: a sessão de cada dia, com aquecimento e arrefecimento em lista, e registo de kg, reps e RPE por série.
- **Semana**: o plano da semana, regras, Zona 2 e bandeiras.
- **Evolução**: corpo (balança), saúde (Garmin), forma (cargas por exercício, potência e eficiência no ciclismo) e cumprimento.

## Instalar no iPhone
Abre o endereço do GitHub Pages no Safari → Partilhar → *Adicionar ao ecrã principal*.

## Dados
| Ficheiro | O que é | Quem atualiza |
|---|---|---|
| `data/plano.json` | plano da semana (sessões, exercícios, cargas prescritas) | Claude, na revisão semanal |
| `data/historico.json` | balança, Garmin, sessões e cargas, importados do vault | `scripts/importar_vault.py` |
| `data/registos.json` | o que registas na app (kg/reps/RPE, lombar, notas, cardio) | a app, quando há token em Ajustes |

Os registos ficam sempre no telemóvel. Para os sincronizar com o repositório, cria um *fine-grained token* só para este repositório com **Contents: Read and write** e cola-o em **Ajustes**.

Atualizar o histórico a partir do vault:
```
python3 scripts/importar_vault.py "<pasta Treino PT>/Dados/" data/historico.json
```

Sem dependências nem build: HTML, CSS e JS estáticos.
