/// <reference lib="webworker" />
/**
 * Way engine map layer (DECISIONS Nr. 108): fetch and decode one hiking-network tile off the main
 * thread and return the pieces of the ways only one source knows (only OSM, only swissTLM3D).
 */
import { decodeTile, gunzipIfNeeded } from "../ownroute/graphcodec";
import { enginePieces, type EnginePiece } from "../logic/wayengine";

export interface EngineTileRequest {
  key: string;
  url: string;
}
export interface EngineTileResponse {
  key: string;
  pieces: EnginePiece[];
}

self.onmessage = async (ev: MessageEvent<EngineTileRequest>) => {
  const { key, url } = ev.data;
  let pieces: EnginePiece[] = [];
  try {
    const res = await fetch(url);
    if (res.ok) {
      const tile = decodeTile(await gunzipIfNeeded(new Uint8Array(await res.arrayBuffer())));
      pieces = enginePieces(tile.edges);
    }
  } catch {
    pieces = [];
  }
  (self as unknown as Worker).postMessage({ key, pieces } satisfies EngineTileResponse);
};
