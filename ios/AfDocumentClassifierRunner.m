#import "AfDocumentClassifierRunner.h"
#import <math.h>
#if __has_include("onnxruntime.h")
#import "onnxruntime.h"
#elif __has_include("onnxruntime-objc/onnxruntime.h")
#import "onnxruntime-objc/onnxruntime.h"
#else
#error "onnxruntime-objc headers not found"
#endif

static void AfSetClassifierError(NSError **error, NSString *message) {
  if (error) {
    *error = [NSError errorWithDomain:@"RnAfIdentityOcr"
                                 code:1
                             userInfo:@{NSLocalizedDescriptionKey : message}];
  }
}

@implementation AfDocumentClassifierRunner {
  ORTEnv *_env;
  ORTSession *_session;
}

- (nullable instancetype)initWithModelPath:(NSString *)modelPath
                                     error:(NSError **)error {
  self = [super init];
  if (!self) return nil;

  _env = [[ORTEnv alloc] initWithLoggingLevel:ORTLoggingLevelWarning error:error];
  if (!_env) return nil;

  _session = [[ORTSession alloc] initWithEnv:_env modelPath:modelPath sessionOptions:nil error:error];
  if (!_session) return nil;

  return self;
}

- (nullable NSArray<NSNumber *> *)runClassifierWithNchw:(NSData *)nchw
                                        error:(NSError **)error {
  NSMutableData *inputData = [nchw mutableCopy];
  ORTValue *input = [[ORTValue alloc] initWithTensorData:inputData
                                             elementType:ORTTensorElementDataTypeFloat
                                                   shape:@[ @1, @3, @224, @224 ]
                                                   error:error];
  if (!input) return nil;

  NSDictionary<NSString *, ORTValue *> *outputs =
      [_session runWithInputs:@{@"input" : input}
                  outputNames:[NSSet setWithObject:@"logits"]
                   runOptions:nil
                        error:error];
  if (!outputs) return nil;

  ORTValue *out = outputs[@"logits"];
  if (!out) {
    AfSetClassifierError(error, @"Document classifier returned malformed output");
    return nil;
  }

  ORTTensorTypeAndShapeInfo *info = [out tensorTypeAndShapeInfoWithError:error];
  if (!info) return nil;

  NSArray<NSNumber *> *shape = info.shape;
  if (info.elementType != ORTTensorElementDataTypeFloat || shape.count != 2 ||
      shape[0].longLongValue != 1 || shape[1].longLongValue != 5) {
    AfSetClassifierError(error, @"Document classifier returned malformed output");
    return nil;
  }

  // ORTValue returns a view over memory owned by the output value. Copy while
  // the output value is still retained before returning it to Swift.
  NSMutableData *borrowed = [out tensorDataWithError:error];
  if (!borrowed) return nil;
  if (borrowed.length != 5 * sizeof(float)) {
    AfSetClassifierError(error, @"Document classifier returned malformed output");
    return nil;
  }
  NSData *owned = [borrowed copy];
  const float *values = owned.bytes;
  NSMutableArray<NSNumber *> *result = [NSMutableArray arrayWithCapacity:5];
  for (NSUInteger index = 0; index < 5; index++) {
    if (!isfinite(values[index])) {
      AfSetClassifierError(error, @"Document classifier returned malformed output");
      return nil;
    }
    [result addObject:@(values[index])];
  }
  return result;
}

@end
