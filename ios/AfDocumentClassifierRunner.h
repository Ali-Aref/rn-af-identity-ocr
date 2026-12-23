#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

@interface AfDocumentClassifierRunner : NSObject

- (nullable instancetype)initWithModelPath:(NSString *)modelPath
                                     error:(NSError **)error;

/// Runs the document classifier. `nchw` is float32 NCHW [1, 3, 224, 224].
/// Returns five raw logits or nil when the model output is malformed.
- (nullable NSArray<NSNumber *> *)runClassifierWithNchw:(NSData *)nchw
                                        error:(NSError **)error;

@end

NS_ASSUME_NONNULL_END
