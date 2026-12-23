#pragma once

#include "HybridGenticHighlightsSpec.hpp"

namespace margelo::nitro::gentichighlights {

class HybridGenticHighlights : public HybridGenticHighlightsSpec {
public:
  HybridGenticHighlights() : HybridObject(TAG) {}

  std::optional<std::shared_ptr<ArrayBuffer>> tokenize(SourceText source,
                                                       double language) override;
};

} // namespace margelo::nitro::gentichighlights
