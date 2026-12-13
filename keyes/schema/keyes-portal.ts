// Contrat RPC entre le moteur (plugins du Sophia Portal) et l'écran de réglages SophIA.
// Fichier ajouté par le fork KEYES (keyes/schema/), copié par keyes/apply.ts dans packages/schema/src/.
export * as KeyesPortalRpc from "./keyes-portal.js"

import { Schema } from "effect"
import { Rpc } from "./rpc.js"
import { optional } from "./schema.js"

export const Status = Schema.Literals(["PUBLISHED", "DEV"])

export const Entry = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  description: optional(Schema.String),
  /** Le Portal impose cet élément: l'utilisateur ne peut pas le désactiver. */
  required: Schema.Boolean,
  /** `DEV`: en cours de développement (visible seulement en mode DEV). Absent: publié. */
  status: optional(Status),
  enabled: Schema.Boolean,
})

export const Catalog = Schema.Struct({
  /** `portal`: réponse à jour. `cache`: dernier catalogue connu (Portal injoignable). `none`: rien de disponible. */
  source: Schema.Literals(["portal", "cache", "none"]),
  status: Status,
  items: Schema.Array(Entry),
})

export const Portal = Schema.Struct({
  /** Adresse utilisée. */
  url: Schema.String,
  /** Adresse par défaut de l'application (embarquée). */
  defaultUrl: Schema.String,
  /** Agents et skills en développement inclus (mode DEV). */
  dev: Schema.Boolean,
})

export const Definition = Rpc.define({
  id: "keyes.portal",
  methods: {
    catalog: {
      input: Schema.toStandardSchemaV1(Schema.Struct({})),
      output: Schema.toStandardSchemaV1(Schema.Struct({
          portal: Portal,
          agents: Catalog,
          skills: Catalog,
          builtin: Schema.Array(Entry),
          /** Skills trouvés sur le poste hors du Portal, avec leur dossier. */
          local: Schema.Array(Schema.Struct({ ...Entry.fields, path: Schema.String })),
        })),
    },
    setEnabled: {
      input: Schema.toStandardSchemaV1(
        Schema.Struct({ kind: Schema.Literals(["agent", "skill"]), id: Schema.String, enabled: Schema.Boolean }),
      ),
      output: Schema.toStandardSchemaV1(Schema.Struct({ ok: Schema.Boolean })),
    },
    refresh: {
      input: Schema.toStandardSchemaV1(Schema.Struct({})),
      output: Schema.toStandardSchemaV1(Schema.Struct({ ok: Schema.Boolean })),
    },
    setPortal: {
      input: Schema.toStandardSchemaV1(Schema.Struct({ url: Schema.String, dev: Schema.Boolean })),
      output: Schema.toStandardSchemaV1(
        Schema.Struct({ ok: Schema.Boolean, error: optional(Schema.Literals(["invalid-url", "failed"])) }),
      ),
    },
  },
  events: {
    changed: { schema: Schema.toStandardSchemaV1(Schema.Struct({})) },
  },
})
