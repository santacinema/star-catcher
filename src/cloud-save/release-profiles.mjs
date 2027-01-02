// Fixed pairs only. The new Worker implements the preview pair, not production.
export const RELEASE_PROFILES=Object.freeze({
  production:Object.freeze({app:'https://santacinema.github.io/star-catcher/',api:'https://star-catcher-api.santacinema.workers.dev'}),
  preview:Object.freeze({app:'https://star-catcher-release-preview.santacinema.workers.dev/star-catcher/',api:'https://star-catcher-release-api.santacinema.workers.dev'})
});
