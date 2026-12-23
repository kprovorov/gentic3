#pragma once

#include <react/renderer/components/GenticSourceTextSpec/EventEmitters.h>
#include <react/renderer/components/GenticSourceTextSpec/Props.h>
#include <react/renderer/components/GenticSourceTextSpec/States.h>
#include <react/renderer/components/view/ConcreteViewShadowNode.h>

namespace facebook::react {
extern const char GenticSourceTextRunComponentName[];

using GenticSourceTextRunShadowNode =
    ConcreteViewShadowNode<GenticSourceTextRunComponentName, GenticSourceTextRunProps,
                           GenticSourceTextRunEventEmitter, GenticSourceTextRunState>;
} // namespace facebook::react
