# Local PDF reader

These unmodified files come from `pdfjs-dist@5.6.205`, distributed by Mozilla under the Apache 2.0 license. The legacy browser build provides compatibility with additional mobile browsers. Zimam loads it from its own origin only when reading a PDF. It never supplies a remote PDF URL. The application does not use the viewer, forms, scripting sandbox or external font services.

To reproduce, obtain that exact npm package in a temporary location and copy its `legacy/build/pdf.min.mjs`, `legacy/build/pdf.worker.min.mjs` and `LICENSE` into both `vendor/pdfjs/` and `docs/vendor/pdfjs/`. No package installation is required to serve the application.

| File | SHA-256 |
| --- | --- |
| pdf.min.mjs | `0d29c4871eff0b72f3896825f2673ddf7dfbccf815a7095a5d14f5aa68fab0e5` |
| pdf.worker.min.mjs | `7fc442c268d107d656755252cf38c422a88e825b7f0caaac6a5f58364dff4179` |
| LICENSE | `0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594` |
