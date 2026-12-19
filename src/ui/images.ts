import { DOLL_IDS, SPIRITS } from '../data/dolls';
import { FIELDS, type FieldId } from '../data/fields';
import type { DollId, SpiritId } from '../engine/types';

/**
 * public/assets/dolls/<ドールID>.png と public/assets/spirits/<人工精霊ID>.png を探す。
 * 見つからなければ null（イメージカラーのコマで表示する）
 */
const found = new Map<string, string>();
const BASE = import.meta.env.BASE_URL;
/** ビルドごとに変わる目印。画像を差し替えても古い画像がブラウザに残らない */
const V = `?v=${__BUILD_ID__}`;

function probe(key: string, url: string): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth > 0) found.set(key, url);
      resolve();
    };
    img.onerror = () => resolve();
    img.src = url;
  });
}

/** 背景画像は png / jpg / webp のどれでもよい（最初に見つかったもの） */
async function probeField(id: FieldId): Promise<void> {
  for (const ext of ['png', 'jpg', 'jpeg', 'webp']) {
    await probe(`field:${id}`, `${BASE}assets/fields/${id}.${ext}${V}`);
    if (found.has(`field:${id}`)) return;
  }
}

export function preloadImages(): Promise<void> {
  const jobs = [
    ...(Object.keys(FIELDS) as FieldId[]).map(probeField),
    ...DOLL_IDS.map((d) => probe(`doll:${d}`, `${BASE}assets/dolls/${d}.png${V}`)),
    ...(Object.keys(SPIRITS) as SpiritId[]).map((s) => probe(`spirit:${s}`, `${BASE}assets/spirits/${s}.png${V}`)),
  ];
  return Promise.all(jobs).then(() => undefined);
}

export const dollImage = (d: DollId) => found.get(`doll:${d}`) ?? null;
export const spiritImage = (s: SpiritId) => found.get(`spirit:${s}`) ?? null;
export const fieldImage = (f: FieldId) => found.get(`field:${f}`) ?? null;
