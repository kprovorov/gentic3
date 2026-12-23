#import <React/RCTUIManager.h>
#import <React/RCTViewManager.h>

@interface GenticSourceTextManager : RCTViewManager
@end

@implementation GenticSourceTextManager

RCT_EXPORT_MODULE(GenticSourceText)

- (UIView *)view {
  return [[UIView alloc] init];
}

@end

@interface GenticSourceTextRunManager : RCTViewManager
@end

@implementation GenticSourceTextRunManager

RCT_EXPORT_MODULE(GenticSourceTextRun)

- (UIView *)view {
  return nil;
}

@end
