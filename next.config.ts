import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  // Enable WebAssembly
  webpack: (config, { isServer }) => {
    // Don't bundle onnxruntime-web on the server
    if (isServer) {
      config.externals = config.externals || [];
      config.externals.push("onnxruntime-web");
    }

    // Handle WASM files
    config.experiments = {
      ...config.experiments,
      asyncWebAssembly: true,
    };

    // Resolve fallbacks for node modules
    config.resolve = config.resolve || {};
    config.resolve.fallback = {
      ...config.resolve.fallback,
      fs: false,
      path: false,
      crypto: false,
    };

    // ONNX runtime dist directory for resolving bare file references
    const ortDistDir = path.resolve(__dirname, "node_modules/onnxruntime-web/dist");

    config.resolve.alias = {
      ...config.resolve.alias,
      "onnxruntime-node$": false,
      // Force browser version of transformers.js (not node)
      "@huggingface/transformers": path.resolve(
        __dirname,
        "node_modules/@huggingface/transformers/dist/transformers.web.js",
      ),
      // Resolve bare ONNX runtime file references used by transformers.js v4
      "ort.webgpu.bundle.min.mjs": path.join(ortDistDir, "ort.webgpu.bundle.min.mjs"),
      "ort-wasm-simd-threaded.asyncify.wasm": path.join(
        ortDistDir,
        "ort-wasm-simd-threaded.asyncify.wasm",
      ),
      "ort-wasm-simd-threaded.jsep.wasm": path.join(ortDistDir, "ort-wasm-simd-threaded.jsep.wasm"),
      "ort-wasm-simd-threaded.wasm": path.join(ortDistDir, "ort-wasm-simd-threaded.wasm"),
      "ort-wasm-simd-threaded.jsep.mjs": path.join(ortDistDir, "ort-wasm-simd-threaded.jsep.mjs"),
    };

    return config;
  },

  // Cross-origin isolation: COOP + COEP on *every* response (the document
  // included) makes the page `crossOriginIsolated`, which enables
  // SharedArrayBuffer — without it ONNX Runtime's threaded WASM build silently
  // runs single-threaded. COEP `credentialless` (not `require-corp`) still
  // grants isolation but fetches cross-origin subresources without
  // credentials, so the cross-origin IIIF thumbnails (plain <img>, no CORS)
  // are not blocked.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "credentialless" },
          // Some IIIF manifests (e.g. EAP / British Library) hardcode http://
          // image URLs. On our https origin the browser blocks them as mixed
          // content; this directive auto-upgrades every http subresource the
          // page (and Clover) fetches to https before the request is made.
          { key: "Content-Security-Policy", value: "upgrade-insecure-requests" },
        ],
      },
      {
        source: "/:path*.wasm",
        headers: [{ key: "Content-Type", value: "application/wasm" }],
      },
    ];
  },
};

export default nextConfig;
