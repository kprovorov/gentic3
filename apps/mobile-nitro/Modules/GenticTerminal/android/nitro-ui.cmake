set(GENTIC_REPO_ROOT "${CMAKE_CURRENT_LIST_DIR}/../../../../..")
set(GENTIC_GHOSTTY_JNILIBS "${GENTIC_REPO_ROOT}/apps/mobile/modules/gentic-terminal/android/src/main/jniLibs")

add_library(gentic-ghostty-vt SHARED IMPORTED)
set_target_properties(
  gentic-ghostty-vt
  PROPERTIES IMPORTED_LOCATION "${GENTIC_GHOSTTY_JNILIBS}/${ANDROID_ABI}/libghostty-vt.so"
)

target_include_directories(
  GenticTerminal
  PRIVATE "${GENTIC_REPO_ROOT}/native/libghostty-vt/include"
)

target_link_libraries(GenticTerminal gentic-ghostty-vt log)

# GenticTerminal is linked into NitroUIRuntime as a STATIC archive without --whole-archive,
# so lld drops GenticTerminalJni.cpp.o because its Java_* JNI exports are only resolved via dlsym.
target_sources(
  NitroUIRuntime
  PRIVATE "${CMAKE_CURRENT_LIST_DIR}/src/main/cpp/GenticTerminalJni.cpp"
)
target_include_directories(
  NitroUIRuntime
  PRIVATE "${GENTIC_REPO_ROOT}/native/libghostty-vt/include"
)
target_link_libraries(NitroUIRuntime PRIVATE gentic-ghostty-vt log)
