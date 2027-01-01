document.addEventListener("DOMContentLoaded", function () {
  const options = {
    delimiters: [
      { left: "$$", right: "$$", display: true },
      { left: "$", right: "$", display: false },
      { left: "\\(", right: "\\)", display: false },
      { left: "\\[", right: "\\]", display: true },
    ],
    macros: {},
    trust: true,
    strict: false,
    throwOnError: false,
    minRuleThickness: 0.05,
  };
  document.querySelectorAll(".math.math-inline, .math.math-display")
    .forEach(element => renderMathInElement(element, options));
});
