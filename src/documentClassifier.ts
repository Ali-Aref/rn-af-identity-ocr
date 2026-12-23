import type { DocumentClass, DocumentClassificationResult } from './RnAfIdentityOcr.types';

// Mirrors labels.json in the training/export bundle. Native returns raw logits in this order.
export const DOCUMENT_CLASSES: readonly DocumentClass[] = [
  'af_e_tazkira_front',
  'af_e_tazkira_back',
  'af_paper_tazkira',
  'af_passport_biodata',
  'invalid',
];

export function documentClassificationFromLogits(raw: unknown): DocumentClassificationResult {
  if (!Array.isArray(raw) || raw.length !== DOCUMENT_CLASSES.length) {
    throw new Error(
      `rn-af-identity-ocr: classifier returned malformed output (expected ${DOCUMENT_CLASSES.length} finite logits)`
    );
  }

  const logits: number[] = [];
  for (const value of raw) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error(
        'rn-af-identity-ocr: classifier returned malformed output (expected finite logits)'
      );
    }
    logits.push(value);
  }

  const maxLogit = Math.max(...logits);
  const exps = logits.map((value) => Math.exp(value - maxLogit));
  const sum = exps.reduce((total, value) => total + value, 0);
  if (!Number.isFinite(sum) || sum <= 0) {
    throw new Error('rn-af-identity-ocr: classifier returned malformed output (invalid logits)');
  }

  const scores = {} as Record<DocumentClass, number>;
  let label: DocumentClass = DOCUMENT_CLASSES[0];
  let best = -Infinity;
  DOCUMENT_CLASSES.forEach((name, index) => {
    const score = exps[index] / sum;
    scores[name] = score;
    if (score > best) {
      best = score;
      label = name;
    }
  });

  return { label, scores };
}
