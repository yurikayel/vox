/**
 * @file Telas de consulta e resolução de rotas (busca de handle e consulta Pix).
 * @module app/profile-screen-lookups
 */

import * as gql from "../graphql.js";
import * as render from "../render.js";
import { renderHandleConflict, renderPixLookup, renderProfileGridNotFound } from "../render/profile.js";
import * as mock from "../mock.js";
import * as handles from "../handles.js";
import * as localAccount from "../identity/index.js";
import * as pixKeyHelper from "../pix-key.js";
import { getActiveUser, makeShellProps } from "./context.js";
import { getRouteScope, routeLeft } from "./navigation.js";

/**
 * Mostra o resultado da busca por handle ou volta para a Ágora quando é um `vox-` sem dono.
 *
 * @param {HTMLElement} main Raiz da tela.
 * @param {string} slug Handle buscado.
 * @param {object|null} result Resultado da busca.
 */
function renderHandleLookupResult(main, slug, result) {
  if (!result || !result.primaryOwner) {
    if (/^vox-[a-z0-9]+$/i.test(slug)) {
      location.hash = "#/";
      return;
    }
    main.innerHTML = "";
    renderProfileGridNotFound(main, {
      handle: slug,
      bodyHtml: `<div class="empty"><p>Nenhum endereço encontrado para o perfil <code>@${render.escapeHtml(slug)}</code>.</p></div>`,
      actionsHtml: `<a class="btn btn-outline" href="#/">Voltar ao início</a>`,
    });
    return;
  }
  if (result.isConflict) {
    main.innerHTML = "";
    renderHandleConflict(main, slug, result.claimants);
    return;
  }
  location.hash = `#/u/${encodeURIComponent(result.primaryOwner)}`;
}

/**
 * Busca perfil por handle e redireciona ou renderiza erro/conflito. O escopo da rota é capturado antes do 1º `await` e
 * conferido depois de cada espera: quem já foi para outra rota não tem a tela desenhada por cima e, principalmente, não é
 * redirecionado à força (`location.hash`) de uma busca que ele já deixou.
 *
 * @param {unknown} rawSlug Slug ou handle a ser consultado.
 * @returns {Promise<void>}
 */
export async function showHandleLookup(rawSlug) {
  const scope = getRouteScope();
  const user = await getActiveUser();
  if (routeLeft(scope)) return;
  const slug = handles.normalizeSlug(rawSlug);
  const main = render.renderShell(makeShellProps(user, "profile", `@${slug || "handle"}`));
  render.renderLoading(main, `Buscando perfil de @${slug}…`);

  const validation = handles.validateSlug(slug);
  if (!validation.valid) {
    main.innerHTML = "";
    render.renderError(main, `Handle inválido: ${validation.error}`);
    return;
  }

  const result = await gql.fetchHandle(slug);
  if (routeLeft(scope)) return;
  renderHandleLookupResult(main, slug, result);
}

/**
 * Procura o perfil dono de uma chave Pix, começando pela própria conta.
 *
 * @param {string} cleanQuery Chave buscada.
 * @param {string} myPix Chave Pix da própria conta.
 * @param {string} myRouteId Rota da própria conta.
 * @returns {object|null}
 */
function resolveProfileByPixKey(cleanQuery, myPix, myRouteId) {
  if (myPix && (myPix.toLowerCase() === cleanQuery.toLowerCase() || pixKeyHelper.normalizePixKey(cleanQuery).normalized === myPix)) {
    return {
      routeId: myRouteId,
      name: localAccount.getDisplayName() || "Você",
      handle: "",
      pixKey: myPix,
      pixKeyMasked: pixKeyHelper.maskForDisplay(myPix),
    };
  }
  const mockFound = mock.findMockByPixKey(cleanQuery);
  if (mockFound) {
    return {
      routeId: mockFound.routeId,
      name: mockFound.name,
      handle: mockFound.handle,
      pixKey: mockFound.pixKey,
      pixKeyMasked: pixKeyHelper.maskForDisplay(mockFound.pixKey),
    };
  }
  return null;
}

/**
 * Consulta perfil vinculado a uma chave Pix informada. O escopo da rota é capturado antes do 1º `await` e conferido depois
 * de cada espera: quem já foi para outra rota não tem o casco nem o resultado desenhados por cima da tela nova.
 *
 * @param {unknown} query Chave Pix a ser pesquisada.
 * @returns {Promise<void>}
 */
export async function showPixLookup(query) {
  const scope = getRouteScope();
  const user = await getActiveUser();
  if (routeLeft(scope)) return;
  const main = render.renderShell(makeShellProps(user, "profile", "Consulta Pix"));
  render.renderLoading(main);

  const cleanQuery = String(query || "").trim();
  const myPix = pixKeyHelper.storedPixValue(localAccount.getPixKey());
  const myRouteId = await localAccount.getRouteId();
  if (routeLeft(scope)) return;
  const foundProfile = resolveProfileByPixKey(cleanQuery, myPix, myRouteId);

  main.innerHTML = "";
  renderPixLookup(main, query, foundProfile);
}
