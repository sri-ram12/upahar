module.exports = [
"[turbopack-node]/transforms/postcss.ts?config=[project]/frontend/rider/postcss.config.mjs { CONFIG => \"[project]/frontend/rider/postcss.config.mjs [postcss] (ecmascript)\" } [postcss] (ecmascript, async loader)", ((__turbopack_context__) => {

__turbopack_context__.v((parentImport) => {
    return Promise.all([
  "chunks/0mx4_11i5f63._.js",
  "chunks/[root-of-the-server]__1uxx0r4._.js"
].map((chunk) => __turbopack_context__.l(chunk))).then(() => {
        return parentImport("[turbopack-node]/transforms/postcss.ts?config=[project]/frontend/rider/postcss.config.mjs { CONFIG => \"[project]/frontend/rider/postcss.config.mjs [postcss] (ecmascript)\" } [postcss] (ecmascript)");
    });
});
}),
];