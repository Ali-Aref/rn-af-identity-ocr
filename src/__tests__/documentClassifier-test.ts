import getRnAfIdentityOcrModule from '../RnAfIdentityOcrModule';
import { DOCUMENT_CLASSES, documentClassificationFromLogits } from '../documentClassifier';
import { classifyDocument } from '../index';

jest.mock('../RnAfIdentityOcrModule', () => ({
  __esModule: true,
  default: jest.fn(),
}));

const mockedGetModule = getRnAfIdentityOcrModule as jest.MockedFunction<
  typeof getRnAfIdentityOcrModule
>;

function mockNative(classifyDocumentAsync: jest.Mock) {
  mockedGetModule.mockReturnValue({
    recognizeAsync: jest.fn(),
    detectFaceAsync: jest.fn(),
    classifyDocumentAsync,
  });
}

describe('documentClassificationFromLogits', () => {
  it('keeps the training label order', () => {
    expect(DOCUMENT_CLASSES).toEqual([
      'af_e_tazkira_front',
      'af_e_tazkira_back',
      'af_paper_tazkira',
      'af_passport_biodata',
      'invalid',
    ]);
  });

  it('maps each output index to its class label', () => {
    DOCUMENT_CLASSES.forEach((expected, index) => {
      const logits = DOCUMENT_CLASSES.map((_, i) => (i === index ? 10 : 0));
      expect(documentClassificationFromLogits(logits).label).toBe(expected);
    });
  });

  it('applies softmax once and returns all five probabilities', () => {
    const result = documentClassificationFromLogits([1, 0, 0, 0, 0]);
    const e = Math.E;
    const expectedFront = e / (e + 4);
    const expectedOther = 1 / (e + 4);

    expect(result.label).toBe('af_e_tazkira_front');
    expect(result.scores.af_e_tazkira_front).toBeCloseTo(expectedFront, 12);
    expect(result.scores.af_e_tazkira_back).toBeCloseTo(expectedOther, 12);
    expect(result.scores.af_paper_tazkira).toBeCloseTo(expectedOther, 12);
    expect(result.scores.af_passport_biodata).toBeCloseTo(expectedOther, 12);
    expect(result.scores.invalid).toBeCloseTo(expectedOther, 12);
    expect(Object.values(result.scores).reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 12);
  });

  it('returns invalid when the model predicts invalid without a confidence threshold', () => {
    const result = documentClassificationFromLogits([0.01, 0, 0, 0, 0.02]);
    expect(result.label).toBe('invalid');
    expect(result.scores.invalid).toBeGreaterThan(result.scores.af_e_tazkira_front);
    expect(result.scores.invalid).toBeLessThan(0.5);
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['empty', []],
    ['too short', [0, 0, 0, 0]],
    ['too long', [0, 0, 0, 0, 0, 0]],
    ['NaN', [0, Number.NaN, 0, 0, 0]],
    ['Infinity', [0, Number.POSITIVE_INFINITY, 0, 0, 0]],
    ['string value', [0, '1', 0, 0, 0]],
  ])('rejects malformed output: %s', (_name, raw) => {
    expect(() => documentClassificationFromLogits(raw)).toThrow(/malformed output/);
  });
});

describe('classifyDocument', () => {
  beforeEach(() => {
    mockedGetModule.mockReset();
  });

  it('rejects empty image URIs', async () => {
    await expect(classifyDocument('')).rejects.toThrow(/non-empty string/);
    expect(mockedGetModule).not.toHaveBeenCalled();
  });

  it('rejects when the native classifier is unavailable', async () => {
    mockedGetModule.mockReturnValue({
      recognizeAsync: jest.fn(),
      detectFaceAsync: jest.fn(),
    } as unknown as ReturnType<typeof getRnAfIdentityOcrModule>);
    await expect(classifyDocument('file:///tmp/doc.jpg')).rejects.toThrow(
      /classifyDocumentAsync is unavailable/
    );
  });

  it('returns native classification scores', async () => {
    mockNative(jest.fn().mockResolvedValue([0, 0, 0, 10, 0]));
    const result = await classifyDocument('file:///tmp/doc.jpg');
    expect(result.label).toBe('af_passport_biodata');
    expect(Object.keys(result.scores)).toEqual(DOCUMENT_CLASSES);
  });

  it('rejects malformed native output', async () => {
    mockNative(jest.fn().mockResolvedValue([1, 2, 3]));
    await expect(classifyDocument('file:///tmp/doc.jpg')).rejects.toThrow(/malformed output/);
  });

  it('propagates native inference errors', async () => {
    mockNative(jest.fn().mockRejectedValue(new Error('inference failed')));
    await expect(classifyDocument('file:///tmp/doc.jpg')).rejects.toThrow('inference failed');
  });
});
