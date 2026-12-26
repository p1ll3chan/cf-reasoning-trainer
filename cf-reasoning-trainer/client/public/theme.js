// Sets dark mode before the first paint, from the choice this browser last saw (client/src/lib/appearance.ts writes it).
// A separate file because the content security policy blocks inline scripts.
(function () {
  try {
    var mode = localStorage.getItem("theme");
    if (mode === "dark" || (mode === "system" && matchMedia("(prefers-color-scheme: dark)").matches)) document.documentElement.classList.add("dark");
  } catch (e) { /* storage is blocked: stay light */ }
})();
