import { ButtonLink } from "../components/Button.js";
import { EmptyState } from "../components/EmptyState.js";
import { Page } from "../components/Window.js";
import { useTitle } from "../hooks/usePage.js";

export default function NaoEncontrado() {
  useTitle("Não encontrado");
  return (
    <Page>
      <EmptyState
        title="Página não encontrada"
        art={<img className="px size-24" src="/img/pokemon/psyduck/front.png?v=2" alt="" width={96} height={96} />}
        action={
          <ButtonLink href="/" icon="house">
            Voltar ao início
          </ButtonLink>
        }
      >
        Esse endereço não existe. Tente a busca no topo da página.
      </EmptyState>
    </Page>
  );
}
