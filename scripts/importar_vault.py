"""Lê as tabelas de Dados/ do vault Treino PT e gera data/historico.json.
Uso: python3 scripts/importar_vault.py "<pasta Treino PT>/Dados/" data/historico.json"""
import re, json, sys
D = sys.argv[1] if len(sys.argv) > 2 else "/mnt/project-files/knowledge/Treino PT/Dados/"
OUT = sys.argv[-1]

def rows(path):
    out = []
    for line in open(path, encoding="utf-8", errors="replace"):
        if line.startswith("| 2026"):
            cells = [c.strip() for c in line.strip().strip("|").split("|")]
            out.append(cells)
    return out

def num(s):
    if s is None: return None
    s = re.sub(r"\*\(.*?\)\*", "", s)
    m = re.search(r"-?\d+(?:[.,]\d+)?", s.replace("**", ""))
    return float(m.group().replace(",", ".")) if m else None

def date(s):
    m = re.search(r"2026-\d\d-\d\d", s)
    return m.group() if m else None

def dur_min(s):
    s = re.sub(r"\*\(.*?\)\*", "", s).strip()
    m = re.match(r"~?(\d+):(\d+)(?::(\d+))?", s)
    if not m: return None
    a, b, c = m.groups()
    if c is not None: return round(int(a) * 60 + int(b) + int(c) / 60, 1)
    a, b = int(a), int(b)
    return round(a + b / 60, 1)  # mm:ss

# ---- Balança
bal = []
for c in rows(D + "Balanca.md"):
    d = date(c[0])
    if not d or "⛔" in c[0]: continue
    bal.append(dict(d=d, peso=num(c[2]), mg=num(c[4]), mm=num(c[5]), mme=num(c[6]), agua=num(c[7]), visc=num(c[8])))
bal.sort(key=lambda r: r["d"])
# dedupe by date (keep last)
bal = list({r["d"]: r for r in bal}.values())

# ---- Garmin
gar = []
for c in rows(D + "Garmin.md"):
    d = date(c[0])
    if not d: continue
    sono = None
    m = re.match(r"\**(\d+):(\d+)", c[5])
    if m: sono = round(int(m.group(1)) + int(m.group(2)) / 60, 2)
    passos = num(c[8].replace(".", "")) if c[8] else None
    if passos is not None and passos < 1000: passos = None
    gar.append(dict(d=d, fcr=num(c[2]), stress=num(c[3]), sono=sono, passos=passos))
gar = list({r["d"]: r for r in gar}.values()); gar.sort(key=lambda r: r["d"])

# ---- Nutrição
nut = []
for c in rows(D + "Nutricao.md"):
    d = date(c[0])
    if not d or len(c) < 8: continue
    if "parcial" in c[2] or "❌" in c[2]: continue
    k = num(c[3])
    if not k: continue
    nut.append(dict(d=d, kcal=k, prot=num(c[4])))
nut = list({r["d"]: r for r in nut}.values()); nut.sort(key=lambda r: r["d"])

# ---- Treinos
tre = []
for c in rows(D + "Treinos.md"):
    d = date(c[0])
    if not d or len(c) < 10: continue
    plan, feita, tipo = c[2], c[3], c[4]
    low = plan.lower()
    if "aquecimento" in low or "falso arranque" in low or "sessão curta separada" in low: continue
    if "repouso" in tipo.lower() and "❌" not in feita: continue
    t = tipo.lower()
    kind = "bike" if ("bicicleta est" in t or "ciclismo" in t or "spinning" in low) else ("forca" if "força" in t else ("outro" if t not in ("—", "") else None))
    if "elíptica" in t or "jogging" in t: kind = "outro"
    if "❌" in feita: status = "falhou"
    elif "bónus" in feita or "não planeada" in feita or plan.startswith("*(") or plan.startswith("(") : status = "extra"
    elif "✅" in feita: status = "feito"
    else: continue
    clean = re.sub(r"\*\(.*?\)\*", "", plan).replace("**", "").strip()
    pot = None
    if kind == "bike":
        m = re.search(r"(\d+)\s*W", c[8])
        pot = int(m.group(1)) if m else None
    tre.append(dict(d=d, plano=clean[:70], status=status, kind=kind, min=dur_min(c[5]) if c[5] not in ("—", "") else None,
                    fc=num(c[6]) if c[6] not in ("—", "") else None, w=pot))

# ---- Cargas
MAP = [
    (r"remada baixa", "remada_baixa"), (r"puxada", "puxada"), (r"face pull", "face_pull"),
    (r"hip thrust", "hip_thrust"), (r"prensa", "prensa"), (r"press inclinado", "press_incl_halt"),
    (r"elevação lateral mf", "elev_lat_mf"), (r"elevação lateral", "elev_lat_halt"), (r"curl martelo", "curl_martelo"),
    (r"remada (com )?peito apoiado", "remada_peito"), (r"remada unilateral", "remada_unilat"),
    (r"supino plano", "supino_plano"), (r"supino inclinado", "supino_incl"), (r"reverse fly mf", "reverse_fly_mf"), (r"reverse fly", "reverse_fly"),
    (r"tríceps", "triceps"), (r"landmine", "landmine"), (r"pallof", "pallof"), (r"goblet|agachamento", "goblet"), (r"gémeos", "gemeos"),
    (r"leg extension", "leg_ext"), (r"leg curl", "leg_curl"), (r"suitcase", "suitcase"),
]
MES = {"ago": 8, "set": 9, "out": 10, "nov": 11, "dez": 12}
def hdate(h):
    m = re.search(r"(\d+)\s+(ago|set|out|nov|dez)", h.lower())
    return f"2026-{MES[m.group(2)]:02d}-{int(m.group(1)):02d}" if m else None

loads = {}
lines = open(D + "Cargas.md", encoding="utf-8", errors="replace").read().split("\n")
hdr = None
for line in lines:
    if not line.startswith("|"): hdr = None; continue
    cells = [c.strip() for c in line.strip().strip("|").split("|")]
    if cells[0].startswith("Exercício"):
        hdr = [hdate(h) for h in cells]; continue
    if hdr is None or cells[0].startswith("---") or set(cells[0]) <= set("- "): continue
    name = cells[0].lower().replace("*", "")
    key = next((k for p, k in MAP if re.search(p, name)), None)
    if not key: continue
    for i, cell in enumerate(cells[1:], 1):
        if i >= len(hdr) or not hdr[i]: continue
        if "não fiz" in cell.lower() or "nao fiz" in cell.lower() or "ocupada" in cell: continue
        v = num(cell)
        if v is None or v == 0: continue
        if key == "prensa" and "160 × 12" in cell: v = 160
        loads.setdefault(key, {})[hdr[i]] = v
# 15 e 22 Nov (Força C) ditos no chat / coluna "Última (22 Nov)"
extra = {"2026-11-15": {"leg_curl": 30, "supino_plano": 15, "curl_martelo": 8},
         "2026-11-22": {"leg_curl": 30, "supino_plano": 15, "reverse_fly": 20, "elev_lat_maq": 10, "curl_martelo": 10}}
for d, kv in extra.items():
    for k, v in kv.items(): loads.setdefault(k, {})[d] = v
loads = {k: sorted(v.items()) for k, v in loads.items()}

json.dump(dict(balanca=bal, garmin=gar, nutricao=nut, treinos=tre, cargas=loads), open(OUT, "w"), ensure_ascii=False)
print(len(bal), len(gar), len(nut), len(tre), {k: len(v) for k, v in loads.items()})

