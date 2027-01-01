/**
 * PP-07 添付の写真を、保存の前に小さくする判断と手順（React・expo に依らない。`node --test` で検証）。部品は `image-shrink-bridge.ts` が渡す。
 * 設計 `design/world-data-architecture-2026-12.md`：長辺 2048px・JPEG（値は `PROPLUS_LIMITS`）。上限（1 枚 10MB・旅行の合計・個数）の判定は engine が、置いたファイルを測って行う。
 *
 * | 元 | 扱い |
 * |---|---|
 * | JPEG・長辺が目安以下・上限の中 | そのまま |
 * | JPEG・長辺が目安を超える／上限を超える | 縮めて（超える時だけ）JPEG |
 * | HEIC・HEIF | JPEG（長辺が目安を超える時は縮める） |
 * | PNG・長辺が目安以下 | そのまま |
 * | PNG・長辺が目安を超える | 縮めて PNG（部品は透過の所を白で埋められないので、JPEG にしない） |
 * | GIF・WebP | そのまま（動き・透過が失われ得る） |
 *
 * ほかに、そのままにする時：画素数が `imageShrinkMaxInputPixels` を超える（開くと落ち得る）／とても細長くて、縮めると短い辺が読めない細さになり、上限の中。
 * 部品が失敗した時もそのまま（今までどおり、上限を超えれば断る）。
 * 作った写しの大きさが読めない・0・1 枚の上限を超えた時と、形を変えない（JPEG→JPEG・PNG→PNG）のに上限の中の元より大きくなった時も、写しを消して元を使う。
 */
import { PROPLUS_LIMITS } from '@/config/proplus-limits';

export type ShrinkFormat = 'jpeg' | 'png';
export type ShrinkSize = { width: number; height: number };

export type RenderedImage = {
  width: number;
  height: number;
  /** `cache` に書いて、その URI を返す */
  save(format: ShrinkFormat, compress: number): Promise<string>;
  release(): void;
};

export type ImageShrinkPort = {
  /** 画像を開く。`render` は向きを直した後の画像で、`size` を渡すとその大きさ（整数）に小さくする */
  open(uri: string): { render(size?: ShrinkSize): Promise<RenderedImage>; release(): void };
  /** 部品が作った写しだけを消す（ほかの URI は何もしない）。投げない */
  discard(uri: string): Promise<void>;
  /** ファイルの大きさ（バイト）。分からなければ null */
  size(uri: string): Promise<number | null>;
};

export type ShrinkSource = {
  uri: string;
  /** `planImageAdd` が決めた拡張子 */
  ext: string;
  /** 部品の申告。分からなければ null */
  byteSize: number | null;
  width: unknown;
  height: unknown;
};

export type ShrunkImage = { sourceUri: string; ext: string; mime: string; discard: () => Promise<void> };

type Dimensions = { width: number; height: number };
type ShrinkPlan = { format: ShrinkFormat; size: ShrinkSize | null };

function dimensions(width: unknown, height: unknown): Dimensions | null {
  return typeof width === 'number' && typeof height === 'number' && width > 0 && height > 0 ? { width, height } : null;
}

/** 小さくする対象の形。GIF・WebP などは null（寸法に依らず、そのまま） */
function sourceFormat(ext: string): 'jpeg' | 'heic' | 'png' | null {
  const e = ext.toLowerCase();
  return e === 'jpg' || e === 'jpeg' ? 'jpeg' : e === 'heic' || e === 'heif' ? 'heic' : e === 'png' ? 'png' : null;
}

/** 比を保って、長辺を目安に合わせた整数の大きさ（片辺だけを渡すと、部品が端数の大きさで描いて端に線が出得る） */
function targetSize({ width, height }: Dimensions): ShrinkSize {
  const edge = PROPLUS_LIMITS.imageShrinkMaxEdge;
  const other = (short: number, long: number) => Math.max(1, Math.round((short * edge) / long));
  return width >= height ? { width: edge, height: other(height, width) } : { width: other(width, height), height: edge };
}

/** 作り直すなら形と大きさ、そのままなら null */
export function planImageShrink(ext: string, byteSize: number | null, dim: Dimensions): ShrinkPlan | null {
  const source = sourceFormat(ext);
  if (source === null) return null;
  if (dim.width * dim.height > PROPLUS_LIMITS.imageShrinkMaxInputPixels) return null;
  const long = Math.max(dim.width, dim.height);
  const short = Math.min(dim.width, dim.height);
  const over = byteSize !== null && byteSize > PROPLUS_LIMITS.imageMaxBytes;
  const large = long > PROPLUS_LIMITS.imageShrinkMaxEdge;
  if (large && !over && (short * PROPLUS_LIMITS.imageShrinkMaxEdge) / long < PROPLUS_LIMITS.imageShrinkMinShortEdge) return null;
  if (!large && (source === 'png' || (source === 'jpeg' && !over))) return null;
  return { format: source === 'png' ? 'png' : 'jpeg', size: large ? targetSize(dim) : null };
}

/** 後始末：投げても、結果と続きの手順は変えない */
function releaseQuietly(target: { release(): void }): void {
  try {
    target.release();
  } catch {
    // 放せなくても、写しを使う・消すは続ける
  }
}

/** 写しより元を使うか（写しの大きさが読めない・0 なら、壊れているかもしれないので元） */
async function preferSource(port: ImageShrinkPort, source: ShrinkSource, copy: string, format: ShrinkFormat): Promise<boolean> {
  const sizeOf = (uri: string) => port.size(uri).catch(() => null);
  const made = await sizeOf(copy);
  if (made === null || made === 0 || made > PROPLUS_LIMITS.imageMaxBytes) return true;
  if (sourceFormat(source.ext) !== format) return false; // HEIC → JPEG は、大きくなっても写し
  const original = await sizeOf(source.uri);
  return original !== null && original <= PROPLUS_LIMITS.imageMaxBytes && made > original;
}

/** 作り直した写しを返す。そのまま使う時（要らない・できない・失敗した・写しの方が悪い）は null。投げない */
export async function shrinkImage(port: ImageShrinkPort, source: ShrinkSource, planFor: typeof planImageShrink = planImageShrink): Promise<ShrunkImage | null> {
  if (sourceFormat(source.ext) === null) return null;
  // 申告の寸法で、開かずに済むか分かる時は開かない（向きが入れ替わっていても、長辺・短辺・画素数は同じ）
  const reported = dimensions(source.width, source.height);
  if (reported !== null && planFor(source.ext, source.byteSize, reported) === null) return null;
  let opened: ReturnType<ImageShrinkPort['open']> | null = null;
  const rendered: RenderedImage[] = [];
  try {
    opened = port.open(source.uri);
    const original = await opened.render();
    rendered.push(original);
    // どちらの辺を合わせるかは、向きを直した後の寸法で決める（部品の申告は回す前の事がある）
    const plan = planFor(source.ext, source.byteSize, original);
    if (plan === null) return null;
    let result = original;
    if (plan.size !== null) {
      result = await opened.render(plan.size);
      rendered.push(result);
    }
    const uri = await result.save(plan.format, PROPLUS_LIMITS.imageShrinkCompress);
    if (await preferSource(port, source, uri, plan.format)) {
      await port.discard(uri);
      return null;
    }
    const jpeg = plan.format === 'jpeg';
    return { sourceUri: uri, ext: jpeg ? 'jpg' : 'png', mime: jpeg ? 'image/jpeg' : 'image/png', discard: () => port.discard(uri) };
  } catch {
    return null;
  } finally {
    for (const image of rendered) releaseQuietly(image);
    if (opened !== null) releaseQuietly(opened);
  }
}
