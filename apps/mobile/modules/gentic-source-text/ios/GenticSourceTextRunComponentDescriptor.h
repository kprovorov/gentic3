#pragma once

#include "GenticSourceTextRunShadowNode.h"

#include <react/renderer/componentregistry/ComponentDescriptorProviderRegistry.h>
#include <react/renderer/core/ConcreteComponentDescriptor.h>

namespace facebook::react {
using GenticSourceTextRunComponentDescriptor =
    ConcreteComponentDescriptor<GenticSourceTextRunShadowNode>;

void GenticSourceTextRunSpec_registerComponentDescriptorsFromCodegen(
    std::shared_ptr<const ComponentDescriptorProviderRegistry> registry);
} // namespace facebook::react
