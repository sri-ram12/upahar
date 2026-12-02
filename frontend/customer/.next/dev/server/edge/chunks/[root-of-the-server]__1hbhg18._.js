(globalThis["TURBOPACK"] || (globalThis["TURBOPACK"] = [])).push(["chunks/[root-of-the-server]__1hbhg18._.js",
"[externals]/node:async_hooks [external] (node:async_hooks, cjs)", ((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("node:async_hooks", () => require("node:async_hooks"));

module.exports = mod;
}),
"[externals]/node:buffer [external] (node:buffer, cjs)", ((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("node:buffer", () => require("node:buffer"));

module.exports = mod;
}),
"[project]/frontend/customer/src/middleware.ts [middleware-edge] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "config",
    ()=>config,
    "middleware",
    ()=>middleware
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$frontend$2f$customer$2f$node_modules$2f$next$2f$dist$2f$esm$2f$api$2f$server$2e$js__$5b$middleware$2d$edge$5d$__$28$ecmascript$29$__$3c$locals$3e$__ = __turbopack_context__.i("[project]/frontend/customer/node_modules/next/dist/esm/api/server.js [middleware-edge] (ecmascript) <locals>");
var __TURBOPACK__imported__module__$5b$project$5d2f$frontend$2f$customer$2f$node_modules$2f$next$2f$dist$2f$esm$2f$server$2f$web$2f$spec$2d$extension$2f$response$2e$js__$5b$middleware$2d$edge$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/frontend/customer/node_modules/next/dist/esm/server/web/spec-extension/response.js [middleware-edge] (ecmascript)");
;
function middleware(req) {
    const { pathname } = req.nextUrl;
    // 1. Protect Admin Pages (server-side check before rendering HTML)
    if (pathname.startsWith("/admin") && !pathname.startsWith("/admin/login")) {
        const adminToken = req.cookies.get("upahar_admin_token")?.value;
        if (!adminToken) {
            const loginUrl = new URL("/admin/login", req.url);
            loginUrl.searchParams.set("from", pathname);
            return __TURBOPACK__imported__module__$5b$project$5d2f$frontend$2f$customer$2f$node_modules$2f$next$2f$dist$2f$esm$2f$server$2f$web$2f$spec$2d$extension$2f$response$2e$js__$5b$middleware$2d$edge$5d$__$28$ecmascript$29$__["NextResponse"].redirect(loginUrl);
        }
    }
    // 2. Pass request and apply robust HTTP security headers
    const response = __TURBOPACK__imported__module__$5b$project$5d2f$frontend$2f$customer$2f$node_modules$2f$next$2f$dist$2f$esm$2f$server$2f$web$2f$spec$2d$extension$2f$response$2e$js__$5b$middleware$2d$edge$5d$__$28$ecmascript$29$__["NextResponse"].next();
    // Mitigate clickjacking attacks
    response.headers.set("X-Frame-Options", "SAMEORIGIN");
    // Prevent MIME type confusion
    response.headers.set("X-Content-Type-Options", "nosniff");
    // Protect referrer information from leaking cross-domain
    response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    // Restrict sensitive browser APIs
    response.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(self)");
    // Enable browser XSS filtering
    response.headers.set("X-XSS-Protection", "1; mode=block");
    // Force HTTPS in production
    if ("TURBOPACK compile-time falsy", 0) //TURBOPACK unreachable
    ;
    return response;
}
const config = {
    matcher: [
        /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - icons / public assets
     */ "/((?!_next/static|_next/image|favicon.ico|icons/|images/|sw.js).*)"
    ]
};
}),
]);

//# sourceMappingURL=%5Broot-of-the-server%5D__1hbhg18._.js.map