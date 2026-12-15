/**
 * @file Leitura do tamanho de uma imagem de mapa direto dos bytes (PNG, JPEG, WebP, GIF), ajuste à faixa do
 * `FloorDoc` mantendo a proporção e checagem do teto de envio, tudo puro e sem decodificar a imagem. No fim, a
 * decodificação com teto de lado e o cache do bitmap do mapa ativo, que a Mesa fecha ao sair do subVersus.
 * @module dungeon/map-image-size
 */
import { MAX_SYNC_BLOB_BYTES } from "./vtt-sync-codec.js";

/** Menor e maior lado aceitos pelo `FloorDoc` (`widthPx`/`heightPx`). */
const MIN_SIDE = 256;
const MAX_SIDE = 8192;
const MIB = 1024 * 1024;

const be16 = (b, i) => (b[i] << 8) | b[i + 1];
const be32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const le16 = (b, i) => b[i] | (b[i + 1] << 8);
const le24 = (b, i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
const ascii = (b, i, n) => String.fromCharCode(...b.subarray(i, i + n));

function readPng(b) {
  if (b.length < 24 || be32(b, 0) !== 0x89504e47 || ascii(b, 12, 4) !== "IHDR") return null;
  return { width: be32(b, 16), height: be32(b, 20) };
}

function readGif(b) {
  if (b.length < 10 || ascii(b, 0, 4) !== "GIF8") return null;
  return { width: le16(b, 6), height: le16(b, 8) };
}

/** Marcadores SOFn que carregam o tamanho (exclui DHT `C4`, JPG `C8` e DAC `CC`). */
const isSof = (m) => m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;

/**
 * Orientation (1 a 8) do EXIF de um segmento APP1: 1 quando o EXIF não tem a marca ou está truncado, `null` quando o
 * segmento nem é EXIF (XMP, por exemplo). `at` é o início do marcador.
 * O cabeçalho TIFF vem depois de "Exif\0\0"; só o primeiro IFD é lido, que é onde a câmera grava a Orientation.
 */
function readExifOrientation(b, at) {
  const t = at + 10; // marcador (2) + tamanho (2) + "Exif\0\0" (6)
  const end = Math.min(b.length, at + 2 + be16(b, at + 2));
  if (ascii(b, at + 4, 6) !== "Exif\0\0") return null;
  if (t + 8 > end) return 1;
  const little = ascii(b, t, 2) === "II";
  if (!little && ascii(b, t, 2) !== "MM") return 1;
  const u16 = (i) => (little ? le16(b, i) : be16(b, i));
  const u32 = (i) => (little ? (le16(b, i) | (le16(b, i + 2) << 16)) >>> 0 : be32(b, i));
  const ifd = t + u32(t + 4);
  for (let n = 0, count = ifd + 2 <= end ? u16(ifd) : 0; n < count && ifd + 2 + n * 12 + 12 <= end; n += 1) {
    const e = ifd + 2 + n * 12;
    if (u16(e) === 0x0112) return u16(e + 8) >= 1 && u16(e + 8) <= 8 ? u16(e + 8) : 1;
  }
  return 1;
}

/** Com a Orientation 5 a 8 o navegador decodifica a imagem girada em 90°: largura e altura trocam. */
const orientedSize = (width, height, orientation) => (orientation >= 5 ? { width: height, height: width } : { width, height });

function readJpeg(b) {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  let orientation = null; // `null` = ainda não houve um APP1 de EXIF; o navegador usa só o primeiro
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker === 0xff) { i += 1; continue; }
    // Só o primeiro APP1 que é EXIF de verdade vale: um XMP (comum em foto editada) não conta e um 2º EXIF não troca o 1º.
    if (marker === 0xe1 && orientation === null) orientation = readExifOrientation(b, i);
    if (isSof(marker)) return orientedSize(be16(b, i + 7), be16(b, i + 5), orientation ?? 1);
    i += 2 + be16(b, i + 2);
  }
  return null;
}

function readWebp(b) {
  if (b.length < 30 || ascii(b, 0, 4) !== "RIFF" || ascii(b, 8, 4) !== "WEBP") return null;
  const kind = ascii(b, 12, 4);
  if (kind === "VP8X") return { width: le24(b, 24) + 1, height: le24(b, 27) + 1 };
  if (kind === "VP8 ") return { width: le16(b, 26) & 0x3fff, height: le16(b, 28) & 0x3fff };
  if (kind === "VP8L" && b[20] === 0x2f) {
    return {
      width: 1 + (b[21] | ((b[22] & 0x3f) << 8)),
      height: 1 + ((b[22] >> 6) | (b[23] << 2) | ((b[24] & 0x0f) << 10)),
    };
  }
  return null;
}

/**
 * Lê largura e altura da imagem pelos bytes do cabeçalho.
 * @param {Uint8Array} bytes Arquivo da imagem.
 * @returns {{ width: number, height: number } | null} Tamanho real, ou `null` se o formato for desconhecido.
 */
export function readImageSize(bytes) {
  if (!(bytes instanceof Uint8Array)) return null;
  const size = readPng(bytes) || readJpeg(bytes) || readWebp(bytes) || readGif(bytes);
  return size && size.width > 0 && size.height > 0 ? size : null;
}

/**
 * Ajusta o tamanho à faixa do `FloorDoc` (256..8192 por lado) mantendo a proporção.
 * @param {number} width Largura real em pixels.
 * @param {number} height Altura real em pixels.
 * @param {number} [max=8192] Maior lado permitido.
 * @returns {{ widthPx: number, heightPx: number }} Tamanho para guardar no piso.
 */
