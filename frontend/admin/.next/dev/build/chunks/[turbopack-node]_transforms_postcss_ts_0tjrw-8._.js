module.exports = [
"[turbopack-node]/transforms/postcss.ts?config=[project]/frontend/admin/postcss.config.mjs { CONFIG => \"[project]/frontend/admin/postcss.config.mjs [postcss] (ecmascript)\" } [postcss] (ecmascript, async loader)", ((__turbopack_context__) => {

__turbopack_context__.v((parentImport) => {
    return Promise.all([
  "chunks/1msq_18i18ka._.js",
  "chunks/[root-of-the-server]__09pk_2r._.js"
].map((chunk) => __turbopack_context__.l(chunk))).then(() => {
        return parentImport("[turbopack-node]/transforms/postcss.ts?config=[project]/frontend/admin/postcss.config.mjs { CONFIG => \"[project]/frontend/admin/postcss.config.mjs [postcss] (ecmascript)\" } [postcss] (ecmascript)");
    });
});
}),
];