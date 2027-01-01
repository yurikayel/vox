/** @file Barrel re-export of Vox client render API (split under ./render/). */
export {
  escapeHtml,
  shortId,
  resolvePostAuthorLabels,
  getCommunityColor,
  formatTimeAgo,
  formatAbsoluteDate,
  formatAbsoluteDateTime,
  formatIsoTimestamp,
  postTimeParts,
  renderPostAuthorMetaLines,
  renderAvatarHtml,
} from "./render/util.js";

export {
  renderNetworkChip,
  renderFeedNav,
  updateTopBarSync,
  renderShell,
  renderLoading,
  renderError,
  renderDemoBanner,
  renderDemoModeBanner,
  renderOpsNotice,
  renderGatewayBanner,
  pointSkipLink,
} from "./render/shell.js";

export { renderComposerStrip, renderInlineComposer } from "./render/feed-composer.js";
export { formatPostMarkdown, commentsPanelId, renderInlineReplyItem, renderCommentList, renderPostComments } from "./render/feed-comments.js";
export { renderQuarantineAction, renderPostOwnerMenu } from "./render/feed-post-toolbar.js";
export { getPostFeedLayout } from "./render/feed-post-media.js";
export { renderPostTextHtml, renderFrameContentHtml, renderPostFrame, renderPostItem } from "./render/feed-post-item.js";
export { renderStoriesStrip, renderFeedTabsBar, renderExternalFeedManagerHtml, renderFeed } from "./render/feed-chrome.js";

// A comunidade (`render/community.js`, exceto `renderHome` importado direto em `app/screens-home.js`), o tópico (`render/topic.js`), a votação (`render/vote.js`), a proposta (`render/proposal.js`), o Perfil, as telas de compor (`render/profile*.js`), as Redes Vinculadas
// (`render/linked-accounts-ui.js`), as DMs (`render/dm.js`) e o Status (`render/status.js`) não passam por aqui: este agregador
// está no boot e essas telas, não (PM-01). Cada tela importa o seu desenho direto.

export {
  renderOAuthEnrich,
  renderEmailKitCardHtml,
  showGenesisStep,
  closeOAuthEnrich,
  resolvePeopleSearchBody,
  renderAddedYouSection,
  renderPeopleSearch,
  renderConnectPreview,
  renderPactModal,
  renderGuardianWaitHtml,
  closePactModal,
  postEditInitialText,
  renderPostEditModal,
  closePostEditModal,
} from "./render/oauth-modals.js";

export { renderTagFeed, renderPolisReportHtml } from "./render/tag-polis.js";
