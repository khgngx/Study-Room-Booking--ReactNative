import type { FeatureExtractionPipeline } from '@huggingface/transformers';

export interface RankDocument {
  id: string;
  text: string;
}

export interface RankedDocument {
  id: string;
  score: number;
}

/**
 * Room descriptions rarely change, so their vectors are memoised by exact text. Bounded so a client
 * sending ever-new documents cannot grow memory without limit; oldest entries are evicted first.
 */
export class EmbeddingCache {
  private readonly vectors = new Map<string, Float32Array>();

  private readonly capacity: number;

  constructor(capacity = 2_000) {
    this.capacity = capacity;
  }

  get(text: string): Float32Array | undefined {
    return this.vectors.get(text);
  }

  set(text: string, vector: Float32Array): void {
    if (!this.vectors.has(text) && this.vectors.size >= this.capacity) {
      const oldest = this.vectors.keys().next().value;
      if (oldest !== undefined) this.vectors.delete(oldest);
    }
    this.vectors.set(text, vector);
  }
}

async function embed(
  embedder: FeatureExtractionPipeline,
  cache: EmbeddingCache,
  texts: string[],
): Promise<Float32Array[]> {
  // Retain vectors for this call locally so mid-batch cache eviction cannot drop an earlier text.
  const resolved = new Map<string, Float32Array>();
  const missing: string[] = [];
  for (const text of texts) {
    if (resolved.has(text)) continue;
    const cached = cache.get(text);
    if (cached) {
      resolved.set(text, cached);
    } else {
      resolved.set(text, new Float32Array(0));
      missing.push(text);
    }
  }
  if (missing.length > 0) {
    // Mean pooling + L2 normalisation is how paraphrase-multilingual-MiniLM was trained to be used.
    const tensor = await embedder(missing, { pooling: 'mean', normalize: true });
    const dimension = tensor.dims[tensor.dims.length - 1];
    const data = tensor.data as Float32Array;
    missing.forEach((text, row) => {
      const vector = data.slice(row * dimension, (row + 1) * dimension);
      resolved.set(text, vector);
      cache.set(text, vector);
    });
  }
  return texts.map((text) => resolved.get(text) as Float32Array);
}

/** Vectors are unit length, so the dot product is the cosine similarity. */
function dot(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let index = 0; index < a.length; index++) sum += a[index] * b[index];
  return sum;
}

export async function rankDocuments(
  embedder: FeatureExtractionPipeline,
  cache: EmbeddingCache,
  query: string,
  documents: RankDocument[],
): Promise<RankedDocument[]> {
  if (documents.length === 0) return [];
  const [queryVector, ...documentVectors] = await embed(embedder, cache, [query, ...documents.map((doc) => doc.text)]);
  return documents
    .map((doc, index) => ({ id: doc.id, score: Math.round(dot(queryVector, documentVectors[index]) * 1000) / 1000 }))
    .sort((a, b) => b.score - a.score);
}
