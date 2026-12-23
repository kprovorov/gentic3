(() => {
  const finish = () => {
    globalThis.__genticPreviewComposition?.resolve();
    delete globalThis.__genticPreviewComposition;
  };
  document.addEventListener(
    "compositionstart",
    () => {
      finish();
      globalThis.__genticPreviewComposition = Promise.withResolvers();
    },
    true,
  );
  document.addEventListener("compositionend", finish, true);
  document.addEventListener("blur", finish, true);
})();
