from pathlib import Path
r=Path(__file__).resolve().parent
s=r/"src"
(r/"index.html").write_text((s/"template.html").read_text(encoding="utf-8").replace("/*DATA*/",(s/"data.js").read_text(encoding="utf-8")).replace("/*APP*/",(s/"app.js").read_text(encoding="utf-8")),encoding="utf-8")