export function fitMapSize(width, height, max = MAX_SIDE) {
  let scale = 1;
  const small = Math.min(width, height);
  if (small < MIN_SIDE) scale = MIN_SIDE / small;
  if (Math.max(width, height) * scale > max) scale = max / Math.max(width, height);
  return { widthPx: Math.max(1, Math.round(width * scale)), heightPx: Math.max(1, Math.round(height * scale)) };
}

/**
 * Decide se a imagem pode ser importada e com que tamanho. Formato desconhecido segue sem tamanho (vale o padrão).
 * @param {Uint8Array} bytes Arquivo da imagem.
 * @returns {{ ok: true, widthPx?: number, heightPx?: number } | { ok: false, reason: string }} Resultado.
 */
export function checkMapUpload(bytes) {
  if (bytes.length > MAX_SYNC_BLOB_BYTES) {
    return { ok: false, reason: `Imagem grande demais: os jogadores não conseguiriam receber (limite de ${MAX_SYNC_BLOB_BYTES / MIB} MiB).` };
  }
  const size = readImageSize(bytes);
  return size ? { ok: true, ...fitMapSize(size.width, size.height) } : { ok: true };
}

/**
 * Texto de aviso depois de salvar o mapa.
 * @param {{ sha256: string, deduplicated: boolean }} saved Resultado do `putBlob`.
 * @returns {string} Aviso para a tela.
 */
export function mapNoticeFor(saved) {
  const short = `${saved.sha256.slice(0, 10)}…`;
  return saved.deduplicated
    ? `Mapa reutilizado sem duplicar disco (SHA-256 ${short}).`
    : `Mapa salvo localmente (SHA-256 ${short}).`;
}

/**
 * Decodifica os bytes numa `ImageBitmap` com o maior lado limitado a `maxSide`. Uma imagem maior que isso é reduzida já na
 * decodificação (mesma proporção), e a memória cai de 256 MiB (mapa 8192×8192) para 64 MiB com o teto de 4096. Imagem menor
 * ou de tamanho desconhecido segue sem redução. Quem desenha estica o bitmap ao tamanho do piso, então a posição não muda.
 * @param {Uint8Array} bytes Arquivo da imagem.
 * @param {number} maxSide Maior lado, em pixels, que o bitmap pode ter.
 * @returns {Promise<ImageBitmap>} Bitmap pronto para `drawImage`.
 */
export function decodeBitmapCapped(bytes, maxSide) {
  const size = readImageSize(bytes);
  const blob = new Blob([bytes]);
  const big = size && Math.max(size.width, size.height) > maxSide;
  if (!big) return globalThis.createImageBitmap(blob);
  const landscape = size.width >= size.height;
  const scale = maxSide / (landscape ? size.width : size.height);
  return globalThis.createImageBitmap(blob, {
    resizeWidth: Math.max(1, Math.round(size.width * scale)),
    resizeHeight: Math.max(1, Math.round(size.height * scale)),
    resizeQuality: "medium",
  });
}

/** Maior lado do bitmap do mapa: 4096 px = 64 MiB decodificados (um mapa 8192×8192 pesaria 256 MiB num celular de entrada). */
const MAP_BITMAP_MAX_SIDE = 4096;
/** O bitmap do mapa ativo, por hash: o contêiner é remontado a cada mudança de estado e decodificar o mapa de novo custa centenas de ms. */
let mapBitmapCache = { hash: "", promise: null };

/** Esquece a entrada do cache se ela ainda é a desta promessa (falhou ou não achou o mapa). */
function dropMapBitmap(promise) {
  if (mapBitmapCache.promise === promise) mapBitmapCache = { hash: "", promise: null };
}

/**
 * Bitmap do mapa do piso ativo, decodificado uma vez por hash e guardado para as remontagens seguintes da Mesa.
 * @param {{floors: object[], activeFloorZ?: number}} scene Cena ativa.
 * @param {{getBlob: (hash: string) => Promise<Uint8Array|null>}} store Store da mesa.
 * @returns {Promise<ImageBitmap|null>} Bitmap, ou `null` sem mapa, sem blob ou sem `createImageBitmap`.
 */
export async function resolveMapBitmap(scene, store) {
  const floor = scene.floors.find((f) => f.z === scene.activeFloorZ) || scene.floors[0];
  if (!floor?.mapBlobHash || typeof globalThis.createImageBitmap !== "function") return null;
  const hash = floor.mapBlobHash;
  if (mapBitmapCache.hash === hash && mapBitmapCache.promise) return mapBitmapCache.promise;
  const promise = store.getBlob(hash).then((bytes) => (bytes ? decodeBitmapCapped(bytes, MAP_BITMAP_MAX_SIDE) : null));
  mapBitmapCache = { hash, promise };
  promise.then((bmp) => { if (!bmp) dropMapBitmap(promise); }, () => dropMapBitmap(promise));
  return promise;
}

/**
 * Fecha o bitmap do mapa guardado e esvazia o cache. Só quando a Mesa saiu da tela: aí nenhum desenho o usa.
 * @returns {boolean} `true` se havia um bitmap (ou uma decodificação em curso) no cache.
 */
export function releaseMapBitmap() {
  const { promise } = mapBitmapCache;
  mapBitmapCache = { hash: "", promise: null };
  promise?.then((bmp) => bmp?.close?.(), () => {});
  return Boolean(promise);
}
