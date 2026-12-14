#!/usr/bin/env python3
"""Faux Sophia Portal pour tester SophIA en local (contrat: keyes/portal/API.md).

Lancement:   python3 mock_portal.py                      (port 4010, skills du dossier ./skills)
             python3 mock_portal.py 4020 ~/mes-skills    (autre port, autre dossier de skills)

Skills: chaque sous-dossier du dossier de skills contenant un SKILL.md (en-tête `name:` et `description:`) est servi
comme skill publié, avec tous ses fichiers (templates, scripts). Le dossier est relu à chaque requête: une modification
est prise en compte au prochain rafraîchissement de SophIA. Ce dossier n'est pas versionné (contenu interne KEYES).
Pilotage:    http://localhost:4010/            (page d'administration)

Aucune dépendance: Python 3 standard. Toute clé Bearer non vide est acceptée (SophIA envoie la clé Sophia de
l'utilisateur); la clé n'est ni affichée ni enregistrée. Les données sont en mémoire: un redémarrage les remet à zéro.
"""
import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse
import base64
import hashlib
import os

AGENTS = [
    {
        "id": "assistant", "name": "Assistant", "description": "Assistant généraliste SophIA", "version": 1,
        "status": "PUBLISHED", "mode": "primary", "required": True, "color": "#FF6300",
        "system": "Tu es SophIA, l'assistant de KEYES. Réponds en français, de façon concise et structurée.",
    },
    {
        "id": "finance", "name": "Finance", "description": "Analyse financière (Portal)", "version": 2,
        "status": "PUBLISHED", "mode": "primary", "color": "#FF6300",
        "system": "Tu es un analyste Finance. N'invente jamais un chiffre, cite la feuille et la cellule source.",
        "permissions": [{"action": "shell", "resource": "*", "effect": "deny"}],
    },
    {
        "id": "rh", "name": "RH", "description": "Assistant RH (Portal)", "version": 1, "status": "PUBLISHED",
        "mode": "primary", "system": "Tu es un assistant RH. Les données du personnel sont strictement confidentielles.",
    },
    {
        "id": "agent-test", "name": "Agent test", "description": "Agent en développement", "version": 1,
        "status": "DEV", "publishedVersion": None, "mode": "primary",
        "system": "Agent de test. Commence chaque réponse par « [DEV] ».",
    },
]

SKILLS_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "skills")


def load_skills():
    """Lit les skills du dossier: un sous-dossier par skill, avec SKILL.md et ses fichiers annexes."""
    skills = []
    if not os.path.isdir(SKILLS_DIR):
        return skills
    for name in sorted(os.listdir(SKILLS_DIR)):
        folder = os.path.join(SKILLS_DIR, name)
        manifest = os.path.join(folder, "SKILL.md")
        if not os.path.isfile(manifest):
            continue
        text = open(manifest, encoding="utf-8").read()
        meta, body = {}, text
        if text.startswith("---"):
            head, _, body = text[3:].partition("\n---")
            body = body.lstrip("\n")
            for line in head.strip().splitlines():
                key, _, value = line.partition(":")
                meta[key.strip()] = value.strip().strip('"')
        files, digest = {}, hashlib.sha256(text.encode())
        for root, dirs, names in os.walk(folder):
            dirs[:] = sorted(d for d in dirs if not d.startswith((".", "__")))
            for file in sorted(names):
                full = os.path.join(root, file)
                rel = os.path.relpath(full, folder).replace(os.sep, "/")
                if rel == "SKILL.md" or file.startswith("."):
                    continue
                data = open(full, "rb").read()
                files[rel] = data
                digest.update(rel.encode() + data)
        skills.append({
            "id": name, "name": meta.get("name", name), "description": meta.get("description", ""),
            "digest": digest.hexdigest()[:16], "status": meta.get("status", "PUBLISHED"),
            "files": sorted(files), "content": body, "fileContents": files,
        })
    return skills


CONFIG_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "config.json")
DEFAULT_CONFIG = {
    "instructions": "# SophIA (configuration du faux Portal)\n\nYou are SophIA, the AI assistant of KEYES. Answer in the user's language, in plain business words.\nWhenever you used the web, end with a Sources list.\n",
    "permissions": [
        {"action": "edit", "resource": "*", "effect": "allow"},
        {"action": "webfetch", "resource": "*", "effect": "allow"},
    ],
}


