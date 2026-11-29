#pragma once

#include "HybridElysiaHighlightsSpec.hpp"

namespace margelo::nitro::elysiahighlights {

class HybridElysiaHighlights : public HybridElysiaHighlightsSpec {
public:
  HybridElysiaHighlights() : HybridObject(TAG) {}

  std::optional<std::shared_ptr<ArrayBuffer>> tokenize(SourceText source,
                                                       double language) override;
};

} // namespace margelo::nitro::elysiahighlights
