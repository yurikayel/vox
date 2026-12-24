/**
 * @module chat-bridge
 * Ponte cívica sem servidor central para Slack & Discord:
 * 1) Detecção automática de URLs de Webhook (Discord Rich Embeds / Slack Block Kit / Genérico)
 * 2) Formatação de Posts, Propostas de Governança (com diff e placar) e Ofertas da Feira
 * 3) Gerador de resumo copia-e-cola (/vox-resumo) para canais sem permissão de webhook
 * 4) Cápsula de Memória Anti-90-dias: conversor de transcrições do Slack/Discord em Ata Markdown
 */

function clip(str, max = 280) {
  const s = String(str || "").trim();
  if (!s) return "";
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/**
 * Tira a repetição quando o corpo começa pelo título: na Ágora o título é a primeira linha, cortada em 120 caracteres.
 * Primeira linha igual ao título sai do corpo; título que é só o começo da frase sai, e fica o texto inteiro.
 * @param {{title?: string, body?: string}} post Título e corpo como estão no post.
 * @returns {{title: string, body: string}} Título e corpo sem trecho repetido.
 */
export function withoutRepeatedTitle({ title, body }) {
  const flat = (text) => text.replace(/\s+/g, " ").trim();
  const head = flat(String(title || ""));
  const text = String(body || "").trim();
  if (!head || !text) return { title: head, body: text };
  const [firstLine] = text.split(/\r?\n/, 1);
  if (flat(firstLine) === head) return { title: head, body: text.slice(firstLine.length).trim() };
  const rest = flat(text).startsWith(head) ? flat(text).slice(head.length) : null;
  const repeated = rest !== null && (head.length >= 100 || !/^[\p{L}\p{N}]/u.test(rest));
  return { title: repeated ? "" : head, body: text };
}

/**
 * Detecta a plataforma de webhook a partir da URL informada.
 * @param {string} [url=""] URL do webhook.
 * @returns {"discord"|"slack"|"generic"} Plataforma identificada.
 */
export function detectWebhookPlatform(url = "") {
  const u = String(url || "").trim().toLowerCase();
  if (!u) return "generic";
  if (
    u.includes("discord.com/api/webhooks/") ||
    u.includes("discordapp.com/api/webhooks/")
  ) {
    return "discord";
  }
  if (u.includes("hooks.slack.com/services/")) {
    return "slack";
  }
  return "generic";
}

/**
 * Descobre o tipo do conteúdo (proposta, anúncio ou tópico) pelo corpo.
 * @param {object} [payload={}] Conteúdo
 * @returns {string} Tipo.
 */
function resolveKind(payload = {}) {
  const k = String(payload.kind || payload.contentType || payload.type || "").toLowerCase();
  if (k.includes("proposal") || payload.diffText != null || payload.tally != null) return "proposal";
  if (k.includes("listing") || payload.priceLabel || payload.contactPix) return "listing";
  return "topic";
}

const PROPOSAL_STATUS_CONFIG = {
  merged: { color: 0x16a34a, label: "🟣 Aprovada" },
  rejected: { color: 0xdc2626, label: "🔴 Rejeitada" },
  open: { color: 0x2b5fb8, label: "🟢 Em votação" },
};

/**
 * Formata o placar de uma proposta.
 * @param {object} tally Placar
 * @returns {string} Texto do placar.
 */
function formatProposalTally(tally) {
  if (!tally || tally.yes == null) {
    return "Ainda sem apuração";
  }
  return `🟢 Sim: ${tally.yes || 0} · 🔴 Não: ${tally.no || 0} · ⚪ Abst: ${tally.abstain || 0}`;
}

/**
 * Monta o embed do Discord para uma proposta.
 * @param {object} p Proposta
 * @returns {object} Embed.
 */
function buildDiscordProposalEmbed(p) {
  const rawState = p.state || (p.tally && p.tally.state) || "open";
  const state = String(rawState).toLowerCase();
  const cfg = PROPOSAL_STATUS_CONFIG[state] || PROPOSAL_STATUS_CONFIG.open;
  const diffSnippet = p.diffText ? `\n\n\`\`\`diff\n${clip(p.diffText, 600)}\n\`\`\`` : "";
  const tallyStr = formatProposalTally(p.tally);

  return {
    title: clip(`🗳️ ${p.title || "Proposta de Governança"}`, 240),
    url: p.canonicalUrl || undefined,
    description: `${clip(p.body || "", 400)}${diffSnippet}`.trim(),
    color: cfg.color,
    fields: [
      { name: "Comunidade", value: p.communityId || "geral", inline: true },
      { name: "Status", value: cfg.label, inline: true },
      { name: "Apuração", value: tallyStr, inline: false },
    ],
    footer: { text: "Vox" },
  };
}

/**
 * Monta o embed do Discord para um anúncio de feira.
 * @param {object} p Anúncio
 * @returns {object} Embed.
 */
function buildDiscordListingEmbed(p) {
  const fields = [{ name: "Comunidade", value: p.communityId || "feira", inline: true }];
  if (p.priceLabel) fields.push({ name: "Preço", value: String(p.priceLabel), inline: true });
  if (p.locationLabel) fields.push({ name: "Local", value: String(p.locationLabel), inline: true });
  if (p.contactPix) fields.push({ name: "Chave Pix", value: `\`${p.contactPix}\``, inline: false });
  return {
    title: clip(`🛒 ${p.title || "Oferta na Feira"}`, 240),
    url: p.canonicalUrl || undefined,
    description: clip(p.body || "", 500),
    color: 0xf59e0b,
    fields,
    footer: { text: "Vox" },
  };
}

/**
 * Monta o embed do Discord para um tópico.
 * @param {object} p Tópico
 * @returns {object} Embed.
 */
function buildDiscordTopicEmbed(p) {
  const { title, body } = withoutRepeatedTitle(p);
  const embed = {
    title: clip(title, 240) || undefined,
    url: p.canonicalUrl || undefined,
    description: clip(body, 600),
    color: 0x2b5fb8,
    fields: p.communityId ? [{ name: "Comunidade", value: String(p.communityId), inline: true }] : [],
    footer: { text: "Vox" },
  };
  if (p.image && /^https?:\/\//i.test(p.image)) {
    embed.thumbnail = { url: p.image };
  }
  return embed;
}

/**
 * Formata um payload da Vox como Rich Embed para webhook do Discord.
 * @param {object} [payload={}] Dados do tópico, proposta ou oferta.
 * @returns {{ username: string, content: string, embeds: object[] }} Corpo pronto para POST no Discord.
 */
export function formatDiscordWebhookPayload(payload = {}) {
  const kind = resolveKind(payload);
  const embed =
    kind === "proposal"
      ? buildDiscordProposalEmbed(payload)
      : kind === "listing"
        ? buildDiscordListingEmbed(payload)
        : buildDiscordTopicEmbed(payload);
  const linkLine = payload.canonicalUrl ? `🔗 ${payload.canonicalUrl}` : "";
  return {
    username: "Vox",
    content: linkLine,
    embeds: [embed],
  };
}

/**
 * Monta os blocos extras do Slack conforme o tipo.
 * @param {object} payload Conteúdo
 * @param {string} kind Tipo
 * @returns {object[]} Blocos.
 */
function buildSlackExtraBlocks(payload, kind) {
  const blocks = [];
  if (kind === "proposal" && payload.diffText) {
    blocks.push({
      type: "section",
      text: { type: "mrkdwn", text: `*Patch proposto (Diff):*\n\`\`\`${clip(payload.diffText, 500)}\`\`\`` },
    });
  }
  if (kind === "proposal" && payload.tally?.yes != null) {
    const t = payload.tally;
    blocks.push({
      type: "context",
      elements: [{ type: "mrkdwn", text: `📊 *Placar:* 🟢 Sim: ${t.yes || 0} · 🔴 Não: ${t.no || 0} · ⚪ Abst: ${t.abstain || 0}` }],
    });
  }
  if (kind === "listing" && (payload.priceLabel || payload.contactPix)) {
    const meta = [
      payload.priceLabel ? `*Preço:* ${payload.priceLabel}` : "",
      payload.contactPix ? `*Pix:* \`${payload.contactPix}\`` : "",
    ].filter(Boolean).join(" · ");
    blocks.push({ type: "context", elements: [{ type: "mrkdwn", text: `🛒 ${meta}` }] });
  }
  return blocks;
}

/**
 * Formata um payload da Vox em Block Kit para webhook do Slack.
 * @param {object} [payload={}] Dados do tópico, proposta ou oferta.
 * @returns {{ text: string, blocks: object[] }} Corpo pronto para POST no Slack.
 */
export function formatSlackWebhookPayload(payload = {}) {
  const kind = resolveKind(payload);
  const prefix = kind === "proposal" ? "🗳️ Proposta:" : kind === "listing" ? "🛒 Oferta:" : "";
  const { title, body } = withoutRepeatedTitle(payload);
  const headText = clip(`${prefix} ${title}`, 140);
  const bodyText = clip(body, 600);
  const url = String(payload.canonicalUrl || "").trim();
  const blocks = headText ? [{ type: "header", text: { type: "plain_text", text: headText, emoji: true } }] : [];
  if (bodyText) {
    blocks.push({ type: "section", text: { type: "mrkdwn", text: bodyText } });
  }
  blocks.push(...buildSlackExtraBlocks(payload, kind));
  if (url) {
    blocks.push({
      type: "context",
      elements: [{ type: "mrkdwn", text: `🔗 *Vox* (${payload.communityId || "geral"}): <${url}|Abrir na Vox →>` }],
    });
  }
  return {
    text: [headText || clip(body, 140), url].filter(Boolean).join(" — "),
    blocks,
  };
}

/**
 * Adapta o payload da Vox ao formato nativo exigido pela URL do webhook.
 * @param {string} url URL de destino do webhook.
 * @param {object} payload Payload genérico da Vox.
 * @returns {object} Payload adaptado para Discord, Slack ou genérico.
 */
export function adaptWebhookPayloadForUrl(url, payload) {
  const platform = detectWebhookPlatform(url);
  if (platform === "discord") return formatDiscordWebhookPayload(payload);
  if (platform === "slack") return formatSlackWebhookPayload(payload);
  return payload;
}

/**
 * Monta as linhas de resumo de uma proposta.
 * @param {object} payload Proposta
 * @param {Function} bold Aplica negrito do app de destino
 * @returns {string[]} Linhas.
 */
function buildProposalSummaryLines(payload, bold) {
  const lines = [];
  if (payload.diffText) {
    lines.push(`\`\`\`diff\n${clip(payload.diffText, 400)}\n\`\`\``);
  }
  if (payload.tally && payload.tally.yes != null) {
    const t = payload.tally;
    lines.push(`📊 ${bold}Placar (1 membro = 1 voto):${bold} 🟢 Sim: ${t.yes} · 🔴 Não: ${t.no} · ⚪ Abst: ${t.abstain}`);
  }
  return lines;
}

/**
 * Monta as linhas de resumo de um anúncio.
 * @param {object} payload Anúncio
 * @returns {string[]} Linhas.
 */
function buildListingSummaryLines(payload) {
  if (!payload.priceLabel && !payload.contactPix) return [];
  const parts = [];
  if (payload.priceLabel) parts.push(`💰 ${payload.priceLabel}`);
  if (payload.contactPix) parts.push(`⚡ Pix: \`${payload.contactPix}\``);
  return [parts.join(" · ")];
}

/**
 * Gera resumo copia-e-cola em Markdown para canais de chat externos.
 * @param {object} [payload={}] Dados do tópico, proposta ou oferta.
 * @param {{ format?: "discord"|"slack" }} [options] Formato de marcação.
 * @returns {string} Resumo formatado para colar no chat.
 */
export function buildChatSummaryCopy(payload = {}, { format = "discord" } = {}) {
  const kind = resolveKind(payload);
  const bold = format === "slack" ? "*" : "**";
  const icon = kind === "proposal" ? "🗳️" : kind === "listing" ? "🛒" : "";
  const title = payload.title ? `${bold}${payload.title}${bold}` : "";
  const comm = payload.communityId ? ` · \`#${payload.communityId}\`` : "";
  const lines = [`${icon} ${title}${comm}`.trim()].filter(Boolean);
  if (payload.body) lines.push(clip(payload.body, 320));

  if (kind === "proposal") {
    lines.push(...buildProposalSummaryLines(payload, bold));
  } else if (kind === "listing") {
    lines.push(...buildListingSummaryLines(payload));
  }

  if (payload.canonicalUrl) lines.push(`🔗 ${payload.canonicalUrl}`);
  return lines.join("\n\n");
}

/**
 * Reconhece uma linha de cabeçalho de transcrição (Discord, Slack ou WhatsApp).
 * @param {string} line Linha
 * @returns {object|null} Autor, hora e texto na mesma linha, ou `null`.
 */
function matchTranscriptHeaderLine(line) {
  // Discord: "Nome — Hoje às 14:32" ou "Nome - 28/10/2026 14:32"
  const discordMatch = line.match(/^([^—\-:\[\]]{1,42}?)\s*[—–-]\s*(?:Hoje às\s*|Ontem às\s*|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\s*)?(\d{1,2}:\d{2})\s*$/i);
  if (discordMatch) return { author: discordMatch[1].trim(), time: discordMatch[2], inlineText: "" };
  // Slack: "Nome  14:32" ou "Nome [14:32]"
  const slackMatch = line.match(/^([^:\[\]]{1,42}?)(?:\s{2,}|\s+\[)(\d{1,2}:\d{2})\]?\s*$/);
  if (slackMatch) return { author: slackMatch[1].trim(), time: slackMatch[2], inlineText: "" };
  // Inline: "[14:32] Nome: mensagem" ou "Nome (14:32): mensagem"
  const bracketInline = line.match(/^(?:\[(\d{1,2}:\d{2})\]\s*)?([A-Za-zÀ-ÿ0-9_.@\s-]{1,36}?)(?:\s*\((\d{1,2}:\d{2})\))?:\s+(.+)$/);
  if (bracketInline && !/^https?$/i.test(bracketInline[2].trim())) {
    return {
      author: bracketInline[2].trim(),
      time: bracketInline[1] || bracketInline[3] || "",
      inlineText: bracketInline[4].trim(),
    };
  }
  return null;
}

/**
 * Agrupa as linhas de uma transcrição em entradas por autor.
 * @param {string[]} lines Linhas
 * @returns {object[]} Entradas.
 */
function collectTranscriptEntries(lines) {
  const entries = [];
  let current = null;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const hdr = matchTranscriptHeaderLine(line);
    if (hdr) {
      if (current && current.text) entries.push(current);
      current = { author: hdr.author, time: hdr.time, text: hdr.inlineText };
    } else if (current) {
      current.text = current.text ? `${current.text}\n  ${line}` : line;
    } else {
      current = { author: "Participante", time: "", text: line };
    }
  }
  if (current && current.text) entries.push(current);
  return entries;
}