def load_config():
    """Configuration envoyée à SophIA: config.json à côté du script s'il existe, sinon la valeur par défaut."""
    if os.path.isfile(CONFIG_FILE):
        return json.load(open(CONFIG_FILE, encoding="utf-8"))
    return DEFAULT_CONFIG


# Scénarios pilotés depuis la page d'administration.
STATE = {"devRight": True, "mode": "ok"}  # mode: ok | unauthorized | forbidden | down
LOG = []


def public_skill(skill):
    return {key: value for key, value in skill.items() if key not in ("content", "fileContents")}


def visible(item, wanted):
    if item["status"] not in wanted:
        return False
    return item["status"] != "DEV" or STATE["devRight"]


class Handler(BaseHTTPRequestHandler):
    server_version = "MockSophiaPortal/1.0"

    def log_message(self, fmt, *args):
        line = "%s %s" % (self.command, self.path)
        LOG.append(line)
        del LOG[:-30]
        sys.stderr.write(line + "\n")

    def send_json(self, status, body):
        data = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json; charset=utf-8")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def api(self, url):
        if STATE["mode"] == "down":
            return self.send_json(503, {"message": "Service Unavailable", "statusCode": 503})
        auth = self.headers.get("authorization", "")
        if not auth.startswith("Bearer ") or not auth[7:].strip() or STATE["mode"] == "unauthorized":
            return self.send_json(401, {"message": "Unauthorized", "statusCode": 401})
        if STATE["mode"] == "forbidden":
            return self.send_json(403, {"message": "Forbidden", "statusCode": 403})
        wanted = (parse_qs(url.query).get("status") or ["PUBLISHED"])[0].split(",")
        if url.path == "/api/agents":
            return self.send_json(200, {"items": [a for a in AGENTS if visible(a, wanted)], "nextCursor": None})
        if url.path == "/api/skills":
            items = [public_skill(s) for s in load_skills() if visible(s, wanted)]
            return self.send_json(200, {"items": items, "nextCursor": None})
        if url.path.startswith("/api/skills/"):
            skill = next((s for s in load_skills() if s["id"] == url.path.rsplit("/", 1)[1]), None)
            if not skill:
                return self.send_json(404, {"message": "Not Found", "statusCode": 404})
            files = {name: base64.b64encode(data).decode() for name, data in skill["fileContents"].items()}
            return self.send_json(200, {"content": skill["content"], "files": files})
        if url.path == "/api/config":
            return self.send_json(200, load_config())
        if url.path == "/api/me":
            return self.send_json(200, {"id": "test", "displayName": "Utilisateur test", "features": {"devAgents": STATE["devRight"]}})
        return self.send_json(404, {"message": "Not Found", "statusCode": 404})

    def do_GET(self):
        url = urlparse(self.path)
        if url.path.startswith("/api/"):
            return self.api(url)
        if url.path == "/admin/state":
            return self.send_json(200, {"state": STATE, "agents": AGENTS, "skills": [public_skill(s) for s in load_skills()], "log": LOG[::-1], "config": load_config()})
        page = ADMIN.encode()
        self.send_response(200)
        self.send_header("content-type", "text/html; charset=utf-8")
        self.send_header("content-length", str(len(page)))
        self.end_headers()
        self.wfile.write(page)

    def do_POST(self):
        length = int(self.headers.get("content-length") or 0)
        try:
            body = json.loads(self.rfile.read(length) or b"{}")
        except ValueError:
            return self.send_json(400, {"message": "JSON invalide"})
        if self.path == "/admin/state":
            for key in ("devRight", "mode"):
                if key in body:
                    STATE[key] = body[key]
            return self.send_json(200, {"ok": True})
        if self.path == "/admin/config":
            if not isinstance(body, dict):
                return self.send_json(400, {"message": "Attendu: un objet {instructions, permissions}"})
            json.dump(body, open(CONFIG_FILE, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
            return self.send_json(200, {"ok": True})
        if self.path == "/admin/agents":
            if not isinstance(body, list) or not all(isinstance(a, dict) and isinstance(a.get("id"), str) for a in body):
                return self.send_json(400, {"message": "Attendu: une liste d'agents, chacun avec un id"})
            AGENTS[:] = body
            return self.send_json(200, {"ok": True})
        return self.send_json(404, {"message": "Not Found"})


ADMIN = """<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Faux Sophia Portal</title>
<style>
body{font-family:-apple-system,Aptos,sans-serif;background:#F1EDE9;color:#1D1D1B;margin:0;padding:32px;max-width:1100px}
h1{margin:0 0 4px}h1 span{color:#FF6300}p.sub{margin:0 0 24px;color:#555}
section{background:#fff;border-radius:8px;padding:16px 20px;margin-bottom:16px}
label{margin-right:18px;cursor:pointer}textarea{width:100%;height:340px;font:12px ui-monospace,monospace;border:1px solid #ccc;border-radius:6px;padding:8px;box-sizing:border-box}
button{background:#FF6300;color:#fff;border:0;border-radius:6px;padding:8px 14px;cursor:pointer;margin-top:8px}
pre{font-size:12px;margin:0;max-height:220px;overflow:auto}#msg{margin-left:12px;color:#555}
</style></head><body>
<h1>Faux Soph<span>IA</span> Portal</h1>
<p class="sub">Serveur de test local. SophIA doit pointer sur cette adresse (voir keyes/portal/TESTER.md).</p>
<section><h3>Scénario</h3>
<label><input type="radio" name="mode" value="ok"> Normal</label>
<label><input type="radio" name="mode" value="unauthorized"> Clé refusée (401)</label>
<label><input type="radio" name="mode" value="forbidden"> Accès retiré (403)</label>
<label><input type="radio" name="mode" value="down"> Portal en panne (503)</label>
<p><label><input type="checkbox" id="dev"> L'utilisateur a le droit DEV (voit les agents en développement)</label></p>
</section>
<section><h3>Agents servis</h3>
<p>Modifiez le JSON (ajout, suppression, <code>status</code> PUBLISHED ou DEV, <code>required</code>), puis enregistrez.</p>
<textarea id="agents"></textarea><button id="save">Enregistrer les agents</button><span id="msg"></span></section>
<section><h3>Configuration SophIA (relue à chaque démarrage)</h3>
<p>Consignes (<code>instructions</code>, Markdown) et permissions (<code>permissions</code>) envoyées à SophIA. Enregistré dans config.json.</p>
<textarea id="config"></textarea><button id="saveConfig">Enregistrer la configuration</button><span id="msgConfig"></span></section>
<section><h3>Skills servis</h3><p>Dossier de skills du serveur (un sous-dossier par skill).</p><pre id="skills"></pre></section>
<section><h3>Dernières requêtes reçues</h3><pre id="log"></pre></section>
<script>
const post=(path,body)=>fetch(path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)})
async function load(full){const r=await (await fetch("/admin/state")).json()
 document.querySelectorAll("input[name=mode]").forEach(i=>i.checked=i.value===r.state.mode)
 document.getElementById("dev").checked=r.state.devRight
 if(full)document.getElementById("agents").value=JSON.stringify(r.agents,null,2)
 if(full)document.getElementById("config").value=JSON.stringify(r.config,null,2)
 document.getElementById("skills").textContent=r.skills.map(s=>s.name+"  ("+s.files.length+" fichiers, empreinte "+s.digest+")").join("\\n")||"(aucun)"
 document.getElementById("log").textContent=r.log.join("\\n")||"(aucune)"}
document.querySelectorAll("input[name=mode]").forEach(i=>i.onchange=()=>post("/admin/state",{mode:i.value}))
document.getElementById("dev").onchange=e=>post("/admin/state",{devRight:e.target.checked})
document.getElementById("save").onclick=async()=>{const m=document.getElementById("msg")
 try{const r=await post("/admin/agents",JSON.parse(document.getElementById("agents").value));m.textContent=r.ok?"Enregistré.":"Refusé: "+(await r.json()).message}
 catch(e){m.textContent="JSON invalide: "+e.message}}
document.getElementById("saveConfig").onclick=async()=>{const m=document.getElementById("msgConfig")
 try{const r=await post("/admin/config",JSON.parse(document.getElementById("config").value));m.textContent=r.ok?"Enregistré. Cliquer Actualiser dans SophIA ou la relancer.":"Refusé: "+(await r.json()).message}
 catch(e){m.textContent="JSON invalide: "+e.message}}
load(true);setInterval(()=>load(false),3000)
</script></body></html>"""

if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 4010
    if len(sys.argv) > 2:
        SKILLS_DIR = os.path.abspath(os.path.expanduser(sys.argv[2]))
    names = [s["name"] for s in load_skills()]
    print("Faux Sophia Portal: http://localhost:%d/  (Ctrl+C pour arrêter)" % port)
    print("Skills (%s): %s" % (SKILLS_DIR, ", ".join(names) or "aucun"))
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
