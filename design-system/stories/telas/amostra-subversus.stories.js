/**
 * @file Amostra de pele do subVersus (escura e lúdica): mesmos tokens, componentes e alvos da Praça, outro registro.
 * A faixa de cima deixa a fronteira visível, com a saída de volta à Praça em texto. Textos de exemplo; marcação da galeria.
 */
import { anexarRelatorioAlvos } from "../_lib.js";

export default { title: "Telas/subVersus (amostra)", parameters: { layout: "fullscreen" } };

const ESCURO = { tema: "escuro", viewport: { value: "mobile390" } };

/** Entrada da mesa: faixa de fronteira, próxima sessão em destaque, atalhos de jogo com rótulo e alvo de 44 px. */
export const MesaDaQuinta = {
  globals: ESCURO,
  render: () => `<main class="ds-am-tela ds-am-sv">
    <div class="ds-am-sv-faixa"><span>Você está no subVersus</span><a href="#">Voltar à Praça</a></div>
    <h1 class="ds-am-titulo">A taverna abre quinta, 19h</h1>
    <p class="ds-am-resumo">Mesa de Tormenta20 da Vila Nova. Quatro cadeiras ocupadas, uma livre.</p>
    <ul class="ds-am-lista">
      <li class="ds-am-cartao ds-am-cartao--destaque">
        <span class="ds-am-cartao-tipo">Sua ficha</span>
        <h2>Mirela, a Arcanista</h2>
        <p>Nível 3 · pronta para a sessão.</p>
        <a class="ds-am-btn" href="#">Entrar na mesa</a>
      </li>
      <li class="ds-am-cartao">
        <span class="ds-am-cartao-tipo">Dados</span>
        <h2>Rolar antes de sentar</h2>
        <div class="ds-am-dados" role="group" aria-label="Dados">
          <button type="button" class="ds-am-btn ds-am-btn--secundario">d6</button>
          <button type="button" class="ds-am-btn ds-am-btn--secundario">d8</button>
          <button type="button" class="ds-am-btn ds-am-btn--secundario">d12</button>
          <button type="button" class="ds-am-btn ds-am-btn--secundario">d20</button>
        </div>
      </li>
    </ul>
    <p class="ds-am-offline">Aqui as pessoas interpretam personagens. Na Praça, falam elas mesmas.</p>
  </main>`,
  play: ({ canvasElement }) => anexarRelatorioAlvos(canvasElement),
};
