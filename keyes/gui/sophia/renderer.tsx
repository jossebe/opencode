import { lazy, onCleanup, Suspense } from "solid-js"
import { SettingsPage, type Plugin } from "@opencode/plugin/gui"
import { onIdle } from "@opencode/plugin/gui/builtin"
import type definition from "./index"

const setup: Plugin.Setup<typeof definition> = (ctx) => {
  const servers = ctx.servers
  const Page = lazy(() => import("./page"))

  onCleanup(onIdle(() => void Page.preload()))

  // Le moteur de l'application: c'est lui qui connaît le catalogue du Portal.
  const local = () =>
    servers
      .list()
      .map((id) => servers.get(id))
      .find((server) => server?.builtin)

  ctx.add(SettingsPage, {
    id: "sophia-agents",
    icon: "cube",
    get title() {
      return ctx.t("title")
    },
    get entries() {
      return [
        { id: "sophia-agents", title: ctx.t("title"), keywords: "agents skills portail portal sophia" },
        { id: "sophia-agents-list", title: ctx.t("agents.title"), keywords: "agent finance rh" },
        { id: "sophia-skills-list", title: ctx.t("skills.title"), keywords: "skill competence" },
      ]
    },
    render: () => (
      <Suspense>
        <Page server={local} />
      </Suspense>
    ),
  })
}

export default setup