/**
 * Converte transcrição bruta do Slack/Discord em ata comunitária Markdown.
 * @param {string} [rawTranscript=""] Texto copiado da conversa.
 * @returns {{ markdown: string, messageCount: number, participants: string[], suggestedTitle: string }} Ata estruturada.
 */
export function parseChatTranscriptToMarkdown(rawTranscript = "") {
  const raw = String(rawTranscript || "").trim();
  if (!raw) return { markdown: "", messageCount: 0, participants: [], suggestedTitle: "" };
  const lines = raw.split(/\r?\n/);
  const entries = collectTranscriptEntries(lines);
  const participants = [...new Set(entries.map((e) => e.author).filter(Boolean))];
  const header = `> 📋 **Ata importada para memória comunitária na Vox** (${entries.length} ${entries.length === 1 ? "intervenção" : "intervenções"} · Participantes: ${participants.join(", ") || "Coletivo"})`;
  const bodyLines = entries.map((e) => {
    const timeTag = e.time ? ` *(${e.time})*` : "";
    return `- **${e.author}**${timeTag}: ${e.text}`;
  });
  const dateStr = new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  return {
    markdown: `${header}\n\n${bodyLines.join("\n")}`,
    messageCount: entries.length,
    participants,
    suggestedTitle: `Ata do Coletivo (${dateStr}) — ${participants.slice(0, 3).join(", ")}`,
  };
}
