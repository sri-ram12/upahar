module.exports = [
"[turbopack-node]/transforms/postcss.ts?config=[project]/frontend/customer/postcss.config.mjs { CONFIG => \"[project]/frontend/customer/postcss.config.mjs [postcss] (ecmascript)\" } [postcss] (ecmascript, async loader)", ((__turbopack_context__) => {

__turbopack_context__.v((parentImport) => {
    return Promise.all([
  "chunks/1-_w_0ys-bem._.js",
  "chunks/[root-of-the-server]__0_9i31b._.js"
].map((chunk) => __turbopack_context__.l(chunk))).then(() => {
        return parentImport("[turbopack-node]/transforms/postcss.ts?config=[project]/frontend/customer/postcss.config.mjs { CONFIG => \"[project]/frontend/customer/postcss.config.mjs [postcss] (ecmascript)\" } [postcss] (ecmascript)");
    });
});
}),
];