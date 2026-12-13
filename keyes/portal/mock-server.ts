#!/usr/bin/env bun
// Mock du Sophia Portal pour tester les plugins sans le vrai service. Contrat: keyes/portal/API.md.
// Usage: MOCK_KEY=une-cle [MOCK_DEV=1] bun keyes/portal/mock-server.ts [port]   (port 4010 par défaut)
// Test: curl -H "Authorization: Bearer une-cle" "http://localhost:4010/api/agents?status=PUBLISHED"
const key = process.env.MOCK_KEY
if (!key) throw new Error("Définir MOCK_KEY (valeur quelconque, jamais une vraie clé).")

const agents = [
  {
    id: "assistant", name: "Assistant", description: "Assistant généraliste SophIA", version: 1, status: "PUBLISHED",
    mode: "primary", required: true, color: "#FF6300",
    system: "Tu es SophIA, l'assistant de KEYES. Réponds en français, de façon concise.",
  },
  {
    id: "finance", name: "Finance", description: "Analyse financière (Portal)", version: 2, status: "PUBLISHED",
    mode: "primary", color: "#FF6300",
    system: "Tu es un analyste Finance. N'invente jamais un chiffre, cite la feuille et la cellule.",
    permissions: [{ action: "shell", resource: "*", effect: "deny" }, { action: "edit", resource: "*", effect: "allow" }],
  },
  {
    id: "rh", name: "RH", description: "Assistant RH (Portal)", version: 1, status: "PUBLISHED", mode: "primary",
    system: "Tu es un assistant RH. Les données du personnel sont strictement confidentielles.",
  },
  {
    id: "agent-test", name: "Agent test", description: "Agent en développement", version: 1, status: "DEV", mode: "primary",
    system: "Agent de test, ne pas utiliser en production.",
  },
]

const skills = [
  {
    id: "cloture-mensuelle", name: "Clôture mensuelle", description: "Check-list de clôture comptable", digest: "v1",
    files: ["reference/calendrier.md"], status: "PUBLISHED",
  },
]
const details: Record<string, { content: string; files: Record<string, string> }> = {
  "cloture-mensuelle": {
    content: "# Clôture mensuelle\n\nSuivre le calendrier de `reference/calendrier.md`.\n",
    files: { "reference/calendrier.md": Buffer.from("J+1: écritures de paie\nJ+3: rapprochements bancaires\n").toString("base64") },
  },
}

Bun.serve({
  port: Number(process.argv[2] ?? 4010),
  fetch(request) {
    const url = new URL(request.url)
    if (request.headers.get("authorization") !== `Bearer ${key}`)
      return Response.json({ message: "Unauthorized", statusCode: 401 }, { status: 401 })
    // Contrat: `status` accepte une liste (PUBLISHED,DEV). Les éléments DEV ne sont renvoyés qu'aux utilisateurs autorisés
    // (ici MOCK_DEV=1); sinon ils sont omis sans erreur, pour que le mode DEV ne casse jamais les agents publiés.
    const wanted = (url.searchParams.get("status") ?? "PUBLISHED").split(",")
    const allowed = (item: { status: string }) => wanted.includes(item.status) && (item.status !== "DEV" || process.env.MOCK_DEV === "1")
    if (url.pathname === "/api/agents") return Response.json({ items: agents.filter(allowed) })
    if (url.pathname === "/api/skills") return Response.json({ items: skills.filter(allowed) })
    const detail = url.pathname.match(/^\/api\/skills\/([^/]+)$/)
    if (detail && details[detail[1]]) return Response.json(details[detail[1]])
    return Response.json({ message: "Not Found", statusCode: 404 }, { status: 404 })
  },
})
console.log("Mock Sophia Portal sur le port", process.argv[2] ?? 4010)
