import { Android, iOS, type HybridObject } from "nitro-core";

export * from "#nitro/GenticHighlights";

/** apps/mobile's @pierre/highlights lexer (modules/gentic-highlights), compiled to C with wasm2c. */
@iOS({
  language: "c++",
  implementation: { include: '"HybridGenticHighlights.hpp"', className: "HybridGenticHighlights" },
})
@Android({
  language: "c++",
  implementation: { include: '"HybridGenticHighlights.hpp"', className: "HybridGenticHighlights" },
})
export declare class GenticHighlights extends HybridObject {
  public constructor();

  /**
   * Lexes `source` with @pierre/highlights language `language`. Returns
   * `(endUtf16, tokenId)` uint32 pairs, where token ID 0xffffffff ends a line,
   * or undefined when the lexer could not run.
   */
  tokenize(source: string, language: number): ArrayBuffer | undefined;
}
