set(GenticH_LEXER "${CMAKE_CURRENT_LIST_DIR}/../lexer")

add_library(GenticHighlightsLexer STATIC
  "${GenticH_LEXER}/gentic_highlights.c"
  "${GenticH_LEXER}/Vendor/highlights/highlights.c"
  "${GenticH_LEXER}/Vendor/wasm2c/wasm-rt-impl.c"
  "${GenticH_LEXER}/Vendor/wasm2c/wasm-rt-mem-impl.c"
)

set_target_properties(GenticHighlightsLexer PROPERTIES
  C_STANDARD 99
  C_EXTENSIONS ON
)

target_include_directories(GenticHighlightsLexer
  PUBLIC "${GenticH_LEXER}/include"
  PRIVATE
    "${GenticH_LEXER}"
    "${GenticH_LEXER}/Vendor"
    "${GenticH_LEXER}/Vendor/highlights"
    "${GenticH_LEXER}/Vendor/wasm2c"
)

# Plain malloc memory with explicit bounds checks: no guard-page signal handlers competing with ART.
target_compile_definitions(GenticHighlightsLexer PRIVATE
  WASM_RT_USE_MMAP=0
  WASM_RT_MEMCHECK_BOUNDS_CHECK=1
  WASM_RT_SKIP_SIGNAL_RECOVERY=1
)

# Generated lexers are several times slower unoptimized, so Debug builds use -O2 too.
target_compile_options(GenticHighlightsLexer PRIVATE -O2)

target_link_libraries(GenticHighlights GenticHighlightsLexer)
