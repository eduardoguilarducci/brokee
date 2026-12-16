(function () {
  var KEY = "voicee.theme.preference";
  var preference = "light";
  try {
    var stored = localStorage.getItem(KEY);
    if (stored === "light" || stored === "dark" || stored === "system") {
      preference = stored;
    }
  } catch (_) {}
  var resolved = preference;
  if (preference === "system") {
    resolved =
      window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
  }
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
  // Paint a solid boot color before React so a failed mount is never a black void.
  document.documentElement.style.background =
    resolved === "dark" ? "#302622" : "#efe3d9";
})();
