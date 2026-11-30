/**
 * @file Nomes dos bancos IndexedDB do aparelho que mais de uma camada precisa conhecer: o da Mesa é aberto por `dungeon/` e
 * apagado por `identity/` ("Apagar chaves deste navegador"); o nome mora aqui para as duas camadas não se importarem.
 * @module shared/device-databases
 */

/** Nome canônico do banco IndexedDB dedicado ao VTT (campanhas, snapshots, ops e blobs da Mesa). */
export const VTT_DB_NAME = "vox-vtt-db-v1";
