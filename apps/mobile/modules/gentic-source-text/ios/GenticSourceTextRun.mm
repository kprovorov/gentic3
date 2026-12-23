#import "GenticSourceTextRun.h"
#import <React/RCTFabricComponentsPlugins.h>
#import "GenticSourceTextRunComponentDescriptor.h"
#import <react/renderer/components/GenticSourceTextSpec/Props.h>
#import <react/renderer/components/GenticSourceTextSpec/RCTComponentViewHelpers.h>

using namespace facebook::react;

@interface GenticSourceTextRun () <RCTGenticSourceTextRunViewProtocol>

@end

@implementation GenticSourceTextRun {
  NSString *_text;
}

+ (ComponentDescriptorProvider)componentDescriptorProvider {
  return concreteComponentDescriptorProvider<
      GenticSourceTextRunComponentDescriptor>();
}

- (instancetype)initWithFrame:(CGRect)frame {
  if (self = [super initWithFrame:frame]) {
    static const auto defaultProps =
        std::make_shared<const GenticSourceTextRunProps>();
    _props = defaultProps;
  }
  return self;
}

- (void)updateProps:(Props::Shared const &)props
           oldProps:(Props::Shared const &)oldProps {
  const auto &oldViewProps =
      *std::static_pointer_cast<GenticSourceTextRunProps const>(_props);
  const auto &newViewProps =
      *std::static_pointer_cast<GenticSourceTextRunProps const>(props);

  if (newViewProps.text != oldViewProps.text) {
    NSString *text = [NSString stringWithUTF8String:newViewProps.text.c_str()];
    _text = text;
  }

  [super updateProps:props oldProps:oldProps];
}

+ (BOOL)shouldBeRecycled {
  return NO;
}

Class<RCTComponentViewProtocol> GenticSourceTextRunCls(void) {
  return GenticSourceTextRun.class;
}

@end
