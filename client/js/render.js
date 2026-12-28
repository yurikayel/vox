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

export {
  renderComposerStrip,
  renderInlineComposer,
  getPostFeedLayout,
  formatPostMarkdown,
  commentsPanelId,
  renderInlineReplyItem,
  renderCommentList,
  renderPostComments,
  renderPostOwnerMenu,
  renderQuarantineAction,
  renderPostTextHtml,
  renderFrameContentHtml,
  renderPostFrame,
  renderPostItem,
  renderStoriesStrip,
  renderFeedTabsBar,
  renderExternalFeedManagerHtml,
  renderFeed,
} from "./render/feed.js";

export { renderTopic, renderTopicDetailText } from "./render/topic.js";

// A comunidade (`render/community.js`, exceto `renderHome` importado direto em `app/screens-home.js`), a proposta (`render/proposal.js`), o Perfil, as telas de compor (`render/profile*.js`), as Redes Vinculadas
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
  renderZapModal,
  closeZapModal,
  postEditInitialText,
  renderPostEditModal,
  closePostEditModal,
} from "./render/oauth-modals.js";

export { renderTagFeed, renderPolisReportHtml } from "./render/tag-polis.js";


export { renderVoteDashboard } from "./render/vote.js";
