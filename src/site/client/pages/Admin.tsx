import { Tabs } from "../components/Tabs.js";
import { Page, PageHeader } from "../components/Window.js";
import { useMe } from "../hooks/useMe.js";
import { useTitle } from "../hooks/usePage.js";
import { useLocation } from "../router.js";
import { ActProvider } from "./admin/act.js";
import { AcessoTab } from "./admin/Acesso.js";
import { AvisosTab } from "./admin/Avisos.js";
import { EventosTab } from "./admin/Eventos.js";
import { HistoricoTab } from "./admin/Historico.js";
import { InicioTab } from "./admin/Inicio.js";
import { JogadoresTab } from "./admin/Jogadores.js";
import { ServidorTab } from "./admin/Servidor.js";
import NaoEncontrado from "./NaoEncontrado.js";

const TABS = [
  { id: "inicio", label: "Início", href: "/admin" },
  { id: "jogadores", label: "Jogadores", href: "/admin?aba=jogadores" },
  { id: "acesso", label: "Acesso", href: "/admin?aba=acesso" },
  { id: "avisos", label: "Avisos e presentes", href: "/admin?aba=avisos" },
  { id: "eventos", label: "Mystery Gift", href: "/admin?aba=eventos" },
  { id: "servidor", label: "Servidor", href: "/admin?aba=servidor" },
  { id: "historico", label: "Histórico", href: "/admin?aba=historico" },
];

/** O painel dos donos do bot: só existe para eles (o site responde 404 para o resto e o bot confere cada pedido). */
export default function Admin() {
  const me = useMe();
  const { search } = useLocation();
  useTitle(me?.dono ? "Painel" : undefined);
  if (!me) return null;
  if (!me.dono) return <NaoEncontrado />;
  const tab = TABS.find((entry) => entry.id === search.get("aba"))?.id ?? "inicio";
  return (
    <Page>
      <PageHeader title="Painel">Tudo o que você faz aqui passa pelo bot e fica no Histórico.</PageHeader>
      <ActProvider>
        <Tabs label="Painel" value={tab} items={TABS} className="mb-5" />
        {tab === "jogadores" ? <JogadoresTab id={search.get("id") ?? ""} /> : tab === "acesso" ? <AcessoTab /> : tab === "avisos" ? <AvisosTab para={search.get("para") ?? ""} /> : tab === "eventos" ? <EventosTab id={search.get("id") ?? ""} /> : tab === "servidor" ? <ServidorTab id={search.get("id") ?? ""} /> : tab === "historico" ? <HistoricoTab /> : <InicioTab />}
      </ActProvider>
    </Page>
  );
}
