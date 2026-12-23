#pragma once

#include <GenticHighlights/HybridGenticHighlightsSpec.hpp>

namespace margelo::nitro::app::gentichighlights {

class HybridGenticHighlights : public HybridGenticHighlightsSpec {
public:
  HybridGenticHighlights() = default;

  std::optional<ArrayBuffer> tokenize(const std::string& source, double language) override;
};

} // namespace margelo::nitro::app::gentichighlights
